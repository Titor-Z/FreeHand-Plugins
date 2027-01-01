# FreeHand-Plugins

FreeHand 官方插件集合。每个一级目录是一个独立维护的插件，类似独立仓库：

- `price-manager/`：计价器（模型价格表、规则、日历、方案与货币切换）
- `usage-view/`：用量视图（工作台用量面板接管）
- `model-prefs/`：模型偏好（模型选框显示隐藏、思考强度、上下文窗口）
- `performance/`：性能优化（设置页逐项开关延迟渲染、延迟高亮、空闲内存释放、关闭界面释放 DOM、历史分页、通知回收与启动调优）
- `skin-manager/`：皮肤（管理 `~/.freehand/themes/<id>/` 下的外观皮肤：列表、详情、编辑、启停与删除，同一时刻只启用一套；随包带 `/theme` skill，让模型按皮肤规格做皮肤）

## 约定

- 不维护索引文件与集合元数据；每个插件自持 `manifest.json` 的 `version` 与 `engines.running`。
- `engines.running` 为该插件要求的最低 `FreeHand-Plugin-Running` 版本；`engines.freehand` 为最低 FreeHand 版本；`engines.catalog` 为能力目录版本范围。
- 每个插件目录内自带测试，根目录 `bun test` 统一运行。

## 开发

```sh
bun test
```

本地安装：FreeHand 设置 → Plugins → Install from folder…，选择对应插件目录。
