import baselineAlignedRaw from "./data/baseline-aligned.json";
import baselineDefaultRaw from "./data/baseline-default.json";
import {
  buildOfflineHtml,
  buildRegressionPackJson,
  buildVerifyScript
} from "../shared/artifacts.mjs";
import {
  escapeHtml,
  validateReport,
  validateReportJsonText
} from "../shared/schema.mjs";
import type {
  CaseResult,
  ComparisonVerdict,
  EngineCaseOutcome,
  IgnorePairStatus,
  RegressionReport,
  RuleGroupResult
} from "./types";

type VerdictFilter = "all" | "diff" | "same";

const defaultReport = validateReport(baselineDefaultRaw);
const alignedReport = validateReport(baselineAlignedRaw);

interface AppState {
  report: RegressionReport;
  activePreset: "default" | "aligned" | "imported";
  selectedGroupId: string;
  selectedCaseId: string;
  verdictFilter: VerdictFilter;
  groupFilter: string;
  bannerMessage: string;
  bannerError: boolean;
}

const initialFirstCase = findFirstDiffCase(defaultReport) ?? {
  groupId: defaultReport.rules[0].groupId,
  caseId: defaultReport.rules[0].cases[0].caseId
};

const state: AppState = {
  report: defaultReport,
  activePreset: "default",
  selectedGroupId: initialFirstCase.groupId,
  selectedCaseId: initialFirstCase.caseId,
  verdictFilter: "all",
  groupFilter: "all",
  bannerMessage:
    "当前显示由真实 ESLint 10.12.0 与 Biome 2.5.15 生成的默认迁移基线报告；可在左侧选择用例或导入本地跑出的 JSON。",
  bannerError: false
};

function findFirstDiffCase(
  report: RegressionReport
): { groupId: string; caseId: string } | null {
  for (const g of report.rules) {
    for (const c of g.cases) {
      if (c.comparison === "behavior-diff") {
        return { groupId: g.groupId, caseId: c.caseId };
      }
    }
  }
  return null;
}

function verdictText(verdict: ComparisonVerdict): string {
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

function outcomeText(outcome: EngineCaseOutcome): string {
  switch (outcome.status) {
    case "report":
      return `报错 (${outcome.count})`;
    case "pass":
      return "放行";
    case "error":
      return "错误";
    default:
      return "未验证";
  }
}

function ignoreStatusText(status: IgnorePairStatus): string {
  switch (status) {
    case "both-checked":
      return "两边均检查";
    case "both-ignored":
      return "两边均忽略";
    case "only-eslint-ignores":
      return "仅 ESLint 忽略";
    case "only-biome-ignores":
      return "仅 Biome 忽略";
    default:
      return "unknown（未判定）";
  }
}

function formatDiagnostics(outcome: EngineCaseOutcome): string {
  if (outcome.status === "error" && outcome.errorMessage) {
    return `执行异常：${outcome.errorMessage}`;
  }
  if (outcome.diagnostics.length === 0) {
    return outcome.status === "pass" ? "放行（0 条诊断）" : "无诊断信息";
  }
  return outcome.diagnostics
    .map((d) => `[${d.ruleId}] L${d.line}:${d.column} (${d.severity}) ${d.message}`)
    .join("\n");
}

function formatInlineCode(text: string): string {
  return escapeHtml(text).replace(/`([^`]+)`/g, '<code class="inline-code">$1</code>');
}

function renderCodeLines(code: string): string {
  const lines = code.replace(/\n$/, "").split("\n");
  return lines
    .map(
      (line, idx) =>
        `<div class="code-line"><span class="line-num">${idx + 1}</span><span>${escapeHtml(line)}</span></div>`
    )
    .join("");
}

function matchesVerdictFilter(c: CaseResult, filter: VerdictFilter): boolean {
  if (filter === "diff") return c.comparison === "behavior-diff";
  if (filter === "same") {
    return c.comparison === "same-report" || c.comparison === "same-pass";
  }
  return true;
}

function findSelectedSelection(): {
  group: RuleGroupResult;
  item: CaseResult;
} {
  for (const g of state.report.rules) {
    if (g.groupId === state.selectedGroupId) {
      const found = g.cases.find((c) => c.caseId === state.selectedCaseId);
      if (found) return { group: g, item: found };
    }
  }
  const firstGroup = state.report.rules[0];
  return { group: firstGroup, item: firstGroup.cases[0] };
}

function triggerDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function copyText(text: string, label: string): void {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    navigator.clipboard
      .writeText(text)
      .then(() => {
        state.bannerMessage = `已复制${label}。`;
        state.bannerError = false;
        render();
      })
      .catch(() => {
        state.bannerMessage = `未能自动写入剪贴板，请手动复制${label}。`;
        state.bannerError = false;
        render();
      });
  } else {
    state.bannerMessage = `当前环境不支持剪贴板 API，请手动复制${label}。`;
    state.bannerError = false;
    render();
  }
}

function switchReport(
  report: RegressionReport,
  preset: AppState["activePreset"],
  message: string
): void {
  state.report = report;
  state.activePreset = preset;
  state.verdictFilter = "all";
  state.groupFilter = "all";
  const pick = findFirstDiffCase(report) ?? {
    groupId: report.rules[0].groupId,
    caseId: report.rules[0].cases[0].caseId
  };
  state.selectedGroupId = pick.groupId;
  state.selectedCaseId = pick.caseId;
  state.bannerMessage = message;
  state.bannerError = false;
  render();
}

function render(): void {
  const root = document.getElementById("app");
  if (!root) return;

  const { report } = state;
  const { group: activeGroup, item: activeCase } = findSelectedSelection();
  const sameTotal = report.summary.sameReportCount + report.summary.samePassCount;

  const filteredGroups = report.rules
    .filter((g) => state.groupFilter === "all" || g.groupId === state.groupFilter)
    .map((g) => ({
      ...g,
      cases: g.cases.filter((c) => matchesVerdictFilter(c, state.verdictFilter))
    }))
    .filter((g) => g.cases.length > 0);

  const matrixHtml =
    filteredGroups.length > 0
      ? filteredGroups
          .map((g) => {
            const rows = g.cases
              .map((c) => {
                const isSelected =
                  g.groupId === activeGroup.groupId && c.caseId === activeCase.caseId;
                return `<li class="matrix-row ${isSelected ? "is-selected" : ""}" role="button" tabindex="0" data-group="${escapeHtml(g.groupId)}" data-case="${escapeHtml(c.caseId)}">
                  <div>
                    <div class="case-title">${escapeHtml(c.title)}</div>
                    <div class="case-id">${escapeHtml(c.caseId)}</div>
                  </div>
                  <div class="row-pills">
                    <span class="pill pill-${escapeHtml(c.eslint.status)}">ESLint ${escapeHtml(outcomeText(c.eslint))}</span>
                    <span class="pill pill-${escapeHtml(c.biome.status)}">Biome ${escapeHtml(outcomeText(c.biome))}</span>
                    <span class="pill pill-${escapeHtml(c.comparison)}">${escapeHtml(verdictText(c.comparison))}</span>
                  </div>
                </li>`;
              })
              .join("");

            return `<section class="group-section">
              <div class="group-header">
                <span class="group-title">${escapeHtml(g.eslintRule)} ↔ ${escapeHtml(g.biomeRule)}</span>
                <a class="group-source" href="${escapeHtml(g.sourceUrl)}" target="_blank" rel="noreferrer">${escapeHtml(g.sourceLabel)}</a>
              </div>
              <ul class="matrix-list">${rows}</ul>
            </section>`;
          })
          .join("")
      : `<div class="empty-state">当前筛选条件下没有匹配用例。</div>`;

  const ignoreRowsHtml =
    report.ignoreMatrix.length > 0
      ? report.ignoreMatrix
          .map(
            (p) => `<tr>
              <td><code>${escapeHtml(p.path)}</code></td>
              <td><span class="pill pill-${escapeHtml(p.eslint === "checked" ? "pass" : p.eslint === "ignored" ? "behavior-diff" : "unknown")}">${escapeHtml(p.eslint)}</span></td>
              <td><span class="pill pill-${escapeHtml(p.biome === "checked" ? "pass" : p.biome === "ignored" ? "behavior-diff" : "unknown")}">${escapeHtml(p.biome)}</span></td>
              <td>${escapeHtml(ignoreStatusText(p.status))}</td>
              <td>${escapeHtml(p.note)}</td>
            </tr>`
          )
          .join("")
      : `<tr><td colspan="5" class="empty-state">当前报告未附带显式忽略探测路径。</td></tr>`;

  root.innerHTML = `
    <div class="page">
      <header class="topbar">
        <div class="title-block">
          <h1>ESLint → Biome 语义回归资产</h1>
          <p class="subtitle">用固定版本的正反例与本地真实引擎结果审阅迁移行为变化；规则名字看似对应，不代表接受与报错边界一致。</p>
        </div>
        <div class="meta-badges">
          <span class="badge">ESLint ${escapeHtml(report.engines.eslint)}</span>
          <span class="badge">Biome ${escapeHtml(report.engines.biome)}</span>
          <span class="badge">预设：${escapeHtml(report.preset)}</span>
          <a class="btn" href="https://github.com/FightJs/eslint-biome-regression" target="_blank" rel="noreferrer">GitHub 仓库</a>
        </div>
      </header>

      <div class="toolbar">
        <div class="btn-group">
          <button type="button" class="btn ${state.activePreset === "default" ? "btn-active" : ""}" id="btn-preset-default">默认迁移基线</button>
          <button type="button" class="btn ${state.activePreset === "aligned" ? "btn-active" : ""}" id="btn-preset-aligned">配置对齐对照</button>
          <label class="btn file-label">
            导入本地报告 JSON
            <input type="file" id="input-import-json" class="file-input" accept=".json,application/json" />
          </label>
        </div>
        <div class="btn-group">
          <button type="button" class="btn btn-primary" id="btn-dl-json">下载回归包 JSON</button>
          <button type="button" class="btn" id="btn-dl-verify">下载独立复验脚本</button>
          <button type="button" class="btn" id="btn-dl-html">下载离线 HTML 报告</button>
        </div>
      </div>

      <div class="status-banner ${state.bannerError ? "is-error" : ""}" id="status-banner">
        <span>${escapeHtml(state.bannerMessage)}</span>
        <span class="case-id">生成于 ${escapeHtml(report.generatedAt)}</span>
      </div>

      <section class="summary-grid">
        <div class="stat-card">
          <div class="stat-label">已核验规则组</div>
          <div class="stat-value">${report.summary.ruleGroupCount}</div>
          <div class="stat-note">共 ${report.summary.totalCases} 个 JS 正反例</div>
        </div>
        <div class="stat-card ${report.summary.behaviorDiffCount > 0 ? "is-warn" : ""}">
          <div class="stat-label">行为不同用例</div>
          <div class="stat-value">${report.summary.behaviorDiffCount}</div>
          <div class="stat-note">自动判定仅标「行为不同」，不判目标错误</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">行为一致用例</div>
          <div class="stat-value">${sameTotal}</div>
          <div class="stat-note">一致报错 ${report.summary.sameReportCount} · 一致放行 ${report.summary.samePassCount}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">覆盖边界</div>
          <div class="stat-value" style="font-size:16px;padding-top:4px;">其余规则未验证</div>
          <div class="stat-note">不提供 100% 兼容徽章，仅限 JS 与显式规则</div>
        </div>
      </section>

      <main class="workspace">
        <section class="panel" aria-label="规则兼容矩阵">
          <div class="panel-head">
            <h2>规则语义兼容矩阵</h2>
            <div class="filter-bar">
              <button type="button" class="pill-btn ${state.verdictFilter === "all" ? "is-active" : ""}" data-filter="all">全部</button>
              <button type="button" class="pill-btn ${state.verdictFilter === "diff" ? "is-active" : ""}" data-filter="diff">仅行为不同</button>
              <button type="button" class="pill-btn ${state.verdictFilter === "same" ? "is-active" : ""}" data-filter="same">仅行为一致</button>
              <select id="select-group-filter" class="filter-select" aria-label="按规则组筛选">
                <option value="all" ${state.groupFilter === "all" ? "selected" : ""}>全部规则组</option>
                ${report.rules
                  .map(
                    (g) =>
                      `<option value="${escapeHtml(g.groupId)}" ${state.groupFilter === g.groupId ? "selected" : ""}>${escapeHtml(g.eslintRule)} ↔ ${escapeHtml(g.biomeRule)}</option>`
                  )
                  .join("")}
              </select>
            </div>
          </div>
          <div id="matrix-container">${matrixHtml}</div>
        </section>

        <section class="panel" aria-label="用例详情检查器">
          <div class="panel-head">
            <h2>用例语义与诊断详情</h2>
            <span class="pill pill-${escapeHtml(activeCase.comparison)}">${escapeHtml(verdictText(activeCase.comparison))}</span>
          </div>
          <div class="inspector-body">
            <div class="inspector-head">
              <div>
                <h3>${escapeHtml(activeCase.title)}</h3>
                <div class="case-id">${escapeHtml(activeGroup.eslintRule)} ↔ ${escapeHtml(activeGroup.biomeRule)} · ${escapeHtml(activeCase.caseId)}</div>
              </div>
              <a class="badge" href="${escapeHtml(activeGroup.sourceUrl)}" target="_blank" rel="noreferrer">来源 ${escapeHtml(activeGroup.sourceLabel)}</a>
            </div>

            <div class="notice-box">
              <strong>预期与观察说明：</strong>${formatInlineCode(activeCase.expectationNote)}<br />
              <span>${formatInlineCode(activeGroup.whyItMatters)}</span>
            </div>

            <div class="code-card">
              <div class="code-card-head">
                <span>最小 JavaScript 输入片段</span>
                <button type="button" class="pill-btn" id="btn-copy-code">复制代码</button>
              </div>
              <div class="code-pre">${renderCodeLines(activeCase.code)}</div>
            </div>

            <div class="side-grid">
              <div class="subcard">
                <div class="subcard-head">
                  <span class="subcard-title">ESLint ${escapeHtml(report.engines.eslint)}</span>
                  <span class="pill pill-${escapeHtml(activeCase.eslint.status)}">${escapeHtml(outcomeText(activeCase.eslint))}</span>
                </div>
                <div class="case-id" style="margin-bottom:6px;">规则配置：${escapeHtml(activeGroup.eslintConfigSummary)}</div>
                <pre class="mono-box">${escapeHtml(formatDiagnostics(activeCase.eslint))}</pre>
              </div>
              <div class="subcard">
                <div class="subcard-head">
                  <span class="subcard-title">Biome ${escapeHtml(report.engines.biome)}</span>
                  <span class="pill pill-${escapeHtml(activeCase.biome.status)}">${escapeHtml(outcomeText(activeCase.biome))}</span>
                </div>
                <div class="case-id" style="margin-bottom:6px;">规则配置：${escapeHtml(activeGroup.biomeConfigSummary)}</div>
                <pre class="mono-box">${escapeHtml(formatDiagnostics(activeCase.biome))}</pre>
              </div>
            </div>

            <div class="notice-box">
              <strong>配置对齐与实现边界：</strong>${formatInlineCode(activeGroup.configAlignmentNote)}
            </div>
          </div>
        </section>
      </main>

      <section class="bottom-grid">
        <div class="panel">
          <div class="panel-head">
            <h2>显式相对路径忽略对照</h2>
            <span class="case-id">仅记录真实引擎结果，不自建 glob 模拟器</span>
          </div>
          <div class="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>相对路径</th>
                  <th>ESLint</th>
                  <th>Biome</th>
                  <th>对照结果</th>
                  <th>真实引擎记录</th>
                </tr>
              </thead>
              <tbody>${ignoreRowsHtml}</tbody>
            </table>
          </div>
        </div>

        <div class="panel">
          <div class="panel-head">
            <h2>本地复验与运行边界</h2>
            <button type="button" class="pill-btn" id="btn-copy-cmd">复制复验命令</button>
          </div>
          <div class="cmd-block">
            <pre class="mono-box">${escapeHtml(report.rerunCommand)}</pre>
            <pre class="mono-box">node runner.mjs custom --eslint-config ./eslint.config.mjs --biome-config ./biome.json --paths src/app.js,dist/bundle.js --out my-report.json</pre>
            <ul class="boundary-list">
              ${report.boundaries.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}
            </ul>
          </div>
        </div>
      </section>
    </div>
  `;

  bindEvents(activeCase);
}

function bindEvents(activeCase: CaseResult): void {
  document.getElementById("btn-preset-default")?.addEventListener("click", () => {
    switchReport(
      defaultReport,
      "default",
      "已切换至默认迁移基线（ESLint 10.12.0 vs Biome 2.5.15 默认配置）。"
    );
  });

  document.getElementById("btn-preset-aligned")?.addEventListener("click", () => {
    switchReport(
      alignedReport,
      "aligned",
      "已切换至配置对齐对照（one-var: never、noDoubleEquals.ignoreNull: false、no-return-assign: always）。"
    );
  });

  const fileInput = document.getElementById("input-import-json") as HTMLInputElement | null;
  fileInput?.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) {
        throw new Error(`文件体积超过 5 MB 上限（当前 ${file.size} 字节）。`);
      }
      const text = await file.text();
      const imported = validateReportJsonText(text);
      switchReport(
        imported,
        "imported",
        `已加载本地报告「${file.name}」（ESLint ${imported.engines.eslint} / Biome ${imported.engines.biome}，共 ${imported.summary.totalCases} 项）。`
      );
    } catch (err) {
      state.bannerMessage = `导入失败：${err instanceof Error ? err.message : String(err)}`;
      state.bannerError = true;
      render();
    } finally {
      fileInput.value = "";
    }
  });

  document.getElementById("btn-dl-json")?.addEventListener("click", () => {
    triggerDownload(
      `eslint-biome-regression-${state.report.preset}.json`,
      buildRegressionPackJson(state.report),
      "application/json;charset=utf-8"
    );
  });

  document.getElementById("btn-dl-verify")?.addEventListener("click", () => {
    triggerDownload(
      "verify-regression.mjs",
      buildVerifyScript(state.report),
      "text/javascript;charset=utf-8"
    );
  });

  document.getElementById("btn-dl-html")?.addEventListener("click", () => {
    triggerDownload(
      `eslint-biome-review-${state.report.preset}.html`,
      buildOfflineHtml(state.report),
      "text/html;charset=utf-8"
    );
  });

  document.querySelectorAll<HTMLButtonElement>("[data-filter]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.filter as VerdictFilter | undefined;
      if (next) {
        state.verdictFilter = next;
        render();
      }
    });
  });

  const groupSelect = document.getElementById("select-group-filter") as HTMLSelectElement | null;
  groupSelect?.addEventListener("change", () => {
    state.groupFilter = groupSelect.value || "all";
    render();
  });

  document.querySelectorAll<HTMLElement>(".matrix-row").forEach((row) => {
    const selectRow = () => {
      const groupId = row.dataset.group;
      const caseId = row.dataset.case;
      if (groupId && caseId) {
        state.selectedGroupId = groupId;
        state.selectedCaseId = caseId;
        render();
      }
    };
    row.addEventListener("click", selectRow);
    row.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        selectRow();
      }
    });
  });

  document.getElementById("btn-copy-code")?.addEventListener("click", () => {
    copyText(activeCase.code, "输入代码片段");
  });

  document.getElementById("btn-copy-cmd")?.addEventListener("click", () => {
    copyText(state.report.rerunCommand, "本地复验命令");
  });
}

render();
