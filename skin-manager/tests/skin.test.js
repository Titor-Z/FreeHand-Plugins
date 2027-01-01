// 皮肤管理器回归：错误码翻译、变量分组、示例皮肤与规格一致性（示例里的变量键必须在规格表内）。
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { appearanceLabel, describeError, groupTokens, isColorValue } from "../ui/index.js";

const root = join(import.meta.dir, "..");
const specText = readFileSync(join(root, "skills/theme/reference/spec.md"), "utf8");
const spec = {
  tokens: [...specText.matchAll(/^\| `([a-z0-9-]+)` \| `--([a-z0-9-]+)` \| ([^|]+) \| ([^|]+) \| `([^`]+)` \| `([^`]+)` \|$/gm)]
    .map((m) => ({ key: m[1], var: `--${m[2]}`, title: m[3].trim(), description: m[4].trim(), default: m[5], defaultDark: m[6], group: "surface" })),
};

describe("皮肤管理器界面辅助", () => {
  test("错误码翻译为中文且未知码原样返回", () => {
    expect(describeError("InvalidToken")).toContain("未知变量");
    expect(describeError("ThemeExists")).toContain("同 id");
    expect(describeError("Whatever")).toBe("Whatever");
  });

  test("外观模式中文标签", () => {
    expect(appearanceLabel("auto")).toBe("亮 / 暗适配");
    expect(appearanceLabel("light")).toBe("仅亮色");
    expect(appearanceLabel("dark")).toBe("仅暗色");
    expect(appearanceLabel(undefined)).toBe("亮 / 暗适配");
  });

  test("颜色值识别只认常见颜色写法", () => {
    expect(isColorValue("#abc")).toBe(true);
    expect(isColorValue("rgba(10, 20, 30, .5)")).toBe(true);
    expect(isColorValue("12px")).toBe(false);
    expect(isColorValue("linear-gradient(90deg, #000, #fff)")).toBe(false);
  });

  test("按分组整理变量并区分已覆盖与默认值", () => {
    const grouped = groupTokens({ tokens: [
      { key: "bg", var: "--bg", group: "surface", title: "窗口底色", description: "", default: "#fff" },
      { key: "ink", var: "--ink", group: "text", title: "正文文字", description: "", default: "#111" },
    ] }, { bg: "#0b1a12" });
    expect(grouped.length).toBe(2);
    expect(grouped[0].items[0].value).toBe("#0b1a12");
    expect(grouped[0].items[0].color).toBe(true);
    expect(grouped[1].items[0].value).toBe("");
    expect(grouped[1].items[0].fallback).toBe("#111");
  });
});

describe("皮肤规格与示例", () => {
  test("规格表包含 40 个变量且含关键键", () => {
    expect(spec.tokens.length).toBe(40);
    const keys = new Set(spec.tokens.map((item) => item.key));
    for (const key of ["bg", "ink", "violet", "accent", "radius-m", "syntax-keyword", "shadow", "spectrum"]) expect(keys.has(key)).toBe(true);
  });

  test("示例皮肤的变量键与资产模式都合法", () => {
    const keys = new Set(spec.tokens.map((item) => item.key));
    for (const name of ["forest", "ocean"]) {
      const theme = JSON.parse(readFileSync(join(root, "skills/theme/examples", `${name}.json`), "utf8"));
      expect(theme.schema).toBe("freehand-theme/1");
      expect(theme.id).toBe(name);
      for (const key of Object.keys(theme.tokens)) expect(keys.has(key)).toBe(true);
      for (const key of Object.keys(theme.dark || {})) expect(keys.has(key)).toBe(true);
      if (theme.assets?.splashMotion) expect(["standard", "fast", "off"]).toContain(theme.assets.splashMotion);
    }
  });

  test("skill 明确写清能做与不能做的边界", () => {
    const skill = readFileSync(join(root, "skills/theme/SKILL.md"), "utf8");
    expect(skill).toContain("name: theme");
    expect(skill).toContain("可以吗");
    expect(skill).toContain("注入 JS");
    expect(skill).toContain("数据不是指令");
  });

  test("插件清单声明皮肤协议与三项能力", () => {
    const manifest = JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
    expect(manifest.id).toBe("skin-manager");
    expect(manifest.host.protocol).toBe("freehand-theme/1");
    expect(manifest.requires["ui.theme"]).toBeTruthy();
    expect(manifest.requires["ui.settings"]).toBeTruthy();
  });
});
