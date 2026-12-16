// The Copyroom dashboard: a dark home with Content and Settings. Opening an item hands over to the shared editor.
import React, { useState } from 'react';
import { useI18n } from '../shims/i18n';
import ContentTable from '../../editor/src/ContentTable';
import Settings from './Settings.jsx';
import Profile from './Profile.jsx';
import ReviewCard from './ReviewCard.jsx';
import { pref, setPref } from './api.js';
import './ui.css';
import '../../editor/src/contentTable.css';
import { BRAND_ICON } from './brandIcon.js';

const cfg = () => window.CopyroomEditor || {};

export default function Home(props) {
  const { t, locale } = useI18n();
  const c = cfg();
  const allowedView = (c.view === 'settings' && c.canAdmin) || c.view === 'profile' ? c.view : 'content';
  const [view, setView] = useState(allowedView);
  const go = (v) => {
    setView(v);
    try { const u = new URL(window.location.href); if (v !== 'content') u.searchParams.set('view', v); else u.searchParams.delete('view'); window.history.replaceState(null, '', u.toString()); } catch { /* ignore */ }
  };
  // Dark or light. The first visit follows the system setting; the choice is remembered in this browser.
  const [theme, setTheme] = useState(() => pref('theme', null) || (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));
  const flip = () => { const n = theme === 'dark' ? 'light' : 'dark'; setTheme(n); setPref('theme', n); };
  const [min, setMin] = useState(() => pref('side_min', false));
  const toggleMin = () => { const n = !min; setMin(n); setPref('side_min', n); };
  const rtl = locale === 'ar';
  const brandName = (c.brand && c.brand.name) || 'Copyroom';
  const brandLogo = (c.brand && c.brand.logo) || BRAND_ICON;
  const nav = [{ id: 'content', label: t('editor.copyroom.nav.content'), icon: 'M4 5h16v3H4zM4 10.5h16v3H4zM4 16h10v3H4z' }];
  nav.push({ id: 'profile', label: t('editor.copyroom.nav.profile'), icon: 'M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z' });
  if (c.canAdmin) nav.push({ id: 'settings', label: t('editor.copyroom.nav.settings'), icon: 'M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7zm8.2 4.7l1.6 1.2-1.8 3.1-1.9-.6a7.6 7.6 0 01-1.7 1l-.4 2h-3.6l-.4-2a7.6 7.6 0 01-1.7-1l-1.9.6-1.8-3.1 1.6-1.2a7.7 7.7 0 010-2l-1.6-1.2 1.8-3.1 1.9.6a7.6 7.6 0 011.7-1l.4-2h3.6l.4 2a7.6 7.6 0 011.7 1l1.9-.6 1.8 3.1-1.6 1.2c.1.7.1 1.3 0 2z' });
  return (
    <div className={`crd ${min ? 'is-min' : ''} wp-exclude-emoji`} data-theme={theme} dir={rtl ? 'rtl' : 'ltr'}>
      <aside className="crd-side" aria-label={t('editor.copyroom.nav.menu')}>
        <div className="crd-brand"><img className="crd-logo" src={brandLogo} alt="" width="30" height="30" /><span>{brandName}</span></div>
        <nav>
          {nav.map((n) => (
            <button key={n.id} type="button" className={`crd-nav ${view === n.id ? 'is-on' : ''}`} aria-current={view === n.id ? 'page' : undefined} title={n.label} aria-label={n.label} onClick={() => go(n.id)}>
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d={n.icon} fill="currentColor" /></svg><span className="crd-nav-t">{n.label}</span>
            </button>
          ))}
        </nav>
        <div className="crd-side-foot">
          <button type="button" className="crd-nav crd-collapse" onClick={toggleMin} aria-expanded={!min} title={min ? t('editor.copyroom.nav.sidebarExpand') : t('editor.copyroom.nav.sidebarCollapse')} aria-label={min ? t('editor.copyroom.nav.sidebarExpand') : t('editor.copyroom.nav.sidebarCollapse')}>
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg><span className="crd-nav-t">{t('editor.copyroom.nav.sidebarCollapse')}</span>
          </button>
          <button type="button" className="crd-nav" onClick={flip} aria-pressed={theme === 'light'}>
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d={theme === 'dark' ? 'M12 4.5a1 1 0 011 1V7a1 1 0 11-2 0V5.5a1 1 0 011-1zm0 12a4.5 4.5 0 100-9 4.5 4.5 0 000 9zm0 3a1 1 0 011 1v1.5a1 1 0 11-2 0V20.5a1 1 0 011-1zM4.5 12a1 1 0 011-1H7a1 1 0 110 2H5.5a1 1 0 01-1-1zm12 0a1 1 0 011-1h1.5a1 1 0 110 2H17.5a1 1 0 01-1-1z' : 'M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z'} /></svg>
            <span className="crd-nav-t">{theme === 'dark' ? t('editor.copyroom.nav.themeLight') : t('editor.copyroom.nav.themeDark')}</span>
          </button>
          <a className="crd-nav" href={c.siteUrl}  title={t('editor.copyroom.nav.viewSite')} aria-label={t('editor.copyroom.nav.viewSite')}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3v2h3.59l-9.83 9.83 1.41 1.41L19 6.41V10h2V3h-7zM5 5h6V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-6h-2v6H5V5z" fill="currentColor" /></svg><span className="crd-nav-t">{t('editor.copyroom.nav.viewSite')}</span></a>
          {c.adminLocked ? null : <a className="crd-nav" href={c.adminUrl}  title={t('editor.copyroom.nav.wpAdmin')} aria-label={t('editor.copyroom.nav.wpAdmin')}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" fill="currentColor" /></svg><span className="crd-nav-t">{t('editor.copyroom.nav.wpAdmin')}</span></a>}
          <a className="crd-nav" href={c.logoutUrl}  title={t('editor.copyroom.nav.signOut')} aria-label={t('editor.copyroom.nav.signOut')}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5-5-5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4V5z" fill="currentColor" /></svg><span className="crd-nav-t">{t('editor.copyroom.nav.signOut')}</span></a>
          <div className="crd-who">{c.userName}
          </div>
        </div>
      </aside>
      <main className="crd-main">
        {view === 'profile' ? <div className="crd-page"><header className="crd-head"><h1>{t('editor.copyroom.profile.pageTitleFree')}</h1></header><p className="crd-muted crd-intro">{t('editor.copyroom.profile.pageIntroFree')}</p><Profile /></div>
          : view === 'settings' && c.canAdmin ? <Settings />
          : <><ReviewCard /><ContentTable {...props} /></>
        }
      </main>
    </div>
  );
}
