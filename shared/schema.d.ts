import type {
  ComparisonVerdict,
  EngineStatus,
  IgnorePairStatus,
  IgnoreSideResult,
  RegressionReport
} from "../src/types.js";

export const MAX_REPORT_BYTES: number;
export const MAX_IGNORE_PATHS: number;

export function classifyComparison(
  eslintStatus: EngineStatus,
  biomeStatus: EngineStatus
): ComparisonVerdict;

export function classifyIgnorePair(
  eslintSide: IgnoreSideResult,
  biomeSide: IgnoreSideResult
): IgnorePairStatus;

export function sanitizeRelativePath(raw: string): string;
export function sanitizePathList(rawPaths: string[]): string[];
export function escapeHtml(str: string): string;
export function validateReport(data: unknown): RegressionReport;
export function validateReportJsonText(rawText: string): RegressionReport;
