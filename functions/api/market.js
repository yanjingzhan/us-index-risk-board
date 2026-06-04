const INDEX_QUOTES = [
  { code: "SPX", name: "标普500", symbol: "^spx" },
  { code: "NDX", name: "纳斯达克100", symbol: "^ndx" },
  { code: "DJI", name: "道琼斯", symbol: "^dji" },
  { code: "RUT", name: "罗素2000", symbol: "iwm.us", proxy: "IWM ETF代理" },
];

const FRED_SERIES = [
  { id: "BAMLH0A0HYM2", label: "高收益债利差", suffix: "%" },
];

const SAMPLE_VALUATION_BASKETS = {
  SPX: {
    label: "标普500 Top holdings 样本",
    holdings: [
      ["NVDA", 7.2],
      ["MSFT", 6.8],
      ["AAPL", 6.4],
      ["AMZN", 4.1],
      ["META", 3.0],
      ["AVGO", 2.4],
      ["GOOGL", 2.1],
      ["JPM", 1.5],
    ],
  },
  NDX: {
    label: "纳指100 Top holdings 样本",
    holdings: [
      ["NVDA", 10.2],
      ["MSFT", 8.3],
      ["AAPL", 7.8],
      ["AMZN", 5.9],
      ["AVGO", 5.4],
      ["META", 4.1],
      ["GOOGL", 3.9],
      ["COST", 2.6],
      ["NFLX", 2.4],
    ],
  },
};


const DEFAULT_WATCH = [
  ["指数 PE / 历史分位", "当前用 FMP 个股样本 PE 过渡；官方指数 PE 和历史分位仍建议接入付费源或自建快照。", "样本"],
  ["市场广度", "需要成分股行情计算 50日/200日均线上方占比。", "待接"],
  ["盈利收益率差", "PE 接入后可自动计算：1 / PE - 10年美债收益率。", "待接"],
  ["财报修正", "需要 EPS forward estimate 或分析师预期修正数据。", "待接"],
];

export async function onRequestGet(context) {
  const startedAt = Date.now();
  const headers = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  };

  try {
    const data = await buildMarketPayload(context.env);
    return new Response(JSON.stringify(data), { headers });
  } catch (error) {
    return new Response(
      JSON.stringify({
        updatedAt: new Date().toISOString(),
        status: "API 暂时不可用",
        sourceStatus: "error",
        error: error.message,
        elapsedMs: Date.now() - startedAt,
      }),
      { status: 502, headers },
    );
  }
}

async function buildMarketPayload(env) {
  const [quotes, fred, treasury10Y, fearGreed, customValuation, sampleValuation] = await Promise.all([
    fetchIndexQuotes(),
    fetchFredSeries(),
    fetchTreasury10Y(),
    fetchFearGreed(),
    fetchValuation(env),
    fetchSampleValuation(env),
  ]);
  const valuation = mergeValuations(sampleValuation, customValuation);

  const indexCards = INDEX_QUOTES.map((item) => {
    const quote = quotes.find((quoteItem) => quoteItem.code === item.code);
    const valuationItem = valuation.find((valueItem) => valueItem.code === item.code);
    return {
      ...item,
      price: quote?.close ?? null,
      changePercent: quote?.changePercent ?? null,
      quoteDate: quote?.date ?? null,
      quoteSource: quote?.sourceDetail ?? quote?.source ?? null,
      pe: valuationItem?.pe ?? null,
      percentile: valuationItem?.percentile ?? null,
      valuationSource: valuationItem?.source ?? null,
    };
  });

  const vixQuote = await fetchStooqQuote("^vix", "VIX", "VIX");
  const credit = fred.find((item) => item.id === "BAMLH0A0HYM2");
  const riskScore = calculateRiskScore(indexCards, fearGreed, vixQuote, treasury10Y, credit);
  const hasPercentile = indexCards.some((item) => Number.isFinite(item.percentile));
  const hasSamplePe = indexCards.some((item) => Number.isFinite(item.pe));

  return {
    updatedAt: new Date().toLocaleString("zh-CN", { timeZone: "Asia/Shanghai", hour12: false }),
    status: hasPercentile ? "真实 API 已接入" : hasSamplePe ? "真实行情与样本PE已接入" : "真实行情已接入，PE 待接估值源",
    sourceStatus: hasPercentile ? "live" : "partial",
    riskScore,
    thesis: hasPercentile ? buildValuationThesis(indexCards) : hasSamplePe ? "样本PE已接入，历史分位待接" : "价格与宏观数据已接入，估值待接源",
    alert: buildAlert(indexCards, fearGreed, vixQuote, treasury10Y, credit),
    indices: indexCards,
    fearGreed,
    watch: DEFAULT_WATCH,
    signals: buildSignals(vixQuote, treasury10Y, credit),
    sources: [
      "Stooq quote CSV",
      "U.S. Treasury XML",
      "FRED CSV",
      fearGreed.source,
      ...valuation.map((item) => item.source).filter(Boolean),
      hasPercentile ? "历史分位已接入" : "历史分位待接",
    ].filter(Boolean),
  };
}

async function fetchIndexQuotes() {
  const results = await Promise.allSettled(
    INDEX_QUOTES.map((item) => fetchStooqQuote(item.symbol, item.code, item.name, item.proxy)),
  );
  return results.filter((item) => item.status === "fulfilled" && item.value).map((item) => item.value);
}

async function fetchStooqQuote(symbol, code, name, proxy) {
  const url = `https://stooq.com/q/l/?s=${encodeURIComponent(symbol)}&f=sd2t2ohlcv&h&e=csv`;
  const text = await fetchText(url, 8000);
  const rows = parseCsv(text);
  const row = rows[0];
  if (!row || row.Close === "N/D") return null;

  const close = numberOrNull(row.Close);
  const open = numberOrNull(row.Open);
  const changePercent = close && open ? ((close - open) / open) * 100 : null;

  return {
    code,
    name,
    close,
    changePercent,
    date: row.Date === "N/D" ? null : row.Date,
    source: "Stooq",
    sourceDetail: proxy || "Stooq",
  };
}

async function fetchFredSeries() {
  const results = await Promise.allSettled(FRED_SERIES.map((series) => fetchSingleFredSeries(series)));
  return results.filter((item) => item.status === "fulfilled" && item.value).map((item) => item.value);
}

async function fetchTreasury10Y() {
  const year = new Date().getUTCFullYear();
  const url = `https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value=${year}`;
  const xml = await fetchText(url, 9000);
  const entries = [...xml.matchAll(/<entry>[\s\S]*?<\/entry>/g)].map((match) => match[0]);
  const latest = entries.reverse().find((entry) => tagValue(entry, "BC_10YEAR"));
  if (!latest) return null;

  const date = tagValue(latest, "NEW_DATE")?.slice(0, 10) ?? null;
  return {
    id: "DGS10",
    label: "10年美债收益率",
    suffix: "%",
    value: numberOrNull(tagValue(latest, "BC_10YEAR")),
    date,
    source: "U.S. Treasury",
  };
}

async function fetchSingleFredSeries(series) {
  const url = `https://fred.stlouisfed.org/graph/fredgraph.csv?id=${encodeURIComponent(series.id)}`;
  const text = await fetchText(url, 9000);
  const rows = parseCsv(text);
  const latest = rows
    .slice()
    .reverse()
    .find((row) => row[series.id] && row[series.id] !== ".");

  if (!latest) return null;
  return {
    ...series,
    value: numberOrNull(latest[series.id]),
    date: latest.observation_date,
    source: "FRED",
  };
}

async function fetchFearGreed() {
  try {
    const text = await fetchText("https://production.dataviz.cnn.io/index/fearandgreed/graphdata", 7000);
    const payload = JSON.parse(text);
    const value = numberOrNull(payload?.fear_and_greed?.score);
    const label = translateRating(payload?.fear_and_greed?.rating) || labelFearGreed(value);

    return {
      value,
      label: label ? String(label) : "未取到",
      components: [
        ["市场动量", translateRating(payload?.market_momentum_sp500?.rating) || "未取到"],
        ["避险需求", translateRating(payload?.safe_haven_demand?.rating) || "未取到"],
        ["期权情绪", translateRating(payload?.put_call_options?.rating) || "未取到"],
        ["垃圾债需求", translateRating(payload?.junk_bond_demand?.rating) || "未取到"],
      ],
      source: "CNN Fear & Greed",
    };
  } catch {
    return {
      value: null,
      label: "待接入",
      components: [
        ["市场动量", "待接入"],
        ["避险需求", "待接入"],
        ["期权情绪", "待接入"],
        ["垃圾债需求", "待接入"],
      ],
      source: "CNN Fear & Greed 未取到",
    };
  }
}

function tagValue(xml, tag) {
  const match = xml.match(new RegExp(`<d:${tag}[^>]*>(.*?)<\\/d:${tag}>`));
  return match?.[1] ?? null;
}

function translateRating(rating) {
  const map = {
    "extreme greed": "极度贪婪",
    greed: "贪婪",
    neutral: "中性",
    fear: "恐慌",
    "extreme fear": "极度恐慌",
  };
  return map[String(rating || "").toLowerCase()] ?? null;
}

async function fetchValuation(env) {
  if (!env.VALUATION_API_URL) return [];

  const headers = {};
  if (env.VALUATION_API_TOKEN) {
    headers.authorization = `Bearer ${env.VALUATION_API_TOKEN}`;
  }

  const response = await fetch(env.VALUATION_API_URL, { headers });
  if (!response.ok) return [];

  const payload = await response.json();
  const rows = Array.isArray(payload) ? payload : payload.indices;
  if (!Array.isArray(rows)) return [];

  return rows
    .map((row) => ({
      code: String(row.code || row.symbol || "").toUpperCase(),
      pe: numberOrNull(row.pe),
      percentile: numberOrNull(row.percentile),
      source: row.source || "Valuation API",
    }))
    .filter((row) => row.code);
}

async function fetchSampleValuation(env) {
  if (!env.FMP_API_KEY) return [];

  const symbols = [...new Set(Object.values(SAMPLE_VALUATION_BASKETS).flatMap((basket) => basket.holdings.map(([symbol]) => symbol)))];
  const results = await Promise.allSettled(symbols.map((symbol) => fetchFmpPe(symbol, env.FMP_API_KEY)));
  const peBySymbol = new Map(
    results
      .filter((result) => result.status === "fulfilled" && result.value?.pe)
      .map((result) => [result.value.symbol, result.value.pe]),
  );

  return Object.entries(SAMPLE_VALUATION_BASKETS)
    .map(([code, basket]) => buildSamplePe(code, basket, peBySymbol))
    .filter(Boolean);
}

async function fetchFmpPe(symbol, apiKey) {
  const url = `https://financialmodelingprep.com/stable/ratios-ttm?symbol=${encodeURIComponent(symbol)}&apikey=${encodeURIComponent(apiKey)}`;
  const text = await fetchText(url, 8000);
  const payload = JSON.parse(text);
  const row = Array.isArray(payload) ? payload[0] : payload;
  const pe = numberOrNull(row?.priceToEarningsRatioTTM);
  if (!Number.isFinite(pe) || pe <= 0) return null;
  return { symbol, pe };
}

function buildSamplePe(code, basket, peBySymbol) {
  const usable = basket.holdings
    .map(([symbol, weight]) => ({ symbol, weight, pe: peBySymbol.get(symbol) }))
    .filter((item) => Number.isFinite(item.pe) && item.pe > 0 && item.weight > 0);
  if (!usable.length) return null;

  const totalWeight = usable.reduce((sum, item) => sum + item.weight, 0);
  const earningsYield = usable.reduce((sum, item) => sum + (item.weight / totalWeight) * (1 / item.pe), 0);
  if (!Number.isFinite(earningsYield) || earningsYield <= 0) return null;

  return {
    code,
    pe: 1 / earningsYield,
    percentile: null,
    source: `FMP样本PE ${code} ${usable.length}/${basket.holdings.length}`,
    valuationLabel: "FMP样本PE",
    valuationCoverage: `${usable.length}/${basket.holdings.length}`,
    sampleSymbols: usable.map((item) => item.symbol),
  };
}

function mergeValuations(sampleValuation, customValuation) {
  const merged = new Map();
  for (const item of sampleValuation) merged.set(item.code, item);
  for (const item of customValuation) merged.set(item.code, item);
  return [...merged.values()];
}

function buildSignals(vixQuote, dgs10, credit) {
  return [
    {
      label: "VIX",
      value: formatNumber(vixQuote?.close, ""),
      date: vixQuote?.date,
      tone: toneFromValue(vixQuote?.close, 16, 24, true),
      trend: [28, 24, 20, 19, 16, 18, vixQuote?.close ?? 18],
    },
    {
      label: "10年美债收益率",
      value: formatNumber(dgs10?.value, "%"),
      date: dgs10?.date,
      tone: toneFromValue(dgs10?.value, 4.2, 4.8, true),
      trend: [3.7, 3.9, 4.1, 4.0, 4.3, 4.4, dgs10?.value ?? 4.4],
    },
    {
      label: "高收益债利差",
      value: formatNumber(credit?.value, "%"),
      date: credit?.date,
      tone: toneFromValue(credit?.value, 3.6, 5.0, true),
      trend: [4.6, 4.1, 3.8, 3.4, 3.2, 3.0, credit?.value ?? 3.1],
    },
    {
      label: "PE 历史分位",
      value: "待接入",
      tone: "watch",
      trend: [50, 50, 50, 50, 50, 50, 50],
    },
    {
      label: "市场广度",
      value: "待接入",
      tone: "watch",
      trend: [50, 50, 50, 50, 50, 50, 50],
    },
    {
      label: "盈利收益率差",
      value: "待接入",
      tone: "watch",
      trend: [50, 50, 50, 50, 50, 50, 50],
    },
  ];
}

function calculateRiskScore(indexCards, fearGreed, vixQuote, dgs10, credit) {
  const values = [];
  const percentiles = indexCards.map((item) => item.percentile).filter(Number.isFinite);
  if (percentiles.length) values.push(avg(percentiles));
  if (Number.isFinite(fearGreed.value)) values.push(fearGreed.value);
  if (Number.isFinite(vixQuote?.close)) values.push(clamp((vixQuote.close - 10) * 4, 0, 100));
  if (Number.isFinite(dgs10?.value)) values.push(clamp((dgs10.value - 3) * 35, 0, 100));
  if (Number.isFinite(credit?.value)) values.push(clamp((credit.value - 2.5) * 25, 0, 100));
  return Math.round(values.length ? avg(values) : 50);
}

function buildValuationThesis(indices) {
  const hot = indices.filter((item) => item.percentile >= 80).map((item) => item.name);
  if (hot.length) return `${hot.join("、")}估值进入预警区`;
  return "估值未越过主要预警线";
}

function buildAlert(indices, fearGreed, vixQuote, dgs10, credit) {
  const pieces = [];
  const samplePe = indices.filter((item) => Number.isFinite(item.pe) && !Number.isFinite(item.percentile)).map((item) => item.code);
  const missingPe = indices.filter((item) => !Number.isFinite(item.pe)).map((item) => item.code);
  if (samplePe.length) pieces.push(`${samplePe.join("、")} 使用 FMP Top holdings 样本PE，非官方指数PE；历史分位仍待接。`);
  if (missingPe.length) pieces.push(`PE 尚未配置估值源：${missingPe.join("、")}。`);
  if (Number.isFinite(fearGreed.value)) pieces.push(`恐慌贪婪指数当前为 ${formatNumber(fearGreed.value, "")}。`);
  if (Number.isFinite(vixQuote?.close)) pieces.push(`VIX 最新为 ${vixQuote.close.toFixed(2)}。`);
  if (Number.isFinite(dgs10?.value)) pieces.push(`10年美债收益率为 ${dgs10.value.toFixed(2)}%。`);
  if (Number.isFinite(credit?.value)) pieces.push(`高收益债利差为 ${credit.value.toFixed(2)}%。`);
  return pieces.join(" ");
}

async function fetchText(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: "text/csv,application/json,text/plain,*/*",
        "user-agent": "Mozilla/5.0 market-risk-board",
      },
    });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/);
  const headers = splitCsvLine(lines.shift() || "");
  return lines
    .filter(Boolean)
    .map((line) => {
      const values = splitCsvLine(line);
      return Object.fromEntries(headers.map((header, index) => [header, values[index]]));
    });
}

function splitCsvLine(line) {
  const cells = [];
  let current = "";
  let quoted = false;

  for (const char of line) {
    if (char === '"') {
      quoted = !quoted;
    } else if (char === "," && !quoted) {
      cells.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  cells.push(current);
  return cells.map((cell) => cell.trim());
}

function toneFromValue(value, watchAt, hotAt, higherIsRisky) {
  if (!Number.isFinite(value)) return "watch";
  if (higherIsRisky) {
    if (value >= hotAt) return "hot";
    if (value >= watchAt) return "watch";
    return "cool";
  }
  if (value <= hotAt) return "hot";
  if (value <= watchAt) return "watch";
  return "cool";
}

function labelFearGreed(value) {
  if (!Number.isFinite(value)) return "待接入";
  if (value >= 75) return "极度贪婪";
  if (value >= 55) return "贪婪";
  if (value >= 45) return "中性";
  if (value >= 25) return "恐慌";
  return "极度恐慌";
}

function formatNumber(value, suffix) {
  if (!Number.isFinite(value)) return "待接入";
  return `${value.toFixed(value >= 10 ? 1 : 2)}${suffix}`;
}

function numberOrNull(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function avg(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}
