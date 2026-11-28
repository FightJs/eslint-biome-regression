import type { RegressionReport } from "../src/types.js";

export function buildRegressionPackJson(report: RegressionReport): string;
export function buildVerifyScript(report: RegressionReport): string;
export function buildOfflineHtml(report: RegressionReport): string;
