# 皮肤变量规格（reference/spec.md）

由运行时 `src/core/theme.zig` 的变量表生成；键名（key）写进 `theme.json` 的 `tokens` / `dark`，CSS 变量由宿主按 `--<key>` 使用。未覆盖的变量沿用默认值。

## 表面与底色（surface）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `bg` | `--bg` | 窗口底色 | 对话区与设置页的底色。 | `#ffffff` | `#0f0f11` |
| `side` | `--side` | 侧栏底色 | 左侧会话与工作区侧栏的底色。 | `#f7f7f8` | `#141417` |
| `raised` | `--raised` | 浮层底色 | 对话框、弹层与抬升卡片的底色。 | `#ffffff` | `#18181c` |
| `hover` | `--hover` | 悬停底色 | 鼠标悬停时行与按钮的叠加底色。 | `rgba(24, 24, 27, .05)` | `rgba(255, 255, 255, .06)` |
| `press` | `--press` | 按下底色 | 按下时行与按钮的叠加底色。 | `rgba(24, 24, 27, .09)` | `rgba(255, 255, 255, .1)` |
| `fill` | `--fill` | 填充底色 | 输入框、标签等控件的填充色。 | `rgba(24, 24, 27, .05)` | `rgba(255, 255, 255, .07)` |
| `fill-strong` | `--fill-strong` | 强填充底色 | 强调控件的填充色。 | `rgba(24, 24, 27, .09)` | `rgba(255, 255, 255, .12)` |
| `thumb` | `--thumb` | 滑块与选中块 | 滚动条滑块与开关滑块的底色。 | `#ffffff` | `#3b3b42` |
| `select` | `--select` | 文本选中 | 选中文本时的高亮底色。 | `rgba(107, 63, 242, .18)` | `rgba(164, 139, 255, .28)` |

## 文字（text）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `ink` | `--ink` | 正文文字 | 主要文字颜色，需与窗口底色保持足够对比。 | `#18181b` | `#ededef` |
| `soft` | `--soft` | 次级文字 | 次要段落的文字颜色。 | `#3f3f46` | `#c9c9cf` |
| `muted` | `--muted` | 弱化文字 | 说明文字与时间戳的颜色。 | `#5c5c65` | `#a4a4ad` |
| `faint` | `--faint` | 最浅文字 | 最浅的可读文字颜色，默认满足 4.5:1 对比度。 | `#6e6e77` | `#84848f` |

## 描边（line）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `edge` | `--edge` | 强调描边 | 用于线条与圆点的较深浅描边，不用于文字。 | `#a1a1aa` | `#6b6b75` |
| `hair` | `--hair` | 细分隔线 | 卡片、分区与输入框的细分隔线。 | `#e4e4e7` | `#27272d` |

## 强调色（accent）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `violet` | `--violet` | 主题紫 | 品牌强调色，用于主要交互与选中态。 | `#6b3ff2` | `#a48bff` |
| `accent` | `--accent` | 链接蓝 | 链接与信息类交互的强调色。 | `#2f6fed` | `#4f8cff` |
| `pink` | `--pink` | 点缀粉 | 次级品牌点缀色。 | `#d92a5e` | `#ff6f9f` |

## 语义色（semantic）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `red` | `--red` | 错误红 | 错误与删除类提示的颜色。 | `#dc2626` | `#f87171` |
| `ok` | `--ok` | 成功绿 | 成功与完成类提示的颜色。 | `#16803c` | `#4ade80` |
| `amber` | `--amber` | 提醒琥珀 | 警告与提醒类提示的颜色。 | `#a16207` | `#eab308` |
| `add` | `--add` | 新增行底色 | 差异对比中新增行的底色。 | `#e6f6ea` | `#10291a` |
| `del` | `--del` | 删除行底色 | 差异对比中删除行的底色。 | `#fdeaea` | `#33181c` |

## 代码与语法高亮（code）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `codebg` | `--codebg` | 代码块底色 | 代码块与行内代码的底色。 | `#f6f6f7` | `#151518` |
| `syntax-keyword` | `--syntax-keyword` | 语法·关键字 | 代码高亮中关键字的颜色。 | `#a33b75` | `#e5a0cb` |
| `syntax-string` | `--syntax-string` | 语法·字符串 | 代码高亮中字符串的颜色。 | `#26734d` | `#8bc7a3` |
| `syntax-number` | `--syntax-number` | 语法·数字 | 代码高亮中数字的颜色。 | `#956218` | `#d7b87a` |
| `syntax-function` | `--syntax-function` | 语法·函数 | 代码高亮中函数名的颜色。 | `#6550ad` | `#baa7ed` |
| `syntax-type` | `--syntax-type` | 语法·类型 | 代码高亮中类型名的颜色。 | `#28618b` | `#89bddd` |

## 圆角（shape）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `radius-xs` | `--radius-xs` | 圆角·最小 | 行内标记等最小圆角。 | `4px` | `4px` |
| `radius-s` | `--radius-s` | 圆角·列表行 | 列表行圆角。 | `6px` | `6px` |
| `radius-m` | `--radius-m` | 圆角·控件 | 按钮与输入框圆角。 | `8px` | `8px` |
| `radius-l` | `--radius-l` | 圆角·卡片 | 卡片与菜单圆角。 | `12px` | `12px` |
| `radius-xl` | `--radius-xl` | 圆角·窗口 | 对话框与窗口圆角。 | `16px` | `16px` |
| `radius-full` | `--radius-full` | 圆角·全圆 | 胶囊与头像的全圆角。 | `999px` | `999px` |

## 字体（font）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `sans` | `--sans` | 正文字体 | 界面正文使用的字体族。 | `-apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans", sans-serif` | `-apple-system, BlinkMacSystemFont, "Segoe UI", "Inter", "Helvetica Neue", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans", sans-serif` |
| `serif` | `--serif` | 衬线字体 | 标题与引文使用的衬线字体族。 | `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Songti SC", serif` | `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Songti SC", serif` |
| `mono` | `--mono` | 等宽字体 | 代码与终端使用的等宽字体族。 | `ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace` | `ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace` |

## 阴影与品牌渐变（effect）

| 键名 | CSS 变量 | 中文含义 | 说明 | 亮色默认 | 暗色默认 |
|---|---|---|---|---|---|
| `shadow` | `--shadow` | 浮层阴影 | 卡片与弹层的阴影。 | `0 1px 2px rgba(24, 24, 27, .05), 0 8px 24px rgba(24, 24, 27, .08)` | `0 1px 2px rgba(0, 0, 0, .4), 0 10px 30px rgba(0, 0, 0, .45)` |
| `spectrum` | `--spectrum` | 品牌渐变 | 品牌标识与进度点缀使用的渐变。 | `linear-gradient(90deg, #ffc42e 0%, #ff8a2a 14%, #ff4a4a 30%, #ff4d8d 46%, #d43dd0 62%, #7a4dff 78%, #3a78ff 90%, #22c3f3 100%)` | `linear-gradient(90deg, #ffc42e 0%, #ff8a2a 14%, #ff4a4a 30%, #ff4d8d 46%, #d43dd0 62%, #7a4dff 78%, #3a78ff 90%, #22c3f3 100%)` |

## 品牌资产（`assets`）

| 键 | 内容 | 说明 |
|---|---|---|
| `logo` | 相对路径 | 侧栏 logo（亮色），SVG 或 PNG |
| `logoDark` | 相对路径 | 侧栏 logo（暗色），不填则沿用 `logo` |
| `favicon` | 相对路径 | 窗口图标 |
| `welcomeBrand` | `{ file, mode }` | 欢迎页品牌图；`mode`: `vector`（SVG，沿用笔迹动画）或 `raster`（位图，关闭动画） |
| `welcomeTagline` | `{ file, mode }` | 欢迎页标语图 |
| `splash` | `{ file, mode, animation }` | 启动页主图；`animation`: `none`（自带 SMIL 动画的 SVG 用这个）/`zoom`（缓慢放大入场）/`sway`（灯笼轻摆式微摆） |
| `splashMotion` | `standard` / `fast` / `off` | 启动动画档位 |
| `welcome` | `{ title, subtitle }` | 欢迎语，各不超过 200 字 |
| `composerLeft` | `{ file, mode }` | 输入框左侧挂件图（贴主区左下角、不挡点击） |
| `composerRight` | `{ file, mode }` | 输入框右侧挂件图（贴主区右下角） |
| `composerTop` | `{ file, mode }` | 输入框上方细装饰带（居中贴在输入框上沿之上） |
| `wallpaper` | `{ file, animation, opacity, blur }` | 大屏背景壁纸（铺满窗口的固定图层）；`animation`: `static`/`drift`（缓慢漂移）/`breathe`（呼吸缩放）/`pan`（横向平移）；`opacity` 0–1；`blur` 0–24 px |
| `wallpaperDark` | 同 `wallpaper` | 暗色模式的大屏背景图；不填则暗色沿用 `wallpaper` |
| `welcomeBackground` | `{ file, animation, opacity, blur }` | 新对话（欢迎页）专用背景图，字段同 `wallpaper`；出现欢迎页时显示、离开时切回 `wallpaper` |
| `splashDuration` | 毫秒数 800–10000 | 启动图停留时长；自带动画的 SVG 启动图（内嵌 SMIL）用它可以像短视频一样播完 |
| `sidebarBackground` | `{ file, opacity, blur }` | 左侧侧栏背景图；`opacity` 0–1（越大越清晰，越小越透出侧栏底色） |

## 外观模式（`appearance`）

| 值 | 含义 |
|---|---|
| `auto`（默认） | 跟随系统明暗；有 `dark` 调色板时暗色用它，没有 `dark` 时自动视为 `light` |
| `light` | 皮肤只提供亮色：启用后界面固定亮色（不受系统暗色影响），并强制 `color-scheme: light` |
| `dark` | 皮肤只提供暗色：`tokens` 即暗色调色板，启用后界面固定暗色 |

## 暗色资产变体

任一主要资产都可以加 `Dark` 后缀提供暗色变体，暗色模式（或 `appearance: "dark"`）时自动优先使用，没有就回退亮色资产：

- `wallpaperDark`、`welcomeBackgroundDark`（字段同亮色版）
- `splashDark`、`welcomeBrandDark`、`welcomeTaglineDark`
- `composerLeftDark`、`composerRightDark`、`composerTopDark`
- `logoDark` 沿用既有的侧栏暗色 logo

## 约束

- 变量键必须在表中；值不超过 300 字符，不能含 `{ } ; < > \`、换行或 `url(`、`@import`、`javascript:`。
- 资产路径必须是皮肤目录内的相对路径，不能绝对路径或含 `..`；单个资产不超过 512 KiB。
- SVG 资产拒绝 `<script>`、`<foreignObject>`、事件属性与外部链接。
- `css` 字段为预留项，第一版只存储不执行。
