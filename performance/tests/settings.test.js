// 性能优化插件清单检查：声明所需能力与运行时最低版本。
const { test, expect } = require("bun:test");
const fs = require("node:fs");
const path = require("node:path");

test("performance 插件声明设置页、渲染钩子与性能开关能力", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "manifest.json"), "utf8"));
  expect(manifest.id).toBe("performance");
  expect(manifest.requires["ui.settings"]).toBeDefined();
  expect(manifest.requires["ui.render_hook"]).toBeDefined();
  expect(manifest.requires["host.performance"]).toBeDefined();
  expect(manifest.engines.running).toBeDefined();
});
