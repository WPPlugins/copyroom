// Allowlist for URLs that come from site-reported or third-party data and end
// up in href / src / window.open / location. Only absolute http(s) URLs pass;
// javascript:, data:, vbscript: and the rest yield undefined (React then omits
// the attribute, so the link is inert).
export function safeHttpUrl(value) {
  if (typeof value !== "string") return undefined;
  const v = value.trim();
  if (!v) return undefined;
  try {
    const u = new URL(v);
    return u.protocol === "http:" || u.protocol === "https:" ? v : undefined;
  } catch {
    return undefined;
  }
}
