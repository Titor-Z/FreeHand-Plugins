// 计价器浏览器半：由 FreeHand 设置页作为 ES 模块动态 import，再调用 mount(root, host)。
// 约定：mount 可重复调用；每次调用把当前状态重绘到 root。
export function mount(root, host) {
    /**
     * 插件作用域 RPC 客户端：把宿主窄桥抛出的错误码翻译成中文提示。
     */
    class PricerApi {
      static #ERROR_TEXT = {
        DuplicateName: "名称已存在，请换一个。",
        DuplicateIdentity: "这个厂商下的同名模型已存在。",
        DanglingRef: "仍被其它条目引用，先解除引用再删除。",
        InvalidName: "名称不能为空，也不能带首尾空格。",
        InvalidAmount: "单价必须是非负数字。",
        InvalidRequest: "参数不完整或格式不对。",
        NotFound: "条目不存在，可能已被删除。",
        PermissionDenied: "未获得计费权限（本次已拒绝，或权限处于关闭状态）。",
        ConcurrencyError: "数据已被其它操作修改，请刷新后重试。",
        InvalidModel: "模型名不能为空。",
        InvalidDate: "日期格式不对：请用 YYYY-MM-DD 或 MM-DD，月、日不足两位补 0（如 2026-10-01、10-01）。",
        InvalidTime: "时段需为 HH:MM，且开始时间早于结束时间。",
        InvalidTimezone: "时区名无效，例如 Asia/Shanghai。",
        InvalidWeekday: "星期只能是 1（周一）到 7（周日）。",
        UnsupportedVersion: "计价数据版本不受支持。",
      };

      /** @param {{ call: (method: string, params?: object) => Promise<any> }} host */
      constructor(host) {
        this.host = host;
      }

      /** 错误码转中文提示。 */
      static describe(error) {
        const code = error?.message ?? error;
        return PricerApi.#ERROR_TEXT[code] ?? (typeof code === "string" && code ? code : "计价器没有响应。");
      }

      /** 调用宿主 RPC，失败统一抛出中文 Error。 */
      async call(method, params = {}) {
        try {
          return await this.host.call(method, params);
        } catch (error) {
          throw new Error(PricerApi.describe(error));
        }
      }
    }

    /**
     * DOM 构造工具：集中创建元素、表单行、胶囊与卡片，避免各页重复样板。
     */
    class DomFactory {
      /** @param {Document} doc */
      constructor(doc) {
        this.doc = doc;
      }

      /** 创建带类名与文本的元素。 */
      el(tag, cls = "", text = "") {
        const node = this.doc.createElement(tag);
        if (cls) node.className = cls;
        if (text) node.textContent = text;
        return node;
      }

      /** 创建文本或数字输入框，输入时回调当前值。 */
      input(type, value, onInput, placeholder = "") {
        const node = this.el("input");
        node.type = type;
        node.value = value ?? "";
        node.placeholder = placeholder;
        node.spellcheck = false;
        if (type === "number") {
          node.step = "any";
          node.min = "0";
          node.inputMode = "decimal";
        }
        node.addEventListener("input", () => onInput(node.value));
        return node;
      }

      /** 创建带标题、说明和右侧控件的设置行。 */
      row(label, detail, control) {
        const wrap = this.el("label", "wb-field pricer-field");
        const what = this.el("span", "", label);
        if (detail) what.append(this.el("small", "", detail));
        wrap.append(what, control);
        return wrap;
      }

      /** 创建下拉选择框。 */
      select(options, value, onChange) {
        const node = this.el("select", "pricer-select");
        for (const [optionValue, label] of options) {
          const option = this.el("option", "", label);
          option.value = optionValue;
          option.selected = optionValue === value;
          node.append(option);
        }
        node.value = value ?? "";
        node.addEventListener("change", () => onChange(node.value));
        return node;
      }

      /** 创建胶囊开关；disabled 为真时不可切换。 */
      switchButton(on, change, label, disabled = false) {
        const button = this.el("button", "switch");
        button.type = "button";
        button.disabled = Boolean(disabled);
        button.setAttribute("role", "switch");
        button.setAttribute("aria-checked", String(Boolean(on)));
        if (label) button.setAttribute("aria-label", label);
        button.addEventListener("click", () => change(button.getAttribute("aria-checked") !== "true"));
        return button;
      }

      /** 创建通用行卡片。 */
      card(title, detail, ...controls) {
        const node = this.el("div", "card");
        const what = this.el("div", "what");
        what.append(this.el("b", "", title));
        if (detail) what.append(this.el("span", "", detail));
        node.append(what, ...controls);
        return node;
      }

      /** 创建按钮，自动处理禁用态与点击回调。 */
      button(text, cls, onClick, disabled = false) {
        const node = this.el("button", cls, text);
        node.type = "button";
        node.disabled = disabled;
        node.addEventListener("click", onClick);
        return node;
      }
    }

    /**
     * 计价器视图模型：保存当前页签、内联表单、忙状态与服务端返回的五集合数据。
     */
    class PricerStore {
      constructor() {
        /** 页面阶段：idle / loading / ready / error。 */
        this.phase = "idle";
        /** 五集合数据（rates / calendars / rules / plans / models）。 */
        this.data = null;
        /** FreeHand 已配置连接，用于厂商下拉。 */
        this.connections = [];
        /** 加载失败提示。 */
        this.error = "";
        /** 正在执行的写操作名，空串表示空闲。 */
        this.busy = "";
        /** 计费权限当前模式：allow（总是允许）/ ask（使用时提示）/ deny（关闭）。 */
        this.mode = "deny";
        /** 权限为关闭时只读：仍展示入口与说明，但不能修改价格数据。 */
        this.readOnly = true;
        /** 当前页面：home（方案列表）/ config（配置子页面：价格表、日历、规则、方案、模型）；默认落在方案列表。 */
        this.section = "home";
        /** 配置子页内当前选中的标签：rates / calendars / rules / plans / models。 */
        this.configTab = "rates";
        /** 当前内联编辑表单，null 表示未打开。 */
        this.form = null;
        /** 当前打开的方案详情 ID；null 表示方案列表视图。 */
        this.planDetail = null;
        /** 当前时刻的解析结果（pricing.resolve），用于在模型卡片上显示此刻生效价。 */
        this.resolutions = [];
      }

      /** 支持的计费货币：[代码, 下拉框显示名]（只切换显示单位，不做汇率换算）。 */
      static CURRENCIES = [["CNY", "¥ 人民币（CNY）"], ["USD", "$ 美元（USD）"], ["EUR", "€ 欧元（EUR）"],
        ["GBP", "£ 英镑（GBP）"], ["JPY", "¥ 日元（JPY）"], ["HKD", "HK$ 港币（HKD）"]];

      /** 当前货币设置；未启用自定义时返回 enabled=false 与默认备选 CNY。 */
      currencySettings() {
        return { enabled: Boolean(this.data?.currency?.enabled), code: this.data?.currency?.code || "CNY" };
      }

      /** 当前用于显示的单货币符号：未启用自定义时是 FreeHand 默认的 $。 */
      currencySymbol() {
        const current = this.currencySettings();
        if (!current.enabled) return "$";
        return { CNY: "¥", USD: "$", EUR: "€", GBP: "£", JPY: "¥", HKD: "HK$" }[current.code] ?? "$";
      }

      /** 当前用于文案的货币名称：未启用自定义时是美元。 */
      currencyName() {
        const current = this.currencySettings();
        if (!current.enabled) return "美元";
        return { CNY: "人民币", USD: "美元", EUR: "欧元", GBP: "英镑", JPY: "日元", HKD: "港币" }[current.code] ?? "美元";
      }

      /** 取某个模型绑定的当前解析结果。 */
      resolutionFor(id) {
        return this.resolutions.find((item) => item.id === id) ?? null;
      }

      /** 按 ID 取日历名。 */
      calendarName(id) {
        return (this.data?.calendars ?? []).find((item) => item._id === id)?.name ?? "日历缺失";
      }

      /** 把规则条件拼成一句可读摘要，例如「周一至周五 · 09:00-12:00 · 排除 调休日」。 */
      ruleSummary(rule) {
        const weekdays = rule.weekdays ?? [];
        const ranges = rule.ranges ?? [];
        const parts = [];
        if (weekdays.length || ranges.length) {
          const names = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
          if (weekdays.length === 7) parts.push("每天");
          else if (weekdays.length === 5 && [1, 2, 3, 4, 5].every((d) => weekdays.includes(d))) parts.push("周一至周五");
          else if (weekdays.length) parts.push([...weekdays].sort((a, b) => a - b).map((d) => names[d - 1] ?? d).join("、"));
          if (ranges.length) parts.push(ranges.map(([start, end]) => `${start}-${end}`).join("、"));
          if (rule.timezone) parts.push(rule.timezone);
        } else {
          parts.push("始终生效");
        }
        if ((rule.includeCalendars ?? []).length) parts.push(`含 ${rule.includeCalendars.map((id) => this.calendarName(id)).join("、")}`);
        if ((rule.excludeCalendars ?? []).length) parts.push(`排除 ${rule.excludeCalendars.map((id) => this.calendarName(id)).join("、")}`);
        if ((rule.includeDates ?? []).length) parts.push(`指定日期 ${rule.includeDates.join("、")}`);
        if ((rule.excludeDates ?? []).length) parts.push(`排除日期 ${rule.excludeDates.join("、")}`);
        if (rule.validUntil) parts.push(`有效期至 ${rule.validUntil}`);
        return parts.join(" · ");
      }

      /** 按 ID 取连接显示名。 */
      vendorName(id) {
        if (!id) return "未关联厂商";
        return this.connections.find((item) => item.id === id)?.name ?? id;
      }

      /** 按 ID 取方案展示名。 */
      planName(id) {
        const plan = (this.data?.plans ?? []).find((item) => item._id === id);
        return plan ? (plan.alias ? `${plan.name}（${plan.alias}）` : plan.name) : "方案缺失";
      }

      /** 按 ID 取价格表名。 */
      rateName(id) {
        return (this.data?.rates ?? []).find((item) => item._id === id)?.name ?? "价格表缺失";
      }

      /** 按 ID 取规则名。 */
      ruleName(id) {
        return (this.data?.rules ?? []).find((item) => item._id === id)?.name ?? "规则缺失";
      }
    }

    /**
     * 表单渲染器：按表单 kind 生成对应字段与保存/删除动作。
     */
    class PricerFormView {
      /** @param {PricerView} view */
      constructor(view) {
        this.view = view;
        this.dom = view.dom;
        this.store = view.store;
      }

      /** 渲染当前表单。 */
      render(form) {
        const box = this.dom.el("div", "pricer-form");
        const builders = { rate: () => this.#rate(box, form), rule: () => this.#rule(box, form),
          plan: () => this.#plan(box, form), model: () => this.#model(box, form),
          calendar: () => this.#calendar(box, form) };
        builders[form.kind]?.(box);
        return box;
      }

      /** 生成底部保存/取消/删除按钮；只读或忙时禁用。 */
      #actions(form, save) {
        const store = this.store;
        const locked = Boolean(store.busy || store.readOnly);
        const bar = this.dom.el("div", "row settings-actions");
        bar.append(
          this.dom.button(store.busy ? "保存中…" : "保存", "btn", save, locked),
          this.dom.button("取消", "btn", () => { store.form = null; this.view.render(); }, Boolean(store.busy)),
        );
        if (form.id) {
          const methods = { rate: "pricing.deleteRate", rule: "pricing.deleteRule", plan: "pricing.deletePlan",
            model: "pricing.deleteModel", calendar: "pricing.deleteCalendar" };
          bar.append(this.dom.button("删除", "btn danger", () => {
            void this.view.remove(methods[form.kind], form.id, form.name || form.model || "");
          }, locked));
        }
        return bar;
      }

      /** 价格表表单：名称与四项单价（缓存写可空）。 */
      #rate(box, form) {
        const dom = this.dom;
        const unit = `${this.store.currencyName()} / 百万 token`;
        box.append(
          dom.row("名称", "价格表名称不可重复", dom.input("text", form.name, (v) => { form.name = v; }, "例如：标准价")),
          dom.row("输入未命中", unit, dom.input("number", form.inputMiss, (v) => { form.inputMiss = v; }, "2")),
          dom.row("输入命中（缓存读）", unit, dom.input("number", form.inputHit, (v) => { form.inputHit = v; }, "0.2")),
          dom.row("缓存写", "可空；留空按输入未命中价", dom.input("number", form.cacheWrite, (v) => { form.cacheWrite = v; }, "2")),
          dom.row("输出", unit, dom.input("number", form.output, (v) => { form.output = v; }, "8")),
        );
        box.append(this.#actions(form, () => {
          const params = { name: form.name, inputMiss: Number(form.inputMiss), inputHit: Number(form.inputHit), output: Number(form.output) };
          if (form.cacheWrite !== "" && form.cacheWrite !== null) params.cacheWrite = Number(form.cacheWrite);
          if (form.id) params.id = form.id;
          void this.view.run("pricing.upsertRate", params, "价格表已保存");
        }));
      }

      /** 常用 IANA 时区候选，供规则时区输入框联想。 */
      static #TIMEZONES = ["Asia/Shanghai", "Asia/Tokyo", "Asia/Singapore", "UTC", "Europe/London",
        "Europe/Berlin", "America/New_York", "America/Los_Angeles"];

      /** 日期格式：YYYY-MM-DD 或 MM-DD，月与日必须两位数字（不足补 0）。 */
      static #DATE_PATTERN = /^(?:\d{4}-)?(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

      /** 生成日期列表编辑器：已选日期显示为可移除标签，下方输入框按严格格式校验后追加。 */
      #dateEditor(box, form, key, label, detail, placeholder) {
        const dom = this.dom;
        const wrap = dom.el("div", "pricer-field pricer-stack");
        const head = dom.el("span", "", label);
        head.append(dom.el("small", "", detail ? `${detail}；格式必须为 YYYY-MM-DD 或 MM-DD，月、日两位补 0（如 2026-10-01、10-01）` : "格式必须为 YYYY-MM-DD 或 MM-DD，月、日两位补 0"));
        wrap.append(head);
        const chips = dom.el("div", "pricer-chips");
        for (const date of form[key] ?? []) {
          const chip = dom.el("span", "chip pricer-chip", date);
          chip.append(dom.button("×", "pricer-chip-x", () => {
            form[key] = form[key].filter((item) => item !== date);
            this.view.render();
          }, Boolean(this.store.readOnly || this.store.busy)));
          chips.append(chip);
        }
        if (!(form[key] ?? []).length) chips.append(dom.el("span", "hand", "（空）"));
        wrap.append(chips);
        const adder = dom.el("div", "pricer-adder");
        const draftKey = `${key}Draft`;
        const errorKey = `${key}Error`;
        adder.append(
          dom.input("text", form[draftKey] ?? "", (v) => {
            form[draftKey] = v;
            if (form[errorKey]) form[errorKey] = "";
          }, placeholder),
          dom.button("添加", "btn", () => {
            const value = (form[draftKey] ?? "").trim();
            if (!value) return;
            if (!PricerFormView.#DATE_PATTERN.test(value)) {
              form[errorKey] = "格式不对：必须写成 2026-10-01 或 10-01（月、日两位补 0）";
              this.view.render();
              return;
            }
            if (!(form[key] ?? []).includes(value)) form[key] = [...(form[key] ?? []), value];
            form[draftKey] = "";
            form[errorKey] = "";
            this.view.render();
          }, Boolean(this.store.readOnly || this.store.busy)),
        );
        wrap.append(adder);
        if (form[errorKey]) wrap.append(dom.el("p", "pricer-error", form[errorKey]));
        box.append(wrap);
      }

      /** 生成日历多选列表：任一包含日历命中即算包含，任一排除日历命中即不匹配。 */
      #calendarPicker(box, form, key, label, detail) {
        const dom = this.dom;
        const calendars = this.store.data.calendars ?? [];
        if (!calendars.length) {
          box.append(dom.row(label, detail, dom.el("span", "hand", "先去「日历」页新建日历")));
          return;
        }
        const wrap = dom.el("div", "pricer-field pricer-stack");
        const head = dom.el("span", "", label);
        if (detail) head.append(dom.el("small", "", detail));
        wrap.append(head);
        for (const calendar of calendars) {
          const check = dom.el("input");
          check.type = "checkbox";
          check.checked = (form[key] ?? []).includes(calendar._id);
          check.disabled = Boolean(this.store.readOnly || this.store.busy);
          check.addEventListener("change", () => {
            const list = form[key] ?? [];
            form[key] = check.checked ? [...list, calendar._id] : list.filter((id) => id !== calendar._id);
          });
          wrap.append(dom.row(calendar.name, `${calendar.dates?.length ?? 0} 个日期`, check));
        }
        box.append(wrap);
      }

      /** 规则表单：名称、价格表与全部时间条件（星期/时段/日历/日期/有效期/时区）。 */
      #rule(box, form) {
        const dom = this.dom;
        const rates = this.store.data.rates ?? [];
        if (!form.rateId && rates.length) form.rateId = rates[0]._id;
        form.timezone ||= Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
        form.weekdays ||= [];
        form.ranges ||= [];
        const zoneList = dom.el("datalist");
        zoneList.id = "pricer-timezones";
        for (const zone of [...new Set([form.timezone, ...PricerFormView.#TIMEZONES])]) {
          const option = dom.el("option");
          option.value = zone;
          zoneList.append(option);
        }
        box.append(
          dom.row("名称", "规则名称不可重复", dom.input("text", form.name, (v) => { form.name = v; }, "例如：工作日高峰")),
          dom.row("价格表", "条件命中时使用哪张价格表", dom.select(
            [["", rates.length ? "请选择价格表" : "先新建价格表"], ...rates.map((r) => [r._id, r.name])],
            form.rateId || "", (v) => { form.rateId = v; })),
        );

        // 星期多选：不选表示任意星期。
        const weekdayBox = dom.el("div", "seg pricer-weekdays");
        const weekdayLabels = ["一", "二", "三", "四", "五", "六", "日"];
        for (let day = 1; day <= 7; day += 1) {
          const button = dom.button(weekdayLabels[day - 1], form.weekdays.includes(day) ? "on" : "", () => {
            form.weekdays = form.weekdays.includes(day) ? form.weekdays.filter((d) => d !== day) : [...form.weekdays, day];
            this.view.render();
          }, Boolean(this.store.readOnly || this.store.busy));
          button.title = `周${weekdayLabels[day - 1]}`;
          weekdayBox.append(button);
        }
        box.append(dom.row("星期", "不选表示任意星期", weekdayBox));

        // 时段列表：每个时段为 [开始, 结束) 半开区间。
        const rangeWrap = dom.el("div", "pricer-field pricer-stack");
        const rangeHead = dom.el("span", "", "时段");
        rangeHead.append(dom.el("small", "", "不添加表示全天；时段为半开区间 [开始, 结束)"));
        rangeWrap.append(rangeHead);
        for (const [index, range] of form.ranges.entries()) {
          const line = dom.el("div", "pricer-adder");
          const start = dom.input("time", range[0], (v) => { range[0] = v; });
          const end = dom.input("time", range[1], (v) => { range[1] = v; });
          start.disabled = end.disabled = Boolean(this.store.readOnly || this.store.busy);
          line.append(start, dom.el("span", "hand", "至"), end,
            dom.button("×", "btn", () => { form.ranges.splice(index, 1); this.view.render(); }, Boolean(this.store.readOnly || this.store.busy)));
          rangeWrap.append(line);
        }
        rangeWrap.append(dom.button("＋ 添加时段", "btn", () => { form.ranges.push(["09:00", "12:00"]); this.view.render(); },
          Boolean(this.store.readOnly || this.store.busy)));
        box.append(rangeWrap);

        box.append(dom.row("时区", "星期与时段按该时区的本地时间判断", (() => {
          const input = dom.input("text", form.timezone, (v) => { form.timezone = v; }, "Asia/Shanghai");
          input.setAttribute("list", "pricer-timezones");
          return input;
        })()));
        box.append(zoneList);
        this.#calendarPicker(box, form, "includeCalendars", "包含日历", "任一命中即算包含；不选表示不启用");
        this.#calendarPicker(box, form, "excludeCalendars", "排除日历", "任一命中即不匹配");
        this.#dateEditor(box, form, "includeDates", "指定日期", "非空时当天必须在列表内；支持 YYYY-MM-DD 或 MM-DD", "如 2026-12-31 或 12-31");
        this.#dateEditor(box, form, "excludeDates", "排除日期", "当天命中即不匹配", "如 2026-10-01 或 10-01");
        box.append(dom.row("有效期至", "可空；过期后规则不再参与匹配", dom.input("date", form.validUntil ?? "", (v) => { form.validUntil = v; })));
        box.append(this.#actions(form, () => {
          if (!form.rateId) { this.view.toast("请先选择价格表"); return; }
          const params = { name: form.name, rateId: form.rateId, timezone: form.timezone || "UTC", weekdays: form.weekdays,
            ranges: form.ranges.filter(([start, end]) => start && end && start < end), includeCalendars: form.includeCalendars ?? [],
            excludeCalendars: form.excludeCalendars ?? [], includeDates: form.includeDates ?? [], excludeDates: form.excludeDates ?? [] };
          if (form.validUntil) params.validUntil = form.validUntil;
          if (form.id) params.id = form.id;
          void this.view.run("pricing.upsertRule", params, "规则已保存");
        }));
      }

      /** 日历表单：名称、地区说明与日期列表。 */
      #calendar(box, form) {
        const dom = this.dom;
        box.append(
          dom.row("名称", "日历名称不可重复", dom.input("text", form.name, (v) => { form.name = v; }, "例如：中国法定节假日")),
          dom.row("地区", "可空，仅作说明", dom.input("text", form.region ?? "", (v) => { form.region = v; }, "例如：CN")),
        );
        this.#dateEditor(box, form, "dates", "日期", "YYYY-MM-DD 为单日，MM-DD 为每年循环", "如 2026-10-01 或 10-01");
        box.append(this.#actions(form, () => {
          const params = { name: form.name, region: form.region || "", dates: form.dates ?? [] };
          if (form.id) params.id = form.id;
          void this.view.run("pricing.upsertCalendar", params, "日历已保存");
        }));
      }

      /** 方案表单：名称、别名与规则多选。 */
      #plan(box, form) {
        const dom = this.dom;
        const rules = this.store.data.rules ?? [];
        box.append(
          dom.row("名称", "方案名称不可重复", dom.input("text", form.name, (v) => { form.name = v; }, "例如：DeepSeek 方案")),
          dom.row("别名", "可空，显示在模型列表里", dom.input("text", form.alias, (v) => { form.alias = v; }, "例如：默认")),
        );
        if (!rules.length) box.append(dom.row("规则", "方案可以暂时为空；没有规则时模型不产生生效价", dom.el("span", "hand", "暂无规则")));
        for (const rule of rules) {
          const check = dom.el("input");
          check.type = "checkbox";
          check.checked = form.ruleIds.includes(rule._id);
          check.addEventListener("change", () => {
            form.ruleIds = check.checked ? [...form.ruleIds, rule._id] : form.ruleIds.filter((id) => id !== rule._id);
          });
          box.append(dom.row(rule.name, `价格表：${this.store.rateName(rule.rateId)}`, check));
        }
        box.append(this.#actions(form, () => {
          const params = { name: form.name, alias: form.alias || "", ruleIds: form.ruleIds };
          if (form.id) params.id = form.id;
          void this.view.run("pricing.upsertPlan", params, "方案已保存");
        }));
      }

      /** 模型绑定表单：模型名（支持从 FreeHand 模型注册表检索）、厂商连接、方案与启用开关。 */
      #model(box, form) {
        const dom = this.dom;
        const { data, connections } = this.store;
        const plans = data.plans ?? [];
        if (!form.planId && plans.length) form.planId = plans[0]._id;
        const vendorOptions = [["", "不关联厂商（此模型不启用）"],
          ...connections.map((c) => [c.id, `${c.name}${c.apiBase ? ` · ${c.apiBase}` : ""}`])];
        if (form.provider && !connections.some((c) => c.id === form.provider)) {
          vendorOptions.push([form.provider, `${form.provider}（连接已不存在）`]);
        }
        box.append(
          dom.row("模型名", "与 FreeHand 连接里的模型名一致；输入两个字后显示注册表候选", dom.input("text", form.model, (v) => {
            form.model = v;
            this.view.scheduleModelSearch(form);
          }, "例如：deepseek-flash")),
        );
        const suggestions = form.suggestions ?? [];
        if (suggestions.length) {
          const list = dom.el("div", "pricer-suggestions");
          for (const item of suggestions) {
            const builtin = item.pricing ? ` · 内置 $${(item.pricing.input * 1e6).toFixed(2)} / $${(item.pricing.output * 1e6).toFixed(2)}` : "";
            list.append(dom.button(item.displayName ? `${item.model}（${item.displayName}）${builtin}` : `${item.model}${builtin}`, "btn pricer-suggestion", () => {
              form.model = item.model;
              form.suggestions = [];
              this.view.render();
            }, Boolean(this.store.readOnly || this.store.busy)));
          }
          box.append(list);
        }
        box.append(
          dom.row("厂商", "选择 FreeHand 已配置的连接；不关联厂商表示这条模型关闭", dom.select(vendorOptions, form.provider || "", (v) => {
            form.provider = v;
            if (v && !form.model) form.model = connections.find((c) => c.id === v)?.model ?? "";
            this.view.render();
          })),
          dom.row("方案", "这条模型按哪个方案计价", dom.select(
            [["", plans.length ? "请选择方案" : "先新建方案"], ...plans.map((p) => [p._id, p.alias ? `${p.name}（${p.alias}）` : p.name])],
            form.planId || "", (v) => { form.planId = v; })),
          dom.row("启用", "只影响这一条模型绑定", dom.switchButton(form.enabled !== false, (next) => { form.enabled = next; }, "启用该模型")),
        );
        box.append(this.#actions(form, () => {
          if (!form.planId) { this.view.toast("请先选择方案"); return; }
          const params = { model: form.model, provider: form.provider || "", planId: form.planId, enabled: form.enabled !== false };
          if (form.id) params.id = form.id;
          void this.view.run("pricing.upsertModel", params, "模型绑定已保存");
        }));
      }
    }

    /**
     * 计价器页面视图与控制器：负责按分栏渲染列表、处理加载、保存、删除与重绘。
     */
    class PricerView extends host.ViewModel {
      /** @param {Element} root @param {{ call: Function, toast: Function, confirm: Function, state: object, ViewModel: Function }} host */
      constructor(root, host) {
        super();
        this.root = root;
        this.host = host;
        this.dom = new DomFactory(root.ownerDocument);
        this.store = new PricerStore();
        this.api = new PricerApi(host);
        this.forms = new PricerFormView(this);
      }

      /** 宿主提示条。 */
      toast(message) {
        this.host.toast(message);
      }

      /** 首次挂载时加载数据；再次进入该页时重绘并重新查询权限模式，避免权限变化后状态过期。 */
      mount() {
        if (this.store.phase === "idle") { void this.load(); return; }
        this.render();
        void this.refreshAccess();
      }

      /** 重新查询计费权限模式；从关闭变为允许或提示时同步刷新五集合数据并重绘。 */
      async refreshAccess() {
        const store = this.store;
        try {
          const access = await this.api.call("pricing.access");
          const mode = access?.mode ?? "deny";
          if (mode === store.mode) return;
          store.mode = mode;
          store.readOnly = mode === "deny";
          if (mode !== "deny") {
            const data = await this.api.call("pricing.state");
            if (data?.version) store.data = data;
            const resolve = await this.api.call("pricing.resolve").catch(() => null);
            if (Array.isArray(resolve)) store.resolutions = resolve;
          }
          this.render();
        } catch { /* 插件被停用或宿主不可用时保持上次状态，由宿主入口负责移除页面 */ }
      }

      /** 读取五集合数据与 FreeHand 连接列表。 */
      async load() {
        const store = this.store;
        store.phase = "loading";
        this.render();
        try {
          const [data, connections, access, resolve] = await Promise.all([
            this.api.call("pricing.state"), this.api.call("pricing.connections"), this.api.call("pricing.access"),
            this.api.call("pricing.resolve").catch(() => null),
          ]);
          store.data = data;
          store.resolutions = Array.isArray(resolve) ? resolve : [];
          store.connections = Array.isArray(connections?.connections) ? connections.connections : [];
          store.mode = access?.mode ?? "deny";
          store.readOnly = store.mode === "deny";
          store.phase = "ready";
          store.error = "";
          void this.publishEffective();
        } catch (error) {
          store.error = error.message || String(error);
          store.phase = "error";
        }
        this.render();
      }

      /** 计算当前生效价格表并发布到共享命名空间 pricing.effective，供其它插件读取。 */
      async publishEffective() {
        const data = this.store.data;
        if (!data) return;
        const rules = data.rules ?? [];
        const rates = data.rates ?? [];
        const entries = [];
        for (const model of data.models ?? []) {
          if (!model.enabled || !model.provider) continue;
          const plan = (data.plans ?? []).find((item) => item._id === model.planId);
          const rule = (plan?.ruleIds ?? []).map((id) => rules.find((item) => item._id === id)).filter(Boolean)
            .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))).at(-1);
          const rate = rates.find((item) => item._id === rule?.rateId);
          if (!rate) continue;
          entries.push({ id: model._id, provider: model.provider, model: model.model,
            pricing: { input: rate.inputMiss / 1e6, cached_input: rate.inputHit / 1e6,
              cache_write: (rate.cacheWrite ?? rate.inputMiss) / 1e6, output: rate.output / 1e6 } });
        }
        await this.host.state.set("pricing.effective", { entries }).catch(() => null);
      }

      /** 执行一次写操作并刷新状态；失败用 toast 提示。 */
      async run(method, params, success) {
        const store = this.store;
        store.busy = method;
        this.render();
        try {
          const data = await this.api.call(method, params);
          if (data?.version) store.data = data;
          store.form = null;
          if (success) this.toast(success);
          const connections = await this.api.call("pricing.connections").catch(() => null);
          if (connections?.connections) store.connections = connections.connections;
          const access = await this.api.call("pricing.access").catch(() => null);
          if (access?.mode) {
            store.mode = access.mode;
            store.readOnly = access.mode === "deny";
          }
          const resolve = await this.api.call("pricing.resolve").catch(() => null);
          if (Array.isArray(resolve)) store.resolutions = resolve;
          void this.publishEffective();
          this.notify({ type: "saved", method });
        } catch (error) {
          this.toast(error.message || String(error));
        }
        store.busy = "";
        this.render();
      }

      /** 确认后删除条目。 */
      async remove(method, id, title) {
        const confirmed = await this.host.confirm(`删除「${title}」？`, "删除后无法恢复；被其它条目引用的会被拒绝删除。", "删除");
        if (confirmed) void this.run(method, { id }, "已删除");
      }

      /** 切换分栏，可选地同时打开一个内联表单；总是离开方案详情视图。 */
      #goto(section, form = null) {
        const store = this.store;
        store.section = section;
        store.planDetail = null;
        store.form = form;
        const tabs = { rate: "rates", calendar: "calendars", rule: "rules", plan: "plans", model: "models" };
        if (section === "config" && form?.kind && tabs[form.kind]) store.configTab = tabs[form.kind];
        this.render();
      }

      /** 子页面页头：返回「计价器」父页面、页面级标题与右侧动作（与宿主设置页标题同级）。 */
      #pageHead(container, title, actions = []) {
        const { dom } = this;
        container.append(dom.button("← 计价器", "btn pricer-back", () => this.#goto("home")));
        const row = dom.el("div", "pricer-page-head");
        row.append(dom.el("h2", "pricer-page-title", title));
        if (actions.length) {
          const box = dom.el("div", "pricer-page-actions");
          box.append(...actions);
          row.append(box);
        }
        container.append(row);
      }

      /** 标签页内的说明行：左侧集合说明，右侧弱化的新建按钮（宿主「你的连接」样式）。 */
      #tabIntro(container, text, addLabel, kind, initial) {
        const { dom } = this;
        const row = dom.el("div", "pricer-tab-intro");
        row.append(dom.el("p", "lede", text));
        row.append(this.#addButton(addLabel, kind, initial));
        container.append(row);
      }

      /** 父页面（计价器首页）：当前方案列表，右上角「＋ 添加新的计费」进入配置子页面。 */
      #home(container) {
        const { store, dom } = this;
        const plans = store.data.plans ?? [];
        if (store.planDetail && !plans.some((plan) => plan._id === store.planDetail)) store.planDetail = null;
        if (store.planDetail) return this.#planDetail(container, plans.find((plan) => plan._id === store.planDetail));
        const row = dom.el("div", "pricer-section-head pricer-home-head");
        row.append(dom.el("span", "pricer-section-title", "方案"));
        row.append(dom.button("＋ 添加新的计费", "btn pricer-head-action", () => this.#goto("config")));
        container.append(row);
        if (!plans.length) {
          container.append(dom.el("div", "card empty pricer-empty",
            "还没有计费方案。点右上角「＋ 添加新的计费」，按 价格表 → 日历 → 规则 → 方案 → 模型 的顺序配置；把模型指向方案后才会开始计价。"));
          return;
        }
        const list = dom.el("div", "pricer-plans");
        for (const plan of plans) list.append(this.#planSlot(plan));
        container.append(list);
      }

      /** 配置子页面：宿主风格 seg 标签按钮切换 价格表 → 日历 → 规则 → 方案 → 模型 五个集合。 */
      #config(container) {
        const { store, dom } = this;
        this.#pageHead(container, "添加新的计费");
        container.append(dom.el("p", "lede", "按 价格表 → 日历 → 规则 → 方案 → 模型 的顺序配置；把模型指向方案后才会开始计价。"));
        const tabs = dom.el("div", "seg pricer-tabs");
        const items = [["rates", "价格表"], ["calendars", "日历"], ["rules", "规则"], ["plans", "方案"], ["models", "模型"]];
        for (const [key, label] of items) {
          const button = dom.el("button", store.configTab === key ? "on" : "", label);
          button.type = "button";
          button.setAttribute("aria-label", label);
          button.addEventListener("click", () => { store.configTab = key; store.form = null; this.render(); });
          tabs.append(button);
        }
        container.append(tabs);
        const panes = { rates: () => this.#rates(container), calendars: () => this.#calendars(container), rules: () => this.#rules(container),
          plans: () => this.#plans(container), models: () => this.#models(container) };
        panes[store.configTab]?.();
      }

      /** 方案卡片（含外层 slot，使每张方案卡片独立成圆角卡片而非合并行）。 */
      #planSlot(plan) {
        const { store, dom } = this;
        const models = store.data.models ?? [];
        const rules = plan.ruleIds.map((id) => (store.data.rules ?? []).find((rule) => rule._id === id)).filter(Boolean);
        const bound = models.filter((m) => m.planId === plan._id);
        const boundEnabled = bound.some((m) => m.enabled && m.provider);
        const node = dom.el("div", "card pricer-plan");
        const head = dom.el("div", "pricer-plan-head");
        head.append(dom.el("b", "pricer-plan-name", plan.name));
        if (plan.alias) head.append(dom.el("span", "pricer-plan-alias", plan.alias));
        head.append(dom.el("span", "pricer-chevron pricer-plan-go", "›"));
        const meta = dom.el("div", "pricer-plan-meta");
        meta.append(this.#planRow("规则", rules.length ? `${rules.length} 条 · ${rules.map((rule) => rule.name).join("、")}` : "未引用规则"));
        meta.append(this.#planRow("模型", bound.length ? `${bound.length} 条 · ${bound.map((m) => m.model).join("、")}` : "未绑定模型"));
        const effective = this.#planEffective(plan);
        const now = dom.el("span", "pricer-plan-val");
        if (effective) now.append(dom.el("span", "pricer-now-price", effective.price), dom.el("span", "pricer-now-detail", effective.detail));
        else now.append(dom.el("span", "pricer-now-none", boundEnabled ? "无生效规则，走 FreeHand 内置价" : "绑定已启用且关联厂商的模型后显示"));
        meta.append(this.#planRow("此刻生效", now));
        node.append(head, meta);
        node.classList.toggle("pricer-open", true);
        node.addEventListener("click", () => { store.section = "home"; store.planDetail = plan._id; store.form = null; this.render(); });
        const slot = dom.el("div", "pricer-slot");
        slot.append(node);
        return slot;
      }
      /** 首页目录的一行：名称、说明与进入箭头；点击整行或标题都进入对应分栏。 */
      #dirRow(key, title, desc) {
        const { dom } = this;
        const row = dom.el("div", "card pricer-open");
        const what = dom.el("div", "what");
        const name = dom.el("b", "", title);
        name.addEventListener("click", (event) => { event?.stopPropagation?.(); this.#goto(key); });
        what.append(name, dom.el("span", "", desc));
        row.append(what, dom.el("span", "pricer-chevron", "›"));
        row.addEventListener("click", () => this.#goto(key));
        return row;
      }

      /** 方案卡片的一行「键：值」摘要。 */
      #planRow(key, value) {
        const row = this.dom.el("div", "pricer-plan-row");
        row.append(this.dom.el("span", "pricer-plan-key", key));
        row.append(typeof value === "string" ? this.dom.el("span", "pricer-plan-val", value) : value);
        return row;
      }

      /** 方案此刻生效价：取该方案下第一个启用且已关联厂商的模型命中结果；没有则返回 null。 */
      #planEffective(plan) {
        for (const model of this.store.data.models ?? []) {
          if (model.planId !== plan._id || !model.enabled || !model.provider) continue;
          const resolution = this.store.resolutionFor(model._id);
          if (!resolution?.matched) continue;
          const symbol = this.store.currencySymbol();
          return { price: `${symbol}${resolution.inputMiss} 入 · ${symbol}${resolution.output} 出`,
            detail: `${resolution.ruleName}${resolution.isPeak ? "（峰时规则）" : ""} · ${resolution.rateName}` };
        }
        return null;
      }

      /** 生成编辑按钮；stopPropagation 避免嵌在可点击卡片里时同时触发卡片跳转。 */
      #editButton(form) {
        return this.dom.button("编辑", "btn", (event) => { event?.stopPropagation?.(); this.store.form = form; this.render(); }, Boolean(this.store.busy || this.store.readOnly));
      }

      /** 生成分栏顶部的新建按钮。 */
      #addButton(label, kind, initial) {
        return this.dom.button(label, "btn pricer-head-action", () => { this.store.form = { kind, ...initial }; this.render(); }, Boolean(this.store.busy || this.store.readOnly));
      }

      /** 延迟触发模型注册表检索，避免每次按键都请求 sidecar。 */
      scheduleModelSearch(form) {
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => void this.searchModels(form), 200);
      }

      /** 按当前输入检索 FreeHand 模型注册表，结果写入表单的 suggestions 供点击选择。 */
      async searchModels(form) {
        const query = (form.model || "").trim();
        if (query.length < 2) {
          form.suggestions = [];
          if (this.store.form === form) this.render();
          return;
        }
        try {
          const result = await this.api.call("pricing.models", { query });
          if (this.store.form !== form) return;
          form.suggestions = Array.isArray(result?.models) ? result.models.slice(0, 8) : [];
          this.render();
        } catch { /* 注册表不可用时忽略检索，仍可手工输入模型名 */ }
      }

      /** 渲染模型分栏：显示绑定、方案与此刻生效价。 */
      #models(container) {
        const { store, dom } = this;
        const models = store.data.models ?? [];
        this.#tabIntro(container, "模型条目关联到 FreeHand 的连接与模型名；不关联厂商或停用时不参与计价，走 FreeHand 内置价格。", "＋ 新建模型绑定", "model", { id: "", model: "", provider: "", planId: "", enabled: true });
        if (store.form?.kind === "model") container.append(this.forms.render(store.form));
        if (!models.length && store.form?.kind !== "model") container.append(dom.el("div", "card empty", "还没有模型绑定。先建价格表、规则和方案，再到这里关联模型。"));
        for (const model of models) {
          const bound = Boolean(model.provider);
          const stateText = !bound ? "未关联厂商 · 关闭" : (model.enabled ? "生效中" : "已停用");
          const vendor = store.vendorName(model.provider);
          const resolution = store.resolutionFor(model._id);
          let effective = "";
          if (bound && model.enabled) {
            effective = resolution?.matched
              ? ` · 此刻 ${store.currencySymbol()}${resolution.inputMiss} 入 / ${store.currencySymbol()}${resolution.output} 出（${resolution.rateName}${resolution.isPeak ? "，峰时规则" : ""} · ${resolution.ruleName}）`
              : " · 此刻无生效规则，走 FreeHand 内置价";
          }
          const detail = `${store.planName(model.planId)} · ${vendor}${model.provider ? ` (${model.provider})` : ""} · ${stateText}${effective}`;
          const line = dom.card(`${model.model} @ ${vendor}`, detail, this.#editButton({ kind: "model", id: model._id, model: model.model,
            provider: model.provider || "", planId: model.planId, enabled: model.enabled, suggestions: [] }));
          line.classList.toggle("off", !bound || !model.enabled);
          container.append(line);
        }
      }

      /** 渲染日历分栏。 */
      #calendars(container) {
        const { store, dom } = this;
        const calendars = store.data.calendars ?? [];
        this.#tabIntro(container, "日历是命名日期集合：YYYY-MM-DD 为单日，MM-DD 为每年循环；规则通过包含/排除日历命中节假日或促销日。", "＋ 新建日历", "calendar", { id: "", name: "", region: "", dates: [] });
        if (store.form?.kind === "calendar") container.append(this.forms.render(store.form));
        if (!calendars.length && store.form?.kind !== "calendar") container.append(dom.el("div", "card empty", "还没有日历。"));
        for (const calendar of calendars) {
          const usedBy = (store.data.rules ?? []).filter((rule) => (rule.includeCalendars ?? []).includes(calendar._id)
            || (rule.excludeCalendars ?? []).includes(calendar._id)).length;
          const preview = (calendar.dates ?? []).slice(0, 4).join("、") + ((calendar.dates ?? []).length > 4 ? "…" : "");
          const detail = `${calendar.region ? `地区：${calendar.region} · ` : ""}${calendar.dates?.length ?? 0} 个日期${preview ? `：${preview}` : ""} · 被 ${usedBy} 条规则引用`;
          container.append(dom.card(calendar.name, detail, this.#editButton({ kind: "calendar", id: calendar._id, name: calendar.name,
            region: calendar.region || "", dates: [...(calendar.dates ?? [])] })));
        }
      }

      /** 方案分区（配置子页面内）：方案卡片列表，点开卡片进入方案详情子页面。 */
      #plans(container) {
        const { store, dom } = this;
        const plans = store.data.plans ?? [];
        this.#tabIntro(container, "方案组合若干规则并绑定模型，是模型计价的入口；点开方案卡片查看规则与绑定情况。", "＋ 新建方案", "plan", { id: "", name: "", alias: "", ruleIds: [] });
        if (store.form?.kind === "plan") container.append(this.forms.render(store.form));
        if (!plans.length && store.form?.kind !== "plan") {
          container.append(dom.el("div", "card empty pricer-empty", "还没有方案。配置好价格表与规则后，在这里组合成方案。"));
          return;
        }
        const list = dom.el("div", "pricer-plans");
        for (const plan of plans) list.append(this.#planSlot(plan));
        container.append(list);
      }

      /** 方案详情二级视图：返回入口 + 方案头 + 规则清单 + 绑定模型；点规则或模型行直接跳到对应分栏编辑。 */
      #planDetail(container, plan) {
        const { store, dom } = this;
        const models = (store.data.models ?? []).filter((m) => m.planId === plan._id);
        this.#pageHead(container, plan.name, [
          dom.button("编辑", "btn pricer-head-action", (event) => { event?.stopPropagation?.();
            store.form = { kind: "plan", id: plan._id, name: plan.name, alias: plan.alias || "", ruleIds: [...plan.ruleIds] }; this.render(); },
            Boolean(store.busy || store.readOnly)),
          dom.button("删除", "btn pricer-head-action danger", () => void this.remove("pricing.deletePlan", plan._id, plan.name),
            Boolean(store.busy || store.readOnly))]);
        container.append(dom.el("p", "lede", `${plan.alias ? `别名 ${plan.alias} · ` : ""}规则 ${plan.ruleIds.length} 条 · 模型 ${models.length} 条`));
        if (store.form?.kind === "plan") container.append(this.forms.render(store.form));
        container.append(dom.el("div", "pricer-subhead", "包含的规则"));
        if (!plan.ruleIds.length) {
          container.append(dom.el("div", "card empty pricer-empty", "方案还没有规则，模型不会产生生效价；先去「规则」页新建，再回到这里用「编辑方案」勾选加入。"));
        } else {
          const rules = plan.ruleIds.map((id) => (store.data.rules ?? []).find((rule) => rule._id === id)).filter(Boolean);
          const newest = rules.map((rule) => String(rule.createdAt)).sort().at(-1);
          for (const rule of rules) {
            const summary = `价格表：${store.rateName(rule.rateId)} · ${store.ruleSummary(rule)}${rules.length > 1 && String(rule.createdAt) === newest ? " · 最后创建，覆盖其余" : ""}`;
            const line = dom.card(rule.name, summary);
            line.classList.toggle("pricer-open", true);
            line.addEventListener("click", (event) => { event?.stopPropagation?.(); this.#goto("config", { kind: "rule", id: rule._id, name: rule.name,
              rateId: rule.rateId, timezone: rule.timezone || "UTC", weekdays: [...(rule.weekdays ?? [])],
              ranges: (rule.ranges ?? []).map(([start, end]) => [start, end]), includeCalendars: [...(rule.includeCalendars ?? [])],
              excludeCalendars: [...(rule.excludeCalendars ?? [])], includeDates: [...(rule.includeDates ?? [])],
              excludeDates: [...(rule.excludeDates ?? [])], validUntil: rule.validUntil || "" }); });
            container.append(line);
          }
        }
        container.append(dom.el("div", "pricer-subhead", "绑定的模型"));
        if (!models.length) {
          container.append(dom.el("div", "card empty pricer-empty", "还没有模型绑定这个方案；去「模型绑定」页把模型指向它，计价才会生效。"));
        } else {
          for (const model of models) {
            const bound = Boolean(model.provider);
            const stateText = !bound ? "未关联厂商 · 关闭" : (model.enabled ? "生效中" : "已停用");
            const vendor = store.vendorName(model.provider);
            const resolution = store.resolutionFor(model._id);
            let effective = "";
            if (bound && model.enabled) {
              effective = resolution?.matched
                ? ` · 此刻 ${store.currencySymbol()}${resolution.inputMiss} 入 / ${store.currencySymbol()}${resolution.output} 出（${resolution.rateName}${resolution.isPeak ? "，峰时规则" : ""} · ${resolution.ruleName}）`
                : " · 此刻无生效规则，走 FreeHand 内置价";
            }
            const line = dom.card(model.model, `${vendor}${model.provider ? ` (${model.provider})` : ""} · ${stateText}${effective}`);
            line.classList.toggle("pricer-open", true);
            line.classList.toggle("off", !bound || !model.enabled);
            line.addEventListener("click", (event) => { event?.stopPropagation?.(); this.#goto("config",
              { kind: "model", id: model._id, model: model.model, provider: model.provider || "", planId: model.planId, enabled: model.enabled, suggestions: [] }); });
            container.append(line);
          }
        }
      }

      /** 渲染规则分栏。 */
      #rules(container) {
        const { store, dom } = this;
        const rules = store.data.rules ?? [];
        this.#tabIntro(container, "规则引用一张价格表并可带时间条件；条件取交集，同一方案内后创建的规则覆盖先创建的。", "＋ 新建规则", "rule", { id: "", name: "", rateId: "", timezone: "", weekdays: [],
          ranges: [], includeCalendars: [], excludeCalendars: [], includeDates: [], excludeDates: [], validUntil: "" });
        if (store.form?.kind === "rule") container.append(this.forms.render(store.form));
        if (!rules.length && store.form?.kind !== "rule") container.append(dom.el("div", "card empty", "还没有规则。"));
        for (const rule of rules) {
          const usedBy = (store.data.plans ?? []).filter((p) => p.ruleIds.includes(rule._id)).length;
          const summary = store.ruleSummary(rule);
          container.append(dom.card(rule.name, `价格表：${store.rateName(rule.rateId)} · ${summary} · 被 ${usedBy} 个方案引用`,
            this.#editButton({ kind: "rule", id: rule._id, name: rule.name, rateId: rule.rateId, timezone: rule.timezone || "UTC",
              weekdays: [...(rule.weekdays ?? [])], ranges: (rule.ranges ?? []).map(([start, end]) => [start, end]),
              includeCalendars: [...(rule.includeCalendars ?? [])], excludeCalendars: [...(rule.excludeCalendars ?? [])],
              includeDates: [...(rule.includeDates ?? [])], excludeDates: [...(rule.excludeDates ?? [])], validUntil: rule.validUntil || "" })));
        }
      }

      /** 渲染价格表分栏。 */
      #rates(container) {
        const { store, dom } = this;
        const rates = store.data.rates ?? [];
        this.#tabIntro(container, `单价按${store.currencyName()} / 百万 token 填写，发布时换算为每 token；缓存写留空时按输入未命中价。`, "＋ 新建价格表", "rate", { id: "", name: "", inputMiss: "", inputHit: "", cacheWrite: "", output: "" });
        if (store.form?.kind === "rate") container.append(this.forms.render(store.form));
        if (!rates.length && store.form?.kind !== "rate") container.append(dom.el("div", "card empty", "还没有价格表。"));
        for (const rate of rates) {
          const usedBy = (store.data.rules ?? []).filter((r) => r.rateId === rate._id).length;
          const symbol = store.currencySymbol();
          const detail = `输入未命中 ${symbol}${rate.inputMiss} · 缓存读 ${symbol}${rate.inputHit} · 缓存写 ${symbol}${rate.cacheWrite ?? rate.inputMiss} · 输出 ${symbol}${rate.output}（每百万 token）· 被 ${usedBy} 条规则引用`;
          container.append(dom.card(rate.name, detail, this.#editButton({ kind: "rate", id: rate._id, name: rate.name, inputMiss: String(rate.inputMiss),
            inputHit: String(rate.inputHit), cacheWrite: rate.cacheWrite == null ? "" : String(rate.cacheWrite), output: String(rate.output) })));
        }
      }

      /** 按当前状态完整重绘本页；根元素已脱离文档时放弃绘制。 */
      render() {
        const { root, store, dom } = this;
        if (!root || !root.isConnected) return;
        root.replaceChildren();
        root.dataset.plugin = "price-manager";
        if (store.phase === "idle") { void this.load(); return; }
        if (store.phase === "loading") { root.append(dom.el("p", "lede", "加载计价数据…")); return; }
        if (store.phase === "error") {
          root.append(dom.el("p", "lede warn", store.error));
          root.append(dom.button("重试", "btn", () => void this.load()));
          return;
        }
        if (store.mode === "deny") {
          root.append(dom.el("div", "card empty", "计费权限已关闭：当前只能查看计价规则。请到「设置 → Permissions」或插件详情，把「修改对话计费费率」改为「使用时提示」或「总是允许」。"));
        } else if (store.mode === "ask") {
          root.append(dom.el("div", "card empty", "计费权限为「使用时提示」：保存或删除时会弹框询问，可选择「仅此一次」「总是允许」或「拒绝」。"));
        }
        const sections = { home: () => this.#home(root), config: () => this.#config(root) };
        sections[store.section]?.();
      }
    }

    // 同一个对话框生命周期内复用同一视图实例，重绘不丢表单与加载状态。
    if (!root.__fhPricerView) root.__fhPricerView = new PricerView(root, host);
    root.__fhPricerView.mount();
}
