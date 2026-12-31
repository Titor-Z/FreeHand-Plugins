// 性能优化插件（浏览器半）：设置页逐项开关 + 渲染层性能增强的实现。
// 开关保存在共享状态命名空间 performance.settings；运行时宿主适配层读取同一份数据执行
// 启动调优、通知窗口回收与历史分页限制；渲染层 Hook 由宿主按 ui.render_hook 能力加载。

/** 共享状态命名空间：宿主适配层按同一命名空间读取性能开关。 */
const NAMESPACE = "performance.settings";

/** 设置页清单：每项独立开关，restart 表示需要重启 FreeHand 才生效。 */
const ITEMS = [
  { key: "lazyMarkdown", title: "视口外 Markdown 延迟渲染", detail: "长对话首屏只渲染可见内容", restart: false },
  { key: "lazyCodeHighlight", title: "大代码块延迟高亮", detail: "代码块滚动进视口后再高亮", restart: false },
  { key: "idleMemoryRelease", title: "空闲内存释放", detail: "空闲或后台时归还渲染进程内存", restart: false },
  { key: "disposeDom", title: "关闭界面释放 DOM", detail: "设置与抽屉关闭后丢弃节点", restart: false },
  { key: "historyPageLimits", title: "历史分页窗口限制", detail: "每页只渲染最近几轮对话", restart: false },
  { key: "noticeRecycle", title: "通知窗口空闲销毁", detail: "通知隐藏后释放窗口内存", restart: false },
  { key: "startupTuning", title: "启动调优", detail: "精简 Chromium 特性与 V8 参数", restart: true },
  { key: "lowEndMode", title: "低端设备模式", detail: "降低 GPU 占用", restart: true },
];

/** 插件安装后的默认开关：除低端设备模式外全部开启。 */
const DEFAULTS = {
  lazyMarkdown: true, lazyCodeHighlight: true, idleMemoryRelease: true, disposeDom: true,
  historyPageLimits: true, noticeRecycle: true, startupTuning: true, lowEndMode: false,
};

/** 规范化开关快照：只保留已知字段并用默认值补齐。 */
function normalize(raw) {
  const source = raw && typeof raw === "object" && raw.enabled && typeof raw.enabled === "object" ? raw.enabled : {};
  const enabled = {};
  for (const item of ITEMS) enabled[item.key] = typeof source[item.key] === "boolean" ? source[item.key] : DEFAULTS[item.key];
  return { enabled };
}

/** 读写共享状态：兼容设置页宿主（host.state）与渲染 Hook 宿主（host.stateGet/stateSet）。 */
class SettingsStore {
  constructor(host) { this.host = host; this.revision = 0; }

  /** 读取开关快照；不存在时返回默认快照。 */
  async load() {
    const entry = this.host.state?.get ? await this.host.state.get(NAMESPACE) : await this.host.stateGet?.(NAMESPACE);
    this.revision = Number.isInteger(entry?.revision) ? entry.revision : 0;
    return normalize(entry?.value);
  }

  /** 以乐观锁保存开关快照。 */
  async save(settings) {
    const result = this.host.state?.set
      ? await this.host.state.set(NAMESPACE, settings, this.revision)
      : await this.host.stateSet?.(NAMESPACE, settings, this.revision);
    if (Number.isInteger(result?.revision)) this.revision = result.revision;
  }
}

/** 设置页：列表式开关，与设置 → 插件详情保持同一视觉语言。 */
function renderSettings(pane, host) {
  const store = new SettingsStore(host);
  let settings = normalize(null);
  let busy = false;

  /** 创建元素并追加子节点与文本。 */
  const node = (tag, className, text) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  };

  /** 绘制整个设置页；开关切换后按最新快照重绘。 */
  const draw = () => {
    pane.replaceChildren();
    const list = node("div", "perf-list");
    for (const item of ITEMS) {
      const row = node("div", "card perf-row");
      const what = node("div", "what");
      what.append(node("b", "", item.title));
      const detail = node("span", "", item.restart ? `${item.detail} · 重启后生效` : item.detail);
      what.append(detail);
      const control = node("button", "switch");
      control.type = "button";
      control.setAttribute("role", "switch");
      control.setAttribute("aria-checked", String(settings.enabled[item.key]));
      control.setAttribute("aria-label", item.title);
      control.disabled = busy;
      control.addEventListener("click", async () => {
        if (busy) return;
        const next = { enabled: { ...settings.enabled, [item.key]: !settings.enabled[item.key] } };
        busy = true;
        control.disabled = true;
        try {
          await store.save(next);
          settings = next;
          host.toast?.("已保存");
        } catch (error) {
          host.toast?.(error?.message || "保存失败");
        } finally {
          busy = false;
          draw();
        }
      });
      row.append(what, control);
      list.append(row);
    }
    pane.append(list);
  };

  draw();
  void store.load().then((loaded) => { settings = loaded; draw(); }).catch(() => {});
}

/** 视口外 Markdown 延迟渲染器：滚动接近视口时再调用宿主 renderMarkdown。 */
class LazyMarkdown {
  constructor() {
    this.pending = new Map();
    this.observer = null;
    this.installed = false;
  }

  /** 取得共享观察器。 */
  observerFor() {
    if (this.observer || typeof IntersectionObserver === "undefined") return this.observer;
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) if (entry.isIntersecting) this.materialize(entry.target);
      this.prune();
    }, { rootMargin: "800px 0px" });
    return this.observer;
  }

  /** 判断节点是否在视口附近。 */
  nearViewport(node) {
    if (!node.isConnected) return false;
    const rect = node.getBoundingClientRect();
    const margin = 800;
    return rect.bottom >= -margin && rect.top <= (window.innerHeight || 0) + margin;
  }

  /** 满足条件时只显示纯文本预览并稍后渲染，返回 true 表示已接管。 */
  defer(node, text) {
    if (typeof window.renderMarkdown !== "function" || typeof text !== "string") return false;
    if (this.pending.has(node)) return true;
    if (text.length < 240) return false;
    if (node.isConnected && this.nearViewport(node)) return false;
    this.pending.set(node, text);
    node.classList.add("fh-lazy-md");
    node.textContent = text.slice(0, 160).trimEnd() + (text.length > 160 ? " …" : "");
    const observer = this.observerFor();
    if (!observer) { this.materialize(node); return true; }
    observer.observe(node);
    this.ensureCleanup();
    return true;
  }

  /** 立即渲染一个延迟节点。 */
  materialize(node) {
    const text = this.pending.get(node);
    if (text === undefined) return;
    this.pending.delete(node);
    this.observer?.unobserve(node);
    node.classList.remove("fh-lazy-md");
    if (node.isConnected && typeof window.renderMarkdown === "function") window.renderMarkdown(node, text);
  }

  /** 搜索前渲染全部延迟消息。 */
  materializeAll(scope) {
    for (const node of [...this.pending.keys()]) {
      if (scope === "work" && !node.closest(".work")) continue;
      this.materialize(node);
    }
  }

  /** 清理已移除会话的延迟节点。 */
  prune() {
    for (const node of [...this.pending.keys()]) {
      if (!node.isConnected) {
        this.pending.delete(node);
        this.observer?.unobserve(node);
      }
    }
  }

  /** 监听日志容器整体替换，及时清理延迟节点。 */
  ensureCleanup() {
    if (this.installed || typeof MutationObserver === "undefined") return;
    const log = document.getElementById("log");
    if (!log) return;
    this.installed = true;
    this.mutation = new MutationObserver(() => this.prune());
    this.mutation.observe(log, { childList: true });
  }

  /** 释放观察器与残留引用。 */
  dispose() {
    for (const node of [...this.pending.keys()]) {
      this.observer?.unobserve(node);
      node.classList.remove("fh-lazy-md");
    }
    this.pending.clear();
    this.observer?.disconnect();
    this.mutation?.disconnect();
    this.observer = null;
    this.mutation = null;
    this.installed = false;
  }
}

/** 大代码块延迟高亮：先显示纯文本占位，滚动进视口后再调用宿主高亮函数。 */
class LazyCodeHighlighter {
  constructor() {
    this.observer = null;
    this.mutation = null;
  }

  /** 取得共享观察器。 */
  observerFor() {
    if (this.observer || typeof IntersectionObserver === "undefined") return this.observer;
    this.observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        this.observer.unobserve(entry.target);
        this.highlight(entry.target);
      }
    }, { rootMargin: "600px 0px" });
    return this.observer;
  }

  /** 把占位节点替换为真正的高亮 HTML。 */
  highlight(placeholder) {
    const code = placeholder.closest("code");
    if (!code || !placeholder.isConnected) return;
    const source = placeholder.textContent || "";
    const lang = placeholder.dataset.fhLang || "";
    try {
      code.innerHTML = typeof window.highlight === "function" ? window.highlight(source, lang) : "";
    } catch { /* 高亮失败保留纯文本 */ }
  }

  /** 观察一个占位节点。 */
  observe(placeholder) {
    const observer = this.observerFor();
    if (!observer) { this.highlight(placeholder); return; }
    observer.observe(placeholder);
  }

  /** 扫描子树中的占位节点。 */
  scan(root) {
    if (!root || root.nodeType !== 1) return;
    if (root.matches("span.fh-hl")) this.observe(root);
    for (const node of root.querySelectorAll("span.fh-hl")) this.observe(node);
  }

  /** 安装 DOM 变更观察。 */
  install() {
    this.scan(document.body);
    if (typeof MutationObserver === "undefined") return;
    this.mutation = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) if (node.nodeType === 1) this.scan(node);
      }
    });
    this.mutation.observe(document.body, { childList: true, subtree: true });
  }

  /** 释放观察器。 */
  dispose() {
    this.observer?.disconnect();
    this.mutation?.disconnect();
    this.observer = null;
    this.mutation = null;
  }
}

/** 渲染器空闲内存释放：空闲或后台时调用 window.gc() 并清理延迟渲染残留。 */
class MemoryReleaser {
  constructor(lazy) {
    this.lazy = lazy;
    this.lastInput = Date.now();
    this.hiddenSince = document.hidden ? Date.now() : 0;
    this.releasedAt = 0;
    this.timers = [];
    this.listeners = [];
  }

  /** 是否有回合在进行。 */
  busy() {
    return typeof view !== "undefined"
      && Boolean(view.turnStart || view.sending || view.retry || view.streaming);
  }

  /** 判断此刻是否应释放。 */
  due(now) {
    if (this.busy() || now - this.releasedAt < 5 * 60_000) return false;
    if (document.hidden) return now - this.hiddenSince >= 60_000;
    return now - this.lastInput >= 10 * 60_000;
  }

  /** 执行一次释放。 */
  run() {
    const hasGc = typeof window.gc === "function";
    this.lazy?.prune?.();
    if (hasGc) { window.gc(); window.gc(); }
    this.releasedAt = Date.now();
    return hasGc;
  }

  /** 安装监听与定时检查。 */
  start() {
    const touch = () => { this.lastInput = Date.now(); };
    for (const type of ["pointerdown", "keydown", "wheel", "touchstart", "input"]) {
      window.addEventListener(type, touch, { capture: true, passive: true });
      this.listeners.push([type, touch]);
    }
    const onVisibility = () => {
      this.hiddenSince = document.hidden ? Date.now() : 0;
      if (!document.hidden) this.lastInput = Date.now();
    };
    document.addEventListener("visibilitychange", onVisibility);
    this.listeners.push([document, "visibilitychange", onVisibility]);
    const timer = setInterval(() => { if (this.due(Date.now())) this.run(); }, 30_000);
    this.timers.push(timer);
  }

  /** 移除监听与定时器。 */
  dispose() {
    for (const [target, type, fn] of this.listeners) {
      if (target === document) document.removeEventListener(type, fn);
      else window.removeEventListener(type, fn, { capture: true });
    }
    for (const timer of this.timers) clearInterval(timer);
    this.listeners = [];
    this.timers = [];
  }
}

/** 渲染 Hook 控制器：按开关挂载/卸载四项渲染层性能增强。 */
class PerformanceHooks {
  constructor(host) {
    this.host = host;
    this.store = new SettingsStore(host);
    this.settings = normalize(null);
    this.lazy = null;
    this.highlighter = null;
    this.memory = null;
    this.dialogListener = null;
  }

  /** 读取开关并安装启用的增强。 */
  async init() {
    try { this.settings = await this.store.load(); } catch { this.settings = normalize(null); }
    this.apply();
  }

  /** 按当前开关重建全部增强。 */
  apply() {
    this.teardown();
    if (this.settings.enabled.lazyMarkdown) this.lazy = new LazyMarkdown();
    if (this.settings.enabled.lazyCodeHighlight) {
      this.highlighter = new LazyCodeHighlighter();
      this.highlighter.install();
    }
    if (this.settings.enabled.idleMemoryRelease) {
      this.memory = new MemoryReleaser(this.lazy);
      this.memory.start();
    }
    if (this.settings.enabled.disposeDom) this.installDialogListener();
  }

  /** 回收已安装的增强。 */
  teardown() {
    this.lazy?.dispose();
    this.highlighter?.dispose();
    this.memory?.dispose();
    if (this.dialogListener) {
      document.removeEventListener("close", this.dialogListener, true);
      this.dialogListener = null;
    }
    this.lazy = null;
    this.highlighter = null;
    this.memory = null;
  }

  /** 监听对话框关闭并释放其 DOM 子树。 */
  installDialogListener() {
    this.dialogListener = (event) => {
      const dialog = event.target;
      if (!dialog || dialog.open) return;
      setTimeout(() => { if (!dialog.open) dialog.replaceChildren(); }, 0);
    };
    document.addEventListener("close", this.dialogListener, true);
    document.addEventListener("DOMContentLoaded", () => {
      document.querySelectorAll("dialog").forEach((dialog) => {
        if (!dialog.open) setTimeout(() => { if (!dialog.open) dialog.replaceChildren(); }, 0);
      });
    }, { once: true });
  }

  /** 宿主接入点：消息填充时尝试延迟渲染。 */
  message(node, text) {
    return Boolean(this.lazy && this.lazy.defer(node, text));
  }

  /** 宿主接入点：查找前渲染全部延迟消息。 */
  beforeFind(scope) {
    this.lazy?.materializeAll(scope);
  }

  /** 宿主接入点：大代码块返回占位 HTML；返回 undefined 走官方高亮。 */
  code(code, lang) {
    if (!this.highlighter) return undefined;
    if (code.length < 4000 || typeof window.esc !== "function") return undefined;
    return `<span class="fh-hl" data-fh-lang="${window.esc(lang || "")}">${window.esc(code)}</span>`;
  }

  /** 宿主接入点：抽屉关闭时移除工作台面板 DOM。 */
  drawerClosed() {
    if (!this.settings.enabled.disposeDom) return;
    const body = document.getElementById("drawer-body");
    if (!body) return;
    for (const node of body.querySelectorAll(".workbench")) node.remove();
  }

  /** 释放全部资源。 */
  dispose() {
    this.teardown();
  }
}

/** 设置页入口：由宿主按 ui.settings 能力挂载。 */
export function mount(pane, host) {
  renderSettings(pane, host);
}

/** 渲染 Hook 入口：由宿主按 ui.render_hook 能力加载并调用。 */
export function renderHook(host) {
  return new PerformanceHooks(host);
}
