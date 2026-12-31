// 计价器插件界面交互回归：确保新建表单能打开、保存能调用到对应 RPC。
import { describe, expect, test } from "bun:test";
import { pathToFileURL } from "node:url";
import { readFileSync } from "node:fs";

/** 最小 DOM 元素桩：只实现插件界面用到的节点操作与事件派发。 */
class FakeElement {
  constructor(doc, tag) {
    this.ownerDocument = doc;
    this.tagName = tag.toUpperCase();
    this.childNodes = [];
    this.dataset = {};
    this.attrs = {};
    this.listeners = {};
    this.className = "";
    this.isConnected = true;
    this.classList = { toggle: (cls, on) => {
      const set = new Set(this.className.split(/\s+/).filter(Boolean));
      on ? set.add(cls) : set.delete(cls);
      this.className = [...set].join(" ");
    } };
  }
  append(...nodes) {
    for (const node of nodes) {
      if (typeof node === "string") { this.childNodes.push({ text: node }); continue; }
      this.childNodes.push(node);
    }
  }
  replaceChildren(...nodes) { this.childNodes = []; this.append(...nodes); }
  set textContent(value) { this.childNodes = []; if (value !== "" && value != null) this.childNodes.push({ text: String(value) }); }
  get textContent() { return this.childNodes.map((node) => node.text ?? node.textContent).join(""); }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  getAttribute(name) { return this.attrs[name] ?? null; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  dispatch(type) { for (const fn of this.listeners[type] ?? []) fn({ target: this }); }
  click() { if (!this.disabled) this.dispatch("click"); }
  all() { return this.childNodes.flatMap((node) => node.ownerDocument ? [node, ...node.all()] : []); }
  findText(text) { return this.all().find((node) => node.textContent === text); }
}

/** 创建文档与根节点。 */
function makeRoot() {
  const doc = { createElement: (tag) => new FakeElement(doc, tag) };
  return new FakeElement(doc, "div");
}

/** 构造带状态变更的最小宿主，记录全部 RPC 调用。 */
function makeHost(state, calls) {
  return {
    ViewModel: class { subscribe() { return () => {}; } notify() {} },
    state: { async set(namespace, value) { calls.push(["state.set", namespace, value]); return { namespace }; } },
    toast: (message) => calls.push(["toast", message]),
    confirm: async () => true,
    call: async (method, params = {}) => {
      calls.push(["call", method, params]);
      switch (method) {
        case "pricing.state": return structuredClone(state);
        case "pricing.connections": return { connections: [{ id: "conn-1", name: "DeepSeek", model: "deepseek-flash" }] };
        case "pricing.access": return { allowed: true, mode: "allow" };
        case "pricing.resolve": return { entries: state.models.map((model) => ({ id: model._id, model: model.model,
          matched: true, isPeak: true, rateName: "标准价", ruleName: "工作日高峰", inputMiss: 2, output: 8 })) };
        case "pricing.models": return { models: [{ model: "deepseek-flash", displayName: "DeepSeek Flash",
          pricing: { input: 3e-7, output: 1.2e-6 } }] };
        case "pricing.setCurrency":
          if (params.enabled) state.currency = { enabled: true, code: params.code };
          else delete state.currency;
          return structuredClone(state);
        case "pricing.upsertCalendar":
          state.calendars.push({ _id: "c1", name: params.name, region: params.region, dates: params.dates });
          return structuredClone(state);
        case "pricing.upsertRate":
          state.rates.push({ _id: "r1", name: params.name, inputMiss: params.inputMiss, inputHit: params.inputHit,
            output: params.output, cacheWrite: params.cacheWrite ?? null, createdAt: new Date().toISOString() });
          return structuredClone(state);
        case "pricing.upsertRule":
          state.rules.push({ _id: "ru1", name: params.name, rateId: params.rateId, timezone: params.timezone,
            weekdays: params.weekdays ?? [], ranges: params.ranges ?? [], includeCalendars: params.includeCalendars ?? [],
            excludeCalendars: params.excludeCalendars ?? [], includeDates: params.includeDates ?? [],
            excludeDates: params.excludeDates ?? [], validUntil: params.validUntil, createdAt: new Date().toISOString() });
          return structuredClone(state);
        case "pricing.upsertPlan":
          state.plans.push({ _id: "p1", name: params.name, alias: params.alias, ruleIds: params.ruleIds ?? [],
            createdAt: new Date().toISOString() });
          return structuredClone(state);
        case "pricing.upsertModel":
          state.models.push({ _id: "m1", model: params.model, provider: params.provider ?? "", planId: params.planId,
            enabled: params.enabled !== false });
          return structuredClone(state);
        default: return {};
      }
    },
  };
}

/** 在根节点里找当前打开的内联表单，排除顶部货币设置块。 */
const findEditForm = (root) => root.all().filter((node) => node.className.includes("pricer-form")
  && !node.className.includes("pricer-currency")).at(-1);

/** 等待微任务队列排空，让 load/render 完成。 */
const settle = () => new Promise((resolve) => setTimeout(resolve, 10));
// 打开配置子页面并切到指定标签（价格表/日历/规则/方案/模型）；从方案详情先回首页再进。
const openConfigTab = (root, label = "价格表") => {
  if (!root.all().some((node) => node.className.includes("pricer-tabs"))) {
    const back = root.findText("← 计价器");
    if (back) back.click();
    root.findText("＋ 添加新的计费").click();
  }
  const seg = root.all().find((node) => node.className.includes("pricer-tabs"));
  seg.all().find((node) => node.textContent === label).click();
};

describe("计价器插件界面", () => {
  const moduleUrl = pathToFileURL(new URL("../ui/index.js", import.meta.url).pathname).href;

  test("点击各类新建按钮会展开对应表单并保存到 RPC", async () => {
    // 源码中不应再把 this.dom 的方法解构后裸调用，否则严格模式下 this 丢失导致 render 抛错。
    const source = readFileSync(new URL("../ui/index.js", import.meta.url), "utf8");
    expect(source).not.toMatch(/const\s*\{[^}]*\b(row|input|select|el)\b[^}]*\}\s*=\s*this\.dom/);

    const { mount } = await import(moduleUrl);
    const root = makeRoot();
    const state = { version: 5, rates: [], calendars: [], rules: [], plans: [], models: [] };
    const calls = [];
    mount(root, makeHost(state, calls));
    await settle();
    expect(root.textContent).toContain("方案");

    for (const [tab, addLabel] of [["方案", "＋ 新建方案"], ["规则", "＋ 新建规则"],
      ["模型", "＋ 新建模型绑定"], ["价格表", "＋ 新建价格表"]]) {
      openConfigTab(root, tab);
      const add = root.findText(addLabel);
      expect(add).toBeTruthy();
      expect(add.disabled).toBeFalsy();
      add.click();
      const form = findEditForm(root);
      expect(form).toBeTruthy();
      expect(form.findText("保存")).toBeTruthy();
    }

    // 新建价格表并保存
    openConfigTab(root, "价格表");
    root.findText("＋ 新建价格表").click();
    let form = findEditForm(root);
    let inputs = form.all().filter((node) => node.tagName === "INPUT");
    inputs[0].value = "标准价"; inputs[0].dispatch("input");
    inputs[1].value = "2"; inputs[1].dispatch("input");
    inputs[2].value = "0.2"; inputs[2].dispatch("input");
    inputs[4].value = "8"; inputs[4].dispatch("input");
    form.findText("保存").click();
    await settle();
    expect(calls.some(([kind, method, params]) => kind === "call" && method === "pricing.upsertRate"
      && params.name === "标准价" && params.inputMiss === 2 && params.output === 8)).toBe(true);

    // 新建方案并保存
    openConfigTab(root, "方案");
    root.findText("＋ 新建方案").click();
    form = findEditForm(root);
    inputs = form.all().filter((node) => node.tagName === "INPUT");
    inputs[0].value = "默认方案"; inputs[0].dispatch("input");
    inputs[1].value = "默认"; inputs[1].dispatch("input");
    form.findText("保存").click();
    await settle();
    expect(calls.some(([kind, method, params]) => kind === "call" && method === "pricing.upsertPlan"
      && params.name === "默认方案" && params.alias === "默认")).toBe(true);

    // 新建模型绑定并保存
    openConfigTab(root, "模型");
    root.findText("＋ 新建模型绑定").click();
    form = findEditForm(root);
    inputs = form.all().filter((node) => node.tagName === "INPUT");
    inputs[0].value = "deepseek-flash"; inputs[0].dispatch("input");
    form.findText("保存").click();
    await settle();
    expect(calls.some(([kind, method, params]) => kind === "call" && method === "pricing.upsertModel"
      && params.model === "deepseek-flash" && params.planId === "p1")).toBe(true);
  });
});

describe("计价器插件界面：日历、规则条件、模型检索与生效价预览", () => {
  const moduleUrl = pathToFileURL(new URL("../ui/index.js", import.meta.url).pathname).href;

  test("日历 CRUD、规则条件编辑、模型检索与此刻生效价", async () => {
    const { mount } = await import(moduleUrl);
    const root = makeRoot();
    const state = { version: 5, rates: [{ _id: "r1", name: "标准价", inputMiss: 2, inputHit: 0.2, cacheWrite: 2, output: 8 }],
      calendars: [], rules: [], plans: [{ _id: "p1", name: "默认方案", ruleIds: [] }], models: [] };
    const calls = [];
    mount(root, makeHost(state, calls));
    await settle();
    // 首页不渲染胶囊 tab 栏；目录按配置顺序列出方案与其它集合
    expect(root.all().some((node) => node.className.includes("pricer-tabs"))).toBe(false);
    expect(root.findText("＋ 添加新的计费")).toBeTruthy();
    expect(root.textContent).toContain("默认方案");

    // 新建日历：填名称、追加日期、保存
    openConfigTab(root, "日历");
    root.findText("＋ 新建日历").click();
    let form = findEditForm(root);
    let inputs = form.all().filter((node) => node.tagName === "INPUT");
    const nameInput = inputs.find((node) => node.placeholder === "例如：中国法定节假日");
    nameInput.value = "法定节假日"; nameInput.dispatch("input");
    const dateDraft = inputs.find((node) => node.placeholder === "如 2026-10-01 或 10-01");
    // 非补零格式被拒绝并给出格式提示
    dateDraft.value = "2026-1-1"; dateDraft.dispatch("input");
    form.all().find((node) => node.tagName === "BUTTON" && node.textContent === "添加").click();
    form = findEditForm(root);
    expect(form.textContent).not.toContain("2026-1-1（");
    expect(form.all().find((node) => node.className.includes("pricer-error"))?.textContent).toContain("两位补 0");
    const retryDraft = form.all().filter((node) => node.tagName === "INPUT").find((node) => node.placeholder === "如 2026-10-01 或 10-01");
    retryDraft.value = "2026-10-01"; retryDraft.dispatch("input");
    form.all().find((node) => node.tagName === "BUTTON" && node.textContent === "添加").click();
    form = findEditForm(root);
    expect(form.textContent).toContain("2026-10-01");
    form.findText("保存").click();
    await settle();
    expect(calls.some(([kind, method, params]) => kind === "call" && method === "pricing.upsertCalendar"
      && params.name === "法定节假日" && params.dates.includes("2026-10-01"))).toBe(true);

    // 新建规则：星期多选、时段、时区、有效期
    openConfigTab(root, "规则");
    root.findText("＋ 新建规则").click();
    form = findEditForm(root);
    inputs = form.all().filter((node) => node.tagName === "INPUT");
    const ruleName = inputs.find((node) => node.placeholder === "例如：工作日高峰");
    ruleName.value = "工作日高峰"; ruleName.dispatch("input");
    form.findText("一").click();
    form = findEditForm(root);
    form.findText("五").click();
    form = findEditForm(root);
    form.findText("＋ 添加时段").click();
    form = findEditForm(root);
    const timeInputs = form.all().filter((node) => node.tagName === "INPUT" && node.type === "time");
    expect(timeInputs.length).toBe(2);
    form.all().find((node) => node.tagName === "INPUT" && node.type === "date").value = "2026-12-31";
    form.all().find((node) => node.tagName === "INPUT" && node.type === "date").dispatch("input");
    // 包含日历勾选
    const checks = form.all().filter((node) => node.tagName === "INPUT" && node.type === "checkbox");
    expect(checks.length).toBeGreaterThanOrEqual(1);
    checks[0].checked = true; checks[0].dispatch("change");
    form.findText("保存").click();
    await settle();
    const ruleCall = calls.find(([kind, method]) => kind === "call" && method === "pricing.upsertRule");
    expect(ruleCall[2].name).toBe("工作日高峰");
    expect(ruleCall[2].weekdays).toEqual([1, 5]);
    expect(ruleCall[2].ranges).toEqual([["09:00", "12:00"]]);
    expect(ruleCall[2].includeCalendars).toEqual(["c1"]);
    expect(ruleCall[2].validUntil).toBe("2026-12-31");
    expect(typeof ruleCall[2].timezone).toBe("string");
    // 规则卡片显示可读条件摘要
    expect(root.textContent).toContain("周一、周五");
    expect(root.textContent).toContain("09:00-12:00");
    expect(root.textContent).toContain("含 法定节假日");

    // 模型表单：输入触发注册表检索，点击候选回填模型名
    openConfigTab(root, "模型");
    root.findText("＋ 新建模型绑定").click();
    form = findEditForm(root);
    const modelInput = form.all().filter((node) => node.tagName === "INPUT").find((node) => node.placeholder === "例如：deepseek-flash");
    modelInput.value = "deep"; modelInput.dispatch("input");
    await new Promise((resolve) => setTimeout(resolve, 260));
    form = findEditForm(root);
    const suggestion = form.all().find((node) => node.tagName === "BUTTON" && node.className.includes("pricer-suggestion"));
    expect(suggestion).toBeTruthy();
    expect(suggestion.textContent).toContain("deepseek-flash");
    suggestion.click();
    form = findEditForm(root);
    expect(form.all().filter((node) => node.tagName === "INPUT").find((node) => node.placeholder === "例如：deepseek-flash").value).toBe("deepseek-flash");
    form.findText("保存").click();
    await settle();
    expect(calls.some(([kind, method, params]) => kind === "call" && method === "pricing.upsertModel"
      && params.model === "deepseek-flash" && params.planId === "p1")).toBe(true);
  });
});

describe("计价器插件界面：计费货币只读展示", () => {
  const moduleUrl = pathToFileURL(new URL("../ui/index.js", import.meta.url).pathname).href;

  test("货币设置已移入插件详情页：计价器页只跟随货币显示单位与符号", async () => {
    const { mount } = await import(moduleUrl);
    const root = makeRoot();
    const state = { version: 5, currency: { enabled: true, code: "CNY" },
      rates: [{ _id: "r1", name: "标准价", inputMiss: 100, inputHit: 10, cacheWrite: 100, output: 200 }],
      calendars: [], rules: [], plans: [], models: [] };
    mount(root, makeHost(state, []));
    await settle();
    // 页面内不再有货币设置块
    expect(root.all().some((node) => node.className.includes("pricer-currency"))).toBe(false);
    // 已启用人民币：价格表单位与符号跟随
    openConfigTab(root, "价格表");
    expect(root.textContent).toContain("人民币 / 百万 token");
    expect(root.textContent).toContain("¥100");

    // 未启用自定义货币：回退美元
    const root2 = makeRoot();
    const state2 = { version: 5, rates: [{ _id: "r1", name: "标准价", inputMiss: 2, inputHit: 0.2, cacheWrite: 2, output: 8 }],
      calendars: [], rules: [], plans: [], models: [] };
    const { mount: mount2 } = await import(`${moduleUrl}?v=2`);
    mount2(root2, makeHost(state2, []));
    await settle();
    root2.findText("＋ 添加新的计费").click();
    expect(root2.textContent).toContain("美元 / 百万 token");
    expect(root2.textContent).toContain("$2");
  });
});

describe("计价器插件界面：首页方案列表与配置子页面", () => {
  const moduleUrl = pathToFileURL(new URL("../ui/index.js", import.meta.url).pathname).href;

  test("首页是方案列表，添加新的计费进入带标签按钮的配置子页面，方案卡片进详情", async () => {
    const { mount } = await import(moduleUrl);
    const root = makeRoot();
    const state = { version: 1,
      rates: [{ _id: "r1", name: "标准价", inputMiss: 2, inputHit: 0.2, cacheWrite: 0.2, output: 8 }],
      calendars: [],
      rules: [{ _id: "ru1", name: "工作日高峰", rateId: "r1", timezone: "UTC", weekdays: [1], ranges: [],
        includeCalendars: [], excludeCalendars: [], includeDates: [], excludeDates: [], validUntil: "", createdAt: "2026-01-01T00:00:00Z" }],
      plans: [{ _id: "p1", name: "默认方案", alias: "默认", ruleIds: ["ru1"], createdAt: "2026-01-02T00:00:00Z" }],
      models: [{ _id: "m1", model: "deepseek-flash", provider: "", planId: "p1", enabled: true }] };
    mount(root, makeHost(state, []));
    await settle();
    // 首页：方案列表 + 右上角「＋ 添加新的计费」，无标签栏
    expect(root.all().some((node) => node.className.includes("pricer-tabs"))).toBe(false);
    expect(root.findText("＋ 添加新的计费")).toBeTruthy();
    const card = root.all().find((node) => node.className.split(" ").includes("pricer-plan"));
    expect(card).toBeTruthy();
    expect(card.textContent).toContain("工作日高峰");
    expect(card.textContent).toContain("deepseek-flash");
    expect(card.textContent).toContain("此刻生效");
    // 添加新的计费 → 配置子页面：seg 标签按钮切换五个集合，默认停在价格表
    root.findText("＋ 添加新的计费").click();
    expect(root.findText("← 计价器")).toBeTruthy();
    const tabs = root.all().find((node) => node.className.includes("pricer-tabs"));
    const labels = tabs.all().filter((node) => node.className === "" || node.className === "on").map((node) => node.textContent);
    expect(labels).toEqual(["价格表", "日历", "规则", "方案", "模型"]);
    expect(tabs.all().find((node) => node.textContent === "价格表").className).toContain("on");
    expect(root.findText("＋ 新建价格表")).toBeTruthy();
    expect(root.findText("＋ 新建规则")).toBeFalsy();
    // 切到规则标签：只显示规则集合
    root.findText("规则").click();
    expect(root.findText("＋ 新建规则")).toBeTruthy();
    expect(root.findText("＋ 新建价格表")).toBeFalsy();
    // 返回首页
    root.findText("← 计价器").click();
    expect(root.findText("＋ 添加新的计费")).toBeTruthy();
    // 点方案卡片进入详情
    root.all().find((node) => node.className.split(" ").includes("pricer-plan")).click();
    expect(root.textContent).toContain("包含的规则");
    expect(root.textContent).toContain("绑定的模型");
    expect(root.findText("← 计价器")).toBeTruthy();
    // 详情内点规则行跳到配置子页面「规则」标签并展开编辑表单
    root.all().find((node) => node.className.includes("pricer-open") && node.textContent.includes("工作日高峰")).click();
    const seg = root.all().find((node) => node.className.includes("pricer-tabs"));
    expect(seg.all().find((node) => node.textContent === "规则").className).toContain("on");
    const form = findEditForm(root);
    expect(form).toBeTruthy();
    expect(form.all().find((node) => node.placeholder === "例如：工作日高峰")?.value).toBe("工作日高峰");
  });
});
