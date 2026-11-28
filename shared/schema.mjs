export const MAX_REPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IGNORE_PATHS = 50;

const VALID_ENGINE_STATUSES = new Set(["report", "pass", "error", "unverified"]);
const VALID_VERDICTS = new Set([
  "behavior-diff",
  "same-report",
  "same-pass",
  "error",
  "unverified"
]);
const VALID_IGNORE_SIDE = new Set(["checked", "ignored", "unknown"]);
const VALID_IGNORE_PAIR = new Set([
  "both-checked",
  "both-ignored",
  "only-eslint-ignores",
  "only-biome-ignores",
  "unknown"
]);

export function classifyComparison(eslintStatus, biomeStatus) {
  if (eslintStatus === "unverified" || biomeStatus === "unverified") {
    return "unverified";
  }
  if (eslintStatus === "error" || biomeStatus === "error") {
    return "error";
  }
  if (eslintStatus === "report" && biomeStatus === "report") {
    return "same-report";
  }
  if (eslintStatus === "pass" && biomeStatus === "pass") {
    return "same-pass";
  }
  return "behavior-diff";
}

export function classifyIgnorePair(eslintSide, biomeSide) {
  if (eslintSide === "unknown" || biomeSide === "unknown") {
    return "unknown";
  }
  if (eslintSide === "checked" && biomeSide === "checked") {
    return "both-checked";
  }
  if (eslintSide === "ignored" && biomeSide === "ignored") {
    return "both-ignored";
  }
  if (eslintSide === "ignored" && biomeSide === "checked") {
    return "only-eslint-ignores";
  }
  return "only-biome-ignores";
}

export function sanitizeRelativePath(raw) {
  if (typeof raw !== "string") {
    throw new Error("Path must be a string.");
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error("Path cannot be empty.");
  }
  if (trimmed.length > 260) {
    throw new Error(`Path exceeds 260 chars: ${trimmed.slice(0, 40)}...`);
  }
  if (/[\x00-\x1f\x7f]/.test(trimmed)) {
    throw new Error("Path contains control characters.");
  }
  if (trimmed.includes("\\")) {
    throw new Error(`Use POSIX forward slashes instead of backslashes: ${trimmed}`);
  }
  if (trimmed.startsWith("/") || /^[a-zA-Z]:/.test(trimmed)) {
    throw new Error(`Path must be relative, got: ${trimmed}`);
  }
  const normalized = trimmed.replace(/^\.\//, "");
  const segments = normalized.split("/");
  if (segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new Error(`Invalid path segment in: ${trimmed}`);
  }
  return normalized;
}

export function sanitizePathList(rawPaths) {
  if (!Array.isArray(rawPaths)) {
    throw new Error("Path list must be an array.");
  }
  if (rawPaths.length > MAX_IGNORE_PATHS) {
    throw new Error(`At most ${MAX_IGNORE_PATHS} explicit paths are supported.`);
  }
  const seen = new Set();
  const out = [];
  for (const item of rawPaths) {
    const clean = sanitizeRelativePath(item);
    if (!seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function isPlainObject(v) {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function validateOutcome(outcome, label) {
  if (!isPlainObject(outcome)) {
    throw new Error(`${label} must be an object.`);
  }
  if (!VALID_ENGINE_STATUSES.has(outcome.status)) {
    throw new Error(`${label}.status is invalid: ${String(outcome.status)}`);
  }
  if (typeof outcome.count !== "number" || !Number.isInteger(outcome.count) || outcome.count < 0) {
    throw new Error(`${label}.count must be a non-negative integer.`);
  }
  if (!Array.isArray(outcome.diagnostics)) {
    throw new Error(`${label}.diagnostics must be an array.`);
  }
  for (const d of outcome.diagnostics) {
    if (!isPlainObject(d) || typeof d.ruleId !== "string" || typeof d.message !== "string") {
      throw new Error(`${label}.diagnostics item is invalid.`);
    }
  }
}

export function validateReport(data) {
  if (!isPlainObject(data)) {
    throw new Error("Report root must be a JSON object.");
  }
  if (data.schemaVersion !== 1) {
    throw new Error(`Unsupported schemaVersion: ${String(data.schemaVersion)}`);
  }
  if (typeof data.title !== "string" || typeof data.generatedAt !== "string") {
    throw new Error("Missing title or generatedAt.");
  }
  if (!["default", "aligned", "custom"].includes(data.preset)) {
    throw new Error(`Invalid preset: ${String(data.preset)}`);
  }
  if (!isPlainObject(data.engines) || typeof data.engines.eslint !== "string" || typeof data.engines.biome !== "string") {
    throw new Error("Missing engines.eslint or engines.biome.");
  }
  if (!isPlainObject(data.configs) || typeof data.configs.eslintConfigText !== "string" || typeof data.configs.biomeConfigText !== "string") {
    throw new Error("Missing configs texts.");
  }
  if (!Array.isArray(data.rules) || data.rules.length === 0) {
    throw new Error("Report must contain at least one rule group.");
  }
  for (const group of data.rules) {
    if (!isPlainObject(group) || typeof group.groupId !== "string" || !Array.isArray(group.cases)) {
      throw new Error("Invalid rule group entry.");
    }
    for (const item of group.cases) {
      if (!isPlainObject(item) || typeof item.caseId !== "string" || typeof item.code !== "string") {
        throw new Error("Invalid case entry.");
      }
      validateOutcome(item.eslint, `${item.caseId}.eslint`);
      validateOutcome(item.biome, `${item.caseId}.biome`);
      if (!VALID_VERDICTS.has(item.comparison)) {
        throw new Error(`Invalid comparison verdict on ${item.caseId}: ${String(item.comparison)}`);
      }
    }
  }
  if (!Array.isArray(data.ignoreMatrix)) {
    throw new Error("ignoreMatrix must be an array.");
  }
  for (const probe of data.ignoreMatrix) {
    if (
      !isPlainObject(probe) ||
      typeof probe.path !== "string" ||
      !VALID_IGNORE_SIDE.has(probe.eslint) ||
      !VALID_IGNORE_SIDE.has(probe.biome) ||
      !VALID_IGNORE_PAIR.has(probe.status)
    ) {
      throw new Error("Invalid ignoreMatrix entry.");
    }
  }
  return data;
}

export function validateReportJsonText(rawText) {
  if (typeof rawText !== "string") {
    throw new Error("Report input must be text.");
  }
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > MAX_REPORT_BYTES) {
    throw new Error(`Report exceeds 5 MB limit (${byteLength} bytes).`);
  }
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new Error(`Invalid JSON syntax: ${err instanceof Error ? err.message : String(err)}`);
  }
  return validateReport(parsed);
}
