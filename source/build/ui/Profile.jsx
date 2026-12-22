// Copyroom "Profile & Security": account details, password guidance, the writer's own two-step status and (Pro) the writer signature.
import React, { useEffect, useState } from 'react';
import { useI18n } from '../shims/i18n';

const cfg = () => (typeof window !== 'undefined' && window.CopyroomEditor) || {};

async function pwFetch(body) {
  const c = cfg();
  const res = await fetch(`${String(c.restBase || '').replace(/\/editor$/, '')}/user/password`, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'X-WP-Nonce': c.nonce, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json && json.message) || `HTTP ${res.status}`);
  return json;
}

function PasswordForm() {
  const { t } = useI18n();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const submit = async (e) => {
    e.preventDefault();
    if (f.next.length < 8) { setMsg({ kind: 'error', text: t('editor.copyroom.profile.pwShort') }); return; }
    if (f.next !== f.confirm) { setMsg({ kind: 'error', text: t('editor.copyroom.profile.pwMismatch') }); return; }
    setBusy(true); setMsg(null);
    try { await pwFetch({ current: f.current, new: f.next, confirm: f.confirm }); setF({ current: '', next: '', confirm: '' }); setMsg({ kind: 'ok', text: t('editor.copyroom.profile.pwDone') }); } catch (err) { setMsg({ kind: 'error', text: err.message }); }
    setBusy(false);
  };
  const input = (id, k, label, auto) => (
    <div className="crd-field"><label htmlFor={id} className="crd-label">{label}</label>
      <input id={id} className="crd-input" type="password" autoComplete={auto} value={f[k]} onChange={(e) => set(k, e.target.value)} required /></div>
  );
  return (
    <form className="crd-pw-form" onSubmit={submit} data-testid="password-form">
      {input('cr-pw-cur', 'current', t('editor.copyroom.profile.pwCurrent'), 'current-password')}
      {input('cr-pw-new', 'next', t('editor.copyroom.profile.pwNew'), 'new-password')}
      {input('cr-pw-conf', 'confirm', t('editor.copyroom.profile.pwConfirm'), 'new-password')}
      <button type="submit" className="crd-btn crd-primary" disabled={busy}>{t('editor.copyroom.profile.pwUpdate')}</button>
      {msg && <p className={`crd-msg crd-msg-${msg.kind}`} role={msg.kind === 'error' ? 'alert' : 'status'}>{msg.text}</p>}
    </form>
  );
}

async function profileFetch(method, body) {
  const c = cfg();
  const res = await fetch(`${String(c.restBase || '').replace(/\/editor$/, '')}/user/profile`, {
    method, credentials: 'same-origin',
    headers: { 'X-WP-Nonce': c.nonce, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error((json && json.message) || `HTTP ${res.status}`);
  return json;
}

const PFIELDS = ['first_name', 'last_name', 'nickname', 'display_name', 'email', 'website', 'bio'];

function ProfileForm() {
  const { t } = useI18n();
  const c = cfg();
  const p0 = c.profile || {};
  const [p, setP] = useState(p0);
  const [f, setF] = useState(() => Object.fromEntries(PFIELDS.map((k) => [k, p0[k] || ''])));
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [curPw, setCurPw] = useState('');
  const emailChanged = String(f.email || '').trim().toLowerCase() !== String(p.email || '').trim().toLowerCase();
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const save = async (alsoSync) => {
    setBusy(true); setMsg(null);
    try {
      const r = await profileFetch('POST', emailChanged ? { ...f, current_password: curPw } : f);
      setP(r); if (typeof window !== 'undefined' && window.CopyroomEditor) window.CopyroomEditor.profile = r;
      setF(Object.fromEntries(PFIELDS.map((k) => [k, r[k] || ''])));
      setCurPw('');
      setMsg({ kind: 'ok', text: t('editor.copyroom.profile.saved') });
    } catch (err) { setMsg({ kind: 'error', text: err.message }); }
    setBusy(false);
  };
  const input = (id, k, label, type = 'text', dir) => (
    <div className="crd-field" key={id}><label htmlFor={id} className="crd-label">{label}</label>
      <input id={id} className="crd-input" type={type} dir={dir} value={f[k]} onChange={(e) => set(k, e.target.value)} /></div>
  );
  const shown = p.display_name || p.name || p.username || '';
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(false); }} data-testid="profile-form">
      <div className="crd-profile-hero" style={{ display: 'flex', gap: 16, alignItems: 'center', marginBottom: 16 }}>
        {/^https?:\/\//i.test(p.avatar || '')
          ? <img src={p.avatar} alt={t('editor.copyroom.profile.avatar')} width="64" height="64" style={{ width: 64, height: 64, borderRadius: '50%', objectFit: 'cover' }} />
          : <span aria-hidden="true" style={{ width: 64, height: 64, borderRadius: '50%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(127,127,127,.25)', fontSize: 28 }}>{(shown[0] || '?').toUpperCase()}</span>}
        <div>
          <strong>{shown}</strong>
          <div><span className="crd-badge" dir="ltr">@{p.username}</span> {p.role ? <span className="crd-badge">{p.role}</span> : null}</div>
          <p className="crd-help">{t('editor.copyroom.profile.avatarGravatar')}</p>
        </div>
      </div>
      <div className="crd-field-row">
        {input('cr-pf-first', 'first_name', t('editor.copyroom.profile.firstName'))}
        {input('cr-pf-last', 'last_name', t('editor.copyroom.profile.lastName'))}
      </div>
      <div className="crd-field-row">
        {input('cr-pf-nick', 'nickname', t('editor.copyroom.profile.nickname'))}
        {input('cr-pf-disp', 'display_name', t('editor.copyroom.profile.displayName'))}
      </div>
      <div className="crd-field-row">
        {input('cr-pf-email', 'email', t('editor.copyroom.profile.email'), 'email', 'ltr')}
        {input('cr-pf-web', 'website', t('editor.copyroom.profile.website'), 'url', 'ltr')}
      </div>
      {emailChanged ? (
        <div className="crd-field" data-testid="profile-email-password">
          <label htmlFor="cr-pf-curpw" className="crd-label">{t('editor.copyroom.profile.pwCurrent')}</label>
          <input id="cr-pf-curpw" className="crd-input" type="password" autoComplete="current-password" value={curPw} onChange={(e) => setCurPw(e.target.value)} />
          <p className="crd-help">{t('editor.copyroom.profile.emailPasswordHelp')}</p>
        </div>
      ) : null}
      <div className="crd-field"><label htmlFor="cr-pf-bio" className="crd-label">{t('editor.copyroom.profile.bio')}</label>
        <textarea id="cr-pf-bio" className="crd-input" rows="3" value={f.bio} onChange={(e) => set('bio', e.target.value)} />
        <p className="crd-help">{t('editor.copyroom.profile.bioHelp')}</p></div>
      <p>
        <button type="submit" className="crd-btn crd-primary" disabled={busy}>{t('editor.copyroom.profile.save')}</button>{' '}
        {p.profileUrl ? <a className="crd-btn" href={p.profileUrl}>{t('editor.copyroom.profile.editInWp')}</a> : null}
      </p>
      {msg && <p className={`crd-msg crd-msg-${msg.kind}`} role={msg.kind === 'error' ? 'alert' : 'status'}>{msg.text}</p>}
    </form>
  );
}


export default function Profile() {
  const { t } = useI18n();
  const c = cfg();
  return (
    <>
      <div className="crd-row-2 crd-row-stretch">
      <section className="crd-card">
        <h2>{t('editor.copyroom.profile.title')}</h2>
        <ProfileForm />
      </section>
      <section className="crd-card">
        <h2>{t('editor.copyroom.profile.securityTitle')}</h2>
        <p className="crd-help">{t('editor.copyroom.profile.passwordHelp')}</p>
        <PasswordForm />
      </section>
      </div>
    </>
  );
}
