# US Index Risk Board

美股指数风险监控静态页面，适合直接部署到 Cloudflare Pages。

## 当前版本

- 指数估值：纳指100、标普500、道琼斯、罗素2000
- 阈值规则：PE 历史分位超过 80% 进入预警，超过 90% 可扩展为高压
- 情绪指标：恐慌贪婪指数与拆分组件
- 市场内核：市场广度、VIX、美债收益率、股票风险溢价、信用利差、Put/Call
- 数据层：目前在 `app.js` 中使用演示数据，未联网获取真实行情，后续可替换为 JSON 接口

## 可接入的数据源方向

- 指数 PE / EPS：Multpl、YCharts、Nasdaq Data Link、付费行情 API，或自己定时维护
- 恐慌贪婪指数：CNN Fear & Greed 页面或第三方聚合接口
- VIX / 美债收益率 / 信用利差：FRED、CBOE、Treasury、付费行情 API
- 市场广度：需要交易所成分股行情或第三方市场广度数据

## Cloudflare Pages

这是 Cloudflare Pages 静态站点，并使用 Pages Functions 提供 `/api/market` 聚合接口。不需要构建命令。

- Build command: 留空
- Build output directory: `/`
- Root directory: 当前项目目录

仅预览静态页面：

```bash
python3 -m http.server 8788
```

然后打开 `http://localhost:8788`。

要在本地预览 `/api/market`，建议安装并使用 Wrangler：

```bash
npx wrangler pages dev .
```

不安装 Wrangler 时，也可以用项目内置的本地预览脚本：

```bash
node local-preview.mjs
```

然后打开 `http://localhost:8790`。

## API 配置

当前 `/api/market` 已接：

- Stooq quote CSV：指数点位与 VIX
- FRED CSV：10年美债收益率、高收益债利差
- CNN Fear & Greed：尝试接入，若被源站拦截则显示待接入
- FMP 样本 PE：使用 SPX/NDX Top holdings 个股 PE 估算样本 PE，非官方指数 PE

官方估值 PE / 历史分位需要可靠估值源。当前 FMP 免费 key 只能做样本 PE，不能替代官方指数 PE。可在 Cloudflare Pages 环境变量中配置：

- `VALUATION_API_URL`：返回估值 JSON 的接口
- `VALUATION_API_TOKEN`：可选 Bearer token
- `FMP_API_KEY`：后续接 Financial Modeling Prep 时使用
- `FRED_API_KEY`：后续接 FRED API key 端点时使用

本地开发不要把 key 写进代码。可以创建 `.dev.vars`，该文件已被 `.gitignore` 忽略：

```bash
FMP_API_KEY=your_key_here
FRED_API_KEY=your_key_here
```

估值接口建议返回：

```json
{
  "indices": [
    { "code": "SPX", "pe": 24.6, "percentile": 78, "source": "Your Valuation API" },
    { "code": "NDX", "pe": 31.8, "percentile": 86, "source": "Your Valuation API" }
  ]
}
```
