// Copyroom editor entry: mounts EditorApp (the editor shell in editor/src) inside this site's admin.
import React from 'react';
import { createRoot } from 'react-dom/client';
import EditorApp from '../editor/src/EditorApp';
import Home from './ui/Home.jsx';

const cfg = window.CopyroomEditor || {};
const mount = document.getElementById('copyroom-root');
if (mount) {
  // The editor window follows the language of the interface (Arabic reads right to left). The page itself keeps the site's own direction.
  const dir = cfg.locale === 'ar' ? 'rtl' : 'ltr';
  document.documentElement.setAttribute('dir', dir);
  mount.setAttribute('dir', dir);
  createRoot(mount).render(<EditorApp backHref={cfg.backHref || cfg.adminUrl || '/wp-admin/'} initialOpen={cfg.open && (cfg.open.post || cfg.open.new) ? cfg.open : null} renderHome={(p) => <Home {...p} />} />);
}
