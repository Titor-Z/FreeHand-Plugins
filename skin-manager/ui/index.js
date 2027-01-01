// 皮肤管理器浏览器半：由 FreeHand 设置页作为 ES 模块动态 import，再调用 mount(root, host)。
// 皮肤包是纯数据（~/.freehand/themes/<id>/theme.json），这里只负责展示、编辑与启停，文件读写经 host.call → theme.* 由 sidecar 承担。

/** 错误码的中文提示表。 */
const ERROR_TEXT = {
  InvalidTheme: "皮肤文件格式不对：需要包含 id、name 与 tokens。",
  InvalidThemeId: "皮肤 id 只能用小写字母、数字、连字符与下划线，且以字母或数字开头。",
  InvalidThemeName: "皮肤名称不能为空，最长 80 字。",
  InvalidAppearance: "外观模式只能是 auto、light 或 dark。",
  InvalidToken: "皮肤里出现了未知变量：只能覆盖皮肤规格中列出的变量。",
  InvalidTokens: "tokens 必须是以变量名为键的对象。",
  InvalidValue: "变量值不合法：不能包含花括号、分号或远程地址。",
  TooManyTokens: "覆盖的变量太多，超过上限。",
  InvalidAssets: "品牌资产声明不合法：只能填写皮肤目录内的相对路径，模式为 vector 或 raster。",
  UnsupportedSchema: "皮肤协议版本不受支持（需要 freehand-theme/1）。",
  ThemeNotFound: "皮肤不存在，可能已被删除。",
  ThemeExists: "已存在同 id 的皮肤，先删除或换一个 id。",
  ThemeTooLarge: "皮肤包太大：资产总量超过上限。",
  PermissionDenied: "未获得自定义外观权限（本次已拒绝，或权限处于关闭状态）。",
  PluginDisabled: "皮肤插件未启用。",
  InvalidRequest: "参数不完整或格式不对。",
  UnknownMethod: "宿主没有这个操作。",
};

/** 把错误码翻译成中文提示。 */
export function describeError(error) {
  const code = typeof error === "string" ? error : error?.message || "";
  return ERROR_TEXT[code] || code || "皮肤管理器没有响应。";
}

/** 资产中文名（用于详情页资产列表）。 */
export function assetLabel(key) {
  const base = key.endsWith("Dark") ? `${key.slice(0, -4)}（暗）` : key;
  const table = {
    logo: "侧栏 Logo", logoDark: "侧栏 Logo（暗）", favicon: "窗口图标",
    welcomeBrand: "欢迎徽标", welcomeBrandDark: "欢迎徽标", welcomeTagline: "欢迎标语", welcomeTaglineDark: "欢迎标语（暗）",
    splash: "启动图", splashDark: "启动图（暗）", splashMotion: "启动动画档位", splashDuration: "启动停留（毫秒）",
    welcome: "欢迎语", wallpaper: "主壁纸", wallpaperDark: "主壁纸（暗）",
    welcomeBackground: "欢迎页背景", welcomeBackgroundDark: "欢迎页背景（暗）", sidebarBackground: "侧栏背景",
    composerLeft: "输入框左挂件", composerLeftDark: "输入框左挂件（暗）", composerRight: "输入框右挂件", composerRightDark: "输入框右挂件（暗）",
    composerTop: "输入框上装饰带", composerTopDark: "输入框上装饰带（暗）",
  };
  return table[key] || table[base] || key;
}

/** 外观模式的中文标签：auto 跟随系统明暗，light 仅亮色，dark 仅暗色。 */
export function appearanceLabel(appearance) {
  return ({ auto: "亮 / 暗适配", light: "仅亮色", dark: "仅暗色" })[appearance] || "亮 / 暗适配";
}

/** 判断变量值是否像颜色（用于在编辑表单中显示色块）。 */
export function isColorValue(value) {
  return typeof value === "string" && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(value.trim());
}

/** 按分组整理变量：返回 [{ group, items: [{ key, title, description, value, fallback, color }] }]，未覆盖的变量取默认值。 */
export function groupTokens(spec, tokens = {}) {
  const groups = new Map();
  for (const item of spec?.tokens || []) {
    if (!groups.has(item.group)) groups.set(item.group, { group: item.group, items: [] });
    const value = Object.prototype.hasOwnProperty.call(tokens, item.key) ? tokens[item.key] : "";
    groups.get(item.group).items.push({
      key: item.key, var: item.var, title: item.title, description: item.description,
      value, fallback: item.default, color: isColorValue(value || item.default),
    });
  }
  return [...groups.values()];
}

/** 皮肤作用域 RPC 客户端：把错误码翻译成中文 Error。 */
class SkinApi {
  /** @param {{ call: (method: string, params?: object) => Promise<any> }} host */
  constructor(host) {
    this.host = host;
  }

  /** 调用宿主 RPC，失败统一抛出中文 Error。 */
  async call(method, params = {}) {
    try {
      return await this.host.call(method, params);
    } catch (error) {
      throw new Error(describeError(error));
    }
  }

  /** 变量规格（含中文含义与默认值）。 */
  spec() { return this.call("theme.spec"); }

  /** 已安装皮肤列表与当前激活 id。 */
  list() { return this.call("theme.list"); }

  /** 读取单个皮肤完整定义。 */
  get(id) { return this.call("theme.get", { id }); }

  /** 保存（新建或覆盖）一份皮肤。 */
  save(theme) { return this.call("theme.save", { theme }); }

  /** 删除皮肤；删除当前皮肤时自动回到官方默认外观。 */
  remove(id) { return this.call("theme.delete", { id }); }

  /** 启用皮肤：同一时刻只有一套皮肤激活。 */
  activate(id) { return this.call("theme.activate", { id }); }

  /** 停用当前皮肤：回到官方默认外观。 */
  deactivate() { return this.call("theme.deactivate"); }

  /** 从本地目录安装皮肤包。 */
  install(sourceDir) { return this.call("theme.install", { sourceDir }); }
}

/** 皮肤管理界面控制器：列表 → 详情 → 编辑，以及启用、停用、删除、安装与导出。 */
class SkinPanel {
  static #sheet = null;
  static #CSS = `
.skin-panel { display: flex; flex-direction: column; gap: 18px; }
.skin-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.skin-head-title { flex: 1; min-width: 0; }
.skin-head .skin-actions { flex: none; flex-wrap: nowrap; }
.skin-detail-top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.page-head { position: relative; }
.skin-host-actions { position: absolute; right: 0; top: 2px; display: flex; align-items: center; gap: 8px; flex-wrap: nowrap; }
.skin-host-back { border: 0; background: transparent; color: var(--muted, #5c5c65); font: inherit; font-size: var(--text-l, 14px); cursor: pointer;
  padding: 2px 8px 2px 2px; margin-right: 6px; border-radius: 6px; vertical-align: 2px; }
.skin-host-back:hover { color: var(--ink, #18181b); background: var(--hover, rgba(24,24,27,.06)); }
.skin-menu-wrap { position: relative; }
.skin-menu { position: absolute; right: 0; top: calc(100% + 6px); min-width: 168px; padding: 6px; border-radius: var(--radius-m, 8px);
  border: 1px solid var(--hair, #e4e4e7); background: var(--raised, #fff); box-shadow: 0 8px 24px rgba(0,0,0,.18); z-index: 20; display: none; flex-direction: column; gap: 2px; }
.skin-menu.open { display: flex; }
.skin-menu button { border: 0; background: transparent; color: var(--ink, #18181b); font: inherit; font-size: var(--text-s, 12px); text-align: left;
  padding: 7px 10px; border-radius: 6px; cursor: pointer; }
.skin-menu button:hover { background: var(--hover, rgba(24,24,27,.06)); }
.skin-menu button.danger { color: var(--red, #dc2626); }
.skin-menu hr { border: 0; border-top: 1px solid var(--hair, #e4e4e7); margin: 4px 2px; }
.skin-head-title { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.skin-head h3 { margin: 0; font-size: var(--text-2xl, 20px); font-weight: 600; letter-spacing: .01em; }
.skin-head p { margin: 0; color: var(--muted, #5c5c65); font-size: var(--text-s, 12px); line-height: 1.6; }
.skin-meta { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: var(--muted, #5c5c65); font-size: var(--text-xs, 11px); }
.skin-meta code { font-family: var(--mono, monospace); background: var(--fill, rgba(24,24,27,.05)); padding: 1px 6px; border-radius: 5px; }
.skin-actions { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; justify-content: flex-end; }
.skin-btn { border: 1px solid var(--hair, #e4e4e7); background: var(--raised, #fff); color: var(--ink, #18181b);
  border-radius: var(--radius-m, 8px); padding: 6px 12px; font: inherit; font-size: var(--text-s, 12px); cursor: pointer; line-height: 1.2; }
.skin-btn:hover { background: var(--hover, rgba(24,24,27,.05)); }
.skin-btn.primary { background: var(--violet, #6b3ff2); border-color: transparent; color: #fff; }
.skin-btn.ghost { border-color: transparent; background: transparent; color: var(--muted, #5c5c65); padding-left: 6px; padding-right: 6px; }
.skin-btn.ghost:hover { color: var(--ink, #18181b); background: var(--hover, rgba(24,24,27,.05)); }
.skin-btn.danger { color: var(--red, #dc2626); }
.skin-btn.stop { color: var(--amber, #a16207); border-color: color-mix(in srgb, var(--amber, #a16207) 45%, transparent); background: color-mix(in srgb, var(--amber, #a16207) 8%, var(--raised, #fff)); }
.skin-btn.stop:hover { background: color-mix(in srgb, var(--amber, #a16207) 16%, var(--raised, #fff)); }
.skin-btn[disabled] { opacity: .5; cursor: default; }
.skin-palette { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; }
.skin-palette i { display: inline-block; width: 26px; height: 26px; border-radius: 8px; border: 1px solid var(--hair, #e4e4e7); }
.skin-palette span { color: var(--muted, #5c5c65); font-size: var(--text-xs, 11px); }
.skin-cards { display: flex; flex-direction: column; gap: 10px; }
.skin-card { border: 1px solid var(--hair, #e4e4e7); background: var(--raised, #fff); border-radius: var(--radius-l, 12px);
  padding: 14px 16px; display: flex; flex-direction: column; gap: 8px; cursor: pointer; transition: border-color .15s ease, background .15s ease; }
.skin-card:hover { border-color: var(--edge, #a1a1aa); }
.skin-card.active { border-color: var(--violet, #6b3ff2); box-shadow: 0 0 0 1px var(--violet, #6b3ff2) inset; }
.skin-card-top { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.skin-card-top .skin-action-slot { margin-left: auto; display: flex; gap: 8px; align-items: center; }
.skin-card-hint { color: var(--muted, #5c5c65); font-size: var(--text-xs, 11px); opacity: .8; }
.skin-card-top b { font-size: var(--text-l, 14px); }
.skin-badge { font-size: var(--text-xs, 11px); border-radius: 999px; padding: 2px 9px; background: var(--fill, rgba(24,24,27,.05)); color: var(--soft, #3f3f46); line-height: 1.6; }
.skin-badge.on { background: var(--violet, #6b3ff2); color: #fff; }
.skin-card p { margin: 0; color: var(--muted, #5c5c65); font-size: var(--text-s, 12px); line-height: 1.6; }
.skin-group { border: 1px solid var(--hair, #e4e4e7); border-radius: var(--radius-l, 12px); padding: 12px 14px; background: var(--raised, #fff); }
.skin-group-head { display: flex; align-items: baseline; justify-content: space-between; margin-bottom: 10px; }
.skin-group-head h4 { margin: 0; font-size: var(--text-m, 13px); color: var(--soft, #3f3f46); font-weight: 600; }
.skin-group-head span { color: var(--muted, #5c5c65); font-size: var(--text-xs, 11px); }
.skin-tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 6px 18px; }
.skin-token { display: flex; align-items: center; gap: 10px; padding: 6px 0; min-width: 0; }
.skin-token .skin-swatch { width: 26px; height: 26px; border-radius: 8px; border: 1px solid var(--hair, #e4e4e7); flex: none;
  background-image: linear-gradient(45deg, var(--fill, rgba(128,128,128,.18)) 25%, transparent 25%, transparent 75%, var(--fill, rgba(128,128,128,.18)) 75%),
  linear-gradient(45deg, var(--fill, rgba(128,128,128,.18)) 25%, transparent 25%, transparent 75%, var(--fill, rgba(128,128,128,.18)) 75%);
  background-size: 8px 8px; background-position: 0 0, 4px 4px; }
.skin-token-body { display: flex; flex-direction: column; gap: 2px; min-width: 0; flex: 1; }
.skin-token-top { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.skin-token-top b { font-weight: 600; font-size: var(--text-s, 12px); flex: none; }
.skin-token-top code { font-family: var(--mono, monospace); font-size: var(--text-xs, 11px); color: var(--soft, #3f3f46); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skin-token-sub { color: var(--muted, #5c5c65); font-size: var(--text-xs, 11px); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.skin-chips { display: flex; flex-wrap: wrap; gap: 8px; }
.skin-chip { display: inline-flex; align-items: center; gap: 6px; border: 1px solid var(--hair, #e4e4e7); border-radius: 999px; padding: 3px 10px; font-size: var(--text-xs, 11px); color: var(--soft, #3f3f46); max-width: 100%; }
.skin-chip b { font-weight: 600; color: var(--ink, #18181b); }
.skin-chip span { color: var(--muted, #5c5c65); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 220px; }
.skin-input { border: 1px solid var(--hair, #e4e4e7); background: var(--bg, #fff); color: var(--ink, #18181b);
  border-radius: var(--radius-m, 8px); padding: 5px 8px; font: inherit; font-size: var(--text-s, 12px); width: 100%; box-sizing: border-box; }
.skin-token-body .skin-input { padding: 3px 7px; }
.skin-token-body .skin-input:focus { outline: 2px solid color-mix(in srgb, var(--violet, #6b3ff2) 40%, transparent); outline-offset: 1px; }
.skin-fields { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 16px; }
.skin-field { display: flex; flex-direction: column; gap: 4px; }
.skin-field label { font-size: var(--text-xs, 11px); color: var(--muted, #5c5c65); }
.skin-details { border: 1px solid var(--hair, #e4e4e7); border-radius: var(--radius-l, 12px); padding: 10px 14px; background: var(--raised, #fff); }
.skin-details summary { cursor: pointer; font-size: var(--text-m, 13px); color: var(--soft, #3f3f46); }
.skin-pre { margin: 10px 0 0; color: var(--muted, #5c5c65); font-size: var(--text-xs, 11px); white-space: pre-wrap; word-break: break-word; font-family: var(--mono, monospace); max-height: 320px; overflow: auto; }
.skin-raw { width: 100%; min-height: 220px; font-family: var(--mono, monospace); font-size: var(--text-s, 12px); box-sizing: border-box;
  border: 1px solid var(--hair, #e4e4e7); border-radius: var(--radius-m, 8px); background: var(--codebg, #f6f6f7); color: var(--ink, #18181b); padding: 8px; }
.skin-empty { color: var(--muted, #5c5c65); font-size: var(--text-m, 13px); padding: 18px 0; line-height: 1.7; }
.skin-note { color: var(--muted, #5c5c65); font-size: var(--text-xs, 11px); line-height: 1.6; }
`;


  /** @param {{ call: Function, toast: Function, confirm: Function }} host */
  constructor(host) {
    this.host = host;
    this.api = new SkinApi(host);
    this.root = null;
    this.state = { phase: "loading", active: null, themes: [], spec: null, detail: null, draft: null, mode: "list", busy: "", error: "" };
  }

  /** 注入皮肤面板样式：只写一次，经 adoptedStyleSheets 注入（CSP 禁止内联 style 标签）。 */
  static injectStyles(doc) {
    if (!doc || !("adoptedStyleSheets" in doc) || typeof CSSStyleSheet === "undefined") return;
    if (SkinPanel.#sheet) return;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(SkinPanel.#CSS);
    SkinPanel.#sheet = sheet;
    doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet];
  }

  /** 挂载并首次加载。 */
  async mount(root) {
    this.root = root;
    SkinPanel.injectStyles(document);
    await this.refresh();
  }

  /** 重新读取规格与皮肤列表并重绘。 */
  async refresh() {
    this.state.phase = "loading";
    this.draw();
    try {
      const [spec, listed] = await Promise.all([this.api.spec(), this.api.list()]);
      this.state.spec = spec;
      this.state.active = listed?.active || null;
      this.state.themes = Array.isArray(listed?.themes) ? listed.themes : [];
      this.state.phase = "ready";
      this.state.error = "";
    } catch (error) {
      this.state.phase = "error";
      this.state.error = describeError(error);
    }
    this.draw();
  }

  /** 清空并重绘当前视图。 */
  draw() {
    if (!this.root) return;
    const box = document.createElement("div");
    box.className = "skin-panel";
    const mode = this.state.mode;
    if (this.state.phase === "error") { box.append(this.headRow("皮肤", this.state.error)); this.setHostActions([]); }
    else if (this.state.phase === "loading") { box.append(this.headRow("皮肤", "正在读取皮肤…")); this.setHostActions([]); }
    else if (mode === "detail") box.append(...this.detailView());
    else if (mode === "edit") box.append(...this.editView());
    else box.append(...this.listView());
    this.root.replaceChildren(box);
  }

  /** 宿主设置页的页头（含「皮肤」页面标题），用于挂载同行操作按钮。 */
  hostHead() {
    const scope = this.root?.closest?.("dialog") || document;
    return scope.querySelector?.(".page-head") || null;
  }

  /** 在页面标题（h2）左侧插入行内返回按钮；onClick 为空时移除。 */
  setHostBack(onClick) {
    const head = this.hostHead();
    const title = head?.querySelector("h2");
    if (!title) return;
    const existing = title.querySelector(".skin-host-back");
    if (!onClick) { existing?.remove(); return; }
    if (existing) { existing.onclick = onClick; return; }
    const back = document.createElement("button");
    back.type = "button";
    back.className = "skin-host-back";
    back.textContent = "←";
    back.title = "返回皮肤列表";
    back.setAttribute("aria-label", "返回皮肤列表");
    back.addEventListener("click", (event) => { event.stopPropagation(); onClick(); });
    title.prepend(back);
  }

  /** 把操作按钮注入页面标题行右侧（不改变宿主标题/副标题布局）。 */
  setHostActions(buttons) {
    const head = this.hostHead();
    if (!head) return;
    let slot = head.querySelector(".skin-host-actions");
    if (!slot) {
      slot = document.createElement("div");
      slot.className = "skin-host-actions";
      head.append(slot);
    }
    for (const node of [...slot.childNodes]) node.remove?.();
    slot.replaceChildren(...buttons.filter(Boolean));
  }

  /** 标题行：左侧标题 + 说明，右侧动作按钮（详情/编辑页共用）。 */
  headRow(title, note, ...actions) {
    const head = document.createElement("div");
    head.className = "skin-head";
    const words = document.createElement("div");
    words.className = "skin-head-title";
    const h3 = document.createElement("h3");
    h3.textContent = title;
    const p = document.createElement("p");
    p.textContent = note;
    words.append(h3, p);
    const row = document.createElement("div");
    row.className = "skin-actions";
    for (const action of actions) if (action) row.append(action);
    head.append(words, row);
    return head;
  }

  /** 分组标题行：组名 + 覆盖数量。 */
  groupBox(title, count) {
    const box = document.createElement("div");
    box.className = "skin-group";
    const head = document.createElement("div");
    head.className = "skin-group-head";
    const h4 = document.createElement("h4");
    h4.textContent = title;
    const span = document.createElement("span");
    span.textContent = count || "";
    head.append(h4, span);
    box.append(head);
    const tiles = document.createElement("div");
    tiles.className = "skin-tiles";
    box.append(tiles);
    return { box, tiles };
  }

  /** 普通按钮：带忙碌态禁用与点击回调（回调可收到点击事件，便于阻止冒泡）。 */
  button(label, onClick, cls = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `skin-btn ${cls}`.trim();
    button.textContent = label;
    if (this.state.busy) button.disabled = true;
    button.addEventListener("click", (event) => onClick(event));
    return button;
  }

  /** 输入框：值变化时写回回调。 */
  input(value, onInput, placeholder = "") {
    const node = document.createElement("input");
    node.className = "skin-input";
    node.value = value ?? "";
    node.placeholder = placeholder;
    node.spellcheck = false;
    node.addEventListener("input", () => onInput(node.value));
    return node;
  }

  /** 列表视图：已安装皮肤卡片与安装入口。 */
  listView() {
    this.setHostBack(null);
    this.setHostActions([
      this.button("从文件夹安装…", () => this.installFromFolder()),
      this.button("刷新", () => this.refresh()),
    ]);
    const note0 = document.createElement("p");
    note0.className = "skin-note";
    note0.textContent = "同一时刻只启用一套皮肤；停用即回到 FreeHand 默认外观。";
    const items = [note0];
    const cards = document.createElement("div");
    cards.className = "skin-cards";
    if (!this.state.themes.length) {
      const empty = document.createElement("p");
      empty.className = "skin-empty";
      empty.textContent = "还没有安装皮肤。点「从文件夹安装…」选择一个包含 theme.json 的皮肤目录，或让模型用 /theme 做一套。";
      cards.append(empty);
    }
    for (const theme of this.state.themes) cards.append(this.card(theme));
    items.push(cards);
    const note = document.createElement("p");
    note.className = "skin-note";
    note.textContent = "皮肤目录位于 ~/.freehand/themes/<id>/；编辑皮肤变量时不会影响对话与数据。";
    items.push(note);
    return items;
  }

  /** 单个皮肤卡片：名称、徽标、简介；右上角是使用/停用（两种颜色），整张卡点击进入详情。 */
  card(theme) {
    const active = theme.id === this.state.active;
    const box = document.createElement("div");
    box.className = `skin-card${active ? " active" : ""}`;
    box.setAttribute("role", "button");
    box.tabIndex = 0;
    const open = () => this.openDetail(theme.id);
    box.addEventListener("click", open);
    box.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); open(); } });
    const top = document.createElement("div");
    top.className = "skin-card-top";
    const name = document.createElement("b");
    name.textContent = theme.name || theme.id;
    top.append(name);
    const meta = document.createElement("span");
    meta.className = "skin-badge";
    meta.textContent = `${theme.author || "本地"} · v${theme.version || "1.0.0"}`;
    top.append(meta);
    if (active) top.append(this.badge("当前使用", "on"));
    top.append(this.badge(appearanceLabel(theme.appearance)));
    const slot = document.createElement("div");
    slot.className = "skin-action-slot";
    const toggle = active
      ? this.button("停用", (event) => this.deactivate(event), "stop")
      : this.button("使用", (event) => this.activate(theme.id, event), "primary");
    toggle.addEventListener("click", (event) => event.stopPropagation());
    slot.append(toggle);
    top.append(slot);
    box.append(top);
    if (theme.description) {
      const desc = document.createElement("p");
      desc.textContent = theme.description;
      box.append(desc);
    }
    box.append(this.hint("点击卡片查看详情、编辑与删除"));
    return box;
  }

  /** 卡片底部的轻提示。 */
  hint(text) {
    const node = document.createElement("span");
    node.className = "skin-card-hint";
    node.textContent = text;
    return node;
  }

  /** 详情视图：顶部 [返回] / [⋯][编辑][使用·停用] → 标题与元信息 → 色板预览 → 分组变量 → 资产清单 → 原始 JSON（折叠）。 */
  detailView() {
    const detail = this.state.detail;
    const active = this.state.active === detail.id;
    const tokens = detail.tokens || {};
    // 操作按钮挂在宿主页头「皮肤」同一行右侧；面板内只留返回与内容。
    this.setHostActions([
      this.moreMenu(detail),
      this.button("编辑", () => this.openEdit(detail.id)),
      active ? this.button("停用", () => this.deactivate(), "stop") : this.button("使用", () => this.activate(detail.id), "primary"),
    ]);
    this.setHostBack(() => this.backToList());
    const head = this.headRow(detail.name || detail.id, detail.description || "");
    const meta = document.createElement("div");
    meta.className = "skin-meta";
    meta.append(...[
      this.chip("id", detail.id),
      this.chip("外观", appearanceLabel(detail.appearance)),
      this.chip("版本", detail.version || "1.0.0"),
      detail.author ? this.chip("作者", detail.author) : null,
      active ? this.badge("当前使用", "on") : null,
    ].filter(Boolean));
    head.querySelector(".skin-head-title").insertBefore(meta, head.querySelector("p"));
    if (!detail.description) head.querySelector("p").remove();

    const items = [head];
    // 色板预览：从 tokens 取主要颜色
    const paletteKeys = ["bg", "side", "raised", "ink", "violet", "accent", "pink"];
    const palette = document.createElement("div");
    palette.className = "skin-palette";
    for (const key of paletteKeys) {
      const spec = (this.state.spec?.tokens || []).find((item) => item.key === key);
      const value = tokens[key] || spec?.default;
      if (!value || !isColorValue(value)) continue;
      const swatch = document.createElement("i");
      swatch.style.background = value;
      swatch.title = `${spec?.title || key}：${value}`;
      palette.append(swatch);
    }
    if (palette.childElementCount) {
      const label = document.createElement("span");
      label.textContent = "配色预览";
      palette.append(label);
      items.push(palette);
    }
    // 分组变量
    for (const group of groupTokens(this.state.spec, tokens)) {
      const covered = group.items.filter((item) => item.value);
      if (!covered.length) continue;
      const { box, tiles } = this.groupBox(groupTitle(group.group), `已覆盖 ${covered.length} 项`);
      for (const item of covered) tiles.append(this.tokenRow(item, null));
      items.push(box);
    }
    // 资产清单（中文名 + 文件路径/说明）
    if (detail.assets && Object.keys(detail.assets).length) {
      const { box, tiles } = this.groupBox("品牌资产", `${Object.keys(detail.assets).length} 项`);
      tiles.className = "skin-chips";
      for (const [key, value] of Object.entries(detail.assets)) {
        const chip = document.createElement("span");
        chip.className = "skin-chip";
        const name = document.createElement("b");
        name.textContent = assetLabel(key);
        const text = document.createElement("span");
        text.textContent = typeof value === "string" ? value : (value?.file ? `${value.file}${value.mode ? ` · ${value.mode}` : ""}` : JSON.stringify(value));
        text.title = text.textContent;
        chip.append(name, text);
        tiles.append(chip);
      }
      items.push(box);
    }
    // 原始 JSON（折叠）
    const details = document.createElement("details");
    details.className = "skin-details";
    const summary = document.createElement("summary");
    summary.textContent = "原始 JSON（可复制或交给模型修改）";
    const pre = document.createElement("pre");
    pre.className = "skin-pre";
    pre.textContent = JSON.stringify(detail, null, 2);
    details.append(summary, pre);
    items.push(details);
    return items;
  }

  /** 「⋯ 更多」菜单：导出 JSON、复制为新皮肤、删除（危险项分隔）。 */
  moreMenu(detail) {
    const wrap = document.createElement("div");
    wrap.className = "skin-menu-wrap";
    const trigger = this.button("⋯", (event) => {
      event.stopPropagation();
      menu.classList.toggle("open");
      if (menu.classList.contains("open")) {
        const close = () => { menu.classList.remove("open"); document.removeEventListener("click", close, true); };
        setTimeout(() => document.addEventListener("click", close, true), 0);
      }
    }, "ghost");
    trigger.title = "更多操作";
    trigger.setAttribute("aria-label", "更多操作");
    const menu = document.createElement("div");
    menu.className = "skin-menu";
    menu.append(
      this.menuItem("导出 JSON", () => this.exportJson(detail)),
      this.menuItem("复制为新皮肤", () => this.duplicate(detail)),
      document.createElement("hr"),
      this.menuItem("删除皮肤", () => this.remove(detail.id), "danger"),
    );
    wrap.append(trigger, menu);
    return wrap;
  }

  /** 菜单项。 */
  menuItem(label, onClick, cls = "") {
    const item = document.createElement("button");
    item.type = "button";
    item.className = cls;
    item.textContent = label;
    item.addEventListener("click", () => onClick());
    return item;
  }

  /** 小胶囊：标签 + 等宽值。 */
  chip(label, value) {
    const chip = document.createElement("span");
    chip.className = "skin-chip";
    const name = document.createElement("b");
    name.textContent = label;
    const text = document.createElement("span");
    text.textContent = value;
    chip.append(name, text);
    return chip;
  }

  /** 状态徽标。 */
  badge(text, cls = "") {
    const badge = document.createElement("span");
    badge.className = `skin-badge ${cls}`.trim();
    badge.textContent = text;
    return badge;
  }

  /** 变量行：色块 + 中文含义 + 值（编辑模式传 onInput 时渲染输入框）。 */
  tokenRow(item, onInput) {
    const row = document.createElement("div");
    row.className = "skin-token";
    const swatch = document.createElement("span");
    swatch.className = "skin-swatch";
    const shown = item.value || item.fallback;
    if (isColorValue(shown)) swatch.style.backgroundColor = shown;
    else swatch.style.backgroundColor = "transparent";
    const body = document.createElement("div");
    body.className = "skin-token-body";
    const top = document.createElement("div");
    top.className = "skin-token-top";
    const title = document.createElement("b");
    title.textContent = item.title;
    const key = document.createElement("code");
    key.textContent = item.var;
    top.append(title, key);
    body.append(top);
    if (onInput) {
      const input = this.input(item.value, (next) => { item.value = next; if (isColorValue(next)) swatch.style.backgroundColor = next; onInput(next); }, item.fallback);
      body.append(input);
    } else {
      const sub = document.createElement("div");
      sub.className = "skin-token-sub";
      sub.textContent = `${item.value || `默认 ${item.fallback}`} · ${item.description}`;
      sub.title = sub.textContent;
      body.append(sub);
    }
    row.append(swatch, body);
    return row;
  }

  /** 编辑视图：基本信息 → 分组变量（两列可编辑）→ 原始 JSON（折叠高级）。 */
  editView() {
    const draft = this.state.draft;
    this.setHostBack(() => this.openDetail(draft.id));
    this.setHostActions([
      this.button("保存", () => this.saveDraft(), "primary"),
      this.button("取消", () => this.openDetail(draft.id), "ghost"),
    ]);
    const items = [this.headRow(`编辑：${draft.name || draft.id}`, "留空的变量沿用 FreeHand 默认值；保存后立即对当前皮肤生效。")];
    const fields = document.createElement("div");
    fields.className = "skin-fields";
    fields.append(
      this.field("名称", draft.name || "", (value) => { draft.name = value; }),
      this.field("作者", draft.author || "", (value) => { draft.author = value; }, "可选"),
      this.field("简介", draft.description || "", (value) => { draft.description = value; }, "可选"),
    );
    items.push(fields);
    const tokens = draft.tokens || (draft.tokens = {});
    for (const group of groupTokens(this.state.spec, tokens)) {
      const covered = group.items.filter((item) => item.value).length;
      const { box, tiles } = this.groupBox(groupTitle(group.group), `已覆盖 ${covered} / ${group.items.length}`);
      for (const item of group.items) {
        tiles.append(this.tokenRow(item, (next) => {
          if (next) tokens[item.key] = next;
          else delete tokens[item.key];
        }));
      }
      items.push(box);
    }
    const details = document.createElement("details");
    details.className = "skin-details";
    const summary = document.createElement("summary");
    summary.textContent = "原始 JSON（高级：暗色变量、品牌资产与欢迎语）";
    const area = document.createElement("textarea");
    area.className = "skin-raw";
    area.value = JSON.stringify(draft, null, 2);
    area.addEventListener("input", () => { this.state.rawDraft = area.value; });
    this.state.rawDraft = null;
    details.append(summary, area);
    items.push(details);
    return items;
  }

  /** 文本字段行：标签 + 输入框。 */
  field(labelText, value, onInput, placeholder = "") {
    const box = document.createElement("div");
    box.className = "skin-field";
    const label = document.createElement("label");
    label.textContent = labelText;
    box.append(label, this.input(value, onInput, placeholder));
    return box;
  }

  /** 返回列表并重新读取。 */
  async backToList() {
    this.state.mode = "list";
    this.state.detail = null;
    await this.refresh();
  }

  /** 打开详情：读取完整皮肤定义。 */
  async openDetail(id) {
    try {
      const detail = await this.api.get(id);
      this.state.detail = detail;
      this.state.mode = "detail";
      this.draw();
    } catch (error) {
      this.host.toast?.(describeError(error));
    }
  }

  /** 打开编辑：基于当前定义生成可编辑草稿。 */
  async openEdit(id) {
    try {
      const detail = await this.api.get(id);
      this.state.detail = detail;
      this.state.draft = JSON.parse(JSON.stringify(detail));
      this.state.mode = "edit";
      this.draw();
    } catch (error) {
      this.host.toast?.(describeError(error));
    }
  }

  /** 保存草稿：若原始 JSON 被修改则按其内容保存。 */
  async saveDraft() {
    let theme = this.state.draft;
    if (this.state.rawDraft) {
      try {
        theme = JSON.parse(this.state.rawDraft);
      } catch {
        this.host.toast?.("原始 JSON 不是合法 JSON，请检查后再保存。");
        return;
      }
    }
    if (!theme.tokens || !Object.keys(theme.tokens).length) {
      this.host.toast?.("至少填一个变量再保存。");
      return;
    }
    await this.run(async () => {
      await this.api.save(theme);
      this.host.toast?.("皮肤已保存。");
      this.state.detail = theme;
      this.state.mode = "detail";
      this.draw();
      void window.FreeHandTheme?.refresh?.();
    });
  }

  /** 用新 id 复制当前皮肤。 */
  async duplicate(detail) {
    const nextId = `${detail.id}-copy`;
    const copy = JSON.parse(JSON.stringify(detail));
    copy.id = nextId;
    copy.name = `${detail.name || detail.id} 副本`;
    await this.run(async () => {
      await this.api.save(copy);
      this.host.toast?.(`已复制为 ${nextId}。`);
      await this.backToList();
    });
  }

  /** 导出为 JSON 文件（浏览器下载）。 */
  exportJson(detail) {
    const blob = new Blob([JSON.stringify(detail, null, 2)], { type: "application/json" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `${detail.id}.theme.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  /** 启用皮肤：自动停用旧的（同一时刻一套）。 */
  async activate(id) {
    await this.run(async () => {
      await this.api.activate(id);
      this.state.active = id;
      this.host.toast?.("已启用皮肤。");
      this.draw();
      void window.FreeHandTheme?.refresh?.();
    });
  }

  /** 停用当前皮肤：回到官方默认外观。 */
  async deactivate() {
    await this.run(async () => {
      await this.api.deactivate();
      this.state.active = null;
      this.host.toast?.("已停用皮肤，回到默认外观。");
      this.draw();
      void window.FreeHandTheme?.refresh?.();
    });
  }

  /** 删除皮肤（需确认）；删除当前皮肤会回默认外观。 */
  async remove(id) {
    const ok = await new Promise((resolve) => {
      if (!this.host.confirm) return resolve(true);
      this.host.confirm("删除皮肤", `确定删除皮肤「${id}」？删除后无法恢复。`, () => resolve(true));
    });
    if (!ok) return;
    await this.run(async () => {
      await this.api.remove(id);
      if (this.state.active === id) this.state.active = null;
      this.host.toast?.("皮肤已删除。");
      await this.backToList();
      void window.FreeHandTheme?.refresh?.();
    });
  }

  /** 从本地目录安装：选目录 → sidecar 校验并复制到 ~/.freehand/themes/<id>/。 */
  async installFromFolder() {
    const picker = window.freehand?.plugins?.pickFolder;
    const dir = typeof picker === "function" ? await picker() : null;
    if (!dir) return;
    await this.run(async () => {
      await this.api.install(dir);
      this.host.toast?.("皮肤已安装，点「使用」启用。");
      await this.backToList();
    });
  }

  /** 统一执行一次异步操作：加忙碌态、翻译错误并重绘。 */
  async run(work) {
    if (this.state.busy) return;
    this.state.busy = "busy";
    try {
      await work();
    } catch (error) {
      this.host.toast?.(describeError(error));
    }
    this.state.busy = "";
    this.draw();
  }
}

/** 变量分组的中文标题。 */
function groupTitle(group) {
  return ({ surface: "表面与底色", text: "文字", line: "描边", accent: "强调色", semantic: "语义色", code: "代码与语法高亮", shape: "圆角", font: "字体", effect: "阴影与品牌渐变" })[group] || group;
}

/** 插件入口：由 FreeHand 设置页调用；可重复调用，每次重绘到 root。 */
export async function mount(root, host) {
  const panel = new SkinPanel(host);
  await panel.mount(root);
  return panel;
}
