// 用量视图插件（浏览器半）：由宿主在工作台/设置「用量」页通过 panel(key, host) 调用，替换默认为自定义视图。
// 全部解析与聚合（journal.jsonl → 时间桶 / 模型 / 费用构成）都在 Zig sidecar 的 usage.query 中完成，
// 本模块只负责把返回的紧凑 JSON 画出来；视觉对标 DeepSeek 开放平台用量页：三个汇总卡、费用堆叠柱 + 圆角明细、
// 按模型两张图（API 请求次数面积折线、Tokens 三段蓝堆叠）；另提供「会话」页签，列表与搜索直接复用
// Zig sidecar 的 sessions.list / sessions.search 会话投影索引（零日志读取）。

/** 金额格式化：按发布货币符号显示两位小数，极小的非零值显示为 <0.01。 */
function money(amount, symbol) {
  const value = Number(amount) || 0;
  if (value > 0 && value < 0.01) return `${symbol}<0.01`;
  return `${symbol}${value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** 时间格式化：MM-DD HH:mm（本地时区）。 */
function formatTime(epochSeconds) {
  const value = Number(epochSeconds) || 0;
  if (!value) return "";
  const date = new Date(value * 1000);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** 把搜索命中片段按查询词切分并插入 mark 高亮（大小写不敏感，不使用 innerHTML）。 */
function appendHighlighted(container, text, query) {
  if (!query) { container.textContent = text; return; }
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  let from = 0;
  while (from < text.length) {
    const at = lower.indexOf(needle, from);
    if (at < 0) { container.append(text.slice(from)); return; }
    if (at > from) container.append(text.slice(from, at));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(at, at + needle.length);
    container.append(mark);
    from = at + needle.length;
  }
}

/** 千分位整数。 */
const count = (value) => Math.round(Number(value) || 0).toLocaleString("zh-CN");

/** 紧凑数字（用于坐标轴）：1.2M / 25M / 3.4K。 */
function compact(value) {
  const n = Number(value) || 0;
  if (n >= 1e9) return `${+(n / 1e9).toFixed(1)}B`;
  if (n >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${+(n / 1e3).toFixed(1)}K`;
  return String(Math.round(n));
}

/** 纯数字（用于金额坐标轴，不带符号）：按量级自动保留小数位。 */
function plainNumber(value) {
  const n = Number(value) || 0;
  if (n === 0) return "0";
  const digits = n >= 10 ? 0 : n >= 1 ? 1 : 2;
  return n.toFixed(digits);
}

/** 费用构成（输入命中 / 未命中 / 缓存写 / 输出 / 其他）：键、中文名、颜色（DeepSeek 橙蓝配色）。 */
const COST_PARTS = [
  ["inputHit", "输入（命中缓存）", "#FFD3B0"],
  ["inputMiss", "输入（未命中缓存）", "#FD8D3C"],
  ["cacheWrite", "缓存写", "#ED6D8F"],
  ["output", "输出", "#0C70F3"],
  ["other", "其他 / 未分类", "#9094A2"],
];

/** Tokens 构成三段蓝（与 DeepSeek 一致）：命中缓存 / 未命中缓存 / 输出。 */
const TOKEN_SERIES = [
  ["cached", "输入（命中缓存）", "#A0DCFD"],
  ["plain", "输入（未命中缓存）", "#60B3FE"],
  ["output", "输出", "#0C70F3"],
];

/** 时间桶的 tokens 合计（含缓存写）。 */
const bucketTokens = (bucket) => bucket.tokens.cached + bucket.tokens.plain + bucket.tokens.written + bucket.tokens.output;

/**
 * 通用时间序列图表：堆叠柱（bar）与面积折线（line）两种形态。
 * 结构：左侧 y 轴（max / mid / 0 三条网格线）+ 绘图区 + 悬浮命中层 + 圆角 tooltip + x 轴刻度。
 */
class TimeChart {
  /** @param {{ buckets: object[], series: object[], value: Function, total: Function, mode: string, height?: number, maxTicks?: number, format?: Function, formatTip?: Function }} options */
  constructor(options) {
    this.options = options;
    this.buckets = options.buckets;
    this.series = options.series;
  }

  /** 渲染图表外层元素（图表行 + x 轴）。 */
  render() {
    const { buckets, value, total, mode, height = 200, format = plainNumber, maxTicks = 4 } = this.options;
    const top = Math.max(...buckets.map((b) => total(b)), 0.000001);
    const outer = document.createElement("div");
    outer.className = "uv-chart-wrap";
    const wrap = document.createElement("div");
    wrap.className = "uv-chart";
    wrap.style.height = `${height}px`;
    const yaxis = document.createElement("div");
    yaxis.className = "uv-yaxis";
    for (const tick of [top, top / 2, 0]) {
      const label = document.createElement("span");
      label.textContent = format(tick);
      yaxis.append(label);
    }
    const plot = document.createElement("div");
    plot.className = "uv-plot";
    for (const ratio of [0, 0.5, 1]) {
      const line = document.createElement("div");
      line.className = "uv-grid";
      line.style.top = `${(1 - ratio) * 100}%`;
      plot.append(line);
    }
    const layer = document.createElement("div");
    layer.className = "uv-layer";
    layer.append(mode === "line" ? this.lineLayer(top, height) : this.barLayer(total, value, top));
    plot.append(layer);
    const hits = document.createElement("div");
    hits.className = "uv-hits";
    const tip = document.createElement("div");
    tip.className = "uv-tip";
    buckets.forEach((bucket, index) => {
      const slot = document.createElement("div");
      slot.className = "uv-hit";
      slot.addEventListener("mouseenter", () => this.showTip(tip, plot, slot, bucket));
      slot.addEventListener("mouseleave", () => { tip.classList.remove("on"); slot.classList.remove("on"); });
      hits.append(slot);
    });
    plot.append(hits, tip);
    const axis = document.createElement("div");
    axis.className = "uv-xaxis";
    const n = buckets.length;
    const wanted = Math.min(maxTicks, n);
    const marks = wanted <= 1 ? [0] : [...new Set(Array.from({ length: wanted }, (_, i) => Math.round((i * (n - 1)) / (wanted - 1))))];
    for (const i of marks) {
      const label = document.createElement("span");
      label.textContent = buckets[i]?.label || "";
      label.style.left = `${((i + 0.5) / n) * 100}%`;
      axis.append(label);
    }
    wrap.append(yaxis, plot);
    outer.append(wrap, axis);
    return outer;
  }

  /** 堆叠柱层；非零分段至少占柱高 3%，避免占比极小的分段（如未命中/输出 tokens）在视觉上消失。 */
  barLayer(total, value, top) {
    const layer = document.createElement("div");
    layer.className = "uv-bars";
    const minShare = 0.03;
    for (const bucket of this.buckets) {
      const bar = document.createElement("div");
      bar.className = "uv-bar";
      const sum = total(bucket);
      bar.style.height = sum > 0 ? `${Math.max((sum / top) * 100, 1.5)}%` : "0";
      const parts = this.series.map((item) => ({ item, part: value(bucket, item.key) })).filter((entry) => entry.part > 0);
      const rawTotal = parts.reduce((acc, entry) => acc + entry.part, 0);
      const shares = parts.map((entry) => Math.max(entry.part / rawTotal, minShare));
      const shareTotal = shares.reduce((acc, share) => acc + share, 0);
      parts.forEach((entry, index) => {
        const seg = document.createElement("i");
        seg.style.height = `${(shares[index] / shareTotal) * 100}%`;
        seg.style.background = entry.item.color;
        bar.append(seg);
      });
      layer.append(bar);
    }
    return layer;
  }

  /** 面积折线层（请求次数）。 */
  lineLayer(top, height) {
    const { buckets, total } = this.options;
    const n = buckets.length;
    const points = buckets.map((bucket, i) => {
      const x = ((i + 0.5) / n) * 100;
      return [x, Math.max(0, Math.min(100, 100 - (total(bucket) / top) * 100))];
    });
    const line = points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`).join(" ");
    const area = `${line} L${points[n - 1][0].toFixed(2)} 100 L${points[0][0].toFixed(2)} 100 Z`;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", "uv-line-svg");
    svg.style.height = `${height}px`;
    const fill = document.createElementNS(ns, "path");
    fill.setAttribute("d", area);
    fill.setAttribute("fill", "#70B2FE");
    fill.setAttribute("fill-opacity", "0.7");
    const stroke = document.createElementNS(ns, "path");
    stroke.setAttribute("d", line);
    stroke.setAttribute("fill", "none");
    stroke.setAttribute("stroke", this.series[0].color);
    stroke.setAttribute("stroke-width", "1.5");
    stroke.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(fill, stroke);
    return svg;
  }

  /** 悬浮提示：标题（时间 + 合计）与逐项数值。 */
  showTip(tip, plot, hit, bucket) {
    const { series, value, total, mode, formatTip = plainNumber } = this.options;
    tip.replaceChildren();
    const head = document.createElement("div");
    head.className = "uv-tip-head";
    const title = document.createElement("span");
    title.textContent = bucket.tip || bucket.label || "";
    const sum = document.createElement("b");
    sum.textContent = formatTip(total(bucket));
    head.append(title, sum);
    tip.append(head);
    for (const item of series) {
      const amount = value(bucket, item.key);
      if (mode === "stack" && !(amount > 0)) continue;
      const row = document.createElement("div");
      row.className = "uv-tip-row";
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.style.background = item.color;
      const name = document.createElement("span");
      name.className = "name";
      name.textContent = item.label;
      const val = document.createElement("span");
      val.className = "val";
      val.textContent = formatTip(amount);
      row.append(dot, name, val);
      tip.append(row);
    }
    tip.classList.add("on");
    hit.classList.add("on");
    const rect = hit.getBoundingClientRect(), host = plot.getBoundingClientRect();
    const width = tip.offsetWidth || 180;
    const left = Math.min(Math.max(rect.left - host.left + rect.width / 2 - width / 2, 0), Math.max(host.width - width, 0));
    tip.style.left = `${left}px`;
    tip.style.top = "10px";
  }
}

/**
 * 用量视图：消费数据全部来自 Zig sidecar 的 usage.query 聚合结果，前端只做渲染与周期/服务筛选。
 */
class UsageView {
  constructor(host) {
    this.host = host;
    this.period = "week";
    this.service = "";
    this.mode = "usage";          // 当前页签：usage 用量分析 / sessions 会话列表与搜索
    this.sessions = null;         // 会话列表缓存（sessions.list）
    this.searchQuery = "";
    this.searchResult = null;     // 搜索结果（sessions.search）
    this.searchSeq = 0;
    this.searchTimer = null;
    this.data = null;
    this.root = null;
    this.styleInjected = false;
    this.timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  }

  /** 插件入口：拉取数据并返回根元素。 */
  async mount() {
    this.root = this.el("div", "uv");
    this.injectStyle();
    this.root.append(this.el("div", "uv-empty", "加载用量…"));
    await this.load();
    return this.root;
  }

  /** 向 sidecar 查询并重绘（周期或服务变化时调用）。 */
  async load() {
    const params = { period: this.period, timezone: this.timezone };
    if (this.service) params.service = this.service;
    try {
      this.data = await this.host.usage(params);
      if (this.service && !(this.data.services || []).includes(this.service)) this.service = "";
      this.draw();
    } catch (error) {
      this.root.replaceChildren();
      this.root.append(this.el("div", "uv-empty", `用量数据加载失败：${error.message || error}`));
      const retry = this.el("button", "btn", "重试");
      retry.type = "button";
      retry.addEventListener("click", () => void this.load());
      this.root.append(retry);
    }
  }

  /** 创建元素并设置类名与文本。 */
  el(tag, cls = "", text = "") {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== "") node.textContent = text;
    return node;
  }

  /** 注入一次插件样式：CSP 默认为 default-src 'self'，内联 <style> 会被拦截，改用可构造样式表（CSSOM）。 */
  injectStyle() {
    if (this.styleInjected) return;
    this.styleInjected = true;
    if (!("adoptedStyleSheets" in document)) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`
.uv { display: flex; flex-direction: column; gap: 16px; color: var(--ink); }
.uv-controls { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.uv-service { height: 30px; max-width: 180px; padding: 0 12px; border: 1px solid var(--hair); border-radius: var(--radius-m); background: var(--fill); color: var(--ink); font: inherit; font-size: var(--text-s); }
.uv-cards { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.uv-card { padding: 18px 20px 16px; border-radius: 16px; background: var(--set-card, var(--raised)); border: 1px solid var(--set-line, var(--hair)); }
.uv-card .uv-label { display: block; font-size: 14px; line-height: 22px; color: var(--ink); opacity: .92; margin-bottom: 10px; }
.uv-card .uv-value { display: flex; align-items: baseline; gap: 6px; font-size: 29px; font-weight: 500; line-height: 36px; font-variant-numeric: tabular-nums; }
.uv-card .uv-unit { font-size: 16px; line-height: 24px; font-weight: 400; color: var(--muted); }
.uv-panel { padding: 18px 20px 10px; border-radius: 16px; background: var(--set-card, var(--raised)); border: 1px solid var(--set-line, var(--hair)); }
.uv-panel-head { position: relative; display: flex; align-items: baseline; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
.uv-panel-head b { font-size: 14px; font-weight: 600; }
.uv-panel-head span { color: var(--muted); font-size: 14px; font-variant-numeric: tabular-nums; }
.uv-chart-wrap { display: flex; flex-direction: column; }
.uv-chart { position: relative; display: flex; gap: 6px; padding: 4px 0 0; }
.uv-yaxis { display: flex; flex-direction: column; justify-content: space-between; width: 40px; flex: none; text-align: right; color: var(--muted); font-size: 12px; line-height: 16px; font-variant-numeric: tabular-nums; }
.uv-plot { position: relative; flex: 1; border-bottom: 1px solid var(--hair); min-width: 0; }
.uv-grid { position: absolute; left: 0; right: 0; border-top: 1px solid var(--hair); opacity: .8; pointer-events: none; }
.uv-layer { position: absolute; inset: 0; }
.uv-bars { display: flex; align-items: flex-end; gap: 2px; height: 100%; }
.uv-bar { flex: 1; max-width: 26px; margin: 0 auto; display: flex; flex-direction: column-reverse; border-radius: 3px 3px 0 0; overflow: hidden; }
.uv-bar i { display: block; width: 100%; }
.uv-line-svg { display: block; width: 100%; }
.uv-hits { position: absolute; inset: 0; display: flex; }
.uv-hit { flex: 1; height: 100%; }
.uv-hit.on { background: color-mix(in srgb, var(--ink) 5%, transparent); }
.uv-tip { position: absolute; z-index: 3; min-width: 180px; padding: 12px 18px; border-radius: 20px; background: var(--raised, #1f1f22);
  border: 1px solid var(--hair); box-shadow: 0 10px 28px rgba(0,0,0,.32); font-size: 14px; line-height: 22px; pointer-events: none; display: none; }
.uv-tip.on { display: block; }
.uv-tip-head { display: flex; align-items: baseline; justify-content: space-between; gap: 24px; margin-bottom: 6px; font-size: 15px; font-weight: 600; }
.uv-tip-row { display: flex; align-items: center; gap: 8px; color: var(--muted); }
.uv-tip-row .dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.uv-tip-row .name { flex: 1; white-space: nowrap; }
.uv-tip-row .val { color: var(--ink); font-variant-numeric: tabular-nums; }
.uv-xaxis { position: relative; height: 18px; margin: 6px 0 0 46px; }
.uv-xaxis span { position: absolute; transform: translateX(-50%); color: var(--muted); font-size: 12px; line-height: 16px; white-space: nowrap; }
.uv-xaxis span:first-child { transform: none; }
.uv-xaxis span:last-child { transform: translateX(-100%); }
.uv-legend { display: flex; flex-wrap: wrap; gap: 8px 18px; margin-top: 12px; padding: 10px 2px 4px; border-top: 1px solid var(--hair); font-size: 13px; }
.uv-legend .item { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); }
.uv-legend .item b { color: var(--ink); font-weight: 500; font-variant-numeric: tabular-nums; }
.uv-legend .dot { width: 8px; height: 8px; border-radius: 2px; }
.uv-model { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.uv-model-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.uv-model-head b { font-size: 16px; font-weight: 600; overflow-wrap: anywhere; }
.uv-model-head .share { color: var(--muted); font-size: 14px; font-variant-numeric: tabular-nums; }
.uv-model-cost { display: flex; flex-direction: column; gap: 6px; }
.uv-mini { display: flex; height: 8px; border-radius: 999px; overflow: hidden; background: var(--fill, var(--hover)); }
.uv-mini i { display: block; height: 100%; }
.uv-model-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.uv-pill-wrap { position: relative; display: inline-flex; margin: -2px -10px -2px 0; }
.uv-pill { border: 0; background: transparent; padding: 2px 10px; border-radius: 999px; color: var(--muted);
  font: inherit; font-size: 14px; font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color .14s ease, color .14s ease; }
.uv-pill:hover, .uv-pill:focus-visible { background: var(--fill, var(--hover)); color: var(--ink); outline: none; }
.uv-pop { position: absolute; right: 0; top: calc(100% + 8px); z-index: 6; min-width: 250px; padding: 12px 16px; border-radius: 16px;
  background: var(--raised, #1f1f22); border: 1px solid var(--hair); box-shadow: 0 12px 30px rgba(0,0,0,.34); font-size: 13px; line-height: 24px;
  opacity: 0; visibility: hidden; transform: translateY(-4px); transition: opacity .16s ease, transform .16s ease, visibility 0s linear .16s; }
/* 鼠标从胶囊移到卡片经过的间隙仍算在包装内，避免卡片闪断。 */
.uv-pop::before { content: ""; position: absolute; left: 0; right: 0; top: -10px; height: 10px; }
.uv-pill-wrap:hover .uv-pop, .uv-pill-wrap:focus-within .uv-pop {
  opacity: 1; visibility: visible; transform: translateY(0); transition: opacity .16s ease, transform .16s ease, visibility 0s; }
@media (hover: none) { .uv-pill:focus-visible + .uv-pop, .uv-pill:active + .uv-pop { opacity: 1; visibility: visible; transform: translateY(0); } }
.uv-pop-row { display: flex; align-items: center; gap: 8px; color: var(--muted); }
.uv-pop-row .dot { width: 8px; height: 8px; border-radius: 2px; flex: none; }
.uv-pop-row .name { flex: 1; white-space: nowrap; }
.uv-pop-row b { color: var(--ink); font-weight: 500; font-variant-numeric: tabular-nums; }
.uv-pop-note { margin-top: 4px; color: var(--faint, var(--muted)); font-size: 12px; }
.uv-empty { padding: 24px 0; text-align: center; color: var(--muted); border: 1px dashed var(--hair); border-radius: 16px; }
.uv-foot { color: var(--muted); font-size: 12px; margin: 0; }
.uv-tabs { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.uv-search { flex: 1; max-width: 320px; height: 32px; padding: 0 14px; border: 1px solid var(--hair); border-radius: 999px;
  background: var(--fill); color: var(--ink); font: inherit; font-size: var(--text-s); outline: none; }
.uv-search:focus { border-color: var(--ink-tertiary, var(--muted)); }
.uv-session-list { display: flex; flex-direction: column; gap: 8px; }
.uv-session { display: flex; flex-direction: column; gap: 4px; width: 100%; text-align: left; padding: 14px 18px; border-radius: 14px;
  border: 1px solid var(--set-line, var(--hair)); background: var(--set-card, var(--raised)); color: inherit; font: inherit; cursor: pointer; }
.uv-session:hover { border-color: var(--ink-tertiary, var(--muted)); }
.uv-session-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.uv-session-head b { font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.uv-session-head time { flex: none; color: var(--muted); font-size: 12px; font-variant-numeric: tabular-nums; }
.uv-session-meta { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.uv-session-text { color: var(--muted); font-size: 13px; line-height: 20px; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.uv-result { display: flex; flex-direction: column; gap: 4px; width: 100%; text-align: left; padding: 12px 16px; border-radius: 12px;
  border: 1px solid var(--set-line, var(--hair)); background: var(--set-card, var(--raised)); color: inherit; font: inherit; cursor: pointer; }
.uv-result:hover { border-color: var(--ink-tertiary, var(--muted)); }
.uv-result-head { display: flex; align-items: center; gap: 8px; font-size: 13px; color: var(--muted); }
.uv-result-role { padding: 1px 8px; border-radius: 999px; background: var(--fill, var(--hover)); color: var(--ink); font-size: 12px; }
.uv-result-snippet { font-size: 14px; line-height: 22px; overflow-wrap: anywhere; }
.uv-result-snippet mark { background: color-mix(in srgb, var(--ink) 22%, transparent); color: inherit; border-radius: 3px; padding: 0 2px; }
.uv-hint { color: var(--muted); font-size: 13px; margin: 2px 2px 0; }
@media (max-width: 760px) { .uv-cards { grid-template-columns: 1fr; } .uv-model-grid { grid-template-columns: 1fr; } }
`);
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  }

  /** 按当前页签重绘整页：用量分析或会话索引。 */
  draw() {
    if (!this.root) return;
    if (this.mode === "sessions") { this.drawSessions(); return; }
    const data = this.data;
    if (!data) return;
    this.root.replaceChildren();
    this.root.append(this.buildTabs());
    const symbol = data.currency || "$";
    const code = data.currencyCode || "";
    const totals = data.totals;
    const totalTokens = bucketTokens(totals);
    this.root.append(this.buildControls(data), this.buildCards(totals, totalTokens, symbol, code));
    if (!(totals.cost > 0) && !(totals.tokens > 0) && !(totals.calls > 0)) {
      this.root.append(this.el("div", "uv-empty", "这段时间没有花费。"));
      return;
    }
    this.root.append(this.buildCostSection(totals, data.buckets, symbol, code));
    for (const model of data.models) this.root.append(this.buildModel(model, totals, data.buckets, symbol));
    this.root.append(this.el("p", "uv-foot", "按会话调用记录计算；费用为本地估算，不是账单。"));
  }

  /** 周期选择与（多服务时）服务筛选；切换即向 sidecar 重新查询。 */
  buildControls(data) {
    const wrap = this.el("div", "uv-controls");
    const seg = this.el("div", "seg");
    for (const [value, label] of [["today", "今天"], ["week", "7 天"], ["month", "本月"], ["year", "本年"]]) {
      const button = this.el("button", value === this.period ? "on" : "", label);
      button.type = "button";
      button.disabled = Boolean(this.loading);
      button.addEventListener("click", () => { if (this.period === value) return; this.period = value; void this.load(); });
      seg.append(button);
    }
    wrap.append(seg);
    const services = Array.isArray(data.services) ? data.services : [];
    if (services.length > 1) {
      const select = this.el("select", "uv-service");
      for (const [value, label] of [["", "全部服务"], ...services.map((name) => [name, name])]) {
        const option = this.el("option", "", label);
        option.value = value;
        select.append(option);
      }
      select.value = this.service;
      select.addEventListener("change", () => { this.service = select.value; void this.load(); });
      wrap.append(select);
    }
    return wrap;
  }

  /** 顶部三张汇总卡。 */
  buildCards(totals, totalTokens, symbol, code) {
    const cards = this.el("div", "uv-cards");
    const card = (label, value, unit) => {
      const box = this.el("div", "uv-card");
      box.append(this.el("span", "uv-label", label));
      const line = this.el("div", "uv-value", value);
      if (unit) line.append(this.el("span", "uv-unit", unit));
      box.append(line);
      return box;
    };
    cards.append(card("消费金额", money(totals.cost, symbol), code),
      card("API 请求次数", count(totals.calls), "次"),
      card("Tokens", count(totalTokens)));
    return cards;
  }

  /** 消费金额堆叠柱状图 + 费用构成图例。 */
  buildCostSection(totals, buckets, symbol, code) {
    const panel = this.el("div", "uv-panel");
    const head = this.el("div", "uv-panel-head");
    head.append(this.el("b", "", `消费金额（${code || symbol}）`), this.el("span", "", money(totals.cost, symbol)));
    panel.append(head);
    const chart = new TimeChart({
      buckets,
      series: COST_PARTS.map(([key, label, color]) => ({ key, label, color })),
      value: (bucket, key) => bucket.parts[key],
      total: (bucket) => bucket.cost,
      mode: "stack",
      height: 240,
      maxTicks: 4,
      format: plainNumber,
      formatTip: (value) => money(value, symbol),
    }).render();
    panel.append(chart, this.buildLegend(totals.parts, totals.cost, symbol));
    return panel;
  }

  /** 费用构成图例：圆点 + 名称 + 金额 + 占比。 */
  buildLegend(parts, total, symbol) {
    const legend = this.el("div", "uv-legend");
    for (const [key, label, color] of COST_PARTS) {
      const amount = parts[key] || 0;
      if (key === "other" && amount <= 0) continue;
      if (key === "cacheWrite" && amount <= 0) continue;
      const item = this.el("span", "item");
      const dot = this.el("span", "dot");
      dot.style.background = color;
      const pct = total > 0 ? Math.round((amount / total) * 100) : 0;
      item.append(dot, this.el("span", "", label), this.el("b", "", money(amount, symbol)), this.el("span", "", `${pct}%`));
      legend.append(item);
    }
    return legend;
  }

  /** 按模型区块：标题 + 费用构成条 + 请求次数面积图 + Tokens 堆叠图。 */
  buildModel(model, totals, buckets, symbol) {
    const block = this.el("div", "uv-model");
    const head = this.el("div", "uv-model-head");
    const share = totals.cost > 0 ? Math.round((model.cost / totals.cost) * 100) : 0;
    head.append(this.el("b", "", model.model), this.el("span", "share", `${share}% · ${money(model.cost, symbol)}`));
    block.append(head);

    const cost = this.el("div", "uv-model-cost");
    const mini = this.el("div", "uv-mini");
    for (const [key, , color] of COST_PARTS) {
      if (model.parts[key] <= 0 || model.cost <= 0) continue;
      const seg = this.el("i");
      seg.style.width = `${(model.parts[key] / model.cost) * 100}%`;
      seg.style.background = color;
      mini.append(seg);
    }
    cost.append(mini);
    const legend = this.el("div", "uv-legend");
    legend.style.cssText = "padding-top:0;border-top:0;margin-top:0";
    for (const [key, label, color] of COST_PARTS) {
      if (model.parts[key] <= 0) continue;
      const item = this.el("span", "item");
      const dot = this.el("span", "dot");
      dot.style.background = color;
      item.append(dot, this.el("span", "", label), this.el("b", "", money(model.parts[key], symbol)));
      legend.append(item);
    }
    cost.append(legend);
    block.append(cost);

    const grid = this.el("div", "uv-model-grid");
    grid.append(
      this.modelPanel("API 请求次数", count(model.calls), new TimeChart({
        buckets: model.buckets,
        series: [{ key: "calls", label: "请求次数", color: "#0C70F3" }],
        value: (bucket) => bucket.calls,
        total: (bucket) => bucket.calls,
        mode: "line",
        height: 180,
        maxTicks: 2,
        format: compact,
        formatTip: (value) => count(value),
      }).render()),
      this.buildTokensPanel(model),
    );
    block.append(grid);
    return block;
  }

  /** Tokens 面板：标题 + 可点击的合计胶囊（点击弹出卡片显示命中缓存/未命中缓存/输出总和）+ 堆叠图。 */
  buildTokensPanel(model) {
    const panel = this.el("div", "uv-panel");
    const head = this.el("div", "uv-panel-head");
    // 胶囊按钮 + 卡片放在同一包装内：鼠标经过 / 键盘聚焦时显示卡片，移出或失焦后淡出（纯 CSS，无 JS 状态残留）。
    const wrap = this.el("span", "uv-pill-wrap");
    const pill = this.el("button", "uv-pill", count(bucketTokens(model)));
    pill.type = "button";
    pill.title = "查看 Tokens 构成统计";
    pill.setAttribute("aria-haspopup", "true");
    pill.setAttribute("aria-controls", "uv-pop-" + model.model.replace(/[^a-zA-Z0-9_-]/g, "-"));
    const pop = this.el("div", "uv-pop");
    pop.id = pill.getAttribute("aria-controls");
    pop.setAttribute("role", "tooltip");
    for (const [key, label, color] of TOKEN_SERIES) {
      const row = this.el("div", "uv-pop-row");
      const dot = this.el("span", "dot");
      dot.style.background = color;
      row.append(dot, this.el("span", "name", label), this.el("b", "", count(model.tokens[key])));
      pop.append(row);
    }
    pop.append(this.el("div", "uv-pop-note", `合计 ${count(bucketTokens(model))} tokens（含缓存写）`));
    wrap.append(pill, pop);
    head.append(this.el("b", "", "Tokens"), wrap);
    panel.append(head);
    panel.append(new TimeChart({
      buckets: model.buckets,
      series: TOKEN_SERIES.map(([key, label, color]) => ({ key, label, color })),
      value: (bucket, key) => bucket.tokens[key],
      total: (bucket) => bucket.tokens.cached + bucket.tokens.plain + bucket.tokens.output,
      mode: "stack",
      height: 180,
      maxTicks: 2,
      format: compact,
      formatTip: (value) => count(value),
    }).render());
    return panel;
  }

  /** 顶部页签：用量分析 / 会话（会话列表与搜索）。 */
  buildTabs(extra = null) {
    const wrap = this.el("div", "uv-tabs");
    const seg = this.el("div", "seg");
    for (const [value, label] of [["usage", "用量分析"], ["sessions", "会话"]]) {
      const button = this.el("button", value === this.mode ? "on" : "", label);
      button.type = "button";
      button.addEventListener("click", () => {
        if (this.mode === value) return;
        this.mode = value;
        this.draw();
        if (value === "sessions" && !this.sessions && !this.searchQuery) void this.loadSessions();
      });
      seg.append(button);
    }
    wrap.append(seg);
    if (extra) wrap.append(extra);
    return wrap;
  }

  /** 会话页签：搜索框 + 列表（有查询时展示 sessions.search 命中，否则 sessions.list 摘要）。 */
  drawSessions() {
    this.root.replaceChildren();
    const input = this.el("input", "uv-search");
    input.type = "search";
    input.placeholder = "搜索会话内容…";
    input.value = this.searchQuery;
    input.setAttribute("aria-label", "搜索会话内容");
    input.addEventListener("input", () => this.onSearchInput(input.value));
    this.root.append(this.buildTabs(input));
    const list = this.el("div", "uv-session-list");
    this.root.append(list);
    if (this.searchQuery) {
      const result = this.searchResult;
      if (!result) { list.append(this.el("div", "uv-empty", "搜索中…")); return; }
      if (!result.hits?.length) { list.append(this.el("div", "uv-empty", `没有找到包含「${this.searchQuery}」的消息。`)); return; }
      this.root.insertBefore(this.el("p", "uv-hint", `找到 ${result.total} 条消息`), list);
      for (const hit of result.hits) list.append(this.buildHit(hit, result.query));
      return;
    }
    if (!this.sessions) { list.append(this.el("div", "uv-empty", "加载会话…")); return; }
    if (!this.sessions.sessions?.length) { list.append(this.el("div", "uv-empty", "还没有会话。")); return; }
    this.root.insertBefore(this.el("p", "uv-hint", `共 ${this.sessions.total} 个会话，按最近活动排序`), list);
    for (const session of this.sessions.sessions) list.append(this.buildSessionRow(session));
  }

  /** 拉取会话列表并重绘（首次进入会话页签时调用）。 */
  async loadSessions() {
    try {
      this.sessions = await this.host.call("sessions.list", { limit: 100 });
      if (this.mode === "sessions") this.drawSessions();
    } catch (error) {
      this.root.replaceChildren(this.el("div", "uv-empty", `会话列表加载失败：${error.message || error}`));
    }
  }

  /** 输入防抖后调用 sessions.search；清空输入回到列表。 */
  onSearchInput(value) {
    this.searchQuery = value.trim();
    clearTimeout(this.searchTimer);
    const seq = ++this.searchSeq;
    if (!this.searchQuery) {
      this.searchResult = null;
      this.drawSessions();
      if (!this.sessions) void this.loadSessions();
      return;
    }
    this.searchResult = null;
    this.drawSessions();
    this.searchTimer = setTimeout(async () => {
      try {
        const result = await this.host.call("sessions.search", { query: this.searchQuery, limit: 50 });
        if (seq !== this.searchSeq) return;
        this.searchResult = result;
      } catch (error) {
        if (seq !== this.searchSeq) return;
        this.searchResult = { query: this.searchQuery, total: 0, hits: [], error: error.message || String(error) };
      }
      if (this.mode === "sessions") this.drawSessions();
    }, 180);
  }

  /** 会话摘要行：标题、更新时间、调用/费用/模型与最后一条用户消息。 */
  buildSessionRow(session) {
    const row = this.el("button", "uv-session");
    row.type = "button";
    const head = this.el("span", "uv-session-head");
    const title = session.title || session.lastUser || session.id;
    head.append(this.el("b", "", title), this.el("time", "", formatTime(session.updatedAt)));
    const meta = [session.model, `${count(session.calls)} 次调用`, money(session.cost, this.data?.currency || "$"), session.service]
      .filter(Boolean).join(" · ");
    row.append(head, this.el("span", "uv-session-meta", meta));
    if (session.lastUser && session.lastUser !== title) row.append(this.el("span", "uv-session-text", session.lastUser));
    row.addEventListener("click", () => this.openSession(session.id));
    return row;
  }

  /** 搜索命中行：角色、会话标题、时间与带高亮的上下文片段。 */
  buildHit(hit, query) {
    const row = this.el("button", "uv-result");
    row.type = "button";
    const head = this.el("span", "uv-result-head");
    head.append(this.el("span", "uv-result-role", hit.role === "user" ? "提问" : "回答"),
      this.el("b", "", hit.title || hit.sessionId), this.el("time", "", formatTime(hit.at)));
    const snippet = this.el("span", "uv-result-snippet");
    appendHighlighted(snippet, hit.snippet || "", query || "");
    row.append(head, snippet);
    row.addEventListener("click", () => this.openSession(hit.sessionId));
    return row;
  }

  /** 打开会话：先关闭设置对话框，再调用宿主 openSession（存在时）。 */
  openSession(id) {
    if (!id) return;
    document.querySelector("dialog.settings .settings-close")?.click();
    if (typeof window.openSession === "function") void window.openSession(id);
  }

  /** 模型图表面板：标题 + 合计 + 图表（可选附加图例）。 */
  modelPanel(title, total, chart, extra = null) {
    const panel = this.el("div", "uv-panel");
    const head = this.el("div", "uv-panel-head");
    head.append(this.el("b", "", title), this.el("span", "", total));
    panel.append(head, chart);
    if (extra) panel.append(extra);
    return panel;
  }
}

/** 插件入口：由宿主面板钩子调用；返回根元素替换默认用量页。 */
export async function panel(key, host) {
  const view = new UsageView(host);
  return view.mount();
}
