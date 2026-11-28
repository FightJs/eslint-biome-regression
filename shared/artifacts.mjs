import { escapeHtml } from "./schema.mjs";

export function buildRegressionPackJson(report) {
  return JSON.stringify(report, null, 2) + "\n";
}

export function buildVerifyScript(report) {
  const payloadJson = JSON.stringify(report, null, 2);
  return `#!/usr/bin/env node
/**
 * Standalone ESLint -> Biome Semantic Regression Verifier
 * Generated from: ${report.title}
 * Expected ESLint: ${report.engines.eslint}
 * Expected Biome:  ${report.engines.biome}
 *
 * Run in any directory where eslint and @biomejs/biome are installed:
 *   node verify-regression.mjs
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const REPORT = ${payloadJson};

function resolveBiomeBinary() {
  const localBin = path.resolve(process.cwd(), "node_modules/.bin/biome");
  if (fs.existsSync(localBin)) return localBin;
  return "biome";
}

function classify(eslintStatus, biomeStatus) {
  if (eslintStatus === "unverified" || biomeStatus === "unverified") return "unverified";
  if (eslintStatus === "error" || biomeStatus === "error") return "error";
  if (eslintStatus === "report" && biomeStatus === "report") return "same-report";
  if (eslintStatus === "pass" && biomeStatus === "pass") return "same-pass";
  return "behavior-diff";
}

async function main() {
  const require = createRequire(path.resolve(process.cwd(), "package.json"));
  const { ESLint } = await import(require.resolve("eslint"));
  const eslintPkg = require("eslint/package.json");
  const biomeBin = resolveBiomeBinary();

  const verProbe = spawnSync(biomeBin, ["--version"], { encoding: "utf8" });
  if (verProbe.status !== 0) {
    throw new Error("Unable to execute Biome CLI (" + biomeBin + "): " + (verProbe.stderr || verProbe.error?.message));
  }
  const biomeVersionMatch = (verProbe.stdout || "").match(/Version:\\s*(\\S+)/);
  const actualBiomeVersion = biomeVersionMatch ? biomeVersionMatch[1] : "unknown";

  if (eslintPkg.version !== REPORT.engines.eslint) {
    throw new Error(\`ESLint version mismatch: expected \${REPORT.engines.eslint}, got \${eslintPkg.version}\`);
  }
  if (actualBiomeVersion !== REPORT.engines.biome) {
    throw new Error(\`Biome version mismatch: expected \${REPORT.engines.biome}, got \${actualBiomeVersion}\`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eb-verify-"));
  try {
    const eslintCfgPath = path.join(tmpDir, "eslint.config.mjs");
    const biomeCfgPath = path.join(tmpDir, "biome.json");
    fs.writeFileSync(eslintCfgPath, REPORT.configs.eslintConfigText, "utf8");
    fs.writeFileSync(biomeCfgPath, REPORT.configs.biomeConfigText, "utf8");

    const eslint = new ESLint({
      cwd: tmpDir,
      overrideConfigFile: eslintCfgPath,
      ignore: false
    });

    let verifiedCases = 0;
    for (const group of REPORT.rules) {
      for (const item of group.cases) {
        const caseFile = path.join(tmpDir, \`\${group.groupId}--\${item.caseId}.js\`);
        fs.writeFileSync(caseFile, item.code, "utf8");

        const [esResult] = await eslint.lintFiles([caseFile]);
        const esStatus = esResult.fatalErrorCount > 0 ? "error" : esResult.messages.length > 0 ? "report" : "pass";

        const bioRun = spawnSync(
          biomeBin,
          ["lint", "--config-path", biomeCfgPath, "--reporter=json", caseFile],
          { cwd: tmpDir, encoding: "utf8" }
        );
        let bioStatus = "error";
        if (bioRun.stdout && bioRun.stdout.trim().startsWith("{")) {
          const parsed = JSON.parse(bioRun.stdout);
          bioStatus = Array.isArray(parsed.diagnostics) && parsed.diagnostics.length > 0 ? "report" : "pass";
        }

        const comparison = classify(esStatus, bioStatus);
        assert.equal(esStatus, item.eslint.status, \`ESLint status mismatch on \${item.caseId}\`);
        assert.equal(bioStatus, item.biome.status, \`Biome status mismatch on \${item.caseId}\`);
        assert.equal(comparison, item.comparison, \`Verdict mismatch on \${item.caseId}\`);
        verifiedCases += 1;
      }
    }

    console.log(\`Verified \${verifiedCases} cases against ESLint \${eslintPkg.version} and Biome \${actualBiomeVersion} (preset: \${REPORT.preset}).\`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("Verification failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
`;
}

function verdictLabel(verdict) {
  switch (verdict) {
    case "behavior-diff":
      return "行为不同";
    case "same-report":
      return "一致报错";
    case "same-pass":
      return "一致放行";
    case "error":
      return "执行错误";
    default:
      return "未验证";
  }
}

function statusLabel(status) {
  switch (status) {
    case "report":
      return "报错";
    case "pass":
      return "放行";
    case "error":
      return "错误";
    default:
      return "未验证";
  }
}

export function buildOfflineHtml(report) {
  const rowsHtml = report.rules
    .map((group) => {
      const casesHtml = group.cases
        .map((c) => {
          const esDiag =
            c.eslint.diagnostics.length > 0
              ? c.eslint.diagnostics
                  .map((d) => `[${d.ruleId}] L${d.line}:${d.column} ${d.message}`)
                  .join("\n")
              : "放行（0 条诊断）";
          const bioDiag =
            c.biome.diagnostics.length > 0
              ? c.biome.diagnostics
                  .map((d) => `[${d.ruleId}] L${d.line}:${d.column} ${d.message}`)
                  .join("\n")
              : "放行（0 条诊断）";
          return `<tr>
            <td><strong>${escapeHtml(c.title)}</strong><div class="muted">${escapeHtml(c.caseId)}</div></td>
            <td><pre><code>${escapeHtml(c.code.trimEnd())}</code></pre></td>
            <td><span class="pill pill-${escapeHtml(c.eslint.status)}">${escapeHtml(statusLabel(c.eslint.status))} (${c.eslint.count})</span><pre class="diag">${escapeHtml(esDiag)}</pre></td>
            <td><span class="pill pill-${escapeHtml(c.biome.status)}">${escapeHtml(statusLabel(c.biome.status))} (${c.biome.count})</span><pre class="diag">${escapeHtml(bioDiag)}</pre></td>
            <td><span class="pill pill-${escapeHtml(c.comparison)}">${escapeHtml(verdictLabel(c.comparison))}</span><div class="muted">${escapeHtml(c.expectationNote)}</div></td>
          </tr>`;
        })
        .join("\n");

      return `<section class="card">
        <div class="group-head">
          <h2>${escapeHtml(group.eslintRule)} ↔ ${escapeHtml(group.biomeRule)}</h2>
          <span class="muted">参考：${escapeHtml(group.sourceLabel)}</span>
        </div>
        <p>${escapeHtml(group.whyItMatters)}</p>
        <p class="note">${escapeHtml(group.configAlignmentNote)}</p>
        <table>
          <thead>
            <tr>
              <th>用例</th>
              <th>最小 JS 片段</th>
              <th>ESLint ${escapeHtml(report.engines.eslint)}</th>
              <th>Biome ${escapeHtml(report.engines.biome)}</th>
              <th>语义对照</th>
            </tr>
          </thead>
          <tbody>${casesHtml}</tbody>
        </table>
      </section>`;
    })
    .join("\n");

  const ignoreRows =
    report.ignoreMatrix.length > 0
      ? report.ignoreMatrix
          .map(
            (p) => `<tr>
              <td><code>${escapeHtml(p.path)}</code></td>
              <td>${escapeHtml(p.eslint)}</td>
              <td>${escapeHtml(p.biome)}</td>
              <td>${escapeHtml(p.status)}</td>
              <td>${escapeHtml(p.note)}</td>
            </tr>`
          )
          .join("\n")
      : `<tr><td colspan="5">本次运行未传入显式忽略探测路径。</td></tr>`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(report.title)} - 离线审阅报告</title>
  <style>
    :root {
      --color-paper: oklch(96% 0.009 82);
      --color-paper-2: oklch(92% 0.012 82);
      --color-plate: oklch(99.5% 0.003 82);
      --color-ink: oklch(16% 0.006 60);
      --color-muted: oklch(43% 0.010 60);
      --color-rule: oklch(81% 0.012 80);
      --color-accent: oklch(53% 0.15 38);
      --color-accent-ink: oklch(99.5% 0.003 82);
      --color-report-bg: oklch(93% 0.032 28);
      --color-report-fg: oklch(40% 0.14 28);
      --color-pass-bg: oklch(93% 0.028 155);
      --color-pass-fg: oklch(33% 0.10 155);
      --color-error-bg: oklch(93% 0.038 18);
      --color-error-fg: oklch(38% 0.15 18);
      --color-unknown-bg: oklch(90% 0.010 80);
      --color-unknown-fg: oklch(30% 0.008 60);
    }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", sans-serif; margin: 0; padding: 24px; background: var(--color-paper); color: var(--color-ink); line-height: 1.55; }
    .wrap { max-width: 1200px; margin: 0 auto; }
    .card { background: var(--color-plate); border: 2px solid var(--color-ink); padding: 16px; margin-bottom: 24px; }
    h1 { font-size: 24px; margin: 0 0 8px; }
    h2 { font-size: 16px; margin: 0; }
    .meta { display: flex; flex-wrap: wrap; gap: 8px; font-size: 13px; color: var(--color-muted); }
    .badge { background: var(--color-paper-2); border: 1px solid var(--color-rule); padding: 4px 8px; font-variant-numeric: tabular-nums; }
    .summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); border-top: 2px solid var(--color-ink); border-bottom: 2px solid var(--color-ink); margin: 16px 0 24px; }
    .stat { padding: 12px 16px; border-right: 1px solid var(--color-rule); }
    .stat:last-child { border-right: none; }
    .stat strong { display: block; font-size: 24px; font-variant-numeric: tabular-nums; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
    th, td { border-bottom: 1px solid var(--color-rule); padding: 8px 12px; text-align: left; vertical-align: top; }
    th { border-bottom: 1px solid var(--color-ink); color: var(--color-muted); font-weight: 500; }
    pre { margin: 0; white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; background: var(--color-paper); padding: 8px; border: 1px solid var(--color-rule); }
    pre.diag { margin-top: 8px; background: var(--color-plate); }
    .muted { color: var(--color-muted); font-size: 12px; margin-top: 4px; }
    .note { background: var(--color-paper); border: 1px solid var(--color-rule); padding: 8px 12px; font-size: 13px; }
    .pill { display: inline-block; padding: 2px 8px; font-size: 12px; font-weight: 500; }
    .pill-behavior-diff { background: var(--color-accent); color: var(--color-accent-ink); }
    .pill-same-report, .pill-same-pass { background: var(--color-pass-bg); color: var(--color-pass-fg); }
    .pill-report { background: var(--color-report-bg); color: var(--color-report-fg); }
    .pill-pass { background: var(--color-pass-bg); color: var(--color-pass-fg); }
    .pill-error { background: var(--color-error-bg); color: var(--color-error-fg); }
    .pill-unverified { background: var(--color-unknown-bg); color: var(--color-unknown-fg); }
    .group-head { display: flex; justify-content: space-between; align-items: baseline; gap: 12px; flex-wrap: wrap; }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="card">
      <h1>${escapeHtml(report.title)}</h1>
      <div class="meta">
        <span class="badge">ESLint ${escapeHtml(report.engines.eslint)}</span>
        <span class="badge">Biome ${escapeHtml(report.engines.biome)}</span>
        <span class="badge">预设：${escapeHtml(report.preset)}</span>
        <span class="badge">生成时间：${escapeHtml(report.generatedAt)}</span>
      </div>
      <p class="muted">说明：自动判定仅标注「行为不同」，不代表目标引擎错误；未在本报告中的其他规则均为未验证。</p>
    </div>

    <div class="summary">
      <div class="stat"><span>已核验规则组</span><strong>${report.summary.ruleGroupCount}</strong></div>
      <div class="stat"><span>用例总数</span><strong>${report.summary.totalCases}</strong></div>
      <div class="stat"><span>行为不同</span><strong>${report.summary.behaviorDiffCount}</strong></div>
      <div class="stat"><span>行为一致</span><strong>${report.summary.sameReportCount + report.summary.samePassCount}</strong></div>
    </div>

    ${rowsHtml}

    <section class="card">
      <h2>显式相对路径忽略对照</h2>
      <p class="muted">仅对显式列出的相对路径询问真实引擎，不内置 glob 模拟器；无法明确区分时标记为 unknown。</p>
      <table>
        <thead>
          <tr><th>相对路径</th><th>ESLint</th><th>Biome</th><th>汇总状态</th><th>说明</th></tr>
        </thead>
        <tbody>${ignoreRows}</tbody>
      </table>
    </section>

    <section class="card">
      <h2>本地复验命令与边界</h2>
      <pre><code>${escapeHtml(report.rerunCommand)}</code></pre>
      <ul>
        ${report.boundaries.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
      </ul>
    </section>
  </div>
</body>
</html>
`;
}
