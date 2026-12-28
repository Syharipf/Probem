import type { Row } from "../repository/catalog";

export const envName = (value: string) => /^[A-Za-z_][A-Za-z0-9_]{0,127}$/.test(value);

export function secretReference(value = "") {
  const match = value.trim().match(/^(?:\$\{([A-Za-z_]\w*)\}|(?:process\.)?env\.([A-Za-z_]\w*)|\$([A-Za-z_]\w*))$/);
  const name = match?.slice(1).find(Boolean);
  return name && envName(name) ? name : undefined;
}

export function likelySecret(row: Row) {
  const name = row.title ?? "";
  const value = row.value?.trim() ?? "";
  if (/(?:password|passwd|token|secret|api_?key|private_key)/i.test(name) && value && !secretReference(value)) return true;
  if (/^(?:bearer |ghp_|github_pat_|sk-|xoxb-|-----BEGIN|eyJ)/i.test(value)) return true;
  return (row.notes ?? "").split(/\r?\n/).some(line => {
    const match = line.match(/^\s*[-*]?\s*(?:password|passwd|token|secret|api[ _.-]?key)\s*[:=]\s*(.+)$/i);
    return !!match && !secretReference(match[1].trim()) && !/^(?:\[redacted\]|<redacted>)$/i.test(match[1].trim());
  });
}

export function dotenvTemplate(rows: Row[]) {
  const names = new Set<string>();
  for (const row of rows) {
    if (envName(row.title)) names.add(row.title);
    const reference = secretReference(row.value);
    if (reference) names.add(reference);
  }
  return [...names].sort().map(name => name + "=").join("\n") + (names.size ? "\n" : "");
}

export function missingVariables(rows: Row[], a: string, b: string) {
  const names = (environment: string) => new Set(rows.filter(row => row.environment === environment).map(row => row.title));
  const left = names(a);
  const right = names(b);
  return {
    onlyLeft: [...left].filter(name => !right.has(name)).sort(),
    onlyRight: [...right].filter(name => !left.has(name)).sort(),
  };
}

function version(value: string) {
  const values = value.trim().match(/^v?(\d+)\.(\d+)(?:\.(\d+))?$/i)?.slice(1);
  if (!values) return undefined;
  const parts = values.map(value => Number(value ?? "0"));
  return parts.every(Number.isSafeInteger) ? parts : undefined;
}

export function versionMatches(installed: string, constraint: string): boolean | undefined {
  const actual = version(installed);
  const rule = constraint.trim().match(/^(>=|<=|>|<|=|\^|~)?\s*(v?\d+\.\d+(?:\.\d+)?)$/);
  const expected = rule && version(rule[2]);
  if (!actual || !rule || !expected) return undefined;
  const [major,minor,patch] = actual;
  const [m,n,p] = expected;
  const order = (major-m) || (minor-n) || (patch-p);
  switch (rule[1]) {
    case ">=": return order >= 0;
    case "<=": return order <= 0;
    case ">": return order > 0;
    case "<": return order < 0;
    case "~": return order >= 0 && major === m && minor === n;
    case "^": return order >= 0 && major === m && (m > 0 || (minor === n && (n > 0 || patch === p)));
    default: return order === 0;
  }
}

export function localHttpDraft(raw?: string, allowHttps = false) {
  try {
    const url = new URL(raw ?? "");
    return (url.protocol === "http:" || allowHttps && url.protocol === "https:") &&
      !url.username && !url.password && !url.hash && !url.search && url.port !== "0" &&
      (url.hostname === "localhost" || url.hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(url.hostname));
  } catch { return false; }
}

export function httpClientTarget(raw: string, tier?: string) {
  if (localHttpDraft(raw)) return true;
  if (tier !== "Staging" && tier !== "Production") return false;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !!url.hostname && !url.username
      && !url.password && !url.hash && !url.search && url.port !== "0";
  } catch { return false; }
}
