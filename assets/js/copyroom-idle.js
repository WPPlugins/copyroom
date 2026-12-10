/* Copyroom idle time-out: after N minutes without activity a one-minute warning appears, then the user is signed out. */
(function () {
  'use strict';
  var cfg = window.CopyroomEditor || {};
  var idle = cfg.idle || {};
  var minutes = parseInt(idle.minutes, 10) || 0;
  if (!minutes) return;
  var strings = cfg.strings || {};
  var warn = (parseInt(idle.warnSeconds, 10) || 60) * 1000;
  var limit = minutes * 60 * 1000;
  // Warning never longer than half the limit: with a 1-minute limit a 60 s warning would show at once, every second.
  if (warn > limit / 2) warn = Math.floor(limit / 2);
  var last = Date.now();
  var lastPing = 0;
  // Ping often enough that the server limit (plus its grace) is never reached while the writer is active.
  var pingEvery = Math.min(60000, Math.floor(limit / 4));
  // Tells the server the writer is active (at most once a minute). The server signs the writer out when this stops for N minutes.
  function ping() {
    if (!idle.pingUrl || Date.now() - lastPing < pingEvery) return;
    lastPing = Date.now();
    var fd = new FormData();
    fd.append('action', 'copyroom_idle_ping');
    fd.append('nonce', idle.nonce || '');
    fetch(idle.pingUrl, { method: 'POST', credentials: 'same-origin', body: fd }).catch(function () { /* offline: the next activity tries again */ });
  }
  var box = null;
  var tick = null;
  var autosave = !!(cfg.features && cfg.features.autosave);
  function flush() { try { window.dispatchEvent(new Event('copyroom-flush')); } catch (e) { /* ignore */ } }

  function activity() { if (!box) { last = Date.now(); ping(); } }
  ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll', 'wheel'].forEach(function (e) { window.addEventListener(e, activity, { passive: true, capture: true }); });

  function show(left) {
    if (!box) {
      box = document.createElement('div');
      box.setAttribute('role', 'alertdialog');
      box.setAttribute('aria-live', 'assertive');
      box.style.cssText = 'position:fixed;inset:0;z-index:2147483000;background:rgba(15,23,42,.55);display:flex;align-items:center;justify-content:center;font:16px/1.5 system-ui,sans-serif';
      var card = document.createElement('div');
      card.style.cssText = 'background:#fff;color:#0f172a;border-radius:12px;padding:24px 28px;max-width:26rem;box-shadow:0 20px 50px rgba(0,0,0,.3)';
      var h = document.createElement('h2'); h.textContent = strings.idleTitle || 'Are you still there?'; h.style.cssText = 'margin:0 0 8px;font-size:1.25rem';
      var p = document.createElement('p'); p.id = 'copyroom-idle-text'; p.style.margin = '0 0 16px';
      var b = document.createElement('button'); b.type = 'button'; b.textContent = strings.idleStay || 'Stay signed in';
      b.style.cssText = 'background:#1d4ed8;color:#fff;border:0;border-radius:8px;padding:10px 18px;font-size:1rem;cursor:pointer';
      b.addEventListener('click', function () { document.body.removeChild(box); box = null; last = Date.now(); lastPing = 0; ping(); });
      card.appendChild(h); card.appendChild(p); card.appendChild(b); box.appendChild(card); document.body.appendChild(box); b.focus();
    }
    var t = document.getElementById('copyroom-idle-text');
    if (t) t.textContent = (strings.idleBody || 'You will be signed out in %s seconds.').replace('%s', String(left)) + ' ' + (autosave ? (strings.idleSaved || '') : (strings.idleSaveNow || ''));
  }

  ping();
  tick = setInterval(function () {
    var idleFor = Date.now() - last;
    if (!box && idleFor >= limit - warn) { if (autosave) flush(); show(Math.max(0, Math.ceil((limit - idleFor) / 1000))); }
    else if (box) {
      var left = Math.ceil((limit - (Date.now() - last)) / 1000);
      if (left <= 0) { if (autosave) flush(); clearInterval(tick); window.location.href = idle.logoutUrl || '/wp-login.php?action=logout'; return; }
      show(left);
    }
  }, 1000);
})();

/* Free plugin: tell writers up front that the time-out does not save for them. */
(function () {
  'use strict';
  var cfg = window.CopyroomEditor || {};
  var idle = cfg.idle || {};
  var minutes = parseInt(idle.minutes, 10) || 0;
  if (!minutes || (cfg.features && cfg.features.autosave)) return;
  try { if (window.sessionStorage.getItem('copyroom_idle_note') === '1') return; } catch (e) { /* ignore */ }
  var s = cfg.strings || {};
  var bar = document.createElement('div');
  bar.setAttribute('role', 'note');
  bar.style.cssText = 'position:fixed;inset-inline:0;inset-block-end:0;z-index:99990;display:flex;gap:14px;align-items:center;justify-content:center;flex-wrap:wrap;padding:9px 16px;background:#fff7e0;color:#4a3500;border-top:1px solid #f0d58a;font:14px/1.4 system-ui,sans-serif';
  var t = document.createElement('span');
  t.textContent = (s.idleNote || 'You are signed out after %d minutes without activity, and unsaved work is lost. Save often (Ctrl+S).').replace('%d', String(minutes));
  var b = document.createElement('button');
  b.type = 'button'; b.textContent = s.idleNoteOk || 'Got it';
  b.style.cssText = 'border:1px solid #c9a227;background:#fff;color:#4a3500;border-radius:6px;padding:4px 12px;cursor:pointer';
  // The bar is fixed to the bottom of the window: tell the page how tall it is, so sticky bottom bars (Save) and the page end stay clear of it.
  function reserve() {
    var h = bar.isConnected ? Math.ceil(bar.getBoundingClientRect().height) : 0;
    document.documentElement.style.setProperty('--copyroom-note-h', h + 'px');
    document.body.style.paddingBottom = h ? h + 'px' : '';
  }
  b.addEventListener('click', function () { try { window.sessionStorage.setItem('copyroom_idle_note', '1'); } catch (e) { /* ignore */ } bar.remove(); reserve(); });
  bar.appendChild(t); bar.appendChild(b);
  function show() { if (bar.isConnected) return; document.body.appendChild(bar); reserve(); window.addEventListener('resize', reserve); }
  document.addEventListener('DOMContentLoaded', show);
  if (document.readyState !== 'loading') show();
})();
