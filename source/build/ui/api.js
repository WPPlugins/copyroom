// Calls to this site's Copyroom dashboard routes (copyroom/v1/manage/*), signed in with the WordPress REST nonce.
const cfg = () => window.CopyroomEditor || {};

async function freshNonce() {
  const c = cfg();
  if (!c.nonceUrl) return c.nonce;
  try {
    const n = (await (await fetch(c.nonceUrl, { credentials: 'same-origin' })).text()).trim();
    if (n && n.length < 40) { c.nonce = n; return n; }
  } catch { /* keep the old one */ }
  return c.nonce;
}

export class ManageError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code; }
}

export async function manage(method, path, { query, body } = {}) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const c = cfg();
    const url = new URL(`${c.manageBase}${path}`, window.location.href);
    Object.entries(query || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v); });
    const res = await fetch(url.toString(), {
      method,
      headers: { 'X-WP-Nonce': c.nonce, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      credentials: 'same-origin',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    if (!res) throw new ManageError('site_unreachable', 0, 'site_unreachable');
    const json = await res.json().catch(() => null);
    if (res.status === 403 && json && json.code === 'rest_cookie_invalid_nonce' && attempt === 0) { await freshNonce(); continue; }
    if (!res.ok) throw new ManageError((json && json.message) || `HTTP ${res.status}`, res.status, (json && json.code) || 'error');
    return json;
  }
  throw new ManageError('session_failed', 401, 'session_failed');
}

export function pref(key, fallback) {
  try { const v = window.localStorage.getItem(`copyroom_${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
}
export function setPref(key, value) {
  try { window.localStorage.setItem(`copyroom_${key}`, JSON.stringify(value)); } catch { /* private mode */ }
}
