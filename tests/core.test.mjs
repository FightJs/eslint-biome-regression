import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildOfflineHtml,
  buildRegressionPackJson,
  buildVerifyScript
} from "../shared/artifacts.mjs";
import {
  MAX_REPORT_BYTES,
  classifyComparison,
  sanitizePathList,
  sanitizeRelativePath,
  validateReportJsonText
} from "../shared/schema.mjs";
import { runBaseline, runCustom, verifyReportFile } from "../runner.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

test("classifyComparison preserves truthful labels without blaming target", () => {
  assert.equal(classifyComparison("report", "pass"), "behavior-diff");
  assert.equal(classifyComparison("pass", "report"), "behavior-diff");
  assert.equal(classifyComparison("report", "report"), "same-report");
  assert.equal(classifyComparison("pass", "pass"), "same-pass");
  assert.equal(classifyComparison("error", "pass"), "error");
  assert.equal(classifyComparison("unverified", "pass"), "unverified");
});

test("sanitizeRelativePath and sanitizePathList reject unsafe paths", () => {
  assert.equal(sanitizeRelativePath("./src/app.js"), "src/app.js");
  assert.deepEqual(sanitizePathList(["src/a.js", "src/a.js", "dist/b.js"]), [
    "src/a.js",
    "dist/b.js"
  ]);
  assert.throws(() => sanitizeRelativePath("../secret.js"));
  assert.throws(() => sanitizeRelativePath("/etc/passwd"));
  assert.throws(() => sanitizeRelativePath("C:\\foo\\bar.js"));
  assert.throws(() => sanitizeRelativePath("src/\x00bad.js"));
  assert.throws(() =>
    sanitizePathList(Array.from({ length: 51 }, (_, i) => `src/f${i}.js`))
  );
});

test("validateReportJsonText rejects invalid shapes and oversized payloads", () => {
  const validRaw = fs.readFileSync(path.join(rootDir, "docs/baseline-default.json"), "utf8");
  const parsed = validateReportJsonText(validRaw);
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.rules.length, 4);

  assert.throws(() => validateReportJsonText("{bad json"));
  assert.throws(() => validateReportJsonText(JSON.stringify({ schemaVersion: 2 })));
  const huge = "x".repeat(MAX_REPORT_BYTES + 10);
  assert.throws(() => validateReportJsonText(huge));
});

test("real pinned engines produce expected diffs in default vs aligned presets", async () => {
  const def = await runBaseline("default");
  assert.equal(def.engines.eslint, "10.12.0");
  assert.equal(def.engines.biome, "2.5.15");
  assert.equal(def.summary.ruleGroupCount, 4);
  assert.equal(def.summary.totalCases, 16);
  assert.equal(def.summary.behaviorDiffCount, 8);

  const eqeqeqGroup = def.rules.find((r) => r.groupId === "eqeqeq");
  const eqNull = eqeqeqGroup.cases.find((c) => c.caseId === "eqeqeq-double-null");
  assert.equal(eqNull.eslint.status, "report");
  assert.equal(eqNull.biome.status, "pass");
  assert.equal(eqNull.comparison, "behavior-diff");

  assert.deepEqual(
    def.ignoreMatrix.map((i) => [i.path, i.status]),
    [
      ["src/app.js", "both-checked"],
      ["dist/bundle.js", "both-ignored"],
      ["vendor/legacy.js", "only-eslint-ignores"]
    ]
  );

  const aligned = await runBaseline("aligned");
  assert.equal(aligned.summary.behaviorDiffCount, 2);
  const alignedEqNull = aligned.rules
    .find((r) => r.groupId === "eqeqeq")
    .cases.find((c) => c.caseId === "eqeqeq-double-null");
  assert.equal(alignedEqNull.comparison, "same-report");
});

test("verifyReportFile passes on valid baseline and fails on tampered verdict or engine mismatch", async () => {
  const ok = await verifyReportFile(path.join(rootDir, "docs/baseline-default.json"));
  assert.equal(ok.verifiedCases, 16);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eb-test-verify-"));
  try {
    const raw = JSON.parse(
      fs.readFileSync(path.join(rootDir, "docs/baseline-default.json"), "utf8")
    );
    const tampered = structuredClone(raw);
    tampered.rules[0].cases[0].eslint.status = "pass";
    const tamperedPath = path.join(tmpDir, "tampered.json");
    fs.writeFileSync(tamperedPath, JSON.stringify(tampered), "utf8");
    await assert.rejects(() => verifyReportFile(tamperedPath));

    const wrongEngine = structuredClone(raw);
    wrongEngine.engines.biome = "9.9.9";
    const wrongEnginePath = path.join(tmpDir, "wrong-engine.json");
    fs.writeFileSync(wrongEnginePath, JSON.stringify(wrongEngine), "utf8");
    await assert.rejects(() => verifyReportFile(wrongEnginePath));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("custom runner executes user configs and handles explicit existing vs missing paths", async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eb-test-custom-"));
  try {
    const esPath = path.join(tmpDir, "eslint.config.mjs");
    const bioPath = path.join(tmpDir, "biome.json");
    fs.writeFileSync(
      esPath,
      `export default [
        { ignores: ["ignored/**"] },
        { languageOptions: { ecmaVersion: 2024, sourceType: "module" }, rules: { eqeqeq: "error" } }
      ];\n`
    );
    fs.writeFileSync(
      bioPath,
      JSON.stringify({
        files: { includes: ["**", "!ignored/**"] },
        linter: {
          enabled: true,
          rules: {
            recommended: false,
            suspicious: { noDoubleEquals: { level: "error", options: { ignoreNull: false } } }
          }
        }
      })
    );
    fs.mkdirSync(path.join(tmpDir, "src"));
    fs.mkdirSync(path.join(tmpDir, "ignored"));
    fs.writeFileSync(path.join(tmpDir, "src/ok.js"), "const a = 1;\n");
    fs.writeFileSync(path.join(tmpDir, "ignored/skip.js"), "const b = 2;\n");

    const report = await runCustom({
      eslintConfigPath: esPath,
      biomeConfigPath: bioPath,
      paths: ["src/ok.js", "ignored/skip.js", "missing/file.js"]
    });
    assert.equal(report.preset, "custom");
    assert.equal(report.ignoreMatrix[0].status, "both-checked");
    assert.equal(report.ignoreMatrix[1].status, "both-ignored");
    assert.equal(report.ignoreMatrix[2].biome, "unknown");
    assert.equal(report.ignoreMatrix[2].status, "unknown");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("offline HTML escapes XSS payloads and exported verify script runs standalone", () => {
  const base = JSON.parse(
    fs.readFileSync(path.join(rootDir, "docs/baseline-default.json"), "utf8")
  );
  const injected = structuredClone(base);
  injected.title = 'Report <script>alert("xss")</script>';
  injected.rules[0].cases[0].title = '<img src=x onerror="alert(1)">';

  const html = buildOfflineHtml(injected);
  assert.ok(!html.includes('<script>alert("xss")</script>'));
  assert.ok(!html.includes('<img src=x onerror="alert(1)">'));
  assert.ok(html.includes("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;"));
  assert.ok(!/<script|<link\s+rel="stylesheet"\s+href="http/i.test(html));

  const jsonPack = buildRegressionPackJson(base);
  assert.equal(validateReportJsonText(jsonPack).summary.totalCases, 16);

  const script = buildVerifyScript(base);
  const tmpScript = path.join(os.tmpdir(), `verify-standalone-${Date.now()}.mjs`);
  fs.writeFileSync(tmpScript, script, "utf8");
  try {
    const res = spawnSync(process.execPath, [tmpScript], {
      cwd: rootDir,
      encoding: "utf8"
    });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    assert.match(res.stdout, /Verified 16 cases against ESLint 10\.12\.0 and Biome 2\.5\.15/);
  } finally {
    fs.rmSync(tmpScript, { force: true });
  }
});
