// 模型偏好插件（浏览器半）：由宿主适配层 plugin-model-picker.js 通过 modelPicker(host) 调用。
// 职责：读写共享状态命名空间 model-prefs.prefs 中的模型偏好，并提供「模型偏好」对话框
// （布局借鉴 Qoder：模型名称 / 思考开关 / 思考强度 / 显示状态 / 上下文窗口，底部约束与生效说明）。
// 说明与契约见 FreeHand-Custom/docs/CONTRACTS.md。

/** 共享状态命名空间：按连接与模型保存显示、思考与上下文窗口偏好。 */
const NAMESPACE = "model-prefs.prefs";

/** 上下文窗口常用刻度（模型上限以内的候选档位，上限本身始终追加）。 */
const WINDOW_TICKS = [200000, 400000, 512000, 1000000, 2000000];

/** 思考强度中文名（与 FreeHand 内置名称口径一致）。 */
const EFFORT_TEXT = {
  low: "低", medium: "中", high: "高", xhigh: "超高", max: "最高", persistent: "持久", none: "关闭",
};

/** 上下文窗口刻度文案：200K / 512K / 1M。 */
function windowText(tokens) {
  const value = Number(tokens) || 0;
  if (value >= 1000000) return `${+(value / 1000000).toFixed(1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}K`;
  return String(value);
}

/** 在模型上限内生成窗口刻度：候选档位小于上限者加在上限之前。 */
function windowTicks(limit) {
  const cap = Number(limit) || 0;
  if (cap <= 0) return [];
  const ticks = WINDOW_TICKS.filter((tick) => tick < cap);
  ticks.push(cap);
  return ticks;
}

/** 模型偏好的缺省形态：没有任何偏好时所有模型都显示、思考保持官方默认。 */
function emptyPrefs() {
  return { connections: {} };
}

/** 对话框样式：只写一次，经 adoptedStyleSheets 注入（CSP 禁止内联 style 标签）。 */
let sheet = null;
function installStyles() {
  if (sheet || typeof CSSStyleSheet === "undefined") return;
  sheet = new CSSStyleSheet();
  sheet.replaceSync(`
    dialog.mp-dialog { width: min(860px, calc(100vw - 32px)); padding: 0; overflow: hidden; }
    dialog.mp-dialog .mp-head { display: flex; align-items: baseline; gap: 10px; padding: 18px 20px 10px; }
    dialog.mp-dialog .mp-head h2 { margin: 0; font-size: var(--text-xl); }
    dialog.mp-dialog .mp-sub { color: var(--muted); font-size: var(--text-s); }
    dialog.mp-dialog .mp-body { padding: 0 20px 16px; max-height: min(62vh, 560px); overflow: auto; }
    dialog.mp-dialog .mp-table { min-width: 640px; }
    dialog.mp-dialog .mp-row { display: grid; grid-template-columns: minmax(180px, 1.4fr) 70px 120px 80px minmax(190px, 1.6fr);
      align-items: center; gap: 12px; padding: 8px 0; border-top: 1px solid var(--hair); }
    dialog.mp-dialog .mp-row.mp-head-row { border-top: 0; color: var(--muted); font-size: var(--text-s);
      padding-bottom: 6px; }
    dialog.mp-dialog .mp-name { font-size: var(--text-m); font-weight: 500; overflow: hidden; text-overflow: ellipsis;
      white-space: nowrap; }
    dialog.mp-dialog .mp-dash { color: var(--faint); }
    dialog.mp-dialog .mp-switch { position: relative; width: 34px; height: 20px; border-radius: var(--radius-full);
      background: var(--fill-strong); transition: background .15s; border: 0; padding: 0; }
    dialog.mp-dialog .mp-switch::after { content: ""; position: absolute; top: 2px; left: 2px; width: 16px; height: 16px;
      border-radius: 50%; background: var(--thumb); transition: transform .15s; box-shadow: 0 1px 2px rgba(0,0,0,.25); }
    dialog.mp-dialog .mp-switch[aria-checked="true"] { background: var(--ok); }
    dialog.mp-dialog .mp-switch[aria-checked="true"]::after { transform: translateX(14px); }
    dialog.mp-dialog .mp-switch:disabled { opacity: .38; }
    dialog.mp-dialog .mp-effort { width: 100%; padding: 4px 26px 4px 8px; border: 1px solid var(--hair);
      border-radius: var(--radius-s); background-color: var(--bg); font-size: var(--text-s); }
    dialog.mp-dialog .mp-effort:disabled { opacity: .45; }
    dialog.mp-dialog .mp-window input[type="range"] { -webkit-appearance: none; appearance: none; width: 100%; height: 6px;
      border-radius: var(--radius-full); background: linear-gradient(to right, var(--ok) 0 var(--mp-fill, 100%),
      var(--fill-strong) var(--mp-fill, 100%) 100%); outline: none; margin: 0; }
    dialog.mp-dialog .mp-window input[type="range"]::-webkit-slider-thumb { -webkit-appearance: none; width: 14px;
      height: 14px; border-radius: 50%; background: var(--ok); border: 2px solid var(--raised); cursor: pointer; }
    dialog.mp-dialog .mp-window input[type="range"]:disabled { opacity: .4; }
    dialog.mp-dialog .mp-ticks { display: flex; justify-content: space-between; margin-top: 3px;
      color: var(--faint); font-size: var(--text-xs); }
    dialog.mp-dialog .mp-ticks span.on { color: var(--ink); font-weight: 600; }
    dialog.mp-dialog .mp-error { min-height: 18px; margin: 10px 0 0; color: var(--red); font-size: var(--text-s); }
    dialog.mp-dialog .mp-note { margin: 4px 0 0; color: var(--faint); font-size: var(--text-s); }
    dialog.mp-dialog .mp-foot { display: flex; justify-content: flex-end; gap: 8px; padding: 12px 20px 18px;
      border-top: 1px solid var(--hair); }
  `);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}

/** 模型偏好控制器：管理偏好快照读写与对话框。 */
class ModelPrefsController {
  /** @param {{ stateGet: Function, stateSet: Function, toast?: Function }} host */
  constructor(host) {
    this.host = host;
    this.revision = 0;
  }

  /** 读取偏好快照；不存在时返回空偏好。 */
  async load() {
    const entry = await this.host.stateGet(NAMESPACE);
    this.revision = Number.isInteger(entry?.revision) ? entry.revision : 0;
    return this.normalize(entry?.value);
  }

  /** 规范化外部数据：只保留已知字段与合法取值。 */
  normalize(raw) {
    const prefs = emptyPrefs();
    const connections = raw && typeof raw === "object" ? raw.connections : null;
    if (!connections || typeof connections !== "object") return prefs;
    for (const [connection, models] of Object.entries(connections)) {
      if (!connection || !models || typeof models !== "object") continue;
      const clean = {};
      for (const [model, entry] of Object.entries(models)) {
        if (!model || !entry || typeof entry !== "object") continue;
        const item = {};
        if (entry.hidden === true) item.hidden = true;
        if (typeof entry.effort === "string" && entry.effort) item.effort = entry.effort;
        if (Number.isInteger(entry.window) && entry.window > 0) item.window = entry.window;
        if (Object.keys(item).length) clean[model] = item;
      }
      if (Object.keys(clean).length) prefs.connections[connection] = clean;
    }
    return prefs;
  }

  /** 保存偏好快照（乐观锁 revision）。 */
  async save(prefs) {
    const result = await this.host.stateSet(NAMESPACE, prefs, this.revision);
    if (Number.isInteger(result?.revision)) this.revision = result.revision;
  }

  /** 某模型是否被隐藏。 */
  hidden(prefs, connection, model) {
    return prefs?.connections?.[connection]?.[model]?.hidden === true;
  }

  /** 某模型的偏好（思考强度 / 上下文窗口）；没有记录返回 null。 */
  preference(prefs, connection, model) {
    const entry = prefs?.connections?.[connection]?.[model];
    if (!entry) return null;
    const out = {};
    if (entry.effort) out.effort = entry.effort;
    if (Number.isInteger(entry.window) && entry.window > 0) out.window = entry.window;
    return Object.keys(out).length ? out : null;
  }

  /** 打开偏好对话框；保存返回新的偏好快照，取消返回 null。 */
  manage(context) {
    installStyles();
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "mp-dialog";
      const draft = structuredClone(this.normalize(context.preferences));
      const visible = this.visibleModels(draft, context);
      let settled = false;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (dialog.open) dialog.close();
        dialog.remove();
        resolve(value);
      };

      // ---- 头部 ----
      const head = document.createElement("div");
      head.className = "mp-head";
      const title = document.createElement("h2");
      title.textContent = "模型偏好";
      const sub = document.createElement("span");
      sub.className = "mp-sub";
      sub.textContent = context.connectionName ? `连接：${context.connectionName}` : "";
      head.append(title, sub);

      // ---- 表格 ----
      const body = document.createElement("div");
      body.className = "mp-body";
      const table = document.createElement("div");
      table.className = "mp-table";
      const headRow = document.createElement("div");
      headRow.className = "mp-row mp-head-row";
      for (const label of ["模型名称", "思考", "思考强度", "显示状态", "上下文窗口"]) {
        const cell = document.createElement("span");
        cell.textContent = label;
        headRow.append(cell);
      }
      table.append(headRow);
      const error = document.createElement("p");
      error.className = "mp-error";
      error.setAttribute("role", "alert");
      const rows = [];
      for (const model of context.models) {
        rows.push(this.buildRow(draft, context, model, visible, error));
      }
      table.append(...rows.map((row) => row.element));
      body.append(table, error);

      // ---- 底部说明与按钮 ----
      const note = document.createElement("p");
      note.className = "mp-note";
      note.textContent = "这些偏好对所有对话生效。运行中的回复保持当前设置，下一轮开始使用新设置。";
      body.append(note);
      const foot = document.createElement("div");
      foot.className = "mp-foot";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "btn";
      cancel.textContent = "取消";
      cancel.addEventListener("click", () => finish(null));
      const save = document.createElement("button");
      save.type = "button";
      save.className = "btn ink";
      save.textContent = "保存设置";
      save.addEventListener("click", async () => {
        if (!visible.size) {
          error.textContent = "至少保留一个可见且可用的模型。";
          return;
        }
        const next = structuredClone(draft);
        for (const row of rows) row.commit(next);
        this.prune(next);
        try {
          await this.save(next);
          finish(next);
        } catch (err) {
          error.textContent = err?.message || "偏好保存失败，请重试。";
        }
      });
      foot.append(cancel, save);
      dialog.append(head, body, foot);
      dialog.addEventListener("cancel", (event) => {
        event.preventDefault();
        finish(null);
      });
      dialog.addEventListener("click", (event) => {
        if (event.target === dialog) finish(null);
      });
      document.body.append(dialog);
      dialog.showModal();
      cancel.focus();
    });
  }

  /** 当前可见模型集合：工作草稿中未隐藏的模型名。 */
  visibleModels(draft, context) {
    const names = new Set();
    for (const model of context.models) {
      if (draft.connections?.[context.connection]?.[model]?.hidden !== true) names.add(model);
    }
    if (!names.size && context.current) names.add(context.current);
    return names;
  }

  /** 读取某模型当前生效的思考配置（含思考是否开启与记住的强度）。 */
  thinkingState(entry, offered) {
    const levels = offered.filter((effort) => effort !== "none");
    const supportsOff = offered.includes("none");
    if (!levels.length) return { supported: false, supportsOff: false, levels, on: false, effort: "" };
    const fallback = levels.includes("high") ? "high" : levels[Math.floor((levels.length - 1) / 2)];
    const stored = typeof entry?.effort === "string" && entry.effort ? entry.effort : fallback;
    const effort = stored === "none" && !supportsOff ? fallback : stored;
    const on = effort !== "none";
    const level = on ? (levels.includes(effort) ? effort : fallback) : fallback;
    return { supported: true, supportsOff, levels, on, effort: on ? level : "none", onLevel: level };
  }

  /** 构建一行模型偏好控件，并返回提交函数。 */
  buildRow(draft, context, model, visible, error) {
    const connection = context.connection;
    const entry = draft.connections?.[connection]?.[model] || {};
    const offered = Array.isArray(context.effortFor(model)) ? context.effortFor(model) : [];
    const thinking = this.thinkingState(entry, offered);
    const row = document.createElement("div");
    row.className = "mp-row";

    // 模型名称
    const name = document.createElement("span");
    name.className = "mp-name";
    name.textContent = context.labelFor ? context.labelFor(model) : model;
    name.title = model;
    row.append(name);

    // 思考开关
    let effort = thinking.effort;
    const thinkCell = document.createElement("span");
    if (!thinking.supported) {
      thinkCell.className = "mp-dash";
      thinkCell.textContent = "–";
    } else {
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "mp-switch";
      toggle.setAttribute("role", "switch");
      toggle.setAttribute("aria-label", `${model} 思考`);
      toggle.setAttribute("aria-checked", String(thinking.on));
      toggle.disabled = !thinking.supportsOff;
      toggle.title = thinking.supportsOff ? "" : "该模型的思考不可关闭";
      toggle.addEventListener("click", () => {
        const nextOn = toggle.getAttribute("aria-checked") !== "true";
        toggle.setAttribute("aria-checked", String(nextOn));
        effort = nextOn ? select.value || thinking.onLevel : "none";
        select.disabled = !nextOn;
        select.value = nextOn ? (effort === "none" ? thinking.onLevel : effort) : thinking.onLevel;
      });
      thinkCell.append(toggle);
    }
    row.append(thinkCell);

    // 思考强度
    const effortCell = document.createElement("span");
    let select = document.createElement("select");
    if (!thinking.supported) {
      effortCell.className = "mp-dash";
      effortCell.textContent = "–";
    } else {
      select.className = "mp-effort";
      select.setAttribute("aria-label", `${model} 思考强度`);
      for (const level of thinking.levels) {
        const option = document.createElement("option");
        option.value = level;
        option.textContent = EFFORT_TEXT[level] || level;
        select.append(option);
      }
      select.value = thinking.on ? thinking.onLevel : thinking.onLevel;
      select.disabled = !thinking.on;
      select.addEventListener("change", () => { effort = select.value; });
      effortCell.append(select);
    }
    row.append(effortCell);

    // 显示状态
    let hidden = entry.hidden === true;
    const showCell = document.createElement("span");
    const showToggle = document.createElement("button");
    showToggle.type = "button";
    showToggle.className = "mp-switch";
    showToggle.setAttribute("role", "switch");
    showToggle.setAttribute("aria-label", `${model} 显示状态`);
    showToggle.setAttribute("aria-checked", String(!hidden));
    if (context.current === model) {
      showToggle.disabled = true;
      showToggle.title = "当前使用中的模型不能隐藏";
    }
    showToggle.addEventListener("click", () => {
      const nextShown = showToggle.getAttribute("aria-checked") !== "true";
      if (!nextShown && visible.size <= 1) {
        error.textContent = "至少保留一个可见且可用的模型。";
        return;
      }
      hidden = !nextShown;
      showToggle.setAttribute("aria-checked", String(nextShown));
      if (hidden) visible.delete(model);
      else visible.add(model);
      error.textContent = "";
    });
    showCell.append(showToggle);
    row.append(showCell);

    // 上下文窗口
    const limit = Number(context.windowFor(model)) || 0;
    const ticks = windowTicks(limit);
    const windowCell = document.createElement("div");
    windowCell.className = "mp-window";
    let windowValue = Number.isInteger(entry.window) && entry.window > 0 ? entry.window : limit;
    if (!ticks.length) {
      windowCell.className = "mp-dash";
      windowCell.textContent = "–";
    } else {
      let index = ticks.findIndex((tick) => tick >= windowValue);
      if (index < 0) index = ticks.length - 1;
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "0";
      slider.max = String(ticks.length - 1);
      slider.step = "1";
      slider.value = String(index);
      slider.setAttribute("aria-label", `${model} 上下文窗口`);
      const labels = document.createElement("div");
      labels.className = "mp-ticks";
      const marks = ticks.map((tick) => {
        const mark = document.createElement("span");
        mark.textContent = tick === limit ? windowText(tick) : windowText(tick);
        labels.append(mark);
        return mark;
      });
      const paint = () => {
        const ratio = ticks.length > 1 ? (index / (ticks.length - 1)) * 100 : 100;
        slider.style.setProperty("--mp-fill", `${ratio}%`);
        marks.forEach((mark, i) => mark.classList.toggle("on", i === index));
        windowValue = ticks[index];
      };
      slider.addEventListener("input", () => {
        index = Number(slider.value) || 0;
        paint();
      });
      paint();
      windowCell.append(slider, labels);
    }
    row.append(windowCell);

    // 提交到目标偏好快照：只为偏离默认值的项写记录，避免把每个模型都钉死。
    const commit = (target) => {
      const connections = (target.connections ||= {});
      const models = (connections[connection] ||= {});
      const next = {};
      if (hidden || context.current === model && entry.hidden === true) next.hidden = true;
      if (thinking.supported) {
        const defaultLevel = thinking.levels.includes("high") ? "high" : thinking.levels[Math.floor((thinking.levels.length - 1) / 2)];
        const chosen = effort === "none" ? "none" : (thinking.levels.includes(effort) ? effort : defaultLevel);
        if (chosen !== defaultLevel) next.effort = chosen;
      }
      if (ticks.length && Number.isInteger(windowValue) && windowValue > 0 && windowValue !== limit) {
        next.window = windowValue;
      }
      if (Object.keys(next).length) models[model] = next;
      else delete models[model];
    };
    return { element: row, commit };
  }

  /** 清理空连接与空模型表。 */
  prune(prefs) {
    for (const [connection, models] of Object.entries(prefs.connections || {})) {
      if (!models || !Object.keys(models).length) delete prefs.connections[connection];
    }
  }
}

/** 插件导出：宿主适配层按 ui.model_picker 能力加载并调用。 */
export function modelPicker(host) {
  return new ModelPrefsController(host);
}
