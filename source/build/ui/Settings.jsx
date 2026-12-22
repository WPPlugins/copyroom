// Copyroom settings inside the dashboard. Reads and writes the same options as Settings > Copyroom in wp-admin, through the same
// sanitising, so a change made here shows there and the other way round.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../shims/i18n';
import { manage } from './api.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function Check({ id, label, checked, onChange, disabled }) {
  return <label className="crd-check" htmlFor={id}><input id={id} type="checkbox" checked={!!checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} /> <span>{label}</span></label>;
}
// Eye icon with a floating help bubble on hover or keyboard focus. recommended adds a "(Recommended)" badge.
function HelpTip({ text, recommended }) {
  const { t } = useI18n();
  const id = useMemo(() => `crd-tip-${Math.random().toString(36).slice(2, 9)}`, []);
  return (
    <span className="crd-helptip-wrap">
      <button type="button" className="crd-helptip-icon" aria-describedby={id} aria-label={t('editor.copyroom.settings.helpLabel')}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" /></svg>
      </button>
      <span role="tooltip" id={id} className="crd-helptip-bubble">
        {recommended ? <strong className="crd-helptip-rec">{t('editor.copyroom.settings.helpRecommended')}</strong> : null}
        {text}
      </span>
    </span>
  );
}
function Field({ id, label, help, children }) {
  return <div className="crd-field"><label htmlFor={id} className="crd-label">{label}</label>{children}{help && <p className="crd-help">{help}</p>}</div>;
}

// Opens the WordPress Media Library and writes the chosen image URL into the login logo field.

export default function Settings() {
  return <AdminSettings />;
}

function AdminSettings() {
  const { t, locale } = useI18n();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [form, setForm] = useState(null);      // copyroom_settings
  const [state, setState] = useState({ busy: false, msg: null });
  const hashTab = () => 'general';
  const [tab, setTab] = useState(hashTab);
  const hashScrolled = useRef(false); // jump to the #cr-... card once, not again each time the data refreshes (Test connection, Save)

  const hydrate = (d) => {
    setData(d); setForm(d.settings);
  };
  useEffect(() => { manage('GET', '/settings').then(hydrate).catch((e) => setError(e.message)); }, []);
  // a link such as ...&view=settings#cr-login opens the page at that card
  useEffect(() => { if (data && !hashScrolled.current && window.location.hash && tab === hashTab()) { hashScrolled.current = true; const el = document.getElementById(window.location.hash.slice(1)); if (el) { el.scrollIntoView({ block: 'start' }); const f = el.querySelector('select,input'); if (f) f.focus({ preventScroll: true }); } } }, [data, tab]);

  const dirty = useMemo(() => !!data && !same(form, data.settings), [data, form]);

  const save = async (extra = {}) => {
    setState({ busy: true, msg: null });
    try {
      const body = { settings: form };
      const next = await manage('PUT', '/settings', { body });
      hydrate(next);
      setState({ busy: false, msg: { kind: 'ok', text: t('editor.copyroom.settings.saved') } });
    } catch (e) { setState({ busy: false, msg: { kind: 'error', text: t('editor.copyroom.settings.saveError', { message: e.message }) } }); }
  };

  if (error) return <div className="crd-page"><div className="crd-alert" role="alert">{t('editor.copyroom.settings.loadError')} {error}</div></div>;
  if (!data || !form) return <div className="crd-page"><p className="crd-muted">{t('editor.copyroom.settings.loading')}</p></div>;

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const list = (k) => (Array.isArray(form[k]) ? form[k] : []);
  const flip = (k, v, on) => set(k, on ? [...new Set([...list(k), v])] : list(k).filter((x) => x !== v));


  const renderGeneral = () => (
    <>
      <div className="crd-row-2">
      <section className="crd-card">
        <h2>{t('editor.copyroom.settings.who')}</h2>
        <p className="crd-help">{t('editor.copyroom.settings.roleHelp')}</p>
        <div className="crd-checks">
          {data.roles.map((r) => <Check key={r.slug} id={`cr-role-${r.slug}`} label={r.name} checked={list('roles').includes(r.slug)} onChange={(v) => flip('roles', r.slug, v)} />)}
        </div>
      </section>

      <section className="crd-card">
        <h2>{t('editor.copyroom.settings.redirectTitle')}</h2>
        <Check id="cr-redirect" label={t('editor.copyroom.settings.redirect')} checked={form.redirect} onChange={(v) => set('redirect', v ? 1 : 0)} />
        <Check id="cr-adminredirect" label={t('editor.copyroom.settings.adminRedirect')} checked={form.admin_redirect} onChange={(v) => set('admin_redirect', v ? 1 : 0)} />
        <Field id="cr-idle" label={t('editor.copyroom.settings.idle')} help={t('editor.copyroom.settings.idleHelp')}>
          <input id="cr-idle" className="crd-input crd-narrow" type="number" min="0" max="1440" value={form.idle_minutes} onChange={(e) => set('idle_minutes', Number(e.target.value))} />
        </Field>
      </section>
      </div>

      <section className="crd-card crd-card-full">
        <h2>{t('editor.copyroom.settings.types')}</h2>
        <p className="crd-help">{t('editor.copyroom.settings.typesHelp')}</p>
        <div className="crd-checks">
          {data.types.filter((x) => !['post', 'page'].includes(x.name)).map((x) => <Check key={x.name} id={`cr-type-${x.name}`} label={x.label} checked={list('post_types').includes(x.name)} onChange={(v) => flip('post_types', x.name, v)} />)}
        </div>
        {data.elementor && <Check id="cr-elementor" label={t('editor.copyroom.settings.elementor')} checked={form.elementor_text} onChange={(v) => set('elementor_text', v ? 1 : 0)} />}
      </section>


      <section className="crd-card crd-info" data-testid="history-card">
        <h2>{t('editor.copyroom.settings.historyTitle')}</h2>
        <p>{t('editor.copyroom.settings.historyIntro')}</p>
        <ul className="crd-help">
          <li>{t('editor.copyroom.settings.historyDrafts')}</li>
        </ul>
        <p className="crd-help">{t('editor.copyroom.settings.historyNote')}</p>
      </section>
    </>
  );



  const ALL_TABS = [
    { id: 'general', label: t('editor.copyroom.settings.tabGeneral'), intro: t('editor.copyroom.settings.tabIntroGeneral'), render: renderGeneral },
  ];
  const TABS = ALL_TABS;
  const cur = TABS.find((x) => x.id === tab) || TABS[0];
  const showSave = true;
  const onTabKey = (e) => {
    const i = TABS.findIndex((x) => x.id === cur.id);
    const dir = document.documentElement.dir === 'rtl' ? -1 : 1;
    let n = -1;
    if (e.key === 'ArrowRight') n = i + dir; else if (e.key === 'ArrowLeft') n = i - dir; else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = TABS.length - 1;
    if (n < 0) return;
    e.preventDefault();
    n = (n + TABS.length) % TABS.length;
    setTab(TABS[n].id);
    const el = document.getElementById(`cr-tab-${TABS[n].id}`); if (el) el.focus();
  };

  return (
    <div className="crd-page crd-settings">
      <header className="crd-head">
        <h1>{t('editor.copyroom.settings.title')}</h1>
        <a className="crd-btn" href={data.wp_settings_url}>{t('editor.copyroom.settings.wpLink')}</a>
      </header>
      <p className="crd-muted crd-intro">{t('editor.copyroom.settings.intro')}</p>

      <div className="crd-tabs" role="tablist" aria-label={t('editor.copyroom.settings.tabsLabel')} onKeyDown={onTabKey}>
        {TABS.map((x) => (
          <button key={x.id} type="button" role="tab" id={`cr-tab-${x.id}`} aria-selected={cur.id === x.id} aria-controls={`cr-panel-${x.id}`} tabIndex={cur.id === x.id ? 0 : -1} className={`crd-tab${cur.id === x.id ? ' is-on' : ''}`} onClick={() => setTab(x.id)}>{x.label}</button>
        ))}
      </div>
      <div role="tabpanel" id={`cr-panel-${cur.id}`} aria-labelledby={`cr-tab-${cur.id}`} className="crd-tabpanel">
        <p className="crd-muted crd-tabintro">{cur.intro}</p>
        {cur.render()}
      </div>

      {showSave && <div className="crd-savebar" role="region">
        <span className={state.msg ? `crd-msg crd-msg-${state.msg.kind}` : 'crd-muted'} aria-live="polite">{state.msg ? state.msg.text : dirty ? t('editor.copyroom.settings.unsaved') : ''}</span>
        <span className="crd-spacer" />
        {dirty && <button type="button" className="crd-btn crd-ghost" onClick={() => { hydrate(data); setState({ busy: false, msg: null }); }}>{t('editor.copyroom.settings.discard')}</button>}
        <button type="button" className="crd-btn crd-primary" disabled={state.busy || !dirty} onClick={() => save()}>{state.busy ? t('editor.copyroom.settings.saving') : t('editor.copyroom.settings.save')}</button>
      </div>}
    </div>
  );
}
