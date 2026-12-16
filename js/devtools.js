/* Калита (Kalita) — developer panel: a yellow "TEST" button with a demo-data filler (no frame around the screen).
   It exists only on localhost, file:// or with ?test=1 (Logic.isDevEnv), so people using the published app never see it.
   What the demo adds (ids of posts, accounts, transfers, goals, photos, and the settings it set) is kept under its own
   localStorage key, so "Remove" can never touch anything of the user's own and the data format stays as it is. */
(function (g) {
  'use strict';
  const L = g.Logic;
  if (!g.document || !L.isDevEnv(g.location)) return;
  const S = g.Store;
  const { t } = g.I18N;
  const KEY = 'moneylog.v1.demo';
  const MONTHS = 12; // how much history "Fill" makes

  // approximate "units of this currency per 1 USD", only to make fake foreign entries look plausible
  const PER_USD = { UAH: 41.5, EUR: 0.92, PLN: 4, GBP: 0.79, CZK: 23, CHF: 0.8, SEK: 9.5, NOK: 10, DKK: 6.4, HUF: 340, RON: 4.5, MDL: 17, GEL: 2.7, BYN: 3.1, TRY: 40, RUB: 90, USD: 1 };

  const emptyMarks = () => ({ posts: [], accounts: [], transfers: [], goals: [], notes: [], photos: [], rates: [], templates: [], shopping: [], regular: [], debts: [], meters: [], gifts: [], sections: [], opening: null, limit: null });

  /** What the demo added (the old format was just the list of post ids). */
  function readMarks() {
    const marks = emptyMarks();
    try {
      const raw = JSON.parse(g.localStorage.getItem(KEY));
      const from = Array.isArray(raw) ? { posts: raw } : raw || {};
      for (const k of ['posts', 'accounts', 'transfers', 'goals', 'photos', 'rates', 'templates', 'shopping', 'regular', 'debts', 'meters', 'gifts', 'sections']) if (Array.isArray(from[k])) marks[k] = from[k].filter((x) => typeof x === 'string');
      if (Array.isArray(from.notes)) marks.notes = from.notes.filter((x) => typeof x === 'number');
      if (from.opening) marks.opening = from.opening;
      if (from.limit && from.limit.was && from.limit.set) marks.limit = from.limit;
    } catch (e) {
      /* ignore */
    }
    return marks;
  }
  function writeMarks(marks) {
    try {
      g.localStorage.setItem(KEY, JSON.stringify(marks));
    } catch (e) {
      /* ignore: worst case "Remove" has nothing to remove */
    }
  }

  const demoPostIds = () => {
    const ids = new Set(readMarks().posts);
    return new Set(S.get().transactions.filter((tx) => ids.has(tx.postId)).map((tx) => tx.postId));
  };
  /** Is there anything of the user's own that the demo would be mixed with? */
  function hasOwnData() {
    const marks = readMarks();
    const d = S.get();
    const own = (list, ids, key) => list.some((x) => !ids.includes(x[key]));
    return own(d.transactions, marks.posts, 'postId') || own(d.templates, marks.templates, 'id') || own(d.shopping, marks.shopping, 'id') || own(d.regular, marks.regular, 'id') || own(d.debts, marks.debts, 'id') || own(d.meters, marks.meters, 'id') || own(d.gifts, marks.gifts, 'id') || own(d.accounts, marks.accounts, 'id') || own(d.transfers, marks.transfers, 'id') || own(d.goals, marks.goals, 'id');
  }

  /** Removes the demo only. Returns { posts: how many posts went, kept: demo accounts left because of the user's entries }. */
  function removeDemo() {
    const marks = readMarks();
    const d = S.get();
    const r = L.demoRemove(d, marks);
    Object.assign(d, r.data);
    S.save();
    const used = new Set(L.photoIds(L.photoOwners(d)));
    const photos = marks.photos.filter((id) => !used.has(id));
    if (photos.length && g.Photos && g.Photos.available()) g.Photos.remove(photos).then(() => g.Photos.forget(photos)).catch(() => {});
    writeMarks({ ...emptyMarks(), accounts: r.left.accounts }); // a kept account can still be removed later
    return { posts: r.posts, kept: r.kept };
  }

  function pick(key, type) {
    const cats = S.get().categories.filter((c) => c.type === type && !c.archived);
    const c = cats.find((x) => x.key === key) || cats[0];
    return c ? c.id : '';
  }

  const DEMO_PICTURES = 6;
  /** Drawn stand-ins to try photos with, "receipts" and "snapshots" in turn: nothing is taken from the device. */
  async function demoPhoto(k) {
    const c = g.document.createElement('canvas');
    const snapshot = k % 2 === 1;
    c.width = snapshot ? 800 : 600;
    c.height = snapshot ? 600 : 800;
    const x = c.getContext('2d');
    if (snapshot) {
      // sky, sun and two hills, in a colour of its own
      x.fillStyle = `hsl(${(k * 67) % 360} 70% 82%)`;
      x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = '#fbbf24';
      x.beginPath(); x.arc(620, 150, 70, 0, 7); x.fill();
      for (const [hue, peak, left] of [[150, 220, -80], [170, 320, 280]]) {
        x.fillStyle = `hsl(${hue + k * 11} 45% 40%)`;
        x.beginPath(); x.moveTo(left, 600); x.lineTo(left + 320, peak); x.lineTo(left + 640, 600); x.fill();
      }
    } else {
      x.fillStyle = k % 4 ? '#fdf6e3' : '#ffffff';
      x.fillRect(0, 0, c.width, c.height);
      x.fillStyle = '#1f2937';
      for (let i = 0; i < 12; i++) x.fillRect(60, 160 + i * 48, 250 + ((i * 97 + k * 61) % 230), 14);
    }
    x.fillStyle = '#1f2937';
    x.font = 'bold 48px sans-serif';
    x.fillText('DEMO ' + (k + 1), 190, 90);
    const blob = await new Promise((res) => c.toBlob(res, 'image/png'));
    return g.Photos.add(blob);
  }

  /** Replaces any earlier demo with a fresh set that touches every part of the app. Returns { added, ok }. */
  async function fillDemo() {
    const kept = removeDemo().kept.map((a) => a.id);
    const d = S.get();
    const base = d.settings.base;
    const ratesBefore = Object.keys(d.settings.walletRates);
    const foreign = base === 'USD' ? 'EUR' : 'USD';
    const fxRate = L.round2((PER_USD[base] || 1) / PER_USD[foreign]);
    const today = L.todayStr();
    const marks = { ...emptyMarks(), accounts: kept };
    const names = Object.fromEntries(['card', 'savings', 'old', 'laptop', 'gift', 'bike', 'phones', 'interest', 'receipt', 'coffee', 'shift', 'groceries', 'bags', 'bulbs', 'filter', 'rent', 'internet', 'insurance', 'debtorA', 'backNote', 'debtorB', 'lender', 'light', 'water', 'kwh', 'm3', 'garbage', 'mug', 'headset'].map((k) => [k, t('dev.name.' + k)]));
    const extra = L.demoExtra({ today, base, foreign, fxRate, uid: S.uid, pick, now: Date.now(), names, months: MONTHS });
    const room = d.accounts.length + extra.accounts.length <= L.MAX_ACCOUNTS && d.goals.length + extra.goals.length <= L.MAX_GOALS;
    const posts = L.demoPosts({ today, pick, base, foreign, fxRate, months: MONTHS }).concat(room ? extra.posts : []);
    let ok = true;
    if (room) {
      for (const a of extra.accounts) { marks.accounts.push(a.id); ok = S.saveAccount(a) && ok; }
      for (const tr of extra.transfers) { marks.transfers.push(tr.id); ok = S.saveTransfer(tr) && ok; }
      for (const goal of extra.goals) { marks.goals.push(goal.id); ok = S.saveGoal(goal) && ok; }
    }
    if (d.templates.length + extra.templates.length <= L.MAX_TEMPLATES) for (const tpl of extra.templates) { marks.templates.push(tpl.id); ok = S.saveTemplate(tpl) && ok; }
    if (d.shopping.length + extra.shopping.length <= L.MAX_SHOPPING) for (const it of extra.shopping) { marks.shopping.push(it.id); d.shopping.push(it); }
    if (d.regular.length + extra.regular.length <= L.MAX_REGULAR) for (const it of extra.regular) { marks.regular.push(it.id); d.regular.push(it); }
    if (d.debts.length + extra.debts.length <= L.MAX_DEBTS) for (const it of extra.debts) { marks.debts.push(it.id); d.debts.push(it); }
    if (d.meters.length + extra.meters.length <= L.MAX_METERS) for (const it of extra.meters) { marks.meters.push(it.id); d.meters.push(it); }
    if (d.gifts.length + extra.gifts.length <= L.MAX_GIFTS) for (const it of extra.gifts) { marks.gifts.push(it.id); d.gifts.push(it); }
    for (const k of L.SECTIONS) if (!d.settings.sections[k]) { marks.sections.push(k); d.settings.sections[k] = true; }
    ok = S.save() && ok;
    writeMarks(marks); // at once: if anything below fails, what is already there can still be removed
    // a handful of pictures shared by many records (owner's request: half of the journal with photos)
    const pictures = [];
    if (g.Photos && g.Photos.available()) {
      for (let k = 0; k < DEMO_PICTURES; k++) {
        try {
          const id = await demoPhoto(k);
          pictures.push(id);
          marks.photos.push(id);
        } catch (e) {
          /* no room or no canvas: the records just have no pictures */
        }
      }
    }
    /** `n` different pictures, counting from `from`. */
    const some = (from, n) => Array.from({ length: Math.min(n, pictures.length) }, (_, i) => pictures[(from + i) % pictures.length]);
    for (let i = 0; i < posts.length; i++) {
      const p = posts[i];
      const postId = S.uid();
      marks.posts.push(postId);
      const lines = p.lines.map(({ photos, ...ln }, j) => {
        // every other entry; the ones the demo asks pictures for keep their number, now and then there are three
        const n = photos || (j === 0 && i % 2 === 0 ? (i % 20 === 0 ? 3 : 1) : 0);
        return n && pictures.length ? { ...ln, photos: some(i, n) } : ln;
      });
      ok = S.savePost({ postId, type: p.type, date: p.date, time: p.time, currency: p.currency, rate: p.rate, accountId: p.accountId, lines }) && ok;
    }
    if (pictures.length) {
      const mine = (list, ids) => list.filter((x) => ids.includes(x.id));
      mine(d.transfers, marks.transfers).forEach((x, i) => { if (i % 2 === 0) x.photos = some(i, 1); });
      mine(d.gifts, marks.gifts).forEach((x, i) => { if (i === 0) x.photos = some(1, 1); });
    }
    // settings the demo needs, only where the user has set nothing of their own
    if (!d.settings.openingBalance) {
      marks.opening = { was: 0, set: 5000 };
      d.settings.openingBalance = 5000;
    }
    const month = L.monthKey(today);
    if (!d.settings.limit.enabled) {
      const spent = L.summarize(d.transactions, month).expense;
      const set = { enabled: true, amount: Math.max(100, Math.floor((spent * 0.9) / 100) * 100) }; // a bit under: the warning shows
      marks.limit = { was: { ...d.settings.limit }, set };
      d.settings.limit = { ...set };
    }
    const ts = Date.now();
    d.limitNotes.push({ month, text: t('dev.name.limitNote'), ts });
    marks.notes.push(ts);
    ok = S.save() && ok;
    marks.rates = Object.keys(d.settings.walletRates).filter((c) => !ratesBefore.includes(c));
    writeMarks(marks);
    return { added: posts.length, ok };
  }

  // ---------- UI ----------
  const el = (tag, cls, text) => {
    const e = g.document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  const dock = el('div', 'devdock');
  const panel = el('div', 'devpanel');
  panel.hidden = true;
  const title = el('div', 'devtitle');
  const hint = el('p', 'hint');
  const count = el('div', 'hint devcount');
  const fillBtn = el('button', 'btn primary');
  const clearBtn = el('button', 'btn danger');
  const result = el('div', 'devresult');
  result.setAttribute('role', 'status');
  const toggle = el('button', 'devbtn');
  for (const b of [fillBtn, clearBtn, toggle]) b.type = 'button';
  panel.append(title, hint, count, el('div', 'devactions'), result);
  panel.querySelector('.devactions').append(fillBtn, clearBtn);
  dock.append(panel, toggle);

  function refresh() {
    title.textContent = t('dev.title');
    hint.textContent = t('dev.hint');
    count.textContent = t('dev.count', { n: demoPostIds().size });
    fillBtn.textContent = t('dev.fill');
    clearBtn.textContent = t('dev.clear');
    toggle.textContent = t('dev.button') + (panel.hidden ? ' ▾' : ' ▴');
    toggle.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true');
  }

  const app = () => g.MoneyLogApp;

  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    result.textContent = '';
    refresh();
  });

  fillBtn.addEventListener('click', async () => {
    if (hasOwnData() && !(await app().confirm(t('dev.fillConfirm'), t('dev.fill'), false))) return;
    fillBtn.disabled = clearBtn.disabled = true; // photos take a moment
    result.textContent = '…';
    try {
      const r = await fillDemo();
      app().render();
      result.textContent = r.ok ? t('dev.filled', { n: r.added }) : t('dev.saveErr');
    } catch (e) {
      app().render();
      result.textContent = t('dev.saveErr');
    } finally {
      fillBtn.disabled = clearBtn.disabled = false;
    }
  });

  clearBtn.addEventListener('click', async () => {
    if (!(await app().confirm(t('dev.clearConfirm'), t('dev.clear'), true))) return;
    const r = removeDemo();
    app().render();
    result.textContent = t('dev.cleared', { n: r.posts }) + (r.kept.length ? ' ' + t('dev.kept', { list: r.kept.map((a) => a.name).join(', ') }) : '');
  });

  g.document.body.append(dock);
  refresh();
  g.DevTools = { refresh };
})(window);
