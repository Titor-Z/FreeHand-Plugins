# 讨论记录


## TL20270101T053500

### 纪要

1. 确立四仓结构与仓库名：`Titor-Z/FreeHand`（官方 fork 与插件宿主壳，负责 GitHub Actions 编译发布修改版 FreeHand）、`Titor-Z/FreeHand-Plugin-Running`（插件运行时本体，Zig sidecar、能力目录、契约与测试）、`Titor-Z/FreeHand-Plugins`（官方插件集合）、`Titor-Z/FreeHand-Dev-Workspace`（全局开发入口，只放文档不写版本）。
2. 插件集合不维护索引文件与集合元数据：每个插件是一级目录（如 `price-manager/`、`model-prefs/`、`usage-view/`），每个目录像独立仓库一样维护自己的版本号（`manifest.version`）与最低支持运行时版本（`manifest.engines.running`），互不依赖、独立迭代。
3. 两个项目解除耦合：FreeHand 仓库只承载插件运行时嵌入点（Electron 注入、Python 接缝、单行哨兵钩子）与发行版构建；运行时源码迁至 `FreeHand-Plugin-Running`，插件源码迁至 `FreeHand-Plugins`，开发态 sidecar 路径由 `../FreeHand-Custom/` 改为 `../FreeHand-Plugin-Running/`。
4. 运行时新增版本常量 `plugin_running_version = "0.1.0"`（`src/core/version.zig`）；清单解析新增可选 `engines.running`（缺省 `>=0.0.0` 保持旧清单兼容）；生命周期校验增加 `RuntimeIncompatible`，不满足时拒绝加载。三个官方插件清单均声明 `"running": ">=0.1.0"`。
5. 开发规范与文档结构固化到每个仓库：根目录 `AGENTS.md`（进度看板：计划中 / 已完成 / 已发布；认知修正；开发规范；备注）、`docs/Taolun.md`（会议纪要 + 知识点提炼 + TodoIDs[]）、`docs/Release.md`（按版本倒序）、`CHANGELOG`（仅最新版本发布内容）；`AGENTS.md` 不上传 GitHub，`.gitignore` 忽略；其余文档随仓库提交。
6. 拆仓结果与验证：运行时仓库 `zig build test` 与 2 项 sidecar 冒烟通过；插件仓库 8 项界面测试通过；FreeHand 仓库钩子检查通过（14 官方文件 / 13 新增文件 / 70 哨兵）与 10 项插件宿主测试通过；FreeHand 工作区改动已提交到 `local/plugins` 分支。
7. 已知遗留：FreeHand 官方源码内仍保留性能优化四项、网关回传费用、模型选框适配等非运行时改动，登记为计划中任务后续迁出或提交上游；GitHub Actions 编译发布流水线尚未建立，登记为计划中任务。

### 知识点提炼

- 一切皆插件的边界：fork 仓库只保留「插件宿主运行时 + 单行哨兵钩子」，其余功能必须经插件能力实现；能力目录应提供通用宿主扩展点，而不是按功能命名的专用协议。
- 插件集合不需要市场索引：目录即插件，版本与兼容性由目录内 `manifest.json` 的 `version` 与 `engines.running` 自描述。
- 清单兼容采用 SemVer 范围：`engines.freehand` 面向宿主版本，`engines.running` 面向运行时版本，`engines.catalog` 面向能力目录版本；三者分别校验。
- 运行时与宿主的开发态路径约定：FreeHand 从 `../FreeHand-Plugin-Running/zig-out/bin/` 查找 sidecar，打包态从 `resources/freehand/` 查找。
- 文档规范：讨论记录以会议秘书口吻陈述句书写，TaolunID 贯穿讨论、进度与发布；`AGENTS.md` 为内部看板不上传；`CHANGELOG` 仅保留最新发布内容供 GitHub Actions 使用。

### TodoIDs[]

- TD1b9188f7-c9c5-409c-877b-0205ab4e5167（运行时仓库 FreeHand-Plugin-Running 独立，已完成）
- TDa8c56055-b0f8-400e-814e-77fa75b4c5af（插件集合仓库 FreeHand-Plugins 独立，已完成）
- TD5c9305e0-5745-4164-b4c3-0dbcc21fc67f（FreeHand fork 仓库迁移与宿主壳整理，已完成）
- TDdba89fe0-5474-441c-8b7c-6d9999e37cb3（FreeHand-Dev-Workspace 与四仓文档规范，已完成）
- TD74c10853-bb62-4b93-9243-73804dec5e14（插件清单 engines.running 运行时版本校验，已完成）
- TD3195eb5a-e05e-4776-b624-805b52fd5cde（GitHub Actions 编译与发布流水线，计划中）
- TDe8ccaff0-7128-4ecf-9a7f-789c1630d16b（能力目录 v2 通用界面插槽，计划中）
- TD5a2830ef-4097-4e36-acaa-a029a4aad679（迁出 FreeHand 非运行时改动，计划中）
- TDa51d83cb-4dd3-4c87-bbe8-024272a3bebc（无索引插件安装来源与兼容机制，计划中）


## TL20270101T054500

### 纪要

1. 非运行时改动的迁移分流确定：宿主/进程/账务层（Electron 启动调优、通知窗口空闲销毁、历史分页窗口限制、网关回传费用、模型选框适配）内置到运行时宿主适配层；渲染层性能优化（视口外 Markdown 延迟渲染、大代码块延迟高亮、渲染器空闲内存释放、关闭设置/抽屉释放 DOM）迁出为官方插件。
2. 新建官方插件 `performance`（中文名「性能优化」），作为独立插件安装与启停；插件设置页参考插件详情页 UI，逐项列出每项性能优化（名称、说明、当前状态、开关），可单独关闭任意一项；插件停用或卸载时所有优化回到官方默认行为。
3. 性能插件采用「插件界面 + 运行时执行」架构：插件保存开关到共享状态命名空间（或插件配置），运行时宿主适配层读取并按开关应用；渲染层 Hook 由新增能力 `ui.render_hook` 提供，主进程与历史分页开关由新增宿主能力 `host.performance` 提供。
4. 开关生效时机：渲染层四项可即时热切换；Electron 启动参数（V8 flags / Chromium feature）与窗口偏好需在应用启动前应用，界面标注「重启后生效」；通知窗口回收、历史分页即时生效。
5. 迁移顺序：先做宿主层内置迁移（FreeHand 只保留单行哨兵，宿主适配层归运行时所有），再补能力目录 v2 的通用渲染 Hook，最后把四项渲染优化迁入 `performance` 插件并删除 FreeHand 中的旧实现文件。
6. 网关回传费用与性能优化成熟后向 FreeHand 官方提上游 PR，进一步缩小 fork 体积。

### 知识点提炼

- 性能优化插件不是直接改 FreeHand，而是「插件只负责配置与 UI，运行时负责执行」：插件写配置，宿主适配层按配置挂载/卸载优化实现。
- 能热切换的优化与需重启生效的优化要在界面区分标注，避免用户误以为开关即时生效。
- 可卸载插件的宿主能力必须存在「无插件时的默认行为」：默认全部关闭，回到官方原样。
- 渲染层扩展需要通用 `ui.render_hook` 能力，而不是为每项优化在官方文件里新增专用 Hook。

### TodoIDs[]

- TDe4b0c2f1-8a7d-4c63-b5e9-2f1a9d6c3b70（官方性能优化插件 performance，计划中）
- TD9a7e5d13-4c2b-4f86-a1d0-6b3e8f2c5a94（宿主适配层内置迁移，计划中）
- TDc2f8a6b4-7d1e-4a39-9e5c-0a6d3b1f8e72（能力目录 v2：ui.render_hook 与 host.performance，计划中）
