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

const CONFIG_FIXABLE_GROUPS = new Set(["one-var", "eqeqeq"]);

interface AppState {
  report: RegressionReport;
  activePreset: "default" | "aligned" | "imported";
  selectedGroupId: string;
  selectedCaseId: string;
  verdictFilter: VerdictFilter;
  groupFilter: string;
  searchQuery: string;
  bannerMessage: string;
  bannerError: boolean;
}

function readInitialUrlState(): {
  preset: "default" | "aligned";
  caseId: string | null;
  filter: VerdictFilter;
  group: string;
  q: string;
} {
  const params = new URLSearchParams(window.location.search);
  const preset = params.get("preset") === "aligned" ? "aligned" : "default";
  const rawFilter = params.get("filter");
  const filter: VerdictFilter =
    rawFilter === "diff" || rawFilter === "same" ? rawFilter : "all";
  return {
    preset,
    caseId: params.get("case"),
    filter,
    group: params.get("group") || "all",
    q: params.get("q") || ""
  };
}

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

function findCaseById(
  report: RegressionReport,
  caseId: string | null
): { groupId: string; caseId: string } | null {
  if (!caseId) return null;
  for (const g of report.rules) {
    const hit = g.cases.find((c) => c.caseId === caseId);
    if (hit) return { groupId: g.groupId, caseId: hit.caseId };
  }
  return null;
}

const initUrl = readInitialUrlState();
const initReport = initUrl.preset === "aligned" ? alignedReport : defaultReport;
const initSelection =
  findCaseById(initReport, initUrl.caseId) ??
  findFirstDiffCase(initReport) ?? {
    groupId: initReport.rules[0].groupId,
    caseId: initReport.rules[0].cases[0].caseId
  };

const state: AppState = {
  report: initReport,
  activePreset: initUrl.preset,
  selectedGroupId: initSelection.groupId,
  selectedCaseId: initSelection.caseId,
  verdictFilter: initUrl.filter,
  groupFilter: initUrl.group,
  searchQuery: initUrl.q,
  bannerMessage:
    initUrl.preset === "aligned"
      ? "当前显示配置对齐对照报告（ESLint 10.12.0 与 Biome 2.5.15 真实运行）。"
      : "当前显示默认迁移基线报告（ESLint 10.12.0 与 Biome 2.5.15 真实运行），支持方向键切换用例或导入本地 JSON。",
  bannerError: false
};

function syncUrlState(): void {
  if (typeof window === "undefined" || !window.history?.replaceState) return;
  if (state.activePreset === "imported") return;
  const params = new URLSearchParams();
  if (state.activePreset !== "default") params.set("preset", state.activePreset);
  if (state.selectedCaseId) params.set("case", state.selectedCaseId);
  if (state.verdictFilter !== "all") params.set("filter", state.verdictFilter);
  if (state.groupFilter !== "all") params.set("group", state.groupFilter);
  if (state.searchQuery.trim()) params.set("q", state.searchQuery.trim());
  const qs = params.toString();
  const nextUrl = `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`;
  window.history.replaceState(null, "", nextUrl);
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

const JS_KEYWORDS = new Set([
  "const",
  "let",
  "var",
  "if",
  "else",
  "return",
  "function",
  "class",
  "set",
  "get",
  "null",
  "undefined",
  "true",
  "false"
]);

function highlightJsLine(rawLine: string): string {
  const tokenRegex = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_$][\w$]*\b)/g;
  let out = "";
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(rawLine)) !== null) {
    if (match.index > lastIndex) {
      out += escapeHtml(rawLine.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith('"') || token.startsWith("'")) {
      out += `<span class="tok-str">${escapeHtml(token)}</span>`;
    } else if (/^\d/.test(token)) {
      out += `<span class="tok-num">${escapeHtml(token)}</span>`;
    } else if (JS_KEYWORDS.has(token)) {
      out += `<span class="tok-kw">${escapeHtml(token)}</span>`;
    } else {
      const nextChar = rawLine[tokenRegex.lastIndex];
      if (nextChar === "(") {
        out += `<span class="tok-fn">${escapeHtml(token)}</span>`;
      } else {
        out += escapeHtml(token);
      }
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < rawLine.length) {
    out += escapeHtml(rawLine.slice(lastIndex));
  }
  return out || " ";
}

function renderCodeLines(item: CaseResult): string {
  const esLines = new Set(item.eslint.diagnostics.map((d) => d.line));
  const bioLines = new Set(item.biome.diagnostics.map((d) => d.line));
  const lines = item.code.replace(/\n$/, "").split("\n");

  return lines
    .map((line, idx) => {
      const lineNum = idx + 1;
      const hitEs = esLines.has(lineNum);
      const hitBio = bioLines.has(lineNum);
      const isHit = hitEs || hitBio;
      const tags: string[] = [];
      if (hitEs) tags.push("ESLint");
      if (hitBio) tags.push("Biome");
      const hitTagHtml =
        tags.length > 0
          ? `<span class="line-hit-tag">${escapeHtml(tags.join(" + "))} 命中</span>`
          : "";
      return `<div class="code-line ${isHit ? "is-hit" : ""}"><span class="line-num">${lineNum}</span><span class="code-content">${highlightJsLine(line)}</span>${hitTagHtml}</div>`;
    })
    .join("");
}

function matchesVerdictFilter(c: CaseResult, filter: VerdictFilter): boolean {
  if (filter === "diff") return c.comparison === "behavior-diff";
  if (filter === "same") {
    return c.comparison === "same-report" || c.comparison === "same-pass";
  }
  return true;
}

function matchesSearchQuery(g: RuleGroupResult, c: CaseResult, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const haystack = `${g.eslintRule} ${g.biomeRule} ${c.title} ${c.caseId} ${c.code}`.toLowerCase();
  return haystack.includes(q);
}

function getFilteredGroups(): RuleGroupResult[] {
  return state.report.rules
    .filter((g) => state.groupFilter === "all" || g.groupId === state.groupFilter)
    .map((g) => ({
      ...g,
      cases: g.cases.filter(
        (c) =>
          matchesVerdictFilter(c, state.verdictFilter) &&
          matchesSearchQuery(g, c, state.searchQuery)
      )
    }))
    .filter((g) => g.cases.length > 0);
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
  message: string,
  preserveCaseId?: string
): void {
  state.report = report;
  state.activePreset = preset;
  state.verdictFilter = "all";
  state.groupFilter = "all";
  state.searchQuery = "";
  const preserved = preserveCaseId ? findCaseById(report, preserveCaseId) : null;
  const pick =
    preserved ??
    findFirstDiffCase(report) ?? {
      groupId: report.rules[0].groupId,
      caseId: report.rules[0].cases[0].caseId
    };
  state.selectedGroupId = pick.groupId;
  state.selectedCaseId = pick.caseId;
  state.bannerMessage = message;
  state.bannerError = false;
  syncUrlState();
  render();
}

function buildAlignmentActionHtml(group: RuleGroupResult, item: CaseResult): string {
  if (state.activePreset === "default" && CONFIG_FIXABLE_GROUPS.has(group.groupId) && item.comparison === "behavior-diff") {
    return `<div class="alignment-bar">
      <div class="alignment-text">
        <strong>配置选项可对齐</strong>：${formatInlineCode(group.configAlignmentNote)}
      </div>
      <button type="button" class="btn btn-inline-ink" id="btn-jump-aligned" data-jump-case="${escapeHtml(item.caseId)}">切到配置对齐对照查看此用例</button>
    </div>`;
  }
  if (state.activePreset === "aligned" && item.comparison === "behavior-diff") {
    return `<div class="alignment-bar">
      <div class="alignment-text">
        <strong>实现覆盖边界（配置无法对齐）</strong>：${formatInlineCode(group.configAlignmentNote)}
      </div>
      <button type="button" class="btn" id="btn-jump-default" data-jump-case="${escapeHtml(item.caseId)}">返回默认基线对比</button>
    </div>`;
  }
  return `<div class="alignment-bar">
    <div class="alignment-text">
      <strong>配置对齐与实现边界</strong>：${formatInlineCode(group.configAlignmentNote)}
    </div>
  </div>`;
}

function renderMatrixMarkup(
  filteredGroups: RuleGroupResult[],
  activeGroup: RuleGroupResult,
  activeCase: CaseResult
): string {
  if (filteredGroups.length === 0) {
    return `<div class="empty-state">
      <div>当前筛选条件或关键词下没有匹配用例。</div>
      <button type="button" class="btn" id="btn-reset-filters">重置全部筛选</button>
    </div>`;
  }

  return filteredGroups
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
    .join("");
}

function render(): void {
  const root = document.getElementById("app");
  if (!root) return;

  const { report } = state;
  const { group: activeGroup, item: activeCase } = findSelectedSelection();
  const sameTotal = report.summary.sameReportCount + report.summary.samePassCount;
  const total = Math.max(report.summary.totalCases, 1);
  const diffPct = (report.summary.behaviorDiffCount / total) * 100;
  const reportPct = (report.summary.sameReportCount / total) * 100;
  const passPct = (report.summary.samePassCount / total) * 100;

  const filteredGroups = getFilteredGroups();
  const visibleCount = filteredGroups.reduce((acc, g) => acc + g.cases.length, 0);
  const matrixHtml = renderMatrixMarkup(filteredGroups, activeGroup, activeCase);

  const ignoreRowsHtml =
    report.ignoreMatrix.length > 0
      ? report.ignoreMatrix
          .map(
            (p) => `<tr>
              <td data-label="相对路径"><code class="path-code">${escapeHtml(p.path)}</code></td>
              <td data-label="ESLint"><span class="pill pill-${escapeHtml(p.eslint === "checked" ? "pass" : p.eslint === "ignored" ? "behavior-diff" : "unknown")}">${escapeHtml(p.eslint)}</span></td>
              <td data-label="Biome"><span class="pill pill-${escapeHtml(p.biome === "checked" ? "pass" : p.biome === "ignored" ? "behavior-diff" : "unknown")}">${escapeHtml(p.biome)}</span></td>
              <td data-label="对照结果">${escapeHtml(ignoreStatusText(p.status))}</td>
              <td data-label="真实引擎记录">${escapeHtml(p.note)}</td>
            </tr>`
          )
          .join("")
      : `<tr><td colspan="5">当前报告未附带显式忽略探测路径。</td></tr>`;

  const searchFocused = document.activeElement?.id === "input-search-cases";
  const searchSelStart = searchFocused
    ? (document.activeElement as HTMLInputElement).selectionStart
    : null;

  root.innerHTML = `
    <div class="page">
      <header class="masthead">
        <div class="brand-block">
          <h1>ESLint → Biome 语义回归资产</h1>
          <p class="subtitle">用固定版本的正反例与真实双引擎诊断审阅迁移行为差异；规则名字对应，不代表接受与报错边界一致。</p>
        </div>
        <div class="spec-ledger-meta">
          <div class="spec-cell">
            <span class="spec-cell-label">ESLint</span>
            <span class="spec-cell-value">${escapeHtml(report.engines.eslint)}</span>
          </div>
          <div class="spec-cell">
            <span class="spec-cell-label">Biome</span>
            <span class="spec-cell-value">${escapeHtml(report.engines.biome)}</span>
          </div>
          <div class="spec-cell">
            <span class="spec-cell-label">预设</span>
            <span class="spec-cell-value">${escapeHtml(report.preset)}</span>
          </div>
          <a class="repo-link" href="https://github.com/FightJs/eslint-biome-regression" target="_blank" rel="noreferrer">GitHub 仓库</a>
        </div>
      </header>

      <section class="ink-band" aria-label="基线切换与工件导出">
        <div class="ink-band-left">
          <div class="ink-toolbar">
            <div class="segmented-cells">
              <button type="button" class="seg-btn ${state.activePreset === "default" ? "is-active" : ""}" id="btn-preset-default">默认迁移基线</button>
              <button type="button" class="seg-btn ${state.activePreset === "aligned" ? "is-active" : ""}" id="btn-preset-aligned">配置对齐对照</button>
            </div>
            <label class="btn btn-ink-outline file-label">
              导入本地报告 JSON
              <input type="file" id="input-import-json" class="file-input" accept=".json,application/json" />
            </label>
          </div>
          <div class="ratio-track-wrap">
            <div class="ratio-bar" aria-label="语义对照比例条">
              <span class="ratio-seg-diff" style="width:${diffPct.toFixed(2)}%"></span>
              <span class="ratio-seg-report" style="width:${reportPct.toFixed(2)}%"></span>
              <span class="ratio-seg-pass" style="width:${passPct.toFixed(2)}%"></span>
            </div>
            <div class="ratio-legend">
              <span class="legend-item"><span class="legend-swatch swatch-diff"></span>行为不同 ${report.summary.behaviorDiffCount}</span>
              <span class="legend-item"><span class="legend-swatch swatch-report"></span>一致报错 ${report.summary.sameReportCount}</span>
              <span class="legend-item"><span class="legend-swatch swatch-pass"></span>一致放行 ${report.summary.samePassCount}</span>
            </div>
          </div>
        </div>
        <div class="ink-band-actions">
          <button type="button" class="btn btn-primary" id="btn-dl-json">下载回归包 JSON</button>
          <button type="button" class="btn btn-ink-outline" id="btn-dl-verify">下载独立复验脚本</button>
          <button type="button" class="btn btn-ink-outline" id="btn-dl-html">下载离线 HTML 报告</button>
        </div>
      </section>

      <div class="status-banner ${state.bannerError ? "is-error" : ""}" id="status-banner" role="status">
        <span>${escapeHtml(state.bannerMessage)}</span>
        <span class="status-timestamp">生成时间 ${escapeHtml(report.generatedAt)}</span>
      </div>

      <section class="stat-strip" aria-label="回归统计汇总">
        <div class="stat-cell">
          <div class="stat-label">已核验规则组</div>
          <div class="stat-value">${report.summary.ruleGroupCount}</div>
          <div class="stat-note">共 ${report.summary.totalCases} 个 JS 正反例</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">行为不同用例</div>
          <div class="stat-value ${report.summary.behaviorDiffCount > 0 ? "stat-value-accent" : ""}">${report.summary.behaviorDiffCount}</div>
          <div class="stat-note">仅标注「行为不同」，不判目标错误</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">行为一致用例</div>
          <div class="stat-value">${sameTotal}</div>
          <div class="stat-note">一致报错 ${report.summary.sameReportCount} / 一致放行 ${report.summary.samePassCount}</div>
        </div>
        <div class="stat-cell">
          <div class="stat-label">覆盖范围边界</div>
          <div class="stat-value stat-value-text">其余规则未验证</div>
          <div class="stat-note">不提供 100% 兼容徽章，仅限 JS</div>
        </div>
      </section>

      <main class="workspace">
        <section class="catalogue-panel" aria-label="规则兼容矩阵">
          <div class="catalogue-head">
            <div class="catalogue-head-top">
              <h2>规则语义兼容矩阵</h2>
              <span class="catalogue-count">显示 ${visibleCount} / ${report.summary.totalCases} 项</span>
            </div>
            <div class="filter-controls">
              <div class="joined-pills">
                <button type="button" class="pill-btn ${state.verdictFilter === "all" ? "is-active" : ""}" data-filter="all">全部</button>
                <button type="button" class="pill-btn ${state.verdictFilter === "diff" ? "is-active" : ""}" data-filter="diff">仅行为不同</button>
                <button type="button" class="pill-btn ${state.verdictFilter === "same" ? "is-active" : ""}" data-filter="same">仅行为一致</button>
              </div>
              <select id="select-group-filter" class="filter-select" aria-label="按规则组筛选">
                <option value="all" ${state.groupFilter === "all" ? "selected" : ""}>全部规则组</option>
                ${report.rules
                  .map(
                    (g) =>
                      `<option value="${escapeHtml(g.groupId)}" ${state.groupFilter === g.groupId ? "selected" : ""}>${escapeHtml(g.eslintRule)} ↔ ${escapeHtml(g.biomeRule)}</option>`
                  )
                  .join("")}
              </select>
              <input
                type="search"
                id="input-search-cases"
                class="search-input"
                placeholder="筛选规则名或代码片段…"
                aria-label="筛选规则名或代码片段"
                value="${escapeHtml(state.searchQuery)}"
              />
            </div>
          </div>
          <div id="matrix-container">${matrixHtml}</div>
        </section>

        <section class="specimen-plate" aria-label="用例详情检查器">
          <div class="specimen-head">
            <div>
              <h2>${escapeHtml(activeCase.title)}</h2>
              <div class="specimen-meta-row">
                <span class="case-id">${escapeHtml(activeGroup.eslintRule)} ↔ ${escapeHtml(activeGroup.biomeRule)}</span>
                <span class="case-id">${escapeHtml(activeCase.caseId)}</span>
                <a href="${escapeHtml(activeGroup.sourceUrl)}" target="_blank" rel="noreferrer">来源 ${escapeHtml(activeGroup.sourceLabel)}</a>
              </div>
            </div>
            <span class="pill pill-${escapeHtml(activeCase.comparison)}">${escapeHtml(verdictText(activeCase.comparison))}</span>
          </div>

          <div class="specimen-body">
            <div class="insight-block">
              <p><strong>预期与观察说明：</strong>${formatInlineCode(activeCase.expectationNote)}</p>
              <p>${formatInlineCode(activeGroup.whyItMatters)}</p>
            </div>

            <div class="code-specimen">
              <div class="code-specimen-head">
                <span>最小 JavaScript 输入片段</span>
                <button type="button" class="btn" id="btn-copy-code">复制代码</button>
              </div>
              <div class="code-pre">${renderCodeLines(activeCase)}</div>
            </div>

            <div class="verdict-columns">
              <div class="verdict-col">
                <div class="verdict-col-head">
                  <span class="verdict-engine-name">ESLint ${escapeHtml(report.engines.eslint)}</span>
                  <span class="pill pill-${escapeHtml(activeCase.eslint.status)}">${escapeHtml(outcomeText(activeCase.eslint))}</span>
                </div>
                <div class="config-summary-line">规则配置：${escapeHtml(activeGroup.eslintConfigSummary)}</div>
                <pre class="mono-box">${escapeHtml(formatDiagnostics(activeCase.eslint))}</pre>
              </div>
              <div class="verdict-col">
                <div class="verdict-col-head">
                  <span class="verdict-engine-name">Biome ${escapeHtml(report.engines.biome)}</span>
                  <span class="pill pill-${escapeHtml(activeCase.biome.status)}">${escapeHtml(outcomeText(activeCase.biome))}</span>
                </div>
                <div class="config-summary-line">规则配置：${escapeHtml(activeGroup.biomeConfigSummary)}</div>
                <pre class="mono-box">${escapeHtml(formatDiagnostics(activeCase.biome))}</pre>
              </div>
            </div>

            ${buildAlignmentActionHtml(activeGroup, activeCase)}
          </div>
        </section>
      </main>

      <section class="bottom-grid">
        <div class="section-block">
          <div class="section-head">
            <h2>显式相对路径忽略对照</h2>
            <span class="section-note">只记录真实引擎返回值，不自建 glob 模拟器</span>
          </div>
          <table class="ignore-table">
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

        <div class="section-block">
          <div class="section-head">
            <h2>本地复验与运行边界</h2>
            <button type="button" class="btn" id="btn-copy-cmd">复制复验命令</button>
          </div>
          <div class="cmd-stack">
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

  if (searchFocused) {
    const searchEl = document.getElementById("input-search-cases") as HTMLInputElement | null;
    if (searchEl) {
      searchEl.focus();
      if (searchSelStart !== null) {
        searchEl.setSelectionRange(searchSelStart, searchSelStart);
      }
    }
  }

  bindEvents(activeCase, filteredGroups);
}

function bindEvents(activeCase: CaseResult, filteredGroups: RuleGroupResult[]): void {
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

  document.getElementById("btn-jump-aligned")?.addEventListener("click", (e) => {
    const targetCase = (e.currentTarget as HTMLElement).dataset.jumpCase;
    switchReport(
      alignedReport,
      "aligned",
      "已切换到配置对齐对照并定位同一用例，可观察右侧规则选项调整后的真实结果。",
      targetCase
    );
  });

  document.getElementById("btn-jump-default")?.addEventListener("click", (e) => {
    const targetCase = (e.currentTarget as HTMLElement).dataset.jumpCase;
    switchReport(
      defaultReport,
      "default",
      "已返回默认迁移基线并保持当前用例。",
      targetCase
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
        syncUrlState();
        render();
      }
    });
  });

  const groupSelect = document.getElementById("select-group-filter") as HTMLSelectElement | null;
  groupSelect?.addEventListener("change", () => {
    state.groupFilter = groupSelect.value || "all";
    syncUrlState();
    render();
  });

  const searchInput = document.getElementById("input-search-cases") as HTMLInputElement | null;
  searchInput?.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    syncUrlState();
    render();
  });

  document.getElementById("btn-reset-filters")?.addEventListener("click", () => {
    state.verdictFilter = "all";
    state.groupFilter = "all";
    state.searchQuery = "";
    syncUrlState();
    render();
  });

  document.querySelectorAll<HTMLElement>(".matrix-row").forEach((row) => {
    const selectRow = () => {
      const groupId = row.dataset.group;
      const caseId = row.dataset.case;
      if (groupId && caseId) {
        state.selectedGroupId = groupId;
        state.selectedCaseId = caseId;
        syncUrlState();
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

  // Keyboard ArrowUp / ArrowDown navigation across visible matrix items
  const flatVisible: Array<{ groupId: string; caseId: string }> = [];
  for (const g of filteredGroups) {
    for (const c of g.cases) {
      flatVisible.push({ groupId: g.groupId, caseId: c.caseId });
    }
  }
  (window as unknown as { __ebVisible?: typeof flatVisible }).__ebVisible = flatVisible;
}

window.addEventListener("keydown", (e) => {
  const activeTag = document.activeElement?.tagName;
  if (activeTag === "INPUT" || activeTag === "SELECT" || activeTag === "TEXTAREA") return;
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;

  const list =
    (window as unknown as { __ebVisible?: Array<{ groupId: string; caseId: string }> }).__ebVisible ??
    [];
  if (list.length === 0) return;

  e.preventDefault();
  const curIdx = list.findIndex(
    (x) => x.groupId === state.selectedGroupId && x.caseId === state.selectedCaseId
  );
  const nextIdx =
    curIdx === -1
      ? 0
      : e.key === "ArrowDown"
        ? (curIdx + 1) % list.length
        : (curIdx - 1 + list.length) % list.length;
  state.selectedGroupId = list[nextIdx].groupId;
  state.selectedCaseId = list[nextIdx].caseId;
  syncUrlState();
  render();
});

render();
