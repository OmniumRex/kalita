/* Калита (Kalita) — user interface. Shared basics: state, DOM helpers, formatting, toasts, backup file. Loaded first. */
'use strict';

const L = window.Logic;

const S = window.Store;

const { t } = window.I18N;

const SYMBOLS = { UAH: '₴', USD: '$', EUR: '€', PLN: 'zł', GBP: '£', CZK: 'Kč', RUB: '₽', HUF: 'Ft', GEL: '₾', BYN: 'Br', TRY: '₺' };

const PALETTE = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#dc2626', '#ea580c', '#d97706', '#65a30d', '#0891b2', '#64748b', '#78716c', '#16a34a'];

const EMOJIS = [
  // money and work
  '💼', '🪙', '💵', '💰', '💳', '🏦', '📈', '🧾', '💻', '🛠️', '🔧', '🔨', '🎨', '📷', '✂️', '🚚',
  // food and drink
  '🛒', '🍔', '🍕', '🍣', '🍞', '🥩', '🥦', '🍎', '🍰', '🍫', '☕', '🍺', '🍷', '🥤',
  // home and bills
  '🏠', '🛋️', '🛏️', '🚿', '🧹', '🧺', '🧻', '💡', '🔥', '💧', '📡', '📱', '☎️', '🌐', '🔑', '🌱',
  // getting around
  '🚗', '⛽', '🚕', '🚌', '🚇', '🚆', '🚲', '🛴', '🏍️', '✈️', '🚢', '🅿️',
  // health and care
  '💊', '🏥', '🦷', '👓', '💇', '💅', '🧴', '🏋️', '🧘', '⚽', '🏊', '🚭',
  // fun
  '🎮', '🎬', '🎵', '🎸', '🎭', '🎟️', '📺', '📚', '🏖️', '🏕️', '🎣', '🎲', '🎉', '🎄',
  // clothes, people, pets and the rest
  '👕', '👗', '👟', '👜', '💍', '⌚', '👶', '🧸', '🎓', '✏️', '🐶', '🐱', '🐟', '🌸', '🎁', '💝', '🤝', '🙏', '📦', '⭐',
];

const state = { unfolded: {}, plansTab: 'shopping', closedOpen: false, picking: new Set(), boughtOpen: false, drawn: '', walletAccount: '', dayType: 'expense', daySel: '', cmpType: 'expense', cmpWith: '', cmpSameDays: true, walletArchive: false, goalArchive: false, walletRange: { mode: '3m', month: '', from: '', to: '' } /* the wallet chart's time window, this session only */, search: { q: '', type: 'all', categoryId: '', open: false } /* journal search, this session only */, tab: 'journal', month: L.monthKey(L.todayStr()), catTab: 'income', installEvent: null, hidden: new Set() /* categories switched off in the charts, this session only */ };

// ---------- small helpers ----------
/** The part of the app that scrolls (the page itself never does, see style.css). */
const scroller = () => document.querySelector('#app > .scroller');
const scrollToTop = () => { const box = scroller(); if (box) box.scrollTop = 0; };

function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'value') el.value = v;
      else if (k === 'checked') el.checked = !!v;
      else if (k === 'cvar') el.style.setProperty('--c', v);
      else el.setAttribute(k, v === true ? '' : v);
    }
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

/** For the native append / replaceChildren: unlike h(), they print a skipped part (null, false) as the word "null". */
const present = (parts) => parts.flat(Infinity).filter((x) => x != null && x !== false);

/** A plain number the way the language writes it. */
const fmtNum = (n) => n.toLocaleString(I18N.locale(), { maximumFractionDigits: 2 });

/** A rubbish bin in the colour of the text, like the eye. */
function trashIcon() {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'ico trash', 'aria-hidden': 'true' });
  svg.append(svgEl('path', { d: 'M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5' }));
  return svg;
}

/** An eye in the colour of the text: open, or closed (an eyelid with lashes). */
function eyeIcon(open) {
  const svg = svgEl('svg', { viewBox: '0 0 24 24', class: 'ico ' + (open ? 'eye-open' : 'eye-closed'), 'aria-hidden': 'true' });
  if (open) svg.append(svgEl('path', { d: 'M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12Z' }), svgEl('circle', { cx: 12, cy: 12, r: 3 }));
  else svg.append(svgEl('path', { d: 'M2.5 9.5s3.4 5.5 9.5 5.5 9.5-5.5 9.5-5.5M5 12.8 3.3 15.4M9.2 14.7l-.7 3M14.8 14.7l.7 3M19 12.8l1.7 2.6' }));
  return svg;
}

function svgEl(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v);
  return el;
}

function fmt(n, cur) {
  const frac = Number.isInteger(n) ? 0 : 2;
  try {
    return new Intl.NumberFormat(I18N.locale(), { style: 'currency', currency: cur, minimumFractionDigits: frac, maximumFractionDigits: 2 }).format(n);
  } catch (e) {
    return n.toFixed(2) + ' ' + cur;
  }
}

/** Shorter forms of an amount for the narrow summary tiles: level 1 = whole units, level 2 = compact (1.2M). */
function fmtShort(n, cur, level) {
  if (level === 0) return fmt(n, cur);
  const opts = level === 1 ? { maximumFractionDigits: 0, minimumFractionDigits: 0 } : { notation: 'compact', maximumFractionDigits: 1, minimumFractionDigits: 0 };
  try {
    return new Intl.NumberFormat(I18N.locale(), { style: 'currency', currency: cur, ...opts }).format(n);
  } catch (e) {
    return fmt(n, cur);
  }
}

const base = () => S.get().settings.base;

const fmtBase = (n) => fmt(n, base());

const sym = (c) => SYMBOLS[c] || c;

const curLabel = (c) => (sym(c) === c ? c : `${sym(c)} ${c}`); // a code without its own symbol is shown once

const curList = () => L.currencyList(S.get().settings, S.get().transactions.concat(S.get().accounts)); // accounts have a currency too

/** "Other currency": asks for a 3-letter code, stores it in the user's own list, then calls onDone(code). */
function otherCurrencyDialog(onDone) {
  let code = '';
  let err = '';
  function apply(api) {
    const d = S.get();
    const r = L.addCustomCurrency(d.settings.customCurrencies, code);
    if (r.error) {
      err = r.error === 'max' ? t('cur.errMax', { max: L.MAX_CUSTOM_CURRENCIES }) : t('cur.errCode');
      api.render();
      api.el.querySelector('input').focus();
      return;
    }
    d.settings.customCurrencies = r.list;
    S.save();
    api.close();
    onDone(r.code);
  }
  const dlg = openSheet(
    (api) => [
      h('h2', null, t('cur.otherTitle')),
      h('p', { class: 'hint' }, t('cur.otherHint')),
      h(
        'label',
        { class: 'field' },
        h('span', null, t('cur.otherLabel')),
        h('input', {
          type: 'text', maxlength: '10', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', enterkeyhint: 'done', placeholder: 'JPY', value: code,
          oninput: (e) => { code = e.target.value; },
          onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); apply(api); } },
        })
      ),
      err ? h('div', { class: 'err', role: 'alert' }, err) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => api.close() }, t('common.cancel')), h('button', { class: 'btn primary', onclick: () => apply(api) }, 'OK')),
    ],
    { small: true, dismissible: true }
  );
  dlg.el.querySelector('input').focus();
}

function catName(c) {
  if (!c) return t('cat.unknown');
  return c.name || (c.key ? t('cat.' + c.key) : t('cat.unknown'));
}

/** The categories of forgiven debts exist only in statistics: no entry is ever stored under them. */
function catOf(id) {
  if (id === L.FORGIVEN.lent || id === L.FORGIVEN.borrowed) return { id, type: id === L.FORGIVEN.lent ? 'expense' : 'income', icon: '○', color: '#94a3b8', name: t('debt.forgivenCat'), virtual: true };
  return S.cat(id);
}

function visibleCats(type, extraIds) {
  return S.get().categories.filter((c) => c.type === type && (!c.archived || (extraIds && extraIds.includes(c.id))));
}

const upFirst = (s) => s.charAt(0).toLocaleUpperCase(I18N.locale()) + s.slice(1);

function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return upFirst(new Intl.DateTimeFormat(I18N.locale(), { month: 'long', year: 'numeric' }).format(new Date(y, m - 1, 1)));
}

function dayLabel(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return upFirst(new Intl.DateTimeFormat(I18N.locale(), { weekday: 'short', day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d)));
}

let toastTimer;

/** A short message at the bottom. With `action` ({label, run}) it carries a button, e.g. "Undo", and stays longer. */
function toast(msg, action) {
  document.querySelectorAll('.toast').forEach((n) => n.remove());
  const el = h('div', { class: 'toast', role: 'status' }, h('span', null, msg));
  if (action) el.append(h('button', { class: 'toastbtn', onclick: () => { el.remove(); action.run(); } }, action.label));
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), action ? 7000 : 3200);
}

function download(name, content, mime) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type: mime }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 120000); // a backup with photos can be big: give the browser time to save it
}

const hasPhotos = () => !!window.Photos && Photos.available();

/**
 * Builds a backup file: plain JSON, or a ZIP (data.json + photos/<id>.jpg) when entries have photos.
 * The date goes into the data first, so the file itself knows when it was made (the caller saves or takes it back).
 * Returns { blob, name, photos, missing }.
 */
async function buildBackup() {
  const d = S.get();
  const today = L.todayStr();
  const ids = L.photoIds(L.photoOwners(d));
  d.settings.lastBackup = today;
  if (!ids.length || !hasPhotos()) {
    return { blob: new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' }), name: `kalita-backup-${today}.json`, photos: 0, missing: 0 };
  }
  toast(t('backup.building'));
  const files = [{ name: 'data.json', data: new TextEncoder().encode(JSON.stringify(d, null, 2)) }];
  let missing = 0;
  for (const id of ids) {
    const bytes = await Photos.bytesOf(id);
    if (bytes) files.push({ name: L.photoPath(id), data: bytes });
    else missing++;
  }
  return { blob: new Blob(L.zipParts(files), { type: 'application/zip' }), name: `kalita-backup-${today}.zip`, photos: files.length - 1, missing };
}

/** Saves a backup file on the device. Returns { ok, photos, missing }. */
async function exportBackup() {
  const was = S.get().settings.lastBackup;
  try {
    const made = await buildBackup();
    S.save();
    download(made.name, made.blob);
    return { ok: true, photos: made.photos, missing: made.missing };
  } catch (e) {
    S.get().settings.lastBackup = was;
    toast(t('backup.err'));
    return { ok: false, photos: 0, missing: 0 };
  }
}

/**
 * Can this browser hand a file to another app? (Chrome on Android over https can; Firefox cannot.)
 * Browsers let only a few kinds of files through, neither .json nor .zip: the copy goes as a .txt, which "Restore" reads.
 */
const canShareFiles = () => {
  try {
    return !!navigator.canShare && navigator.canShare({ files: [new File(['x'], 'a.txt', { type: 'text/plain' })] });
  } catch (e) {
    return false;
  }
};
const MAX_SHARE = 50 * 1024 * 1024; // what Chrome accepts

/** "Send a copy": Drive, a messenger, mail. `done` runs only when it has really gone. */
async function shareBackup(done) {
  const d = S.get();
  const was = d.settings.lastBackup;
  let made;
  try {
    made = await buildBackup();
  } catch (e) {
    d.settings.lastBackup = was;
    return toast(t('backup.err'));
  }
  const stamp = d.settings.lastBackup;
  d.settings.lastBackup = was; // only a copy that left counts
  if (made.blob.size > MAX_SHARE) return toast(t('backup.tooBig'));
  const file = new File([made.blob], made.name + '.txt', { type: 'text/plain' });
  const send = async () => {
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e && e.name === 'AbortError') return true; // the user changed their mind
      throw e;
    }
    d.settings.lastBackup = stamp;
    S.save();
    if (done) done();
    toast(backupNote({ ok: true, photos: made.photos, missing: made.missing }) || t('backup.sent'));
    return true;
  };
  try {
    await send();
  } catch (e) {
    if (!e || e.name !== 'NotAllowedError') return toast(t('backup.shareErr'));
    // building a big copy took so long that the browser no longer counts the tap: ask for one more
    openSheet((api) => [
      h('h2', null, t('backup.ready')),
      h('button', { class: 'btn primary block sendready', type: 'button', onclick: () => { api.close(); send().catch(() => toast(t('backup.shareErr'))); } }, '📤 ' + t('backup.send')),
      h('button', { class: 'btn block', type: 'button', onclick: () => api.close() }, t('common.cancel')),
    ], { small: true, dismissible: true });
  }
}

/** The message after a backup that had photos (it holds personal data, so it says so). */
const backupNote = (r) => (!r.ok ? null : r.missing ? t('backup.savedMissing', { n: r.missing }) : r.photos ? t('backup.savedPhotos', { n: r.photos }) : null);

// ---------- stats ----------
const trunc = (str, n) => (Array.from(str).length > n ? Array.from(str).slice(0, n - 1).join('') + '…' : str);
