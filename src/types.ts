export type EngineStatus = "report" | "pass" | "error" | "unverified";

export type ComparisonVerdict =
  | "behavior-diff"
  | "same-report"
  | "same-pass"
  | "error"
  | "unverified";

export interface EngineDiagnostic {
  ruleId: string;
  message: string;
  line: number;
  column: number;
  severity: "error" | "warning" | "info";
}

export interface EngineCaseOutcome {
  status: EngineStatus;
  count: number;
  diagnostics: EngineDiagnostic[];
  errorMessage?: string;
}

export interface CaseResult {
  caseId: string;
  title: string;
  code: string;
  expectationNote: string;
  eslint: EngineCaseOutcome;
  biome: EngineCaseOutcome;
  comparison: ComparisonVerdict;
}

export interface RuleGroupResult {
  groupId: string;
  eslintRule: string;
  biomeRule: string;
  sourceUrl: string;
  sourceLabel: string;
  whyItMatters: string;
  configAlignmentNote: string;
  eslintConfigSummary: string;
  biomeConfigSummary: string;
  cases: CaseResult[];
}

export type IgnoreSideResult = "checked" | "ignored" | "unknown";

export type IgnorePairStatus =
  | "both-checked"
  | "both-ignored"
  | "only-eslint-ignores"
  | "only-biome-ignores"
  | "unknown";

export interface IgnorePathProbe {
  path: string;
  eslint: IgnoreSideResult;
  biome: IgnoreSideResult;
  status: IgnorePairStatus;
  note: string;
}

export interface RegressionSummary {
  ruleGroupCount: number;
  totalCases: number;
  behaviorDiffCount: number;
  sameReportCount: number;
  samePassCount: number;
  errorCount: number;
  unverifiedCount: number;
}

export interface RegressionReport {
  schemaVersion: 1;
  generatedAt: string;
  preset: "default" | "aligned" | "custom";
  title: string;
  engines: {
    eslint: string;
    biome: string;
  };
  configs: {
    eslintConfigText: string;
    biomeConfigText: string;
  };
  summary: RegressionSummary;
  rules: RuleGroupResult[];
  ignoreMatrix: IgnorePathProbe[];
  rerunCommand: string;
  boundaries: string[];
}
