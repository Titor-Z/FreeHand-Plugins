// 模型偏好插件（浏览器半）回归：偏好规范化、保存乐观锁、偏好对话框的显示/隐藏与思考/窗口读写。
import { describe, expect, test } from "bun:test";
import { pathToFileURL } from "node:url";

/** 最小 DOM 元素桩：覆盖插件控制器用到的节点与事件操作。 */
class FakeElement {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.childNodes = [];
    this.attrs = {};
    this.listeners = {};
    this.className = "";
    this.style = { props: {}, setProperty: (k, v) => { this.style.props[k] = v; } };
    this.disabled = false;
    this.hidden = false;
    this.title = "";
    this.value = "";
    this.open = false;
    this.classList = { toggle: (cls, on) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      on ? set.add(cls) : set.delete(cls);
      this.className = [...set].join(" ");
    } };
  }
  append(...nodes) {
    for (const node of nodes) this.childNodes.push(typeof node === "string" ? { text: node } : node);
  }
  remove() { this.removed = true; }
  set textContent(value) { this.childNodes = value ? [{ text: String(value) }] : []; }
  get textContent() { return this.childNodes.map((n) => n.text ?? n.textContent).join(""); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type, event = {}) { for (const fn of this.listeners[type] ?? []) fn({ target: this, preventDefault() {}, ...event }); }
  click() { if (!this.disabled) this.dispatch("click"); }
  showModal() { this.open = true; }
  close() { this.open = false; }
  focus() {}
  all() { return this.childNodes.flatMap((n) => n.ownerDocument ? [n, ...n.all()] : []); }
  find(predicate) { return this.all().find(predicate); }
}

/** 创建文档桩并注入全局（插件控制器直接使用 document / CSSStyleSheet）。 */
function makeDocument() {
  const doc = {
    adoptedStyleSheets: [],
    createElement: (tag) => new FakeElement(doc, tag),
    body: null,
  };
  doc.body = new FakeElement(doc, "body");
  globalThis.document = doc;
  globalThis.CSSStyleSheet = class { constructor() { this.css = ""; } replaceSync(css) { this.css = css; } };
  return doc;
}

/** 加载插件模块（缓存只在首次导入，重复测试复用模块级样式）。 */
const moduleUrl = pathToFileURL(new URL("../ui/index.js", import.meta.url).pathname).href;
const { modelPicker } = await import(moduleUrl);

/** 构造内存版共享状态宿主。 */
function makeHost(initial = null) {
  const store = { value: initial, revision: initial ? 1 : 0 };
  return {
    store,
    host: {
      stateGet: async () => (store.value ? { value: store.value, revision: store.revision } : null),
      stateSet: async (_namespace, value, expected) => {
        if ((expected ?? 0) !== store.revision) throw new Error("RevisionConflict");
        store.value = value;
        store.revision += 1;
        return { revision: store.revision };
      },
      toast: () => {},
    },
  };
}

describe("模型偏好插件：偏好存储与查询", () => {
  test("规范化只保留已知字段，隐藏与偏好读取正确", async () => {
    const { host } = makeHost({ connections: { current: {
      "gpt-5": { hidden: true, effort: "low", window: 400000, bogus: 1 },
      "gpt-4o": { hidden: false },
    } } });
    const ctl = modelPicker(host);
    const prefs = await ctl.load();
    expect(prefs.connections.current["gpt-5"]).toEqual({ hidden: true, effort: "low", window: 400000 });
    expect(prefs.connections.current["gpt-4o"]).toBeUndefined();
    expect(ctl.hidden(prefs, "current", "gpt-5")).toBe(true);
    expect(ctl.hidden(prefs, "current", "gpt-4o")).toBe(false);
    expect(ctl.preference(prefs, "current", "gpt-5")).toEqual({ effort: "low", window: 400000 });
    expect(ctl.preference(prefs, "current", "gpt-4o")).toBeNull();
  });

  test("保存携带 revision，冲突时报错", async () => {
    const { host, store } = makeHost();
    const ctl = modelPicker(host);
    await ctl.load();
    await ctl.save({ connections: { current: { "gpt-5": { effort: "high" } } } });
    expect(store.revision).toBe(1);
    store.revision = 9;
    await expect(ctl.save({ connections: {} })).rejects.toThrow("RevisionConflict");
  });
});

describe("模型偏好插件：偏好对话框", () => {
  test("关闭显示、切换思考与调整上下文窗口后保存", async () => {
    const doc = makeDocument();
    const { host, store } = makeHost();
    const ctl = modelPicker(host);
    await ctl.load();
    const context = {
      connection: "current",
      connectionName: "OpenAI",
      models: ["gpt-5", "gpt-4o"],
      current: "gpt-5",
      effortFor: (model) => (model === "gpt-5" ? ["none", "low", "medium", "high"] : ["none", "low", "high"]),
      windowFor: (model) => (model === "gpt-5" ? 1000000 : 200000),
      labelFor: (model) => model,
      preferences: { connections: {} },
    };
    const pending = ctl.manage(context);
    const dialog = doc.body.childNodes.find((n) => n.tagName === "DIALOG");
    expect(dialog.open).toBe(true);
    const rows = dialog.all().filter((n) => n.className === "mp-row");
    // 第一行表头，后面两行模型
    const row = (name) => rows.find((r) => r.childNodes[0]?.title === name);
    const gpt5 = row("gpt-5");
    const gpt4o = row("gpt-4o");
    // 关闭 gpt-4o 的显示状态
    const show4o = gpt4o.childNodes[3].childNodes[0];
    expect(show4o.getAttribute("aria-checked")).toBe("true");
    show4o.click();
    expect(show4o.getAttribute("aria-checked")).toBe("false");
    // gpt-5 关闭思考（支持 none）
    const think5 = gpt5.childNodes[1].childNodes[0];
    think5.click();
    expect(think5.getAttribute("aria-checked")).toBe("false");
    expect(gpt5.childNodes[2].childNodes[0].disabled).toBe(true);
    // gpt-5 上下文窗口调到 400000（刻度 [200000,400000,512000,1000000] → 索引 1）
    const slider = gpt5.childNodes[4].childNodes[0];
    slider.value = "1";
    slider.dispatch("input");
    // 保存
    const save = dialog.find((n) => n.tagName === "BUTTON" && n.textContent === "保存设置");
    save.click();
    const saved = await pending;
    expect(saved.connections.current["gpt-4o"]).toEqual({ hidden: true });
    expect(saved.connections.current["gpt-5"]).toEqual({ effort: "none", window: 400000 });
    expect(store.value).toEqual(saved);
  });

  test("至少保留一个可见且可用的模型", async () => {
    const doc = makeDocument();
    const { host } = makeHost();
    const ctl = modelPicker(host);
    await ctl.load();
    const pending = ctl.manage({
      connection: "current", connectionName: "", models: ["solo"], current: null,
      effortFor: () => [], windowFor: () => null, labelFor: (m) => m, preferences: { connections: {} },
    });
    const dialog = doc.body.childNodes.find((n) => n.tagName === "DIALOG");
    const rows = dialog.all().filter((n) => n.className === "mp-row");
    const solo = rows.find((r) => r.childNodes[0]?.title === "solo");
    const show = solo.childNodes[3].childNodes[0];
    show.click();
    expect(show.getAttribute("aria-checked")).toBe("true");
    expect(dialog.find((n) => n.className === "mp-error").textContent).toContain("至少保留一个可见且可用的模型");
    // 取消关闭
    dialog.find((n) => n.tagName === "BUTTON" && n.textContent === "取消").click();
    expect(await pending).toBeNull();
    expect(dialog.removed).toBe(true);
  });
});
