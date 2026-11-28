#!/usr/bin/env node
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  DEFAULT_IGNORE_PROBE_PATHS,
  RULE_GROUPS,
  buildPresetConfigs
} from "./shared/fixtures.mjs";
import {
  classifyComparison,
  classifyIgnorePair,
  sanitizePathList,
  validateReportJsonText
} from "./shared/schema.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

function resolveBiomeBinary() {
  const localBin = path.resolve(__dirname, "node_modules/.bin/biome");
  if (fs.existsSync(localBin)) {
    return localBin;
  }
  return "biome";
}

function getEngineVersions(biomeBin) {
  const eslintPkg = require("eslint/package.json");
  const bioProbe = spawnSync(biomeBin, ["--version"], { encoding: "utf8" });
  if (bioProbe.status !== 0) {
    throw new Error(
      `Failed to invoke Biome CLI (${biomeBin}): ${bioProbe.stderr || bioProbe.error?.message || "unknown error"}`
    );
  }
  const match = (bioProbe.stdout || "").match(/Version:\s*(\S+)/);
  if (!match) {
    throw new Error(`Unexpected biome --version output: ${bioProbe.stdout}`);
  }
  return {
    eslint: eslintPkg.version,
    biome: match[1]
  };
}

function formatBiomeDiagnostic(diag) {
  const rawCategory = typeof diag.category === "string" ? diag.category : "biome";
  const ruleId = rawCategory.startsWith("lint/") ? rawCategory.slice(5) : rawCategory;
  const severity =
    diag.severity === "warning" ? "warning" : diag.severity === "information" ? "info" : "error";
  const line = diag.location?.start?.line ?? 1;
  const column = diag.location?.start?.column ?? 1;
  const message = typeof diag.message === "string" ? diag.message : "Biome diagnostic";
  return { ruleId, message, line, column, severity };
}

function runBiomeOnFile(biomeBin, configPath, targetFile, cwd) {
  const res = spawnSync(
    biomeBin,
    ["lint", "--config-path", configPath, "--reporter=json", targetFile],
    { cwd, encoding: "utf8" }
  );

  const stdout = (res.stdout || "").trim();
  const stderr = (res.stderr || "").trim();

  if (!stdout.startsWith("{")) {
    return {
      status: "error",
      count: 0,
      diagnostics: [],
      errorMessage: stderr || res.error?.message || `Biome exited ${res.status} without JSON output`
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch (err) {
    return {
      status: "error",
      count: 0,
      diagnostics: [],
      errorMessage: `Invalid Biome JSON output: ${err instanceof Error ? err.message : String(err)}`
    };
  }

  const diagnostics = Array.isArray(parsed.diagnostics)
    ? parsed.diagnostics.map(formatBiomeDiagnostic)
    : [];

  const hasFatal = diagnostics.some(
    (d) => d.ruleId === "configuration" || d.ruleId === "internalError/io" || d.ruleId === "parse"
  );
  if (hasFatal) {
    return {
      status: "error",
      count: diagnostics.length,
      diagnostics,
      errorMessage: diagnostics.map((d) => `${d.ruleId}: ${d.message}`).join("; ")
    };
  }

  return {
    status: diagnostics.length > 0 ? "report" : "pass",
    count: diagnostics.length,
    diagnostics
  };
}

async function runEslintOnCode(eslint, filePath, code, useFile) {
  try {
    const results = useFile
      ? await eslint.lintFiles([filePath])
      : await eslint.lintText(code, { filePath });
    const first = results[0];
    if (!first) {
      return {
        status: "error",
        count: 0,
        diagnostics: [],
        errorMessage: "ESLint returned no result object."
      };
    }
    const diagnostics = first.messages.map((m) => ({
      ruleId: m.ruleId || "eslint/fatal",
      message: m.message,
      line: m.line ?? 1,
      column: m.column ?? 1,
      severity: m.severity === 1 ? "warning" : "error"
    }));
    if (first.fatalErrorCount > 0) {
      return {
        status: "error",
        count: diagnostics.length,
        diagnostics,
        errorMessage: diagnostics.map((d) => d.message).join("; ")
      };
    }
    return {
      status: diagnostics.length > 0 ? "report" : "pass",
      count: diagnostics.length,
      diagnostics
    };
  } catch (err) {
    return {
      status: "error",
      count: 0,
      diagnostics: [],
      errorMessage: err instanceof Error ? err.message : String(err)
    };
  }
}

function summarizeRules(rules) {
  let totalCases = 0;
  let behaviorDiffCount = 0;
  let sameReportCount = 0;
  let samePassCount = 0;
  let errorCount = 0;
  let unverifiedCount = 0;

  for (const group of rules) {
    for (const item of group.cases) {
      totalCases += 1;
      if (item.comparison === "behavior-diff") behaviorDiffCount += 1;
      else if (item.comparison === "same-report") sameReportCount += 1;
      else if (item.comparison === "same-pass") samePassCount += 1;
      else if (item.comparison === "error") errorCount += 1;
      else unverifiedCount += 1;
    }
  }

  return {
    ruleGroupCount: rules.length,
    totalCases,
    behaviorDiffCount,
    sameReportCount,
    samePassCount,
    errorCount,
    unverifiedCount
  };
}

function probeBiomeIgnore(biomeBin, configPath, targetFile, cwd) {
  const res = spawnSync(
    biomeBin,
    ["lint", "--config-path", configPath, "--reporter=json", targetFile],
    { cwd, encoding: "utf8" }
  );
  const stdout = (res.stdout || "").trim();
  const stderr = res.stderr || "";
  if (!stdout.startsWith("{")) {
    return { side: "unknown", note: "Biome 未返回可解析的 JSON 摘要，记为 unknown。" };
  }
  try {
    const parsed = JSON.parse(stdout);
    const processed = (parsed.summary?.unchanged ?? 0) + (parsed.summary?.changed ?? 0);
    if (processed === 0 && stderr.includes("ignored")) {
      return { side: "ignored", note: "Biome CLI 明确报告该路径被配置忽略。" };
    }
    if (processed >= 1) {
      return { side: "checked", note: "Biome CLI 实际处理了该文件（processed >= 1）。" };
    }
    return { side: "unknown", note: "Biome 处理文件数为 0 且未显式声明忽略，保守记为 unknown。" };
  } catch {
    return { side: "unknown", note: "Biome JSON 解析失败，记为 unknown。" };
  }
}

export async function runBaseline(preset = "default") {
  if (preset !== "default" && preset !== "aligned") {
    throw new Error(`Invalid preset "${preset}". Expected "default" or "aligned".`);
  }

  const { ESLint } = await import("eslint");
  const biomeBin = resolveBiomeBinary();
  const engines = getEngineVersions(biomeBin);
  const { eslintRules, eslintConfigText, biomeConfigObj, biomeConfigText } =
    buildPresetConfigs(preset);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `eb-baseline-${preset}-`));
  try {
    const eslintCfgPath = path.join(tmpDir, "eslint.config.mjs");
    const biomeCfgPath = path.join(tmpDir, "biome.json");
    fs.writeFileSync(eslintCfgPath, eslintConfigText, "utf8");
    fs.writeFileSync(biomeCfgPath, biomeConfigText, "utf8");

    const eslint = new ESLint({
      cwd: tmpDir,
      overrideConfigFile: eslintCfgPath,
      ignore: false
    });

    const rules = [];
    for (const group of RULE_GROUPS) {
      const cases = [];
      for (const item of group.cases) {
        const caseFile = path.join(tmpDir, "cases", `${group.groupId}--${item.caseId}.js`);
        fs.mkdirSync(path.dirname(caseFile), { recursive: true });
        fs.writeFileSync(caseFile, item.code, "utf8");

        const esOutcome = await runEslintOnCode(eslint, caseFile, item.code, true);
        const bioOutcome = runBiomeOnFile(biomeBin, biomeCfgPath, caseFile, tmpDir);
        const comparison = classifyComparison(esOutcome.status, bioOutcome.status);

        cases.push({
          caseId: item.caseId,
          title: item.title,
          code: item.code,
          expectationNote: item.expectationNote,
          eslint: esOutcome,
          biome: bioOutcome,
          comparison
        });
      }

      const biomeRuleKey = group.biomeRule.split("/")[1];
      const biomeDomain = group.biomeRule.split("/")[0];
      rules.push({
        groupId: group.groupId,
        eslintRule: group.eslintRule,
        biomeRule: group.biomeRule,
        sourceUrl: group.sourceUrl,
        sourceLabel: group.sourceLabel,
        whyItMatters: group.whyItMatters,
        configAlignmentNote: group.configAlignmentNote,
        eslintConfigSummary: JSON.stringify(eslintRules[group.eslintRule]),
        biomeConfigSummary: JSON.stringify(biomeConfigObj.linter.rules[biomeDomain][biomeRuleKey]),
        cases
      });
    }

    const eslintIgnoreProbe = new ESLint({
      cwd: tmpDir,
      overrideConfigFile: eslintCfgPath
    });
    const ignoreMatrix = [];
    for (const relPath of DEFAULT_IGNORE_PROBE_PATHS) {
      const fullPath = path.join(tmpDir, relPath);
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, "const probe = 1;\n", "utf8");

      const esIgnored = await eslintIgnoreProbe.isPathIgnored(fullPath);
      const esSide = esIgnored ? "ignored" : "checked";
      const bioProbe = probeBiomeIgnore(biomeBin, biomeCfgPath, fullPath, tmpDir);
      const status = classifyIgnorePair(esSide, bioProbe.side);

      ignoreMatrix.push({
        path: relPath,
        eslint: esSide,
        biome: bioProbe.side,
        status,
        note: `ESLint: ${esSide === "ignored" ? "isPathIgnored=true" : "isPathIgnored=false"}; ${bioProbe.note}`
      });
    }

    return {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      preset,
      title:
        preset === "aligned"
          ? "ESLint → Biome 四组规则配置对齐对照"
          : "ESLint → Biome 四组规则默认迁移基线",
      engines,
      configs: {
        eslintConfigText,
        biomeConfigText
      },
      summary: summarizeRules(rules),
      rules,
      ignoreMatrix,
      rerunCommand:
        preset === "aligned"
          ? "node runner.mjs baseline --preset aligned --out src/data/baseline-aligned.json"
          : "npm run verify -- docs/baseline-default.json",
      boundaries: [
        "仅覆盖 4 组原生 JavaScript 规则，未验证其余规则，不能推出 100% 兼容。",
        "自动判定仅区分「行为不同」与「行为一致」，不将单侧差异直接判为目标引擎缺陷。",
        "浏览器端只审阅导出的 JSON 报告，不执行任意用户 JS 配置或自建 glob 模拟器。"
      ]
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

export async function runCustom({ eslintConfigPath, biomeConfigPath, paths = [] }) {
  const eslintAbs = path.resolve(eslintConfigPath);
  const biomeAbs = path.resolve(biomeConfigPath);
  if (!fs.existsSync(eslintAbs)) {
    throw new Error(`ESLint config file not found: ${eslintAbs}`);
  }
  if (!fs.existsSync(biomeAbs)) {
    throw new Error(`Biome config file not found: ${biomeAbs}`);
  }

  const cleanPaths = sanitizePathList(paths);
  const { ESLint } = await import("eslint");
  const biomeBin = resolveBiomeBinary();
  const engines = getEngineVersions(biomeBin);

  const eslintConfigText = fs.readFileSync(eslintAbs, "utf8");
  const biomeConfigText = fs.readFileSync(biomeAbs, "utf8");
  const eslintCwd = path.dirname(eslintAbs);
  const biomeCwd = path.dirname(biomeAbs);

  const eslint = new ESLint({
    cwd: eslintCwd,
    overrideConfigFile: eslintAbs,
    ignore: false
  });

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "eb-custom-"));
  try {
    const rules = [];
    for (const group of RULE_GROUPS) {
      const cases = [];
      for (const item of group.cases) {
        const virtualEsFile = path.join(eslintCwd, `__regression_probe_${item.caseId}__.js`);
        const tmpBioFile = path.join(workDir, `${group.groupId}--${item.caseId}.js`);
        fs.writeFileSync(tmpBioFile, item.code, "utf8");

        const esOutcome = await runEslintOnCode(eslint, virtualEsFile, item.code, false);
        const bioOutcome = runBiomeOnFile(biomeBin, biomeAbs, tmpBioFile, workDir);
        const comparison = classifyComparison(esOutcome.status, bioOutcome.status);

        cases.push({
          caseId: item.caseId,
          title: item.title,
          code: item.code,
          expectationNote: item.expectationNote,
          eslint: esOutcome,
          biome: bioOutcome,
          comparison
        });
      }

      rules.push({
        groupId: group.groupId,
        eslintRule: group.eslintRule,
        biomeRule: group.biomeRule,
        sourceUrl: group.sourceUrl,
        sourceLabel: group.sourceLabel,
        whyItMatters: group.whyItMatters,
        configAlignmentNote: group.configAlignmentNote,
        eslintConfigSummary: "来自用户 ESLint 配置",
        biomeConfigSummary: "来自用户 Biome 配置",
        cases
      });
    }

    const eslintIgnoreProbe = new ESLint({
      cwd: eslintCwd,
      overrideConfigFile: eslintAbs
    });
    const ignoreMatrix = [];
    for (const relPath of cleanPaths) {
      let esSide = "unknown";
      let esNote = "";
      try {
        const esIgnored = await eslintIgnoreProbe.isPathIgnored(path.join(eslintCwd, relPath));
        esSide = esIgnored ? "ignored" : "checked";
        esNote = `ESLint: isPathIgnored=${esIgnored}`;
      } catch (err) {
        esNote = `ESLint 忽略检查失败: ${err instanceof Error ? err.message : String(err)}`;
      }

      const biomeTarget = path.join(biomeCwd, relPath);
      let bioSide = "unknown";
      let bioNote = "目标路径不在 Biome 配置目录下或不是普通文件，不写临时文件也不模拟 glob，保守记为 unknown。";
      if (fs.existsSync(biomeTarget) && fs.statSync(biomeTarget).isFile()) {
        const bioProbe = probeBiomeIgnore(biomeBin, biomeAbs, biomeTarget, biomeCwd);
        bioSide = bioProbe.side;
        bioNote = bioProbe.note;
      }

      ignoreMatrix.push({
        path: relPath,
        eslint: esSide,
        biome: bioSide,
        status: classifyIgnorePair(esSide, bioSide),
        note: `${esNote}; ${bioNote}`
      });
    }

    return {
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      preset: "custom",
      title: "本地配置 ESLint → Biome 语义回归报告",
      engines,
      configs: {
        eslintConfigText,
        biomeConfigText
      },
      summary: summarizeRules(rules),
      rules,
      ignoreMatrix,
      rerunCommand: `node runner.mjs custom --eslint-config ${eslintConfigPath} --biome-config ${biomeConfigPath}${
        cleanPaths.length > 0 ? ` --paths ${cleanPaths.join(",")}` : ""
      }`,
      boundaries: [
        "本报告在本地 Node CLI 中使用用户真实配置文件运行四组固定 JS 用例。",
        "其余未覆盖规则保持未验证；显式路径若不在配置目录内则按 unknown 记录。"
      ]
    };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

export async function verifyReportFile(reportPath) {
  const absPath = path.resolve(reportPath);
  const raw = fs.readFileSync(absPath, "utf8");
  const report = validateReportJsonText(raw);

  const { ESLint } = await import("eslint");
  const biomeBin = resolveBiomeBinary();
  const actualEngines = getEngineVersions(biomeBin);

  assert.equal(
    actualEngines.eslint,
    report.engines.eslint,
    `ESLint version mismatch: report requires ${report.engines.eslint}, installed ${actualEngines.eslint}`
  );
  assert.equal(
    actualEngines.biome,
    report.engines.biome,
    `Biome version mismatch: report requires ${report.engines.biome}, installed ${actualEngines.biome}`
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eb-verify-cli-"));
  try {
    const eslintCfgPath = path.join(tmpDir, "eslint.config.mjs");
    const biomeCfgPath = path.join(tmpDir, "biome.json");
    fs.writeFileSync(eslintCfgPath, report.configs.eslintConfigText, "utf8");
    fs.writeFileSync(biomeCfgPath, report.configs.biomeConfigText, "utf8");

    const eslint = new ESLint({
      cwd: tmpDir,
      overrideConfigFile: eslintCfgPath,
      ignore: false
    });

    let verifiedCases = 0;
    for (const group of report.rules) {
      for (const item of group.cases) {
        const caseFile = path.join(tmpDir, `${group.groupId}--${item.caseId}.js`);
        fs.writeFileSync(caseFile, item.code, "utf8");

        const esOutcome = await runEslintOnCode(eslint, caseFile, item.code, true);
        const bioOutcome = runBiomeOnFile(biomeBin, biomeCfgPath, caseFile, tmpDir);
        const comparison = classifyComparison(esOutcome.status, bioOutcome.status);

        assert.equal(
          esOutcome.status,
          item.eslint.status,
          `ESLint status mismatch on ${item.caseId}: expected ${item.eslint.status}, got ${esOutcome.status}`
        );
        assert.equal(
          bioOutcome.status,
          item.biome.status,
          `Biome status mismatch on ${item.caseId}: expected ${item.biome.status}, got ${bioOutcome.status}`
        );
        assert.equal(
          comparison,
          item.comparison,
          `Comparison mismatch on ${item.caseId}: expected ${item.comparison}, got ${comparison}`
        );
        verifiedCases += 1;
      }
    }

    return {
      verifiedCases,
      engines: actualEngines,
      preset: report.preset
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  const flags = {};
  const positional = [];
  for (let i = 0; i < rest.length; i += 1) {
    const token = rest[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = rest[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = "true";
      }
    } else {
      positional.push(token);
    }
  }
  return { command, flags, positional };
}

function writeOutput(report, outPath) {
  const json = JSON.stringify(report, null, 2) + "\n";
  if (outPath) {
    const absOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, json, "utf8");
    console.log(`Wrote regression report (${report.summary.totalCases} cases, ${report.summary.behaviorDiffCount} diffs) -> ${outPath}`);
  } else {
    process.stdout.write(json);
  }
}

async function cliMain() {
  const { command, flags, positional } = parseCliArgs(process.argv.slice(2));
  if (command === "baseline") {
    const report = await runBaseline(flags.preset || "default");
    writeOutput(report, flags.out);
    return;
  }
  if (command === "custom") {
    if (!flags["eslint-config"] || !flags["biome-config"]) {
      throw new Error("Usage: node runner.mjs custom --eslint-config <path> --biome-config <path> [--paths p1,p2] [--out <path>]");
    }
    const paths = flags.paths
      ? flags.paths
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];
    const report = await runCustom({
      eslintConfigPath: flags["eslint-config"],
      biomeConfigPath: flags["biome-config"],
      paths
    });
    writeOutput(report, flags.out);
    return;
  }
  if (command === "verify") {
    const target = positional[0] || flags.report;
    if (!target) {
      throw new Error("Usage: node runner.mjs verify <report.json>");
    }
    const res = await verifyReportFile(target);
    console.log(
      `Verified ${res.verifiedCases} cases against ESLint ${res.engines.eslint} and Biome ${res.engines.biome} (preset: ${res.preset}).`
    );
    return;
  }

  throw new Error(
    "Unknown command. Use: baseline | custom | verify"
  );
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  cliMain().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
