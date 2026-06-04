const fallbackBoardData = {
  updatedAt: "演示快照，未接实时数据",
  status: "演示数据，待接入真实源",
  riskScore: 76,
  thesis: "演示：估值进入偏热区",
  alert:
    "当前页面数值为前端演示样例，不代表真实行情。正式版建议接入指数 PE、恐慌贪婪、市场广度、利率和信用利差等数据源后再启用预警。",
  indices: [
    { code: "NDX", name: "纳斯达克100", pe: 31.8, percentile: 86, yoy: "+18.4%" },
    { code: "SPX", name: "标普500", pe: 24.6, percentile: 78, yoy: "+11.2%" },
    { code: "DJI", name: "道琼斯", pe: 22.1, percentile: 63, yoy: "+5.8%" },
    { code: "RUT", name: "罗素2000", pe: 28.4, percentile: 71, yoy: "+2.6%" },
  ],
  fearGreed: {
    value: 68,
    label: "演示",
    components: [
      ["市场动量", "偏热"],
      ["避险需求", "偏低"],
      ["期权情绪", "中性偏贪婪"],
      ["垃圾债需求", "升温"],
    ],
  },
  watch: [
    ["盈利收益率差", "PE 的倒数减 10 年美债收益率，能看股票相对债券贵不贵。", "优先"],
    ["市场广度", "50日/200日均线上方股票占比，防止指数被少数巨头拉着走。", "优先"],
    ["VIX 与期限结构", "近月 VIX 高于远月时，往往说明压力从估值切到流动性。", "重要"],
    ["信用利差", "高收益债利差扩张时，股市估值容忍度通常下降。", "重要"],
    ["美元与实际利率", "强美元或实际利率上行，会压制成长股估值。", "观察"],
    ["财报修正", "未来12个月 EPS 上修/下修，比静态 PE 更早变脸。", "观察"],
  ],
  signals: [
    { label: "200日均线上方股票", value: "61%", tone: "watch", trend: [42, 46, 52, 57, 63, 66, 61] },
    { label: "VIX", value: "17.9", tone: "cool", trend: [28, 24, 20, 19, 16, 18, 18] },
    { label: "10年美债收益率", value: "4.38%", tone: "watch", trend: [31, 36, 42, 39, 44, 47, 44] },
    { label: "股票风险溢价", value: "0.7%", tone: "hot", trend: [22, 20, 17, 15, 12, 9, 7] },
    { label: "高收益债利差", value: "3.1%", tone: "cool", trend: [46, 41, 38, 34, 32, 30, 31] },
    { label: "Put/Call", value: "0.78", tone: "watch", trend: [92, 88, 75, 69, 70, 76, 78] },
  ],
};

const toneMap = {
  cool: { label: "正常", color: "#50d890" },
  watch: { label: "观察", color: "#f2b84b" },
  hot: { label: "预警", color: "#ff625c" },
};

function riskTone(percentile) {
  if (!Number.isFinite(percentile)) return "watch";
  if (percentile >= 80) return "hot";
  if (percentile >= 65) return "watch";
  return "cool";
}

function setText(id, value) {
  document.getElementById(id).textContent = value;
}

function renderHero(boardData) {
  setText("market-status", boardData.status);
  setText("risk-score", boardData.riskScore ?? "--");
  setText("market-thesis", boardData.thesis);
  setText("alert-line", boardData.alert);
  setText("as-of", boardData.updatedAt);

  const ndx = boardData.indices.find((item) => item.code === "NDX");
  const spx = boardData.indices.find((item) => item.code === "SPX");
  setText("ndx-percentile", formatPeOrPercentile(ndx));
  setText("spx-percentile", formatPeOrPercentile(spx));
  setText("fear-greed", formatCompactNumber(boardData.fearGreed.value));

  const angle = -116 + ((boardData.riskScore ?? 50) / 100) * 232;
  document.getElementById("risk-needle").style.setProperty("--angle", `${angle}deg`);

  const sourceStrip = document.getElementById("source-strip");
  sourceStrip.innerHTML = (boardData.sources || ["演示数据"])
    .map((source) => `<span>${source}</span>`)
    .join("");
}

function renderIndices(boardData) {
  const grid = document.getElementById("index-grid");
  grid.innerHTML = boardData.indices
    .map((item) => {
      const tone = riskTone(item.percentile);
      const valueLine = Number.isFinite(item.pe)
        ? `${item.pe.toFixed(1)}x`
        : item.price
          ? formatIndexPrice(item.price)
          : "待接入";
      const metaLine = item.quoteDate
        ? `${item.code} ${item.quoteDate} ${formatChange(item.changePercent)} ${item.quoteSource || ""}`.trim()
        : `${item.code} ${item.yoy ? `过去12个月 ${item.yoy}` : "行情待接入"}`;
      return `
        <article class="index-card">
          <div class="index-top">
            <div>
              <div class="index-name">${item.name}</div>
              <div class="index-meta">${metaLine}</div>
            </div>
            <span class="badge ${tone}">${toneMap[tone].label}</span>
          </div>
          <div class="pe-value">${valueLine}</div>
          <div class="bar" aria-label="${item.name} PE分位 ${item.percentile}%">
            <i style="--value: ${Number.isFinite(item.percentile) ? item.percentile : 0}%"></i>
          </div>
          <div class="metric-row">
            <span class="metric-sub">${formatValuationLabel(item)}</span>
            <strong>${formatValuationValue(item)}</strong>
          </div>
        </article>
      `;
    })
    .join("");
}

function renderSentiment(boardData) {
  const { value, label, components } = boardData.fearGreed;
  setText("fear-value", value ?? "--");
  setText("fear-label", label);
  document.getElementById("fear-marker").style.setProperty("--fear-position", `${value ?? 50}%`);

  document.getElementById("sentiment-list").innerHTML = components
    .map(
      ([name, state]) => `
        <div class="sentiment-item metric-row">
          <span>${name}</span>
          <strong>${state}</strong>
        </div>
      `,
    )
    .join("");
}

function renderWatchList(boardData) {
  document.getElementById("watch-list").innerHTML = boardData.watch
    .map(
      ([name, detail, level]) => `
        <article class="watch-item">
          <div>
            <div class="watch-label">${name}</div>
            <strong>${detail}</strong>
          </div>
          <span class="watch-value">${level}</span>
        </article>
      `,
    )
    .join("");
}

function renderSignals(boardData) {
  document.getElementById("signal-grid").innerHTML = boardData.signals
    .map((item) => {
      const color = toneMap[item.tone].color;
      const bars = normalizeTrend(item.trend)
        .map((point) => `<b style="--h: ${point}%; --tone: ${color}"></b>`)
        .join("");
      return `
        <article class="signal-card">
          <div class="signal-top">
            <span class="signal-label">${item.label}</span>
            <span class="badge ${item.tone}">${toneMap[item.tone].label}</span>
          </div>
          <div class="signal-value">${item.value}</div>
          <div class="spark" aria-label="${item.label}趋势">${bars}</div>
        </article>
      `;
    })
    .join("");
}

function formatCompactNumber(value) {
  if (!Number.isFinite(value)) return "--";
  return value >= 10 ? Math.round(value).toString() : value.toFixed(2);
}

function formatValuationLabel(item) {
  if (Number.isFinite(item.percentile)) return "PE 历史分位";
  if (Number.isFinite(item.pe)) return item.valuationLabel || "FMP样本PE";
  return "PE/分位";
}

function formatPeOrPercentile(item) {
  if (Number.isFinite(item?.percentile)) return formatPercentile(item.percentile);
  if (Number.isFinite(item?.pe)) return `${item.pe.toFixed(1)}x`;
  return "待接";
}

function formatValuationValue(item) {
  if (Number.isFinite(item.percentile)) return formatPercentile(item.percentile);
  if (Number.isFinite(item.pe)) return "分位待接";
  return "待接";
}

function formatPercentile(value) {
  return Number.isFinite(value) ? `${Math.round(value)}%` : "待接";
}

function formatIndexPrice(value) {
  return Number(value).toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function formatChange(value) {
  if (!Number.isFinite(value)) return "";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

function normalizeTrend(values = []) {
  const numericValues = values.filter(Number.isFinite);
  if (!numericValues.length) return [50, 50, 50, 50, 50, 50, 50];
  const min = Math.min(...numericValues);
  const max = Math.max(...numericValues);
  return values.map((value) => {
    if (!Number.isFinite(value) || min === max) return 50;
    return 18 + ((value - min) / (max - min)) * 76;
  });
}

function render(boardData) {
  renderHero(boardData);
  renderIndices(boardData);
  renderSentiment(boardData);
  renderWatchList(boardData);
  renderSignals(boardData);
}

async function loadMarketData() {
  try {
    const response = await fetch("/api/market", { cache: "no-store" });
    if (!response.ok) throw new Error("market api unavailable");
    return await response.json();
  } catch {
    return fallbackBoardData;
  }
}

loadMarketData().then(render);
