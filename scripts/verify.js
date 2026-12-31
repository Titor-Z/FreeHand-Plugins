// 插件集合校验：每个一级目录是一个独立插件，检查清单自描述字段与入口文件。
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const semver = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;
const problems = [];
const plugins = [];

for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name.startsWith(".") || entry.name === "scripts" || entry.name === "docs") continue;
  const dir = path.join(root, entry.name);
  const manifestPath = path.join(dir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    problems.push(`${entry.name}: 缺少 manifest.json`);
    continue;
  }
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    problems.push(`${entry.name}: manifest.json 不是合法 JSON（${error.message}）`);
    continue;
  }
  if (manifest.id !== entry.name) problems.push(`${entry.name}: manifest.id 必须与目录名一致`);
  if (!semver.test(String(manifest.version || ""))) problems.push(`${entry.name}: version 不是 SemVer`);
  if (!manifest.engines || !manifest.engines.running) problems.push(`${entry.name}: 缺少 engines.running（最低支持运行时版本）`);
  if (!manifest.requires || typeof manifest.requires !== "object") problems.push(`${entry.name}: 缺少 requires`);
  const uiEntry = manifest.ui?.entry;
  if (uiEntry && !fs.existsSync(path.join(dir, uiEntry))) problems.push(`${entry.name}: 缺少界面入口 ${uiEntry}`);
  const hostEntry = manifest.host?.entry;
  if (hostEntry && !fs.existsSync(path.join(dir, hostEntry))) problems.push(`${entry.name}: 缺少宿主入口 ${hostEntry}`);
  plugins.push(`${entry.name}@${manifest.version}`);
}

if (!plugins.length) problems.push("未找到任何插件目录");
if (problems.length) {
  console.error("插件校验失败：\n - " + problems.join("\n - "));
  process.exit(1);
}
console.log(`插件校验通过：${plugins.join("、")}`);
