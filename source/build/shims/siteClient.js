// Copyroom build: the editor's client for this WordPress site's own REST routes (copyroom/v1/editor/*). The editor runs inside the
// site's own admin: the browser is already signed in, so every request carries the WordPress REST nonce.
import { manage } from '../ui/api.js';

export class SiteError extends Error {
  constructor(message, { status = 0, code = 'site_error', data = null } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

const cfg = () => window.CopyroomEditor || {};

async function freshNonce() {
  const c = cfg();
  if (!c.nonceUrl) return c.nonce;
  try {
    const r = await fetch(c.nonceUrl, { credentials: 'same-origin' });
    const n = (await r.text()).trim();
    if (n && n.length < 40) { c.nonce = n; return n; }
  } catch { /* keep the old one */ }
  return c.nonce;
}

export function createSiteClient() {
  async function call(method, path, { body, query, form } = {}) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const c = cfg();
      const url = new URL(`${c.restBase}${path}`, window.location.href);
      Object.entries(query || {}).forEach(([k, v]) => { if (v !== undefined && v !== null && v !== '') url.searchParams.append(k, v); });
      const headers = { 'X-WP-Nonce': c.nonce };
      if (!form) headers['Content-Type'] = 'application/json';
      let res;
      try {
        res = await fetch(url.toString(), { method, headers, body: form || (body !== undefined ? JSON.stringify(body) : undefined), credentials: 'same-origin' });
      } catch {
        throw new SiteError('site_unreachable', { code: 'site_unreachable' });
      }
      const json = await res.json().catch(() => null);
      if (res.status === 403 && json && json.code === 'rest_cookie_invalid_nonce' && attempt === 0) { await freshNonce(); continue; }
      if (!res.ok) {
        throw new SiteError((json && json.message) || `HTTP ${res.status}`, { status: res.status, code: (json && json.code) || 'site_error', data: json && json.data });
      }
      return json;
    }
    throw new SiteError('session_failed', { status: 401, code: 'session_failed' });
  }

  return {
    session: () => Promise.resolve({ token: 'cookie' }),
    // The content table talks to this site's Copyroom dashboard routes (copyroom/v1/manage/*), not the editor routes.
    manage: (method, path, opts) => manage(method, path, opts),
    me: () => call('GET', '/me'),
    listPosts: ({ type = 'post', search = '', page = 1 } = {}) => call('GET', '/posts', { query: { type, search, page, per_page: 20 } }),
    getPost: id => call('GET', `/post/${id}`),
    createPost: data => call('POST', '/post', { body: data }),
    updatePost: (id, data) => call('PUT', `/post/${id}`, { body: data }),
    // Agency review gate (the Pro plugin): the approve route is given by the site; there is none in the free plugin.
    approvePost: async (id) => {
      const w = cfg().workflow;
      if (!w || !w.approve) throw new SiteError('approve_unavailable', { code: 'approve_unavailable' });
      const url = new URL(w.approve, window.location.href).toString();
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'X-WP-Nonce': cfg().nonce, 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => null);
        if (!res) throw new SiteError('site_unreachable', { code: 'site_unreachable' });
        const json = await res.json().catch(() => null);
        if (res.status === 403 && json && json.code === 'rest_cookie_invalid_nonce' && attempt === 0) { await freshNonce(); continue; }
        if (!res.ok) throw new SiteError((json && json.message) || `HTTP ${res.status}`, { status: res.status, code: (json && json.code) || 'site_error' });
        return json;
      }
      throw new SiteError('session_failed', { status: 401, code: 'session_failed' });
    },
    taxonomies: (tagSearch = '') => call('GET', '/taxonomies', { query: { tag_search: tagSearch } }),
    uploadMedia: (file, { postId, alt } = {}) => {
      const form = new FormData();
      form.append('file', file);
      if (postId) form.append('post_id', String(postId));
      if (alt) form.append('alt', alt);
      return call('POST', '/media', { form });
    },
    sideloadMedia: (url, { postId, alt } = {}) =>
      call('POST', '/media/sideload', { body: { url, post_id: postId, alt } }),
    searchLinks: (q = '') =>
      call('GET', `/link-search?q=${encodeURIComponent(q)}`),
    validate: content => call('POST', '/validate', { body: { content } }),
    styles: () => call('GET', '/styles'),
    preview: data => call('POST', '/preview', { body: data }),
    getElementor: id => call('GET', `/elementor/${id}`),
    saveElementor: (id, data) => call('PUT', `/elementor/${id}`, { body: data }),
    // Revisions, custom fonts, Word import and the writer signature are Pro plugin features: the free edition's bundle has no code for them (the build replaces the expression below).
  };
}
