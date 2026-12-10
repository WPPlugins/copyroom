"use client";

// The content table: search, status filter, category filter, sortable columns, bulk status and category changes.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../lib/i18n';
import './contentTable.css';

// Remembered per browser (sort order, rows per page). Never throws: private modes can block storage.
function pref(key, fallback) { try { const v = window.localStorage.getItem(`wpw_table_${key}`); return v === null ? fallback : JSON.parse(v); } catch { return fallback; } }
function setPref(key, value) { try { window.localStorage.setItem(`wpw_table_${key}`, JSON.stringify(value)); } catch { /* ignore */ } }

const STATUSES = ['publish', 'draft', 'pending', 'future', 'private', 'trash'];
const SORTABLE = ['title', 'status', 'author', 'modified'];

/** The content table (search, sort, status and category filters, bulk changes). `client.manage` is the host's way to reach its site. */
export default function ContentTable({ client, me, type, setType, onOpen, onNew }) {
  const manage = client.manage;
  const { t, formatDate } = useI18n();
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [category, setCategory] = useState(0);
  const [sort, setSort] = useState(() => pref('sort', { by: 'modified', dir: 'desc' }));
  const [perPage, setPerPage] = useState(() => pref('per_page', 20));
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [terms, setTerms] = useState({ taxonomy: '', label: '', terms: [] });
  const [picked, setPicked] = useState([]);
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  useEffect(() => { const id = setTimeout(() => { setQuery(search.trim()); setPage(1); }, 300); return () => clearTimeout(id); }, [search]);

  const load = useCallback(() => {
    const n = ++seq.current;
    return manage('GET', '/posts', { query: { type, status, search: query, category: category || '', orderby: sort.by, order: sort.dir, per_page: perPage, page } })
      .then((d) => { if (n === seq.current) { setData(d); setError(''); } })
      .catch((e) => { if (n === seq.current) setError(e.message); });
  }, [manage, type, status, query, category, sort, perPage, page]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPicked([]); }, [type, status, query, category, page, perPage, sort]);
  useEffect(() => { setCategory(0); setStatus(''); setPage(1); manage('GET', '/terms', { query: { type } }).then(setTerms).catch(() => setTerms({ taxonomy: '', label: '', terms: [] })); }, [manage, type]);
  useEffect(() => { if (!toast) return undefined; const id = setTimeout(() => setToast(null), 5000); return () => clearTimeout(id); }, [toast]);

  const caps = (me && me.capabilities) || {};
  const textMode = !!(me && me.features && me.features.elementor_text >= 1);
  const types = useMemo(() => {
    const own = me && Array.isArray(me.types) ? me.types.filter((x) => x && x.name) : [];
    return (own.length ? own : [{ name: 'post' }, { name: 'page' }]).filter((ct) => ct.name === type || (caps[ct.name] && caps[ct.name].create));
  }, [me, type]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = (me && me.types || []).find((x) => x.name === type) || {};
  const canCreate = !!(caps[type] && caps[type].create);
  const posts = data ? data.posts : [];
  const flat = useMemo(() => {
    // Indent child categories under their parent in the pickers.
    const byParent = {};
    terms.terms.forEach((x) => { (byParent[x.parent] = byParent[x.parent] || []).push(x); });
    const out = [];
    const walk = (parent, depth) => (byParent[parent] || []).forEach((x) => { out.push({ ...x, depth }); walk(x.id, depth + 1); });
    walk(0, 0);
    return out.length ? out : terms.terms.map((x) => ({ ...x, depth: 0 }));
  }, [terms]);

  const sortBy = (col) => {
    const next = sort.by === col ? { by: col, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { by: col, dir: col === 'modified' ? 'desc' : 'asc' };
    setSort(next); setPref('sort', next); setPage(1);
  };
  const th = (col, label) => {
    const on = sort.by === col;
    return (
      <th scope="col" aria-sort={on ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={`crd-th crd-th-${col}`}>
        <button type="button" className="crd-sortbtn" onClick={() => sortBy(col)} title={t('editor.contentTable.list.sortBy', { column: label })}>
          {label}<span className="crd-arrow" aria-hidden="true">{on ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
        </button>
      </th>
    );
  };

  const apply = async (ids, body, okMsg) => {
    setBusy(true);
    try {
      const r = await manage('POST', '/bulk', { body: { ids, ...body } });
      if (!r.ok) setToast({ kind: 'error', text: t('editor.contentTable.bulk.failed') });
      else setToast({ kind: r.failed ? 'warn' : 'ok', text: r.failed ? t('editor.contentTable.bulk.partial', { ok: r.ok, failed: r.failed }) : (okMsg || t('editor.contentTable.bulk.done', { ok: r.ok })) });
      setPicked([]);
      await load();
    } catch { setToast({ kind: 'error', text: t('editor.contentTable.bulk.error') }); } finally { setBusy(false); setConfirm(null); }
  };
  const setStatusFor = (ids, st) => {
    if (st === 'trash') { setConfirm({ ids, text: t('editor.contentTable.bulk.confirmTrash', { count: ids.length }), run: () => apply(ids, { action: 'status', status: 'trash' }) }); return; }
    apply(ids, { action: 'status', status: st });
  };

  const [bulkStatus, setBulkStatus] = useState('');
  const [catMode, setCatMode] = useState('set');
  const [catPick, setCatPick] = useState(0);
  const allOn = posts.length > 0 && picked.length === posts.length;
  const toggle = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const statusLabel = (s) => t(`editor.contentTable.status.${s}`);
  const counts = (data && data.counts) || {};
  const filtered = !!(query || category || status);
  const canPublishAny = posts.some((p) => p.can.publish);
  const inTrash = status === 'trash';

  return (
    <div className="crd-page">
      <header className="crd-head">
        <h1>{t('editor.contentTable.list.title')}</h1>
        {canCreate && <button type="button" className="crd-btn crd-primary" onClick={onNew}>{type === 'post' ? t('editor.list.newPost') : type === 'page' ? t('editor.list.newPage') : cur.singular ? t('editor.contentTable.list.new', { label: cur.singular }) : t('editor.contentTable.list.newGeneric')}</button>}
      </header>

      <div className="crd-tabs" role="tablist" aria-label={t('editor.contentTable.list.tabs')}>
        {types.map((ct) => (
          <button key={ct.name} type="button" role="tab" aria-selected={type === ct.name} className={`crd-tab ${type === ct.name ? 'is-on' : ''}`} onClick={() => { setType(ct.name); }}>
            {ct.name === 'post' ? t('editor.list.posts') : ct.name === 'page' ? t('editor.list.pages') : (ct.label || ct.name)}
          </button>
        ))}
      </div>

      <div className="crd-chips" role="group" aria-label={t('editor.contentTable.list.filterStatus')}>
        {['', ...STATUSES].filter((s) => s === '' || counts[s] > 0 || status === s).map((s) => (
          <button key={s || 'all'} type="button" className={`crd-chip ${status === s ? 'is-on' : ''}`} aria-pressed={status === s} data-status={s} onClick={() => { setStatus(s); setPage(1); }}>
            {statusLabel(s || 'all')}<span className="crd-count">{s ? (counts[s] || 0) : (counts.all || 0)}</span>
          </button>
        ))}
      </div>

      <div className="crd-tools">
        <input className="crd-input crd-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('editor.contentTable.list.search')} aria-label={t('editor.contentTable.list.search')} />
        {terms.taxonomy && (
          <select className="crd-input" value={category} onChange={(e) => { setCategory(Number(e.target.value)); setPage(1); }} aria-label={t('editor.contentTable.list.filterCategory')}>
            <option value={0}>{t('editor.contentTable.list.allCategories')}</option>
            {flat.map((x) => <option key={x.id} value={x.id}>{'  '.repeat(x.depth)}{x.name} ({x.count})</option>)}
          </select>
        )}
        {filtered && <button type="button" className="crd-btn" onClick={() => { setSearch(''); setQuery(''); setCategory(0); setStatus(''); setPage(1); }}>{t('editor.contentTable.list.reset')}</button>}
        <span className="crd-spacer" />
        {data && <span className="crd-muted" aria-live="polite">{t('editor.contentTable.list.total', { count: data.total })}</span>}
        <label className="crd-muted crd-rows">{t('editor.contentTable.list.perPage')}
          <select className="crd-input" value={perPage} onChange={(e) => { const n = Number(e.target.value); setPerPage(n); setPref('per_page', n); setPage(1); }}>
            {[10, 20, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
      </div>

      {picked.length > 0 && (
        <div className="crd-bulk" role="region" aria-label={t('editor.contentTable.bulk.selected', { count: picked.length })}>
          <strong>{t('editor.contentTable.bulk.selected', { count: picked.length })}</strong>
          {inTrash ? (
            <button type="button" className="crd-btn" disabled={busy} onClick={() => apply(picked, { action: 'status', status: 'restore' })}>{t('editor.contentTable.bulk.restore')}</button>
          ) : (
            <>
              <span className="crd-group">
                <select className="crd-input" value={bulkStatus} onChange={(e) => setBulkStatus(e.target.value)} aria-label={t('editor.contentTable.bulk.changeStatus')}>
                  <option value="">{t('editor.contentTable.bulk.changeStatusPick')}</option>
                  {canPublishAny && <option value="publish">{t('editor.contentTable.bulk.toPublished')}</option>}
                  <option value="draft">{t('editor.contentTable.bulk.toDraft')}</option>
                  <option value="pending">{t('editor.contentTable.bulk.toPending')}</option>
                  {canPublishAny && <option value="private">{t('editor.contentTable.bulk.toPrivate')}</option>}
                  <option value="trash">{t('editor.contentTable.bulk.toTrash')}</option>
                </select>
                <button type="button" className="crd-btn" disabled={busy || !bulkStatus} onClick={() => setStatusFor(picked, bulkStatus)}>{t('editor.contentTable.bulk.apply')}</button>
              </span>
              {terms.taxonomy && (
                <span className="crd-group">
                  <select className="crd-input" value={catMode} onChange={(e) => setCatMode(e.target.value)} aria-label={terms.label}>
                    <option value="set">{t('editor.contentTable.bulk.moveCategory')}</option>
                    <option value="add">{t('editor.contentTable.bulk.addCategory')}</option>
                    <option value="remove">{t('editor.contentTable.bulk.removeCategory')}</option>
                  </select>
                  <select className="crd-input" value={catPick} onChange={(e) => setCatPick(Number(e.target.value))} aria-label={terms.label}>
                    <option value={0}>{t('editor.contentTable.bulk.pickCategory')}</option>
                    {flat.map((x) => <option key={x.id} value={x.id}>{'  '.repeat(x.depth)}{x.name}</option>)}
                  </select>
                  <button type="button" className="crd-btn" disabled={busy || !catPick} onClick={() => apply(picked, { action: 'terms', mode: catMode, terms: [catPick] })}>{t('editor.contentTable.bulk.apply')}</button>
                </span>
              )}
            </>
          )}
          <span className="crd-spacer" />
          <button type="button" className="crd-btn crd-ghost" onClick={() => setPicked([])}>{t('editor.contentTable.bulk.clear')}</button>
        </div>
      )}

      {confirm && (
        <div className="crd-confirm" role="alertdialog" aria-live="assertive">
          <span>{confirm.text}</span>
          <button type="button" className="crd-btn crd-danger" disabled={busy} onClick={confirm.run}>{t('editor.contentTable.bulk.confirm')}</button>
          <button type="button" className="crd-btn" onClick={() => setConfirm(null)}>{t('editor.contentTable.bulk.cancel')}</button>
        </div>
      )}
      <div className="crd-toast-wrap" aria-live="polite">{toast && <div className={`crd-toast crd-toast-${toast.kind}`}>{toast.text}</div>}</div>

      {error && <div className="crd-alert" role="alert">{error}</div>}
      {!data && !error && <p className="crd-muted">{t('editor.contentTable.list.loading')}</p>}
      {data && !posts.length && <div className="crd-empty">{t(filtered ? 'editor.contentTable.list.noResults' : 'editor.contentTable.list.empty')}</div>}

      {posts.length > 0 && (
        <div className="crd-tablewrap">
          <table className="crd-table">
            <thead>
              <tr>
                <th scope="col" className="crd-th-check"><input type="checkbox" checked={allOn} onChange={() => setPicked(allOn ? [] : posts.map((p) => p.id))} aria-label={t('editor.contentTable.list.selectAll')} /></th>
                {th('title', t('editor.contentTable.col.title'))}
                {th('status', t('editor.contentTable.col.status'))}
                {th('author', t('editor.contentTable.col.author'))}
                {terms.taxonomy && <th scope="col" className="crd-th crd-th-cats">{t('editor.contentTable.col.categories')}</th>}
                {th('modified', t('editor.contentTable.col.modified'))}
              </tr>
            </thead>
            <tbody>
              {posts.map((p) => {
                const title = p.title || t('editor.contentTable.list.untitled');
                const gmt = p.modified_gmt && p.modified_gmt !== '0000-00-00 00:00:00' ? new Date(`${p.modified_gmt.replace(' ', 'T')}Z`) : null;
                return (
                  <tr key={p.id} className={picked.includes(p.id) ? 'is-picked' : ''}>
                    <td className="crd-td-check"><input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} aria-label={t('editor.contentTable.list.selectRow', { title })} /></td>
                    <td className="crd-td-title">
                      <button type="button" className="crd-link" onClick={() => onOpen(p)}>{title}</button>
                      {p.builder && <span className="crd-tag">{t('editor.list.builder', { name: p.builder === 'elementor' ? 'Elementor' : 'Divi' })}</span>}
                      {p.builder === 'elementor' && (textMode && p.elementor_text
                        ? <span className="crd-tag crd-tag-text">{t('editor.elementor.listTextMode')}</span>
                        : <span className="crd-muted crd-tag-note">{t('editor.elementor.editWithElementor')}</span>)}
                      <span className="crd-rowtools">
                        <button type="button" className="crd-mini" onClick={() => onOpen(p)}>{t('editor.contentTable.list.edit')}</button>
                        {p.view && <a className="crd-mini" href={p.view} target="_blank" rel="noopener noreferrer">{t('editor.contentTable.list.view')}</a>}
                      </span>
                    </td>
                    <td>
                      {p.status === 'trash' || !(p.can && p.can.publish) ? <span className="crd-pill" data-status={p.status}>{statusLabel(p.status)}</span> : (
                        <select className="crd-pill-select" data-status={p.status} value={p.status} disabled={busy} aria-label={`${t('editor.contentTable.col.status')}: ${title}`} onChange={(e) => setStatusFor([p.id], e.target.value)}>
                          {['publish', 'draft', 'pending', 'future', 'private'].filter((s) => s === p.status || (s !== 'future' && (p.can.publish || !['publish', 'private'].includes(s)))).map((s) => <option key={s} value={s} disabled={s === 'future'}>{statusLabel(s)}</option>)}
                          {p.can.delete && <option value="trash">{statusLabel('trash')}</option>}
                        </select>
                      )}
                    </td>
                    <td className="crd-muted crd-td-author">{p.author}</td>
                    {terms.taxonomy && <td className="crd-td-cats">{p.categories.length ? p.categories.map((x) => <button key={x.id} type="button" className="crd-cat" onClick={() => { setCategory(x.id); setPage(1); }}>{x.name}</button>) : <span className="crd-muted">{t('editor.contentTable.list.noCategory')}</span>}</td>}
                    <td className="crd-muted crd-nowrap">{gmt ? formatDate(gmt) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {data && data.pages > 1 && (
        <div className="crd-pager">
          <button type="button" className="crd-btn" disabled={page <= 1} onClick={() => setPage((x) => x - 1)}>{t('editor.contentTable.list.prev')}</button>
          <span className="crd-muted">{t('editor.contentTable.list.pageOf', { page, pages: data.pages })}</span>
          <button type="button" className="crd-btn" disabled={page >= data.pages} onClick={() => setPage((x) => x + 1)}>{t('editor.contentTable.list.next')}</button>
        </div>
      )}
    </div>
  );
}
