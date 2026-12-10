// Copyroom build: stands in for editor/lib/i18n. Same API the editor code uses (useI18n -> t, locale, formatDate),
// but the strings come from the page (window.CopyroomEditor.i18n: the editor.* part of editor/locales/<lang>.json,
// English filled in for anything the chosen language lacks).
import { useMemo } from 'react';

const cfg = () => (typeof window !== 'undefined' && window.CopyroomEditor) || {};

function lookup(tree, key) {
  let v = tree;
  for (const k of key.split('.')) {
    if (v && v[k] !== undefined) v = v[k]; else return undefined;
  }
  return v;
}

// One stable t / formatDate per language. The editor lists `t` in hook dependencies (save, autosave timer): a new function on every render
// would restart the 60 second autosave timer each time anything re-rendered, so a draft would never be saved.
function makeApi(locale) {
  const t = (key, options = {}) => {
    const c = cfg();
    let v = lookup(c.i18n || {}, key);
    if (v === undefined) v = lookup(c.i18nFallback || {}, key);
    if (v === undefined) {
      if (typeof options === 'string') return options;
      return key;
    }
    if (typeof options === 'string') return v;
    if (typeof v !== 'string') return v;
    let out = v;
    if (options && typeof options === 'object' && !Array.isArray(options)) {
      for (const [k, val] of Object.entries(options)) {
        out = out.split(`{{${k}}}`).join(val).split(`{${k}}`).join(val);
      }
    }
    return out;
  };
  const formatDate = (date) => {
    try { return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(date)); }
    catch { return new Date(date).toLocaleString(); }
  };
  return { t, locale, formatDate, formatCurrency: (n, cur = 'USD') => `${cur} ${n}`, switchLocale: () => {} };
}

export function useI18n() {
  const locale = cfg().locale || 'en';
  return useMemo(() => makeApi(locale), [locale]);
}
