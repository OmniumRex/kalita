/* Калита (Kalita) — user interface. Drawing the screen and starting the app. Loaded last. */
'use strict';

// ---------- main render ----------
/** Colour theme: 'auto' follows the phone. The choice is mirrored under a small key so js/theme.js can apply it before the first paint. */
function applyTheme() {
  const th = S.get().settings.theme;
  const root = document.documentElement;
  if (th === 'light' || th === 'dark') root.setAttribute('data-theme', th);
  else root.removeAttribute('data-theme');
  try {
    if (localStorage.getItem('moneylog.theme') !== th) localStorage.setItem('moneylog.theme', th);
  } catch (e) {
    /* ignore */
  }
}

function render() {
  applyTheme();
  const app = document.getElementById('app');
  // the scrolling box stays in place between redraws (taking it out would forget how far it was scrolled)
  const box = scroller() || h('div', { class: 'scroller', tabindex: '-1' }, h('div', { class: 'page' }));
  if (!box.isConnected) app.replaceChildren(box);
  const y = box.scrollTop;
  const places = state.drawn === state.tab + state.month ? barPlaces() : new Map();
  state.drawn = state.tab + state.month;
  document.documentElement.lang = I18N.getLang();
  if (state.tab === 'plans' && !sectionsOn().length) state.tab = 'journal'; // every section was switched off (or restored data has none)
  if (state.tab === 'journal' || state.tab === 'stats') {
    const newest = L.lastMonth(S.get(), L.todayStr());
    if (state.month > newest) state.month = newest;
  }
  const views = { journal: journalView, stats: statsView, wallet: walletView, plans: plansView, settings: settingsView };
  const view = views[state.tab]();
  box.firstChild.replaceChildren(...present([topbar(), view]));
  while (app.lastChild !== box) app.lastChild.remove();
  app.append(...present([state.tab === 'settings' ? null : h('button', { class: 'fab', 'aria-label': t('form.newTitle'), onclick: () => openForm(null) }, '+'), navbar()]));
  fitSummary();
  fitBars();
  fitWallet();
  fitMonths();
  document.querySelectorAll('.bars').forEach((el) => {
    const at = places.get(el.closest('.card').querySelector('h3').textContent);
    if (at !== undefined) el.scrollLeft = at;
  });
  box.scrollTop = y; // last: the content has its final height now
  if (window.DevTools) window.DevTools.refresh(); // developer panel (js/devtools.js) re-translates itself
}

function topbar() {
  const title = t('nav.' + state.tab);
  const bar = h('header', { class: 'topbar' + (state.tab === 'wallet' ? ' withbtn' : '') }, h('h1', { class: 'title' }, title));
  if (state.tab === 'journal' || state.tab === 'stats') { // the wallet is about all time: no month switcher
    const cur = L.monthKey(L.todayStr());
    const newest = L.lastMonth(S.get(), L.todayStr());
    bar.append(
      h(
        'div',
        { class: 'monthnav' + (state.tab === 'journal' && L.searchActive(state.search) ? ' hidden' : '') }, // a search looks through all months
        h('button', { class: 'iconbtn', 'aria-label': '‹', onclick: () => { state.month = L.shiftMonth(state.month, -1); render(); } }, '‹'),
        h('button', { class: 'label', title: t('journal.thisMonth'), onclick: () => { state.month = cur; render(); } }, monthLabel(state.month)),
        h('button', { class: 'iconbtn', 'aria-label': '›', disabled: state.month >= newest, onclick: () => { state.month = L.shiftMonth(state.month, 1); render(); } }, '›')
      )
    );
  }
  if (state.tab === 'wallet') {
    const hid = walletHidden();
    bar.append(h('button', { class: 'iconbtn walleye', type: 'button', 'aria-pressed': hid ? 'true' : 'false', 'aria-label': t(hid ? 'wallet.show' : 'wallet.hide'), title: t(hid ? 'wallet.show' : 'wallet.hide'), onclick: () => { S.get().settings.walletHidden = !hid; S.save(); render(); } }, eyeIcon(!hid)));
  }
  return bar;
}

function navbar() {
  const item = (id, icon, label) =>
    h('button', { 'aria-current': state.tab === id ? 'page' : null, onclick: () => { state.tab = id; render(); scrollToTop(); } }, h('span', { class: 'ic' }, icon), label);
  return h('nav', { class: 'nav' }, item('journal', '📒', t('nav.journal')), item('stats', '📊', t('nav.stats')), item('wallet', '👛', t('nav.wallet')), sectionsOn().length ? item('plans', '🗒️', t('nav.plans')) : null, item('settings', '⚙️', t('nav.settings')));
}

// small surface for the developer panel (js/devtools.js)
window.MoneyLogApp = { render, confirm: confirmDialog };

// ---------- start ----------
/**
 * On a phone the keyboard and the browser's own bars cover part of the page. The window layer follows the visible part,
 * so the bottom of a window (the Save button) is never cut off. Not while the page is zoomed with two fingers.
 */
function fitLayer() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement.style;
  if (vv.scale > 1.01) {
    root.removeProperty('--vvh');
    root.removeProperty('--vvt');
    return;
  }
  root.setProperty('--vvh', Math.round(vv.height) + 'px');
  root.setProperty('--vvt', Math.round(vv.offsetTop) + 'px');
  const el = document.activeElement;
  if (el && el.closest && el.closest('.sheet') && el.tagName === 'INPUT') el.scrollIntoView({ block: 'nearest' });
}

function start() {
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', fitLayer);
    window.visualViewport.addEventListener('scroll', fitLayer);
    fitLayer();
  }
  const d = S.init({ onError: () => toast(t('settings.storageWarn')) });
  I18N.setLang(d.settings.lang);
  render();
  maybeRemindBackup();
  if (hasPhotos()) Photos.gc(L.photoOwners(S.get())).catch(() => {}); // photos nobody points to are removed after a week, never at once
  // a field with nothing to do on Enter (Settings, names): put the phone keyboard away
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && !e.defaultPrevented && e.target.tagName === 'INPUT' && !['checkbox', 'radio', 'file'].includes(e.target.type)) leaveField(e.target);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || !openSheets.length) return;
    e.preventDefault();
    openSheets[openSheets.length - 1].esc();
  });
  // scrolling with the keyboard: with nothing focused the browser would try the page, which does not scroll
  document.addEventListener('keydown', (e) => {
    if (e.target !== document.body || openSheets.length || e.ctrlKey || e.metaKey || e.altKey) return;
    const box = scroller();
    const step = { ArrowDown: 60, ArrowUp: -60, PageDown: box.clientHeight * 0.9, PageUp: -box.clientHeight * 0.9, ' ': box.clientHeight * 0.9, End: box.scrollHeight, Home: -box.scrollHeight }[e.key];
    if (!step) return;
    e.preventDefault();
    box.scrollBy(0, e.key === ' ' && e.shiftKey ? -step : step);
  });
  window.addEventListener('popstate', () => Back.popped());
  window.addEventListener('resize', fitSummary); // rotation, split screen, on-screen keyboard
  // an installed app is usually resumed rather than restarted: check again when it comes back to the screen
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !document.querySelector('.backdrop')) maybeRemindBackup();
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.installEvent = e;
    if (state.tab === 'settings') render();
  });
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();
