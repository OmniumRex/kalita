/* Калита (Kalita) — pure logic (no DOM). Works in the browser (window.Logic) and in Node (tests). */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Logic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KINDS = ['sum', 'hourly', 'daily'];
  const TYPES = ['income', 'expense'];

  const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  /** Parse user input like "1 200,50" -> 1200.5. Returns NaN when invalid or negative. */
  function parseNum(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v < 1e12 ? v : NaN;
    if (typeof v !== 'string') return NaN;
    const s = v.replace(/[\s ]/g, '').replace(',', '.');
    if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return NaN;
    const n = Number(s);
    return n < 1e12 ? n : NaN;
  }

  /* Thousands marks, the way a language writes them. ru, uk, pl and fr use a space, which parseNum drops anyway. */
  const GROUPED = { de: /^[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/, es: /^[1-9]\d{0,2}(\.\d{3})+(,\d*)?$/, en: /^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/ };

  /**
   * Takes the thousands marks out of typed money: "1.500" in German or Spanish and "1,500" in English are fifteen
   * hundred, not one and a half. Only for amounts: exchange rates and tariffs may really have three decimals.
   */
  function ungroup(v, lang) {
    if (!GROUPED[lang] || typeof v !== 'string') return v;
    const mark = lang === 'en' ? ',' : '.';
    return v.replace(/\d[\d.,]*/g, (n) => (GROUPED[lang].test(n) ? n.split(mark).join('') : n));
  }

  const EXPR_OP = /[+\-−*×÷/]/;
  const isExpression = (v) => typeof v === 'string' && EXPR_OP.test(v);

  /**
   * An amount that may be a little sum: "120+45,5*2" -> 211. Only + - x : and numbers, multiplication and division
   * first. Our own reading of it, nothing is ever executed. A plain number is read exactly as parseNum does; a computed
   * one is rounded to cents. NaN when unfinished, wrong, divided by zero, negative or absurdly large.
   */
  function parseExpr(v) {
    if (!isExpression(v)) return parseNum(v);
    const s = v.replace(/\s/g, '');
    const parts = s.match(/\d+(?:[.,]\d*)?|[.,]\d+|[+\-−*×÷/]/g);
    if (!parts || parts.join('') !== s || parts.length % 2 === 0) return NaN;
    const num = (p) => (EXPR_OP.test(p) ? NaN : Number(p.replace(',', '.')));
    let done = 0; // the finished additions
    let sign = 1;
    let term = num(parts[0]); // the product being built
    for (let i = 1; i < parts.length; i += 2) {
      const op = parts[i];
      const n = num(parts[i + 1]);
      if (!EXPR_OP.test(op) || Number.isNaN(n)) return NaN;
      if (op === '*' || op === '×') term *= n;
      else if (op === '/' || op === '÷') term = n === 0 ? NaN : term / n;
      else {
        done += sign * term;
        sign = op === '+' ? 1 : -1;
        term = n;
      }
    }
    const r = round2(done + sign * term);
    return Number.isFinite(r) && r >= 0 && r < 1e12 ? r : NaN;
  }

  /** Amount of one form line: plain sum, hours x rate, or days x rate. NaN if incomplete. `lang` = see ungroup. */
  function lineAmount(line, lang) {
    if (line.kind === 'hourly' || line.kind === 'daily') {
      const q = parseExpr(line.qty);
      const r = parseExpr(ungroup(line.rate, lang));
      if (Number.isNaN(q) || Number.isNaN(r)) return NaN;
      return round2(q * r);
    }
    const a = parseExpr(ungroup(line.amount, lang));
    return Number.isNaN(a) ? NaN : round2(a);
  }

  const pad = (n) => String(n).padStart(2, '0');

  function todayStr(now) {
    const d = now || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  function isValidDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const [y, m, d] = s.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
  }

  const monthKey = (dateStr) => dateStr.slice(0, 7);

  /* Time of day is optional ('HH:MM', 24 hours): entries made before it existed simply have none, and none is invented. */
  const isValidTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
  const nowTime = (now) => {
    const d = now || new Date();
    return pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  /** Order inside one day: later time first; without a time goes below; then what was typed later. */
  const newerFirst = (a, b) => (b.time || '').localeCompare(a.time || '') || b.createdAt - a.createdAt;

  function shiftMonth(key, delta) {
    const [y, m] = key.split('-').map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }

  /** Amount in the base currency. */
  const baseOf = (tx) => round2(tx.amount * tx.rate);

  /** Totals for one calendar month. */
  function summarize(txs, month) {
    let income = 0;
    let expense = 0;
    const incomeBy = {};
    const expenseBy = {};
    for (const tx of txs) {
      if (!tx.date.startsWith(month)) continue;
      const v = tx.amount * tx.rate;
      if (tx.type === 'income') {
        income += v;
        incomeBy[tx.categoryId] = (incomeBy[tx.categoryId] || 0) + v;
      } else {
        expense += v;
        expenseBy[tx.categoryId] = (expenseBy[tx.categoryId] || 0) + v;
      }
    }
    const fix = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, round2(v)]));
    return {
      income: round2(income),
      expense: round2(expense),
      balance: round2(income - expense),
      incomeBy: fix(incomeBy),
      expenseBy: fix(expenseBy),
    };
  }

  /** {catId: total} -> [{id,total,share}] sorted by total desc. share is 0..1 */
  function breakdown(by) {
    const entries = Object.entries(by).filter(([, v]) => v > 0);
    const sum = entries.reduce((a, [, v]) => a + v, 0);
    return entries
      .map(([id, total]) => ({ id, total, share: sum ? total / sum : 0 }))
      .sort((a, b) => b.total - a.total);
  }

  /**
   * What a chart shows: the breakdown WITHOUT the categories the user switched off (shares are recomputed on what is left).
   * `hidden` = how many of the month's categories are switched off. The list under the chart never uses this: it always shows everything.
   */
  function chartItems(by, hiddenIds) {
    const off = new Set(hiddenIds || []);
    const all = breakdown(by);
    return { items: breakdown(Object.fromEntries(all.filter((it) => !off.has(it.id)).map((it) => [it.id, it.total]))), hidden: all.filter((it) => off.has(it.id)).length };
  }

  /** Bars go from the smallest to the biggest. A new array, ties keep the order they came in. */
  const ascending = (items) => items.map((it, i) => [it, i]).sort((a, b) => a[0].total - b[0].total || a[1] - b[1]).map((x) => x[0]);

  /**
   * Where the text labels of a donut go. `shares` are in drawing order (from 12 o'clock, clockwise).
   * Sectors under `minShare` get no label. Labels sit in a column on the left or right of the ring, at least `minGap` apart,
   * inside [top, bottom]; if one side is too crowded the smallest sectors lose their label (they stay in the list under the chart).
   * Returns [{ i, side, ax, ay (point on the ring edge), x, y (label anchor) }].
   */
  function donutLabelLayout(shares, o) {
    const { cx, cy, r, minShare = 0.05, minGap = 26, top = 14, bottom = 236, pad = 12 } = o;
    const sides = { left: [], right: [] };
    let acc = 0;
    shares.forEach((share, i) => {
      const th = (acc + share / 2) * 2 * Math.PI;
      acc += share;
      if (!(share >= minShare)) return;
      const ax = cx + r * Math.sin(th);
      const ay = cy - r * Math.cos(th);
      sides[Math.sin(th) >= 0 ? 'right' : 'left'].push({ i, share, ax, ay, y: ay });
    });
    const fit = Math.max(1, Math.floor((bottom - top) / minGap) + 1);
    const out = [];
    for (const side of ['left', 'right']) {
      let list = sides[side];
      while (list.length > fit) {
        const smallest = list.reduce((m, x) => (x.share < m.share ? x : m), list[0]);
        list = list.filter((x) => x !== smallest);
      }
      list.sort((a, b) => a.y - b.y);
      list.forEach((x, k) => { x.y = Math.max(top, k ? Math.max(x.y, list[k - 1].y + minGap) : x.y); }); // push down
      for (let k = list.length - 1; k >= 0; k--) list[k].y = Math.min(list[k].y, k === list.length - 1 ? bottom : list[k + 1].y - minGap); // then pull back up
      for (const x of list) out.push({ i: x.i, side, ax: x.ax, ay: x.ay, x: side === 'right' ? cx + r + pad : cx - r - pad, y: x.y });
    }
    return out.sort((a, b) => a.i - b.i);
  }

  /**
   * Entries of one category in one month for the "category window" of the statistics.
   * `total` is computed exactly like summarize() does, so it always equals the figure in the legend.
   * Newest day first; inside a day the latest entered first.
   */
  function categoryEntries(txs, month, type, categoryId) {
    const items = txs.filter((tx) => tx.date.startsWith(month) && tx.type === type && tx.categoryId === categoryId);
    let total = 0;
    for (const tx of items) total += tx.amount * tx.rate;
    items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : newerFirst(a, b)));
    const days = [];
    for (const tx of items) {
      const last = days[days.length - 1];
      if (last && last.date === tx.date) last.items.push(tx);
      else days.push({ date: tx.date, items: [tx] });
    }
    return { total: round2(total), count: items.length, days };
  }

  /** May this entry move to that category? Same type, a visible (not archived) category, and a different one. */
  const canMoveToCategory = (tx, cat) => !!tx && !!cat && !cat.archived && cat.type === tx.type && cat.id !== tx.categoryId;

  /** New list with the category of ONE entry replaced (other lines of its post stay). Returns null when not allowed. */
  function moveToCategory(txs, txId, cat) {
    const tx = txs.find((x) => x.id === txId);
    if (!canMoveToCategory(tx, cat)) return null;
    return txs.map((x) => (x.id === txId ? { ...x, categoryId: cat.id } : x));
  }

  /** Puts a category back without any checks (used by "Undo"). */
  const setCategory = (txs, txId, categoryId) => txs.map((x) => (x.id === txId ? { ...x, categoryId } : x));

  /**
   * Is a finger movement a swipe between categories? Returns +1 (finger moved left: next), -1 (moved right: previous) or 0.
   * Must be mostly horizontal and long enough, and must not start in the narrow strip at either screen edge:
   * on Android that strip belongs to the system "Back" gesture.
   */
  function swipeDir(x0, y0, x1, y1, width, o) {
    const { minDx = 56, ratio = 1.6, edge = 24 } = o || {};
    const dx = x1 - x0;
    const dy = y1 - y0;
    if (x0 < edge || x0 > width - edge) return 0;
    if (Math.abs(dx) < minDx || Math.abs(dx) < ratio * Math.abs(dy)) return 0;
    return dx < 0 ? 1 : -1;
  }

  /** Is this file probably HEIC/HEIF (the iPhone's default; browsers other than Safari mostly cannot open it)? */
  const isHeic = (name, type) => /image\/hei[cf]/i.test(type || '') || /\.hei[cf]$/i.test(name || '');

  /** Next/previous position in a ring of `len` items. */
  const cycle = (len, i, dir) => (len ? (((i + dir) % len) + len) % len : 0);

  /** Posts (one form submission = one post) of a month grouped by day, newest first. */
  function buildPosts(txs, keep) {
    const posts = new Map();
    for (const tx of txs) {
      if (keep && !keep(tx)) continue;
      let p = posts.get(tx.postId);
      if (!p) {
        p = { postId: tx.postId, date: tx.date, time: tx.time || '', type: tx.type, currency: tx.currency, rate: tx.rate, createdAt: tx.createdAt, lines: [] };
        posts.set(tx.postId, p);
      }
      p.lines.push(tx);
    }
    return posts;
  }

  function groupMonth(txs, month, transfers) {
    return daysOf(buildPosts(txs, (tx) => tx.date.startsWith(month)), (transfers || []).filter((t) => t.date.startsWith(month)));
  }

  /** Posts (a Map from buildPosts) and transfers grouped by day, newest day first, with the net of each day (transfers are not in it). */
  function daysOf(posts, transfers) {
    const days = new Map();
    const day = (date) => days.get(date) || days.set(date, { posts: [], transfers: [] }).get(date);
    for (const p of posts.values()) day(p.date).posts.push(p);
    for (const tr of transfers || []) day(tr.date).transfers.push(tr);
    return [...days.entries()]
      .sort((a, b) => (a[0] < b[0] ? 1 : -1))
      .map(([date, d]) => {
        d.posts.sort(newerFirst);
        d.transfers.sort(newerFirst);
        let net = 0;
        for (const p of d.posts) for (const l of p.lines) net += (l.type === 'income' ? 1 : -1) * l.amount * l.rate;
        return { date, net: round2(net), posts: d.posts, transfers: d.transfers };
      });
  }

  // ---------- statistics by day and month against month (TZ 9, 10) ----------

  /** Every day of a month ('YYYY-MM') with its income, expense and number of entry lines, in the base currency. */
  function dailyTotals(txs, month) {
    const [y, m] = month.split('-').map(Number);
    const out = [];
    for (let d = 1, last = new Date(y, m, 0).getDate(); d <= last; d++) out.push({ date: month + '-' + pad(d), income: 0, expense: 0, count: 0 });
    for (const tx of txs) {
      if (!tx.date.startsWith(month)) continue;
      const day = out[Number(tx.date.slice(8, 10)) - 1];
      if (!day) continue;
      day[tx.type] += tx.amount * tx.rate;
      day.count++;
    }
    for (const day of out) {
      day.income = round2(day.income);
      day.expense = round2(day.expense);
    }
    return out;
  }

  /**
   * One month against another. `upToDay` (or 0) counts only the first days of BOTH, so a month that is still going is
   * compared fairly. Category rows are sorted by how much they changed; pct is null when there was nothing before.
   */
  function compareMonths(txs, month, other, upToDay) {
    const pick = (m) => summarize(upToDay ? txs.filter((t) => t.date.startsWith(m) && Number(t.date.slice(8, 10)) <= upToDay) : txs, m);
    const now = pick(month);
    const was = pick(other);
    // a percentage of nothing, or of a negative balance, says nothing
    const change = (a, b) => ({ now: a, was: b, diff: round2(a - b), pct: b > 0 ? Math.round(((a - b) / b) * 100) : null });
    const rows = (key) =>
      [...new Set([...Object.keys(now[key]), ...Object.keys(was[key])])]
        .map((id) => ({ id, ...change(now[key][id] || 0, was[key][id] || 0) }))
        .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff) || b.now - a.now);
    return { income: change(now.income, was.income), expense: change(now.expense, was.expense), balance: change(now.balance, was.balance), incomeBy: rows('incomeBy'), expenseBy: rows('expenseBy') };
  }

  // ---------- journal search and filter (TZ 8) ----------

  /** Lower case, and "ё" = "е": people type either. */
  const normText = (s) => String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е');

  const searchActive = (f) => !!f && (String(f.q || '').trim() !== '' || (!!f.type && f.type !== 'all') || !!f.categoryId);

  /**
   * Does one line match? Every word of the query must match (AND): a number matches inside the amount ("500" finds 1500 and 500.5),
   * any other word matches the note, the category name, the currency code or the date.
   */
  function lineMatches(tx, f, nameOf) {
    if (f.type && f.type !== 'all' && tx.type !== f.type) return false;
    if (f.categoryId && tx.categoryId !== f.categoryId) return false;
    const words = normText(f.q).split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    let hay = null;
    for (const w of words) {
      if (/^[\d.,]+$/.test(w)) {
        if (!String(tx.amount).includes(w.replace(',', '.'))) return false;
      } else {
        if (hay === null) hay = normText([tx.note, nameOf ? nameOf(tx) : '', tx.currency, tx.date, tx.time || ''].join(' \n '));
        if (!hay.includes(w)) return false;
      }
    }
    return true;
  }

  /**
   * Does a transfer match the search? It is neither income nor expense and has no category, so those filters hide it.
   * `textOf` gives the words it can be found by (the account names, "transfer").
   */
  function transferMatches(tr, f, textOf) {
    if ((f.type && f.type !== 'all') || f.categoryId) return false;
    const words = normText(f.q).split(/\s+/).filter(Boolean);
    let hay = null;
    return words.every((w) => {
      if (/^[\d.,]+$/.test(w)) return [tr.amount, tr.received].some((v) => String(v).includes(w.replace(',', '.')));
      if (hay === null) hay = normText([tr.note, textOf ? textOf(tr) : '', tr.date].join(' \n '));
      return hay.includes(w);
    });
  }

  /** Income / expense / balance of a list of lines, in the base currency. */
  function totals(lines) {
    let income = 0;
    let expense = 0;
    for (const tx of lines) {
      if (tx.type === 'income') income += tx.amount * tx.rate;
      else expense += tx.amount * tx.rate;
    }
    return { income: round2(income), expense: round2(expense), balance: round2(income - expense) };
  }

  /**
   * Search over ALL months. Returns the matching lines grouped like the journal (days > posts, newest first), their count and
   * totals. Only the newest maxLines lines are shown (`shown`), the totals always cover every match. Each post keeps `allLines`
   * (the whole entry) so that it can be opened for editing.
   */
  function searchPosts(txs, f, nameOf, maxLines, extra) {
    const cap = maxLines || 300;
    const matched = txs.filter((tx) => lineMatches(tx, f, nameOf));
    matched.sort((a, b) => (a.date === b.date ? newerFirst(a, b) : a.date < b.date ? 1 : -1));
    const posts = buildPosts(matched.slice(0, cap));
    const whole = new Map();
    for (const tx of txs) if (posts.has(tx.postId)) (whole.get(tx.postId) || whole.set(tx.postId, []).get(tx.postId)).push(tx);
    for (const p of posts.values()) p.allLines = whole.get(p.postId) || p.lines;
    const moved = ((extra && extra.transfers) || []).filter((t) => transferMatches(t, f, extra.textOf));
    moved.sort((a, b) => (a.date === b.date ? newerFirst(a, b) : a.date < b.date ? 1 : -1));
    const shownMoved = moved.slice(0, cap);
    return { days: daysOf(posts, shownMoved), count: matched.length + moved.length, shown: Math.min(cap, matched.length) + shownMoved.length, sum: totals(extra && extra.adjust ? matched.map(extra.adjust) : matched) };
  }

  // ---------- wallet (TZ 16a): balance = opening balance + all income - all expenses, in the base currency ----------

  /** Whole days since 1970-01-01 for 'YYYY-MM-DD' (UTC arithmetic: no daylight-saving surprises). */
  function dayNumber(s) {
    const [y, m, d] = s.split('-').map(Number);
    return Math.round(Date.UTC(y, m - 1, d) / 86400000);
  }
  function dayDate(n) {
    const d = new Date(n * 86400000);
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }
  const shiftDays = (s, k) => dayDate(dayNumber(s) + k);

  /** Signed amount of a line in the base currency (income +, expense -), not rounded. */

  /** A typed balance: optional minus sign (- or −), then a normal number. NaN if it is not one. */
  function parseMoney(v) {
    if (typeof v !== 'string') return NaN;
    const s = v.trim();
    const neg = /^[-−–]/.test(s);
    const n = parseNum(neg ? s.slice(1) : s);
    return Number.isNaN(n) ? NaN : round2(neg ? -n : n);
  }

  /** Income / expense totals of all time and the resulting balance. */
  function balanceSummary(txs, opening) {
    let income = 0;
    let expense = 0;
    for (const tx of txs) {
      const v = tx.amount * tx.rate;
      if (tx.type === 'income') income += v;
      else expense += v;
    }
    const o = isNum(opening) ? opening : 0;
    return { opening: round2(o), income: round2(income), expense: round2(expense), balance: round2(o + income - expense) };
  }

  // ---------- accounts and transfers (TZ 16b) ----------
  // The main account always exists and is not stored in the list: entries without accountId belong to it. It keeps its
  // balance in the base currency (entries in any currency, amount * rate). Every other account has its own currency and
  // only holds entries in it. A transfer moves money between two accounts and is neither income nor expense.

  const MAIN = 'main';
  const ACCOUNT_TYPES = ['regular', 'savings'];
  const MAX_ACCOUNTS = 50;
  const MAX_ACCOUNT_NAME = 40;

  const accountIdOf = (tx) => tx.accountId || MAIN;

  /** Every account, the main one first. An empty name of the main account means "use the translated default". */
  function allAccounts(data) {
    const s = data.settings;
    const main = { id: MAIN, name: s.mainName || '', type: 'regular', currency: s.base, opening: s.openingBalance || 0, archived: false };
    return [main, ...(data.accounts || [])];
  }

  // ---------- wages paid later (TZ 68): money earned but not received yet ----------
  // An income line may carry `pay`: 'accrued' = earned, no money yet; 'advance' = part of the pay received early;
  // 'writeoff' = earned money that will never be paid. A line without it is ordinary money received (the wage itself).
  // Inside one category and currency money received is matched against money earned, so statistics count it once. All of it
  // is worked out from the lines and nothing is stored, so editing or deleting any of them keeps the figures right.

  const PAY_KINDS = ['accrued', 'advance', 'writeoff'];
  /** Does the entry window offer "earned / advance" for this category? The built-in wage one does unless switched off. */
  const isPayroll = (c) => !!c && c.type === 'income' && (c.payroll === true || (c.payroll !== false && c.key === 'salary'));
  const movesMoney = (tx) => tx.pay !== 'accrued' && tx.pay !== 'writeoff';

  /**
   * { counted: id -> what statistics count (only where it differs from the amount, or is matched),
   *   covered: id of a payment -> how much of it had been counted when it was earned,
   *   owed: id of an accrued line -> how much of it is still not paid }.
   * In date order: a payment pays off the oldest earned days; an advance also pays days earned after it, until the next
   * wage payment (which closes the period: an advance nothing was earned against stays ordinary income).
   */
  function payroll(txs) {
    const counted = new Map();
    const covered = new Map();
    const owed = new Map();
    const key = (tx) => tx.categoryId + '|' + tx.currency;
    const tracked = new Set();
    for (const tx of txs) {
      if (tx.pay === 'writeoff') counted.set(tx.id, 0);
      else if (tx.type === 'income' && tx.pay) tracked.add(key(tx));
    }
    const groups = new Map();
    for (const tx of txs) if (tx.type === 'income' && tracked.has(key(tx))) (groups.get(key(tx)) || groups.set(key(tx), []).get(key(tx))).push(tx);
    const rank = (tx) => (tx.pay === 'accrued' ? 0 : tx.pay === 'advance' ? 1 : tx.pay === 'writeoff' ? 3 : 2);
    const add = (map, id, v) => map.set(id, round2((map.get(id) || 0) + v));
    /** Takes `want` from the head of a queue of { tx, left }; returns what there was nothing to take from. */
    const take = (queue, want, each) => {
      let left = want;
      while (left > 0 && queue.length) {
        const q = queue[0];
        const part = round2(Math.min(left, q.left));
        q.left = round2(q.left - part);
        left = round2(left - part);
        each(q, part);
        if (!(q.left > 0)) queue.shift();
      }
      return left;
    };
    for (const list of groups.values()) {
      list.sort((a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : rank(a) - rank(b) || a.createdAt - b.createdAt));
      const waiting = []; // earned, not paid yet (oldest first)
      let ahead = []; // advances nothing has been earned against yet
      for (const tx of list) {
        if (tx.pay === 'accrued') {
          const left = take(ahead, tx.amount, (a, part) => add(covered, a.tx.id, part));
          if (left > 0) waiting.push({ tx, left });
        } else if (tx.pay === 'writeoff') {
          take(waiting, tx.amount, (w, part) => counted.set(w.tx.id, round2((counted.has(w.tx.id) ? counted.get(w.tx.id) : w.tx.amount) - part)));
        } else {
          const left = take(waiting, tx.amount, (w, part) => add(covered, tx.id, part));
          if (tx.pay !== 'advance') ahead = [];
          else if (left > 0) ahead.push({ tx, left });
        }
      }
      for (const w of waiting) owed.set(w.tx.id, w.left);
      for (const tx of list) if (covered.has(tx.id)) counted.set(tx.id, round2(tx.amount - covered.get(tx.id)));
    }
    return { counted, covered, owed };
  }

  /** The entries as statistics see them: `amount` is what counts, `full` keeps the real one where they differ. */
  function payrollStat(txs) {
    if (!txs.some((t) => t.pay)) return txs;
    const { counted } = payroll(txs);
    return txs.map((t) => (counted.has(t.id) && counted.get(t.id) !== t.amount ? { ...t, amount: counted.get(t.id), full: t.amount } : t));
  }

  /**
   * Earned and not paid, per category and currency: [{ categoryId, currency, total, due, items: [{ tx, left }] }], newest
   * day first. `due` = the part dated up to `until` (what a payment or a write-off of that date can reach).
   */
  function waitingPay(txs, until) {
    const { owed } = payroll(txs);
    const by = new Map();
    for (const tx of txs) {
      const left = owed.get(tx.id);
      if (!left) continue;
      const k = tx.categoryId + '|' + tx.currency;
      const g = by.get(k) || by.set(k, { categoryId: tx.categoryId, currency: tx.currency, total: 0, due: 0, items: [] }).get(k);
      g.total = round2(g.total + left);
      if (!until || tx.date <= until) g.due = round2(g.due + left);
      g.items.push({ tx, left });
    }
    for (const g of by.values()) g.items.sort((a, b) => (a.tx.date < b.tx.date ? 1 : a.tx.date > b.tx.date ? -1 : newerFirst(a.tx, b.tx)));
    return [...by.values()];
  }

  /** All of it in the base currency at the wallet rates (there is always one: the entries themselves carry a rate). */
  function waitingTotal(data) {
    const groups = waitingPay(data.transactions);
    const total = groups.reduce((s, g) => s + g.total * currentRate(data, g.currency).rate, 0);
    return { count: groups.length, total: round2(total) };
  }

  /** What one entry adds to an account, in that account's currency. */
  function txChange(tx, acc) {
    if (accountIdOf(tx) !== acc.id || !movesMoney(tx)) return 0;
    const v = acc.id === MAIN ? tx.amount * tx.rate : tx.amount;
    return tx.type === 'income' ? v : -v;
  }
  const transferChange = (tr, acc) => (tr.to === acc.id ? tr.received : 0) - (tr.from === acc.id ? tr.amount : 0);

  const accountUsed = (data, id) => data.transactions.some((t) => accountIdOf(t) === id) || (data.transfers || []).some((t) => t.from === id || t.to === id) || (data.goals || []).some((g) => g.accountId === id) || debtMoves(data).some((m) => m.accountId === id);

  // ---------- debts (TZ 44): money moves between you and a person. It is neither income nor expense. ----------

  const DEBT_DIRS = ['lent', 'borrowed']; // I lent (they owe me) / I borrowed (I owe)
  const MAX_DEBTS = 500;
  const MAX_DEBT_PAYMENTS = 500;

  /**
   * Every time money actually changed hands: the loan itself and each repayment that names an account. `sign` is what it
   * does to that account. A debt entered without an account ("it was there before") moves nothing until it is repaid.
   */
  function debtMoves(data) {
    const out = [];
    for (const d of data.debts || []) {
      const out1 = d.dir === 'lent' ? -1 : 1;
      if (d.accountId) out.push({ kind: 'debt', debtId: d.id, step: 'loan', dir: d.dir, who: d.who, accountId: d.accountId, sign: out1, amount: d.amount, currency: d.currency, rate: d.rate, date: d.date, time: d.time || '', note: d.note, createdAt: d.createdAt });
      for (const p of d.payments) if (p.accountId) out.push({ kind: 'debt', debtId: d.id, paymentId: p.id, step: 'back', dir: d.dir, who: d.who, accountId: p.accountId, sign: -out1, amount: p.amount, currency: d.currency, rate: p.rate, date: p.date, time: p.time || '', note: p.note || d.note, createdAt: p.createdAt });
    }
    return out;
  }
  /** What a move adds to an account, in that account's currency (the main one counts in the base currency). */
  const moveChange = (m, acc) => (m.accountId === acc.id ? m.sign * (acc.id === MAIN ? m.amount * m.rate : m.amount) : 0);

  /** Where a debt stands: repaid, forgiven, what is left; closed when nothing is left. */
  function debtStats(d) {
    const paid = round2(d.payments.reduce((s, p) => s + p.amount, 0));
    const left = Math.max(0, round2(d.amount - paid - (d.forgiven || 0)));
    return { paid, left, closed: left === 0 };
  }

  /*
   * A forgiven debt is a real loss (or gift), so statistics show it: as an expense if I forgave, as income if I was
   * forgiven. No money moves then (it did at the loan), so these lines are NOT stored among the entries and never touch a
   * balance: they are worked out from the debt, under a category of their own.
   */
  const FORGIVEN = { lent: 'forgiven-lent', borrowed: 'forgiven-borrowed' };

  function forgivenEntries(data) {
    return (data.debts || []).filter((d) => d.forgiven > 0).map((d) => {
      const id = 'forgiven:' + d.id;
      return {
        id, postId: id, debtId: d.id, virtual: true,
        type: d.dir === 'lent' ? 'expense' : 'income',
        date: d.forgivenDate || d.date, time: '', categoryId: FORGIVEN[d.dir], kind: 'sum',
        amount: d.forgiven, currency: d.currency, rate: d.currency === data.settings.base ? 1 : d.forgivenRate || d.rate,
        note: d.who, createdAt: d.createdAt,
      };
    });
  }

  /** What statistics count: the entries and the forgiven debts. Balances use `transactions` alone. */
  const statTxs = (data) => payrollStat(data.transactions).concat(forgivenEntries(data));

  /** What others still owe me and what I owe, in the base currency at the wallet rates; `unknown` = no rate to count. */
  function debtTotals(data) {
    let toMe = 0;
    let byMe = 0;
    let unknown = 0;
    for (const d of data.debts || []) {
      const { left } = debtStats(d);
      if (!left) continue;
      const r = currentRate(data, d.currency);
      if (!r) unknown++;
      else if (d.dir === 'lent') toMe += left * r.rate;
      else byMe += left * r.rate;
    }
    return { toMe: round2(toMe), byMe: round2(byMe), unknown };
  }

  // ---------- savings goals (TZ 16v): an "envelope" inside an account ----------
  // Putting money into a goal moves nothing: it only marks a part of the account's balance as set aside.

  const MAX_GOALS = 100;
  const MAX_GOAL_MOVES = 2000;

  const goalSaved = (g) => round2(g.contributions.reduce((s, c) => s + c.amount, 0));

  /** How many monthly instalments fit until `deadline` (rounded up, at least one). */
  function monthsUntil(today, deadline) {
    let k = 1;
    while (k < 1200 && addMonthsToDate(today, k) < deadline) k++;
    return k;
  }

  /** Where a goal stands. `perMonth` only with a deadline that is still ahead. */
  function goalStats(g, today) {
    const saved = goalSaved(g);
    const left = Math.max(0, round2(g.target - saved));
    const done = left === 0;
    const overdue = !done && !!g.deadline && g.deadline < today;
    const months = !done && !overdue && g.deadline ? monthsUntil(today, g.deadline) : null;
    return { saved, left, ratio: saved / g.target, done, overdue, perMonth: months ? Math.ceil(round2((left / months) * 100)) / 100 : null };
  }

  /** Money of one account that is set aside for its goals. An archived goal holds nothing any more. */
  const reservedOn = (data, accountId) => round2((data.goals || []).filter((g) => !g.archived && g.accountId === accountId).reduce((s, g) => s + goalSaved(g), 0));

  /*
   * Two kinds of rate, kept apart (owner's decision). The rate of an entry or a transfer is what the money was really
   * exchanged at and stays with it. The WALLET rate says what foreign money on an account is worth now: it is set on the
   * wallet tab (by hand or from a bank) and entries and transfers never change it. Only until one exists is it taken
   * from the records, once (seedWalletRates).
   */
  function recordRate(data, cur) {
    const base = data.settings.base;
    const curOf = new Map(allAccounts(data).map((a) => [a.id, a.currency]));
    let best = null;
    const offer = (date, createdAt, rate) => {
      if (!best || date > best.date || (date === best.date && createdAt > best.createdAt)) best = { date, createdAt, rate };
    };
    for (const tx of data.transactions) if (tx.currency === cur) offer(tx.date, tx.createdAt || 0, tx.rate);
    for (const tr of data.transfers || []) {
      const from = curOf.get(tr.from);
      const to = curOf.get(tr.to);
      if (from === cur && to === base) offer(tr.date, tr.createdAt || 0, tr.received / tr.amount);
      else if (to === cur && from === base) offer(tr.date, tr.createdAt || 0, tr.amount / tr.received);
    }
    if (best) return best;
    const last = (data.settings.lastRates || {})[cur];
    return last > 0 ? { date: '', createdAt: 0, rate: last } : null;
  }

  /** The rate used to count `cur` in the base currency: { rate, date, source: 'base'|'wallet'|'record' } or null. */
  function currentRate(data, cur) {
    if (cur === data.settings.base) return { date: '', rate: 1, source: 'base' };
    const own = (data.settings.walletRates || {})[cur];
    if (own) return { date: own.date, rate: own.rate, source: own.seed ? 'record' : 'wallet' };
    const r = recordRate(data, cur);
    return r ? { date: r.date, rate: r.rate, source: 'record' } : null;
  }

  /**
   * Freezes a wallet rate for every account currency that has none yet but can take one from the records, so that the
   * next entry or transfer does not move it. A frozen (not typed) rate of a currency no account holds any more is
   * forgotten, so a stale one never comes back. Changes `data.settings.walletRates`; returns true when it changed something.
   */
  function seedWalletRates(data, today) {
    let changed = false;
    for (const [cur, own] of Object.entries(data.settings.walletRates)) {
      if (own.seed && !(data.accounts || []).some((a) => a.currency === cur)) {
        delete data.settings.walletRates[cur];
        changed = true;
      }
    }
    for (const a of data.accounts || []) {
      const cur = a.currency;
      if (cur === data.settings.base || data.settings.walletRates[cur]) continue;
      const r = recordRate(data, cur);
      if (!r) continue;
      data.settings.walletRates[cur] = { rate: r.rate, date: r.date || today, ts: r.createdAt, seed: true };
      changed = true;
    }
    return changed;
  }

  /**
   * Every account with its balance (own currency) and the same in the base currency (null = no rate known), plus the
   * totals. `missing` lists currencies that hold money but could not be counted: the total must say so, not guess.
   */
  function walletSummary(data) {
    let regular = 0;
    let savings = 0;
    let reserved = 0;
    const missing = [];
    const moves = debtMoves(data);
    const rows = allAccounts(data).map((account) => {
      let bal = account.opening;
      for (const tx of data.transactions) bal += txChange(tx, account);
      for (const tr of data.transfers || []) bal += transferChange(tr, account);
      for (const m of moves) bal += moveChange(m, account);
      const balance = round2(bal);
      const r = currentRate(data, account.currency);
      const inBase = balance === 0 ? 0 : r ? round2(balance * r.rate) : null;
      if (inBase === null) {
        if (!missing.includes(account.currency)) missing.push(account.currency);
      } else if (account.type === 'savings') savings += inBase;
      else regular += inBase;
      const held = reservedOn(data, account.id);
      if (held && r) reserved += held * r.rate;
      return { account, balance, rate: r, inBase, reserved: held, free: round2(balance - held) };
    });
    const total = round2(regular + savings);
    return { rows, regular: round2(regular), savings: round2(savings), total, missing, reserved: round2(reserved), free: round2(total - reserved) };
  }

  /**
   * Balance over time: a start point one day before the first entry or transfer (= the opening balances), one point for
   * every day that has any, then today if it is later. `accountId` = one account in its own currency; '' = all accounts
   * in the base currency, foreign money at today's wallet rate on every day (the line moves only when money does).
   * Thinned above maxPoints (lowest and highest stay).
   */
  function walletSeries(data, accountId, opts) {
    const { today, maxPoints = 120 } = opts || {};
    const list = allAccounts(data).filter((a) => !accountId || a.id === accountId);
    const days = new Map(); // date -> change of every account in `list`
    const add = (date, i, v) => {
      if (!days.has(date)) days.set(date, list.map(() => 0));
      days.get(date)[i] += v;
    };
    list.forEach((acc, i) => {
      for (const tx of data.transactions) if (accountIdOf(tx) === acc.id) add(tx.date, i, txChange(tx, acc));
      for (const tr of data.transfers || []) if (tr.from === acc.id || tr.to === acc.id) add(tr.date, i, transferChange(tr, acc));
      for (const m of debtMoves(data)) if (m.accountId === acc.id) add(m.date, i, moveChange(m, acc));
    });
    if (!days.size) return [];
    const rates = list.map((a) => (accountId ? { rate: 1 } : currentRate(data, a.currency)));
    const run = list.map((a) => a.opening);
    const value = () => {
      if (accountId) return round2(run[0]);
      return round2(list.reduce((sum, a, i) => (rates[i] ? sum + run[i] * rates[i].rate : sum), 0));
    };
    const dates = [...days.keys()].sort();
    const start = shiftDays(dates[0], -1);
    const pts = [{ date: start, balance: value() }];
    for (const date of dates) {
      days.get(date).forEach((v, i) => { run[i] += v; });
      pts.push({ date, balance: value() });
    }
    if (today && isValidDate(today) && today > dates[dates.length - 1]) pts.push({ date: today, balance: value() });
    return thinPoints(pts, maxPoints);
  }

  /** Balance over time of a journal without extra accounts. */
  const balanceByDay = (txs, opening, opts) => walletSeries({ settings: { base: '', openingBalance: isNum(opening) ? opening : 0 }, transactions: txs }, '', opts);

  /** Keeps at most maxPoints points of a balance series: the first, the last, the lowest and the highest, and evenly spread ones. */
  function thinPoints(pts, maxPoints) {
    if (pts.length <= maxPoints || maxPoints < 4) return pts;
    let lo = 0;
    let hi = 0;
    pts.forEach((p, i) => {
      if (p.balance < pts[lo].balance) lo = i;
      if (p.balance > pts[hi].balance) hi = i;
    });
    const keep = new Set([0, pts.length - 1, lo, hi]);
    const slots = maxPoints - keep.size;
    for (let k = 1; k <= slots; k++) keep.add(Math.round((k * (pts.length - 1)) / (slots + 1)));
    return pts.filter((_, i) => keep.has(i));
  }

  /** The date `k` months from `dateStr`; a day that does not exist there (31 March - 1) falls on the last day of that month. */
  function addMonthsToDate(dateStr, k) {
    const m = shiftMonth(monthKey(dateStr), k);
    const [y, mo] = m.split('-').map(Number);
    const last = new Date(y, mo, 0).getDate();
    return m + '-' + pad(Math.min(Number(dateStr.slice(8, 10)), last));
  }

  /** Balance at the end of `date` (the last point on or before it; before the first point: the first). */
  function balanceAt(points, date) {
    if (!points.length) return 0;
    let bal = points[0].balance;
    for (const p of points) {
      if (p.date <= date) bal = p.balance;
      else break;
    }
    return bal;
  }

  /**
   * The part of a balance series that falls into [from, to] days: a start point on `from` (the balance at the end of the day
   * before), every point inside, and an end point on `to`. Thinned to maxPoints. from > to -> no points.
   */
  function sliceBalance(points, from, to, maxPoints) {
    if (!points.length || !isValidDate(from) || !isValidDate(to) || from > to) return [];
    const out = [{ date: from, balance: balanceAt(points, shiftDays(from, -1)) }];
    for (const p of points) if (p.date >= from && p.date <= to) out.push(p);
    const last = out[out.length - 1];
    if (last.date < to) out.push({ date: to, balance: last.balance });
    return thinPoints(out, maxPoints || 120);
  }

  /**
   * The chart's time window. mode: '3m' | '6m' | '12m' | 'all' | 'month' | 'custom'. o: { today, firstDate, lastDate, month, from, to }.
   * Returns { from, to } or null when the input makes no sense (custom with from after to, no valid dates).
   */
  function rangeBounds(mode, o) {
    const { today, firstDate, lastDate } = o;
    if (!isValidDate(today)) return null;
    const first = isValidDate(firstDate) ? firstDate : today;
    const lastD = isValidDate(lastDate) && lastDate > today ? lastDate : today;
    if (mode === '3m' || mode === '6m' || mode === '12m') return { from: addMonthsToDate(today, -parseInt(mode, 10)), to: today };
    if (mode === 'all') return { from: first < today ? first : today, to: lastD };
    if (mode === 'month') {
      if (!/^\d{4}-\d{2}$/.test(o.month || '') || !isValidDate(o.month + '-01')) return null;
      const end = shiftDays(shiftMonth(o.month, 1) + '-01', -1);
      return { from: o.month + '-01', to: o.month === monthKey(today) ? today : end };
    }
    if (mode === 'custom') return isValidDate(o.from) && isValidDate(o.to) && o.from <= o.to ? { from: o.from, to: o.to } : null;
    return null;
  }

  /** Screen positions for the balance line: x in time, y by value; zeroY only when the line crosses zero. */
  function lineLayout(points, o) {
    const { w, h, padL = 0, padR = 0, padT = 0, padB = 0 } = o;
    if (!points.length) return { pts: [], zeroY: null, min: null, max: null };
    const x0 = dayNumber(points[0].date);
    const x1 = dayNumber(points[points.length - 1].date);
    let lo = Math.min(...points.map((p) => p.balance));
    let hi = Math.max(...points.map((p) => p.balance));
    const flat = lo === hi;
    const iw = w - padL - padR;
    const ih = h - padT - padB;
    const X = (date) => (x1 === x0 ? padL + iw / 2 : padL + ((dayNumber(date) - x0) / (x1 - x0)) * iw);
    const Y = (v) => (flat ? padT + ih / 2 : padT + (1 - (v - lo) / (hi - lo)) * ih);
    const pts = points.map((p) => ({ x: X(p.date), y: Y(p.balance), date: p.date, balance: p.balance }));
    const d0 = points[0].date;
    const d1 = points[points.length - 1].date;
    return {
      /** The date under screen position x (clamped to the chart's ends). */
      dateAt: (x) => (x1 === x0 ? d0 : dayDate(Math.min(x1, Math.max(x0, Math.round(x0 + ((x - padL) / iw) * (x1 - x0)))))),
      /** The point for a date: screen position and the balance at the end of that day. */
      at: (date) => {
        const dd = date < d0 ? d0 : date > d1 ? d1 : date;
        const balance = balanceAt(points, dd);
        return { x: X(dd), y: Y(balance), date: dd, balance };
      },
      pts,
      zeroY: !flat && lo < 0 && hi > 0 ? Y(0) : null,
      min: pts[points.findIndex((p) => p.balance === lo)],
      max: pts[points.findIndex((p) => p.balance === hi)],
    };
  }

  /** Income and expense per calendar month, every month in a row from the first entry to the current month (empty ones as zeros). */
  function monthlyTotals(txs, today) {
    if (!txs.length) return [];
    const sums = new Map();
    for (const tx of txs) {
      const m = monthKey(tx.date);
      const e = sums.get(m) || { income: 0, expense: 0 };
      e[tx.type === 'income' ? 'income' : 'expense'] += tx.amount * tx.rate;
      sums.set(m, e);
    }
    const keys = [...sums.keys()].sort();
    const last = today && isValidDate(today) && monthKey(today) > keys[keys.length - 1] ? monthKey(today) : keys[keys.length - 1];
    const out = [];
    for (let m = keys[0]; m <= last; m = shiftMonth(m, 1)) {
      const e = sums.get(m) || { income: 0, expense: 0 };
      out.push({ month: m, income: round2(e.income), expense: round2(e.expense) });
    }
    return out;
  }

  /** The last `n` months of a monthlyTotals list, ending with its last one; months before the first entry are empty. */
  function lastMonths(all, today, n) {
    const end = all.length ? all[all.length - 1].month : monthKey(today);
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const month = shiftMonth(end, -i);
      out.push(all.find((m) => m.month === month) || { month, income: 0, expense: 0 });
    }
    return out;
  }

  /** Income, expense and what is left over a list of months. */
  function periodTotals(months) {
    const income = round2(months.reduce((s, m) => s + m.income, 0));
    const expense = round2(months.reduce((s, m) => s + m.expense, 0));
    return { income, expense, balance: round2(income - expense) };
  }

  function csvCell(v, isText) {
    let s = v == null ? '' : String(v);
    if (isText && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // spreadsheet formula injection guard
    return /[;"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  /**
   * CSV for Excel (semicolon-separated, UTF-8 BOM). `extra` = { accounts: allAccounts(data), accountName(account), transfers }
   * adds the account columns and one row per transfer; without extra accounts or transfers the file looks as it always did.
   * A transfer row has no amount_in_base, so adding up that column never counts moved money as spent or earned.
   */
  function toCSV(txs, catName, extra) {
    const transfers = (extra && extra.transfers) || [];
    const moves = (extra && extra.debtMoves) || [];
    const withAccounts = !!extra && (extra.accounts.length > 1 || transfers.length > 0 || moves.length > 0);
    const byId = new Map(withAccounts ? extra.accounts.map((a) => [a.id, a]) : []);
    const accName = (id) => csvCell(extra.accountName(byId.get(id)), true);
    const head = ['date', 'type', 'category', 'method', 'qty', 'rate', 'amount', 'currency', 'rate_to_base', 'amount_in_base', 'note'];
    if (withAccounts) head.push('account', 'to_account', 'to_amount', 'to_currency');
    const withTime = txs.concat((extra && extra.gifts) || []).some((t) => t.time) || (withAccounts && transfers.concat(moves).some((t) => t.time));
    if (withTime) head.splice(1, 0, 'time');
    const withHours = txs.some((t) => t.hours || (t.type === 'income' && t.kind === 'hourly'));
    if (withHours) head.push('hours');
    const withPay = txs.some((t) => t.pay);
    if (withPay) head.push('pay');
    const cellsOf = (cells, time) => (withTime ? [cells[0], csvCell(time || ''), ...cells.slice(1)] : cells).join(';');
    const rows = txs.map((tx) => {
      const cells = [
        csvCell(tx.date),
        csvCell(tx.type),
        csvCell(catName(tx.categoryId), true),
        csvCell(tx.kind),
        csvCell(tx.kind === 'sum' ? '' : tx.qty),
        csvCell(tx.kind === 'sum' ? '' : tx.rate_in),
        csvCell(tx.full === undefined ? tx.amount : tx.full), // amount_in_base below is what statistics count
        csvCell(tx.currency),
        csvCell(tx.rate),
        csvCell(baseOf(tx)),
        csvCell(tx.note, true),
      ];
      if (withAccounts) cells.push(tx.virtual || !movesMoney(tx) ? '' : accName(accountIdOf(tx)), '', '', '');
      if (withHours) cells.push(csvCell(tx.type === 'income' ? (tx.kind === 'hourly' ? tx.qty : tx.hours || '') : ''));
      if (withPay) cells.push(csvCell(tx.pay || ''));
      return { date: tx.date, time: tx.time || '', createdAt: tx.createdAt, line: cellsOf(cells, tx.time) };
    });
    if (withAccounts) {
      for (const tr of transfers) {
        const cells = [csvCell(tr.date), 'transfer', '', '', '', '', csvCell(tr.amount), csvCell(byId.get(tr.from).currency), '', '', csvCell(tr.note, true), accName(tr.from), accName(tr.to), csvCell(tr.received), csvCell(byId.get(tr.to).currency)];
        if (withHours) cells.push('');
        if (withPay) cells.push('');
        rows.push({ date: tr.date, time: tr.time || '', createdAt: tr.createdAt, line: cellsOf(cells, tr.time) });
      }
      for (const m of moves) {
        const type = m.step === 'loan' ? m.dir : m.dir === 'lent' ? 'repaid-to-me' : 'repaid-by-me';
        const cells = [csvCell(m.date), type, '', '', '', '', csvCell(m.amount), csvCell(m.currency), '', '', csvCell(m.note ? `${m.who}: ${m.note}` : m.who, true), accName(m.accountId), '', '', ''];
        if (withHours) cells.push('');
        if (withPay) cells.push('');
        rows.push({ date: m.date, time: m.time, createdAt: m.createdAt, line: cellsOf(cells, m.time) });
      }
    }
    for (const g of (extra && extra.gifts) || []) {
      const cells = [csvCell(g.date), 'gift', csvCell(g.categoryId ? catName(g.categoryId) : '', true), '', '', '', csvCell(g.value || ''), '', '', '', csvCell(g.from ? `${g.name} (${g.from})` : g.name, true)];
      if (withAccounts) cells.push('', '', '', '');
      if (withHours) cells.push('');
      if (withPay) cells.push('');
      rows.push({ date: g.date, time: g.time || '', createdAt: g.createdAt, line: cellsOf(cells, g.time) });
    }
    rows.sort((a, b) => (a.date === b.date ? -newerFirst(a, b) : a.date < b.date ? -1 : 1));
    return '﻿' + [head.join(';'), ...rows.map((r) => r.line)].join('\r\n') + '\r\n';
  }

  function limitStatus(spent, limit) {
    if (!(limit > 0)) return { ratio: 0, over: 0, exceeded: false };
    return { ratio: spent / limit, over: round2(Math.max(0, spent - limit)), exceeded: spent > limit };
  }

  /**
   * What is left of the month's limit, shared over the days that are left (today counts). Rounded DOWN, so keeping to it
   * never breaks the limit. null when there is nothing to share or today is the last day (then "left" says it all).
   */
  function perDay(left, today) {
    const days = dayNumber(endOfMonth(today)) - dayNumber(today) + 1;
    if (!(left > 0) || days < 2) return null;
    const each = left / days;
    const amount = each >= 10 ? Math.floor(each) : Math.floor(each * 100) / 100;
    return amount > 0 ? { days, amount } : null;
  }

  /** Hours worked in a month ('' = all time): the quantity of hourly lines plus the hours written on other income lines. */
  function hoursOf(txs, month) {
    let sum = 0;
    for (const tx of txs) if (tx.type === 'income' && tx.date.startsWith(month)) sum += tx.kind === 'hourly' ? tx.qty || 0 : tx.hours || 0;
    return round2(sum);
  }
  const isHours = (v) => isNum(v) && v > 0 && v < 1e4;

  // ---------- import / validation ----------
  const fail = (msg) => {
    throw new Error('Invalid data: ' + msg);
  };
  const isStr = (v, max) => typeof v === 'string' && v.length <= max;
  const LANG_CODES = ['ru', 'en', 'uk', 'pl', 'de', 'es', 'fr']; // keep in step with I18N.LANGS (a unit test checks it)
  const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
  const CUR = /^[A-Z]{3}$/;
  const COLOR = /^#[0-9a-fA-F]{6}$/;

  // ---- photos: ids, limits, orphan collection, JPEG check, and a dependency-free ZIP (stored, no compression) for backups
  const PHOTO_ID = /^[A-Za-z0-9_-]{8,64}$/;
  const MAX_PHOTOS_PER_LINE = 5;
  const PHOTO_MAX_SIDE = 1600; // longest side of a stored photo
  const PHOTO_THUMB_SIDE = 240;
  const isPhotoId = (v) => typeof v === 'string' && PHOTO_ID.test(v);
  const photoPath = (id) => 'photos/' + id + '.jpg';

  /** Ids of all photos that some entry points to. */
  const photoIds = (owners) => [...new Set((owners || []).flatMap((t) => t.photos || []))];

  /** Everything that can hold photos. Whoever asks "is this picture still needed?" must look at all of it. */
  const photoOwners = (data) => data.transactions.concat(data.transfers || [], data.gifts || []);

  /** Fits width x height into a square of `max` px (never enlarges). */
  function shrinkSize(w, h, max) {
    const k = Math.min(1, max / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
  }

  /**
   * What to do with the photos on the device. `stored` = [{ id, orphanSince }] from the photo database.
   * A photo nobody points to is only marked at first; it is removed after `graceMs`, so a mistake (a restore, a crash) can still be noticed.
   * Returns { mark: [ids to stamp now], clear: [ids that are in use again], remove: [ids to delete], missing: [referenced ids with no stored photo] }.
   */
  function orphanPlan(stored, txs, now, graceMs) {
    const used = new Set(photoIds(txs));
    const have = new Set(stored.map((p) => p.id));
    const plan = { mark: [], clear: [], remove: [], missing: [...used].filter((id) => !have.has(id)) };
    for (const p of stored) {
      if (used.has(p.id)) { if (p.orphanSince) plan.clear.push(p.id); }
      else if (!p.orphanSince) plan.mark.push(p.id);
      else if (now - p.orphanSince >= graceMs) plan.remove.push(p.id);
    }
    return plan;
  }

  /** After a restore: entries keep their data even if a photo file is missing from the archive; only the dangling link is dropped. */
  function dropMissingPhotos(data, haveIds) {
    let dropped = 0;
    const clean = (t) => {
      if (!t.photos) return t;
      const keep = t.photos.filter((id) => haveIds.has(id));
      dropped += t.photos.length - keep.length;
      if (keep.length === t.photos.length) return t;
      const copy = { ...t };
      if (keep.length) copy.photos = keep; else delete copy.photos;
      return copy;
    };
    const out = { ...data, transactions: data.transactions.map(clean) };
    if (data.transfers) out.transfers = data.transfers.map(clean);
    if (data.gifts) out.gifts = data.gifts.map(clean);
    return { data: out, dropped };
  }

  /**
   * True when a JPEG carries no metadata: no EXIF/GPS, XMP, IPTC, comments, embedded thumbnails. Only the plain JFIF header and
   * a colour profile (what every browser writes) are allowed. Anything odd counts as "not clean".
   */
  function jpegIsClean(b) {
    const at = (i, s) => s.split('').every((c, k) => b[i + k] === c.charCodeAt(0));
    if (!b || b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return false;
    let i = 2;
    while (i + 3 < b.length) {
      if (b[i] !== 0xff) return false;
      const m = b[i + 1];
      if (m === 0xff) { i++; continue; } // fill byte
      if (m === 0xda) return true; // start of scan: only image data follows
      if (m === 0xd9) return true;
      if (m === 0xe0 && !at(i + 4, 'JFIF\0')) return false; // APP0 must be the plain JFIF header (JFXX can hold a thumbnail)
      if (m === 0xe2 && !at(i + 4, 'ICC_PROFILE\0')) return false; // APP2 only as a colour profile
      if ((m >= 0xe3 && m <= 0xef) || m === 0xe1 || m === 0xfe) return false; // APP1 (EXIF, XMP), APP3..APP15, COM
      if (m === 0xd8 || (m >= 0xd0 && m <= 0xd7) || m === 0x01) { i += 2; continue; } // markers without a length
      i += 2 + ((b[i + 2] << 8) | b[i + 3]);
    }
    return false;
  }

  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const ZIP_LIMITS = { maxFiles: 2000, maxFileSize: 30 * 1024 * 1024, maxTotal: 800 * 1024 * 1024 };

  /**
   * Builds a ZIP without compression. files: [{ name, data: Uint8Array }]. Returns an array of Uint8Array parts:
   * the caller makes `new Blob(parts)`, so one huge buffer is never built in memory.
   */
  function zipParts(files) {
    if (files.length > 0xfffe) throw new Error('too many files');
    const enc = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name);
      const crc = crc32(f.data);
      if (f.data.length > 0xfffffffe || offset > 0xfffffffe) throw new Error('zip too big');
      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
      lh.setUint16(10, 0, true); lh.setUint16(12, 0x21, true); // 1980-01-01 00:00: the archive does not tell when the photos were made
      lh.setUint32(14, crc, true); lh.setUint32(18, f.data.length, true); lh.setUint32(22, f.data.length, true);
      lh.setUint16(26, name.length, true); lh.setUint16(28, 0, true);
      parts.push(new Uint8Array(lh.buffer), name, f.data);
      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
      ch.setUint16(12, 0, true); ch.setUint16(14, 0x21, true); ch.setUint32(16, crc, true); ch.setUint32(20, f.data.length, true); ch.setUint32(24, f.data.length, true);
      ch.setUint16(28, name.length, true); ch.setUint32(42, offset, true);
      central.push(new Uint8Array(ch.buffer), name);
      offset += 30 + name.length + f.data.length;
    }
    const cdSize = central.reduce((a, p) => a + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
    return parts.concat(central, [new Uint8Array(end.buffer)]);
  }

  const zipFail = (why) => { throw new Error('Invalid zip: ' + why); };

  /**
   * Reads a ZIP made by zipParts (stored entries). The archive is untrusted: every size, offset and name is checked,
   * encrypted / compressed / zip64 entries and any path that could leave the folder are refused. Returns [{ name, data }].
   */
  function parseZip(bytes, limits) {
    const lim = { ...ZIP_LIMITS, ...(limits || {}) };
    const u16 = (o) => bytes[o] | (bytes[o + 1] << 8);
    const u32 = (o) => (bytes[o] | (bytes[o + 1] << 8) | (bytes[o + 2] << 16) | (bytes[o + 3] << 24)) >>> 0;
    if (!(bytes instanceof Uint8Array) || bytes.length < 22) zipFail('too short');
    let eocd = -1;
    for (let p = bytes.length - 22; p >= Math.max(0, bytes.length - 22 - 0xffff); p--) {
      if (u32(p) === 0x06054b50 && p + 22 + u16(p + 20) === bytes.length) { eocd = p; break; }
    }
    if (eocd < 0) zipFail('no end record');
    if (u16(eocd + 4) !== 0 || u16(eocd + 6) !== 0) zipFail('multi-part archive');
    const count = u16(eocd + 10);
    const cdSize = u32(eocd + 12);
    const cdOff = u32(eocd + 16);
    if (count !== u16(eocd + 8) || cdOff + cdSize > eocd) zipFail('bad directory');
    if (count > lim.maxFiles) zipFail('too many files');
    const dec = new TextDecoder('utf-8', { fatal: true });
    const seen = new Set();
    const out = [];
    let total = 0;
    let p = cdOff;
    for (let n = 0; n < count; n++) {
      if (p + 46 > cdOff + cdSize || u32(p) !== 0x02014b50) zipFail('bad directory entry');
      const flags = u16(p + 8);
      const method = u16(p + 10);
      const crc = u32(p + 16);
      const csize = u32(p + 20);
      const usize = u32(p + 24);
      const nl = u16(p + 28);
      const xl = u16(p + 30);
      const cl = u16(p + 32);
      const lho = u32(p + 42);
      if (p + 46 + nl + xl + cl > cdOff + cdSize) zipFail('bad directory entry');
      let name;
      try { name = dec.decode(bytes.subarray(p + 46, p + 46 + nl)); } catch (e) { zipFail('bad name'); }
      p += 46 + nl + xl + cl;
      if (flags & 1) zipFail('encrypted');
      if (csize === 0xffffffff || usize === 0xffffffff || lho === 0xffffffff) zipFail('zip64');
      if (name.includes('\0') || name.includes('\\') || name.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(name) || /^[A-Za-z]:/.test(name)) zipFail('unsafe path');
      if (name.endsWith('/')) continue; // a folder entry: nothing to read
      if (method !== 0 || csize !== usize) zipFail('compressed entries are not supported');
      if (seen.has(name)) zipFail('duplicate name');
      seen.add(name);
      if (usize > lim.maxFileSize) zipFail('file too big');
      total += usize;
      if (total > lim.maxTotal) zipFail('archive too big');
      if (lho + 30 > cdOff || u32(lho) !== 0x04034b50) zipFail('bad local header');
      const start = lho + 30 + u16(lho + 26) + u16(lho + 28);
      if (start + usize > cdOff) zipFail('entry outside the archive');
      const data = bytes.subarray(start, start + usize);
      if (crc32(data) !== crc) zipFail('checksum mismatch: ' + name);
      out.push({ name, data });
    }
    return out;
  }

  /**
   * A backup with photos: `data.json` + `photos/<id>.jpg`. Anything else in the archive is ignored.
   * Returns { json (text), photos: Map id -> bytes, ignored }.
   */
  function parseBackupZip(bytes, limits) {
    const entries = parseZip(bytes, limits);
    const photos = new Map();
    let json = null;
    let ignored = 0;
    for (const e of entries) {
      const m = /^photos\/([A-Za-z0-9_-]{8,64})\.jpg$/.exec(e.name);
      if (e.name === 'data.json') {
        if (e.data.length > 20 * 1024 * 1024) zipFail('data.json too big');
        try { json = new TextDecoder('utf-8', { fatal: true }).decode(e.data); } catch (err) { zipFail('data.json is not text'); }
      } else if (m) photos.set(m[1], e.data);
      else ignored++;
    }
    if (json === null) zipFail('data.json is missing');
    return { json, photos, ignored };
  }

  // ---- currencies: a fixed short list + codes the user adds ("Other..."), every code is exactly 3 Latin letters
  const CURRENCIES = ['UAH', 'USD', 'EUR', 'PLN', 'GBP', 'CZK', 'CHF', 'SEK', 'NOK', 'DKK', 'HUF', 'RON', 'MDL', 'GEL', 'BYN', 'TRY', 'RUB'];
  const MAX_CUSTOM_CURRENCIES = 20;

  const EURO_REGIONS = ['AD', 'AT', 'BE', 'BG', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MC', 'ME', 'MT', 'NL', 'PT', 'SI', 'SK', 'XK'];
  const REGION_CURRENCY = { UA: 'UAH', US: 'USD', PL: 'PLN', GB: 'GBP', CZ: 'CZK', CH: 'CHF', LI: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', HU: 'HUF', RO: 'RON', MD: 'MDL', GE: 'GEL', BY: 'BYN', TR: 'TRY', RU: 'RUB' };
  const ZONE_CURRENCY = [
    ['UAH', /^Europe\/(Kyiv|Kiev|Uzhgorod|Zaporozhye|Simferopol)$/],
    ['PLN', /^Europe\/Warsaw$/], ['GBP', /^Europe\/London$/], ['CZK', /^Europe\/Prague$/], ['CHF', /^Europe\/(Zurich|Vaduz)$/],
    ['SEK', /^Europe\/Stockholm$/], ['NOK', /^Europe\/Oslo$/], ['DKK', /^Europe\/Copenhagen$/], ['HUF', /^Europe\/Budapest$/],
    ['RON', /^Europe\/Bucharest$/], ['MDL', /^Europe\/(Chisinau|Tiraspol)$/], ['GEL', /^Asia\/Tbilisi$/], ['BYN', /^Europe\/Minsk$/], ['TRY', /^(Europe|Asia)\/Istanbul$/],
    ['RUB', /^(Europe\/(Moscow|Kaliningrad|Samara|Volgograd|Saratov|Ulyanovsk|Astrakhan|Kirov)|Asia\/(Yekaterinburg|Omsk|Novosibirsk|Barnaul|Tomsk|Novokuznetsk|Krasnoyarsk|Irkutsk|Chita|Yakutsk|Khandyga|Vladivostok|Ust-Nera|Magadan|Sakhalin|Srednekolymsk|Kamchatka|Anadyr))$/],
    ['EUR', /^(Europe\/(Amsterdam|Andorra|Athens|Berlin|Bratislava|Brussels|Busingen|Dublin|Helsinki|Lisbon|Ljubljana|Luxembourg|Madrid|Malta|Mariehamn|Monaco|Paris|Podgorica|Riga|Rome|San_Marino|Sofia|Tallinn|Vatican|Vienna|Vilnius|Zagreb)|Asia\/(Nicosia|Famagusta)|Atlantic\/(Azores|Canary|Madeira)|Africa\/Ceuta)$/],
  ];
  const LANG_CURRENCY = { uk: 'UAH', ru: 'UAH', pl: 'PLN', de: 'EUR', es: 'EUR', fr: 'EUR' };

  /**
   * The main currency a new user starts with (it can be changed until the first entry). The time zone goes first: it says
   * where the phone is, while its language is often en-US or ru-RU far from those countries. Then the language's country,
   * then, for a language with no country, the language itself. Otherwise the dollar.
   */
  function guessBase(locale, timeZone) {
    const zone = ZONE_CURRENCY.find(([, re]) => re.test(String(timeZone || '')));
    if (zone) return zone[0];
    const parts = String(locale || '').split(/[-_]/);
    const region = (parts.slice(1).find((p) => /^[A-Za-z]{2}$/.test(p)) || '').toUpperCase();
    if (region) return EURO_REGIONS.includes(region) ? 'EUR' : REGION_CURRENCY[region] || 'USD';
    return LANG_CURRENCY[parts[0].toLowerCase()] || 'USD';
  }

  /** 'chf ' -> 'CHF'. Returns '' unless the text is exactly 3 Latin letters (checked before upper-casing: 'ß' must not become 'SS'). */
  function normalizeCurrency(s) {
    if (typeof s !== 'string') return '';
    const c = s.trim();
    return /^[A-Za-z]{3}$/.test(c) ? c.toUpperCase() : '';
  }

  /** Adds a code to the user's own list. Returns { list, code } or { error: 'code' | 'max' }. Known and repeated codes change nothing. */
  function addCustomCurrency(custom, input) {
    const code = normalizeCurrency(input);
    if (!code) return { error: 'code' };
    if (CURRENCIES.includes(code) || custom.includes(code)) return { list: custom.slice(), code };
    if (custom.length >= MAX_CUSTOM_CURRENCIES) return { error: 'max' };
    return { list: custom.concat(code), code };
  }

  /** Codes to offer in a currency list: built-in, the user's own, the base currency, and every code already used in entries. */
  function currencyList(settings, txs) {
    const seen = new Set(CURRENCIES);
    const out = CURRENCIES.slice();
    const add = (c) => { if (c && !seen.has(c)) { seen.add(c); out.push(c); } };
    ((settings && settings.customCurrencies) || []).forEach(add);
    add(settings && settings.base);
    [...new Set((txs || []).map((t) => t.currency))].sort().forEach(add);
    return out;
  }

  /*
   * Official rates from a central bank the user picks by country. This is the ONLY thing the app asks the internet, and
   * only on a button press. A request holds a currency code and dates, nothing else. Only banks whose service a web page
   * may call are here (others, such as the Czech or Romanian one, refuse; their currencies are in the ECB's list).
   * `home` = the currency the bank quotes everything in.
   */
  const RATE_SOURCES = {
    nbu: { home: 'UAH' }, // Ukraine
    nbp: { home: 'PLN' }, // Poland
    ecb: { home: 'EUR' }, // European Central Bank
    norges: { home: 'NOK' }, // Norway
    nbg: { home: 'GEL' }, // Georgia
    nbrb: { home: 'BYN' }, // Belarus
  };
  const RATE_CHOICES = ['auto', ...Object.keys(RATE_SOURCES), 'off'];

  /** Which bank to ask: the chosen one, or by the base currency. '' = the user wants nothing from the internet. */
  function rateSourceFor(settings) {
    const s = settings.rateSource;
    if (s === 'off') return '';
    if (RATE_SOURCES[s]) return s;
    return Object.keys(RATE_SOURCES).find((k) => RATE_SOURCES[k].home === settings.base) || 'ecb';
  }

  /** The address for one currency on one day (weekends: the last days before it are asked too). '' = cannot be asked. */
  function rateUrl(source, cur, date) {
    if (!RATE_SOURCES[source] || !CUR.test(cur) || !isValidDate(date)) return '';
    const from = shiftDays(date, -10);
    switch (source) {
      case 'nbu':
        return `https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=${cur}&date=${date.replace(/-/g, '')}&json`;
      case 'nbp':
        return `https://api.nbp.pl/api/exchangerates/rates/a/${cur.toLowerCase()}/${from}/${date}/?format=json`;
      case 'ecb':
        return `https://data-api.ecb.europa.eu/service/data/EXR/D.${cur}.EUR.SP00.A?startPeriod=${from}&endPeriod=${date}&format=csvdata&detail=dataonly`;
      case 'norges':
        return `https://data.norges-bank.no/api/data/EXR/B.${cur}.NOK.SP?format=csv&startPeriod=${from}&endPeriod=${date}&locale=en`;
      case 'nbg':
        return `https://nbg.gov.ge/gw/api/ct/monetarypolicy/currencies/en/json/?date=${date}&currencies=${cur}`;
      default:
        return `https://api.nbrb.by/exrates/rates/${cur}?parammode=2&ondate=${date}`;
    }
  }

  const goodRate = (r) => (typeof r === 'number' && Number.isFinite(r) && r > 0 && r < 1e7 ? r : null);
  /** The value of the newest row (by `day`) that is not after `date`. */
  const latestOn = (rows, date) => rows.filter((r) => isValidDate(r.day) && r.day <= date).sort((a, b) => (a.day < b.day ? 1 : -1))[0] || null;
  function csvRows(text, sep) {
    const lines = String(text).trim().split(/\r?\n/).map((l) => l.split(sep));
    const head = lines.shift() || [];
    return lines.map((l) => Object.fromEntries(head.map((k, i) => [k.trim(), l[i]])));
  }
  const num = (s) => (typeof s === 'string' && /^\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : NaN);

  /** `home` units for one unit of `cur` from a bank's answer, or null. The answer is untrusted: everything is checked. */
  function parseRate(source, text, cur, date) {
    try {
      if (source === 'ecb') {
        const row = latestOn(csvRows(text, ',').filter((r) => r.CURRENCY === cur).map((r) => ({ day: r.TIME_PERIOD, v: num(r.OBS_VALUE) })).filter((r) => r.v > 0), date);
        return row ? goodRate(1 / row.v) : null; // the ECB says how much of `cur` one euro buys
      }
      if (source === 'norges') {
        const rows = csvRows(text, ';').filter((r) => r.BASE_CUR === cur && r.QUOTE_CUR === 'NOK' && /^[0-9]$/.test(r.UNIT_MULT));
        const row = latestOn(rows.map((r) => ({ day: r.TIME_PERIOD, v: num(r.OBS_VALUE) / 10 ** Number(r.UNIT_MULT) })).filter((r) => r.v > 0), date);
        return row ? goodRate(row.v) : null;
      }
      const body = JSON.parse(text);
      if (source === 'nbu') {
        const it = Array.isArray(body) ? body.find((x) => x && x.cc === cur) : null;
        return it ? goodRate(it.rate) : null;
      }
      if (source === 'nbp') {
        if (!body || body.code !== cur || !Array.isArray(body.rates)) return null;
        const row = latestOn(body.rates.filter(Boolean).map((r) => ({ day: r.effectiveDate, v: r.mid })), date);
        return row ? goodRate(row.v) : null;
      }
      if (source === 'nbg') {
        const it = Array.isArray(body) && body[0] && Array.isArray(body[0].currencies) ? body[0].currencies.find((x) => x && x.code === cur) : null;
        return it && it.quantity > 0 ? goodRate(it.rate / it.quantity) : null;
      }
      if (source === 'nbrb') return body && body.Cur_Abbreviation === cur && body.Cur_Scale > 0 ? goodRate(body.Cur_OfficialRate / body.Cur_Scale) : null;
      return null;
    } catch (e) {
      return null;
    }
  }

  /** A rate between any two currencies a bank lists, through its own one. Small rates keep their digits. */
  const crossRate = (curInHome, intoInHome) => Number((curInHome / intoInHome).toPrecision(8));

  const THEMES = ['auto', 'light', 'dark'];

  /** What Enter does in the entry form: 'save' | 'next' (go to the next field, save on the last) | 'ctrl' (only Ctrl+Enter saves). */
  const ENTER_MODES = ['save', 'next', 'ctrl'];

  /**
   * Categories in the order they are offered in the entry window: the ones used most in the last 90 days first,
   * equal ones keep the order of the settings.
   */
  function rankCategories(cats, txs, type, today) {
    const from = shiftDays(today, -90);
    const used = new Map();
    for (const tx of txs) if (tx.type === type && tx.date >= from) used.set(tx.categoryId, (used.get(tx.categoryId) || 0) + 1);
    return cats.map((c, i) => [c, i]).sort((a, b) => (used.get(b[0].id) || 0) - (used.get(a[0].id) || 0) || a[1] - b[1]).map((x) => x[0]);
  }

  /**
   * Decides what a keypress of Enter means in the entry form.
   * ctx: { ctrl: Ctrl/Cmd held, select: focus is on a category list, last: focus is on the last field }.
   * Returns 'save', 'next' (move focus on) or 'none'. Ctrl+Enter always saves; Enter on a category list never saves.
   */
  function enterAction(mode, ctx) {
    ctx = ctx || {};
    if (ctx.ctrl) return 'save';
    if (ctx.select) return 'next';
    if (mode === 'ctrl') return 'none';
    if (mode === 'next') return ctx.last ? 'save' : 'next';
    return 'save'; // 'save' and anything unknown
  }

  /** Validates and normalizes a whole data object. Throws on anything unexpected. */
  /** Photo links of an entry or a transfer: optional, ids checked, no repeats, at most MAX_PHOTOS_PER_LINE. */
  function keepPhotos(from, to) {
    if (!Array.isArray(from.photos)) return;
    const ph = [];
    for (const id of from.photos) if (isPhotoId(id) && !ph.includes(id) && ph.length < MAX_PHOTOS_PER_LINE) ph.push(id);
    if (ph.length) to.photos = ph; // without photos everything looks exactly as before
  }

  // ---------- templates (TZ 41): an entry without a date, to be filled in again ----------

  const MAX_TEMPLATES = 50;
  const MAX_TEMPLATE_LINES = 20;
  const MAX_TEMPLATE_NAME = 40;

  /**
   * One line of a template (or of a repeated entry) from a saved line: category, kind, figures and note. Photos and ids
   * are left behind. A figure that is absent or unusable is left out: the person types it when the template is used.
   */
  function templateLine(l, type) {
    const out = { categoryId: isStr(l.categoryId, 64) ? l.categoryId : '', kind: type === 'income' && KINDS.includes(l.kind) ? l.kind : 'sum', note: isStr(l.note, 500) ? l.note : '' };
    if (out.kind === 'sum') {
      if (isNum(l.amount) && l.amount > 0 && l.amount < 1e12) out.amount = l.amount;
    } else {
      for (const k of ['qty', 'rate_in']) if (isNum(l[k]) && l[k] > 0 && l[k] < 1e12) out[k] = l[k];
    }
    if (type === 'income' && out.kind !== 'hourly' && isHours(l.hours)) out.hours = l.hours;
    if (type === 'income' && (l.pay === 'accrued' || l.pay === 'advance')) out.pay = l.pay;
    return out;
  }

  /**
   * Templates are a convenience: a broken one is dropped or trimmed, never a reason to refuse the whole file. A
   * category or account that is gone is forgotten (the template stays and asks again).
   */
  function cleanTemplates(list, base, categories, byAccount) {
    const ids = new Set();
    const out = [];
    for (const t of Array.isArray(list) ? list : []) {
      if (!t || !isStr(t.id, 64) || !t.id || ids.has(t.id) || !isStr(t.name, MAX_TEMPLATE_NAME) || !t.name || !TYPES.includes(t.type) || !Array.isArray(t.lines)) continue;
      const lines = t.lines.filter((l) => l && typeof l === 'object').slice(0, MAX_TEMPLATE_LINES).map((l) => {
        const line = templateLine(l, t.type);
        if (!categories.some((c) => c.id === line.categoryId && c.type === t.type)) line.categoryId = '';
        return line;
      });
      if (!lines.length) continue;
      ids.add(t.id);
      const item = { id: t.id, name: t.name, type: t.type, currency: CUR.test(t.currency) ? t.currency : base, lines };
      if (byAccount.has(t.accountId)) item.accountId = t.accountId;
      out.push(item);
      if (out.length === MAX_TEMPLATES) break;
    }
    return out;
  }

  // ---------- plans (TZ 42-45): what is still ahead. Each section is switched on in Settings. ----------

  const SECTIONS = ['shopping', 'payments', 'debts', 'meters'];
  const MAX_SHOPPING = 500;
  const MAX_ITEM_NAME = 80;

  /** The shopping list is a list of reminders: a broken item is dropped, never a reason to refuse the file. */
  function cleanShopping(list, categories) {
    const ids = new Set();
    const out = [];
    for (const it of Array.isArray(list) ? list : []) {
      if (!it || !isStr(it.id, 64) || !it.id || ids.has(it.id) || !isStr(it.name, MAX_ITEM_NAME) || !it.name) continue;
      ids.add(it.id);
      const item = { ...(it.gift ? { gift: true } : {}), id: it.id, name: it.name, categoryId: categories.some((c) => c.id === it.categoryId && c.type === 'expense') ? it.categoryId : '', keep: !!it.keep, done: isValidDate(it.done) ? it.done : '', createdAt: isNum(it.createdAt) ? it.createdAt : 0 };
      if (isNum(it.price) && it.price > 0 && it.price < 1e12) item.price = it.price;
      if (isValidDate(it.last)) item.last = it.last;
      out.push(item);
      if (out.length === MAX_SHOPPING) break;
    }
    return out;
  }

  /** What is still to buy costs about this much (items without a price are not counted). */
  /** Does a section of the Plans tab hold anything? (each section keeps its own list) */
  const sectionUsed = (data, key) => (data[{ shopping: 'shopping', payments: 'regular', debts: 'debts', meters: 'meters' }[key]] || []).length > 0;

  const shoppingTotal = (items) => round2(items.filter((i) => !i.done).reduce((s, i) => s + (i.price || 0), 0));

  /** The lines of one expense that buys these items: each with its own category, its name as the note. */
  const shoppingLines = (items) => items.map((i) => ({ categoryId: i.categoryId, note: i.name, ...(i.price ? { amount: i.price } : {}) }));

  /** The list after buying: a permanent item stays (and remembers when), the others move to "bought". */
  const boughtItems = (items, ids, date, gift) => items.map((i) => {
    if (!ids.includes(i.id)) return i;
    if (i.keep) return { ...i, last: date };
    return gift ? { ...i, done: date, gift: true } : { ...i, done: date };
  });

  // ---------- regular payments (TZ 43) ----------

  const PERIODS = ['week', 'month', 'year'];
  const MAX_REGULAR = 200;
  const MAX_PLAN_NAME = 60;

  /** Reminders of what comes again: a broken one is dropped, a gone category or account forgotten. */
  function cleanRegular(list, base, categories, byAccount) {
    const ids = new Set();
    const out = [];
    for (const r of Array.isArray(list) ? list : []) {
      if (!r || !isStr(r.id, 64) || !r.id || ids.has(r.id) || !isStr(r.name, MAX_PLAN_NAME) || !r.name || !PERIODS.includes(r.unit) || !isValidDate(r.next)) continue;
      ids.add(r.id);
      const item = {
        id: r.id,
        name: r.name,
        categoryId: categories.some((c) => c.id === r.categoryId && c.type === 'expense') ? r.categoryId : '',
        currency: CUR.test(r.currency) ? r.currency : base,
        unit: r.unit,
        every: Number.isInteger(r.every) && r.every >= 1 && r.every <= 36 ? r.every : 1,
        next: r.next,
        day: Number.isInteger(r.day) && r.day >= 1 && r.day <= 31 ? r.day : Number(r.next.slice(8, 10)),
      };
      if (isNum(r.amount) && r.amount > 0 && r.amount < 1e12) item.amount = r.amount;
      if (byAccount.has(r.accountId)) item.accountId = r.accountId;
      out.push(item);
      if (out.length === MAX_REGULAR) break;
    }
    return out;
  }

  /** The date after `from` for a payment. A monthly one keeps its day; a short month takes its last day (31 -> 28 Feb, then 31 again). */
  function nextDue(item, from) {
    if (item.unit === 'week') return shiftDays(from, 7 * item.every);
    const month = shiftMonth(monthKey(from), (item.unit === 'year' ? 12 : 1) * item.every);
    const [y, m] = month.split('-').map(Number);
    return month + '-' + pad(Math.min(item.day, new Date(y, m, 0).getDate()));
  }

  const endOfMonth = (today) => shiftDays(shiftMonth(monthKey(today), 1) + '-01', -1);

  /** Every time a payment falls due up to `end`, overdue ones included. */
  function duesUntil(item, end) {
    const out = [];
    for (let d = item.next; d <= end && out.length < 100; d = nextDue(item, d)) out.push(d);
    return out;
  }

  /**
   * What is still to be paid until the end of this month, in the base currency at the wallet rates. `unknown` counts the
   * payments that could not be added (no amount, or no rate): the figure must say it is not complete.
   */
  function upcoming(data, today) {
    const end = endOfMonth(today);
    let total = 0;
    let unknown = 0;
    for (const item of data.regular || []) {
      const times = duesUntil(item, end).length;
      if (!times) continue;
      const rate = currentRate(data, item.currency);
      if (!item.amount || !rate) unknown += times;
      else total += item.amount * rate.rate * times;
    }
    return { total: round2(total), unknown };
  }

  /** Calendar event that repeats like the payment does, with an alert. o = { item, today, summary, description, nowIso? } */
  function paymentIcs(o) {
    const { item } = o;
    const start = item.next.replace(/-/g, '') + 'T100000';
    const stamp = (o.nowIso || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+/, '');
    // days 29-31: "the last of these that exists", otherwise short months would be skipped
    const days = item.day > 28 ? `;BYMONTHDAY=${Array.from({ length: item.day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1` : `;BYMONTHDAY=${item.day}`;
    const rule = item.unit === 'week' ? `FREQ=WEEKLY;INTERVAL=${item.every}` : item.unit === 'month' ? `FREQ=MONTHLY;INTERVAL=${item.every}${days}` : `FREQ=YEARLY;INTERVAL=${item.every}`;
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Kalita//Payment reminder//EN', 'CALSCALE:GREGORIAN', 'BEGIN:VEVENT', `UID:moneylog-pay-${item.id.replace(/[^A-Za-z0-9_-]/g, '')}@moneylog.local`, 'DTSTAMP:' + stamp, 'DTSTART:' + start, 'DURATION:PT15M', 'RRULE:' + rule, 'SUMMARY:' + icsEscape(o.summary), 'DESCRIPTION:' + icsEscape(o.description), 'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEscape(o.summary), 'TRIGGER:PT0S', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'];
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  // ---------- utility meters (TZ 45): a reading, the tariff, the bill ----------

  const MAX_METERS = 50;
  const MAX_READINGS = 1000;
  const round3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000;
  const isReading = (v) => isNum(v) && v >= 0 && v < 1e12;

  /*
   * The kinds of utilities offered when adding one. The list is the user's: kinds can be removed and added in Settings.
   * Built-in ones have a `key` (their name and unit follow the language), own ones a name and a unit. `meter` = it has
   * a meter with readings; otherwise it is simply paid by the sum.
   */
  const MAX_KINDS = 30;
  const BUILTIN_KINDS = [
    { key: 'electricity', icon: '⚡', unit: 'kwh', meter: true },
    { key: 'coldWater', icon: '💧', unit: 'm3', meter: true },
    { key: 'hotWater', icon: '♨️', unit: 'm3', meter: true },
    { key: 'gas', icon: '🔥', unit: 'm3', meter: true },
    { key: 'heating', icon: '🌡️', unit: 'gcal', meter: true },
    { key: 'garbage', icon: '🗑️', unit: '', meter: false },
    { key: 'housing', icon: '🏢', unit: '', meter: false },
    { key: 'internet', icon: '🌐', unit: '', meter: false },
  ];
  const defaultKinds = () => BUILTIN_KINDS.map((k) => ({ id: 'util-' + k.key, key: k.key, meter: k.meter }));
  const builtinKind = (key) => BUILTIN_KINDS.find((k) => k.key === key) || null;

  function cleanKinds(list) {
    if (!Array.isArray(list)) return defaultKinds(); // older data: the standard ones. An empty list stays empty.
    const ids = new Set();
    const out = [];
    for (const k of list) {
      if (!k || !isStr(k.id, 64) || !k.id || ids.has(k.id)) continue;
      const builtin = builtinKind(k.key);
      if (!builtin && (!isStr(k.name, MAX_PLAN_NAME) || !k.name)) continue;
      ids.add(k.id);
      // a built-in one follows the language until the user renames it (like the default categories)
      const icon = isStr(k.icon, 8) && k.icon ? { icon: k.icon } : {}; // missing = the standard one
      const own = builtin ? { ...(isStr(k.name, MAX_PLAN_NAME) && k.name ? { name: k.name } : {}), ...(isStr(k.unit, 12) ? { unit: k.unit } : {}) } : null;
      out.push(builtin ? { id: k.id, key: k.key, meter: !!k.meter, ...own, ...icon } : { id: k.id, name: k.name, unit: isStr(k.unit, 12) ? k.unit : '', meter: !!k.meter, ...icon });
      if (out.length === MAX_KINDS) break;
    }
    return out;
  }

  /** The history is kept as it was billed: a new tariff never rewrites the past. A payment by the sum has no reading. */
  function cleanMeters(list, categories) {
    const ids = new Set();
    const out = [];
    for (const m of Array.isArray(list) ? list : []) {
      if (!m || !isStr(m.id, 64) || !m.id || ids.has(m.id) || !isStr(m.name, MAX_PLAN_NAME) || !m.name || !isReading(m.start)) continue;
      ids.add(m.id);
      const item = {
        id: m.id,
        name: m.name,
        kind: isStr(m.kind, 64) ? m.kind : '',
        icon: isStr(m.icon, 8) && m.icon ? m.icon : '🔧',
        meter: m.meter !== false,
        mode: m.mode === 'sum' ? 'sum' : 'reading',
        unit: isStr(m.unit, 12) ? m.unit : '',
        tariff: isReading(m.tariff) ? m.tariff : 0,
        categoryId: categories.some((c) => c.id === m.categoryId && c.type === 'expense') ? m.categoryId : '',
        start: m.start,
        readings: (Array.isArray(m.readings) ? m.readings : [])
          .filter((r) => r && isValidDate(r.date) && isReading(r.amount))
          .slice(-MAX_READINGS)
          .map((r) => {
            const row = { date: r.date, amount: r.amount };
            for (const k of ['value', 'used', 'tariff']) if (isReading(r[k])) row[k] = r[k];
            return row;
          }),
      };
      out.push(item);
      if (out.length === MAX_METERS) break;
    }
    return out;
  }

  /** The number on the meter after the newest payment that noted one. */
  function meterLast(m) {
    for (let i = m.readings.length - 1; i >= 0; i--) if (m.readings[i].value != null) return m.readings[i].value;
    return m.start;
  }

  /**
   * The bill for a new reading: what was used since the last one, at the given tariff (the item's by default). A meter
   * that was replaced counts from zero. A smaller number without that is a mistake: null.
   */
  function meterBill(m, value, replaced, tariff) {
    const from = replaced ? 0 : meterLast(m);
    if (!isReading(value) || value < from) return null;
    const used = round3(value - from);
    const price = tariff == null ? m.tariff : tariff;
    return { value, used, tariff: price, amount: round2(used * price) };
  }

  /** The last month worth leafing to: the current one, or a later one if something is already dated there. */
  function lastMonth(data, today) {
    let last = today;
    for (const list of [data.transactions, data.transfers || [], debtMoves(data), forgivenEntries(data)]) for (const x of list) if (x.date > last) last = x.date;
    return monthKey(last);
  }

  // ---------- gifts: things received for free. Kept for the record; never money, never in a balance or a total ----------

  const MAX_GIFTS = 2000;

  function cleanGifts(list, categories) {
    const ids = new Set();
    const out = [];
    for (const g of Array.isArray(list) ? list : []) {
      if (!g || !isStr(g.id, 64) || !g.id || ids.has(g.id) || !isStr(g.name, MAX_ITEM_NAME) || !g.name || !isValidDate(g.date)) continue;
      ids.add(g.id);
      const gift = { id: g.id, date: g.date, name: g.name, from: isStr(g.from, MAX_PLAN_NAME) ? g.from : '', categoryId: categories.some((c) => c.id === g.categoryId) ? g.categoryId : '', createdAt: isNum(g.createdAt) ? g.createdAt : 0 };
      if (isValidTime(g.time)) gift.time = g.time;
      if (isNum(g.value) && g.value > 0 && g.value < 1e12) gift.value = g.value; // what it is roughly worth, base currency
      keepPhotos(g, gift);
      out.push(gift);
      if (out.length === MAX_GIFTS) break;
    }
    return out;
  }

  /** The gifts of a month ('' = all), newest first, and what they are roughly worth together. */
  function giftsOf(data, month) {
    const list = (data.gifts || []).filter((g) => g.date.startsWith(month)).sort((a, b) => (a.date === b.date ? newerFirst(a, b) : a.date < b.date ? 1 : -1));
    return { list, value: round2(list.reduce((s, g) => s + (g.value || 0), 0)) };
  }

  function validateData(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail('root');
    if (obj.version !== 1) fail('version');
    const s = obj.settings || {};
    const settings = {
      lang: LANG_CODES.includes(s.lang) ? s.lang : 'ru',
      base: CUR.test(s.base) ? s.base : 'UAH',
      limit: { enabled: !!(s.limit && s.limit.enabled), amount: s.limit && isNum(s.limit.amount) && s.limit.amount >= 0 ? s.limit.amount : 0 },
      lastRates: {},
      lastType: s.lastType === 'income' ? 'income' : 'expense',
      // backup reminder (optional fields: missing in older data -> defaults)
      lastBackup: isValidDate(s.lastBackup) ? s.lastBackup : '',
      backupAskedOn: isValidDate(s.backupAskedOn) ? s.backupAskedOn : '',
      backupRemind: s.backupRemind !== false,
      // keyboard (optional): what Enter does in the entry form
      enterMode: ENTER_MODES.includes(s.enterMode) ? s.enterMode : 'save',
      // own currency codes (optional): valid, not built-in, no repeats, at most MAX_CUSTOM_CURRENCIES
      customCurrencies: [],
      chartType: s.chartType === 'bars' ? 'bars' : 'donut', // which chart the statistics show
      openingBalance: isNum(s.openingBalance) && Math.abs(s.openingBalance) < 1e12 ? round2(s.openingBalance) : 0, // wallet: money you had before the first entry (may be negative)
      walletIntroSeen: s.walletIntroSeen === true, // the "enter your opening balance" hint has been dealt with
      walletHidden: s.walletHidden === true, // the eye button on the wallet tab: amounts are masked
      theme: THEMES.includes(s.theme) ? s.theme : 'auto', // 'auto' follows the phone, or force 'light' / 'dark'
      mainName: isStr(s.mainName, MAX_ACCOUNT_NAME) ? s.mainName : '', // accounts (16b): own name of the main account
      lastAccountId: '', // the account the last entry went to ('' = main), set below once the accounts are known
      walletRates: {}, // exchange rates typed by hand on the wallet tab: { USD: { rate, date, ts } }
      rateSource: RATE_CHOICES.includes(s.rateSource) ? s.rateSource : 'auto', // which bank the rate button asks
      sections: Object.fromEntries(SECTIONS.map((k) => [k, !!(s.sections && s.sections[k] === true)])), // parts of the Plans tab
    };
    if (s.walletRates && typeof s.walletRates === 'object') {
      for (const [k, v] of Object.entries(s.walletRates)) if (CUR.test(k) && v && isNum(v.rate) && v.rate > 0 && isValidDate(v.date)) settings.walletRates[k] = { rate: v.rate, date: v.date, ts: isNum(v.ts) ? v.ts : 0, ...(v.seed === true ? { seed: true } : {}) };
    }
    if (Array.isArray(s.customCurrencies)) {
      for (const c of s.customCurrencies) {
        if (typeof c === 'string' && CUR.test(c) && !CURRENCIES.includes(c) && !settings.customCurrencies.includes(c) && settings.customCurrencies.length < MAX_CUSTOM_CURRENCIES) settings.customCurrencies.push(c);
      }
    }
    if (s.lastRates && typeof s.lastRates === 'object') {
      for (const [k, v] of Object.entries(s.lastRates)) if (CUR.test(k) && isNum(v) && v > 0) settings.lastRates[k] = v;
    }
    if (!Array.isArray(obj.categories)) fail('categories');
    const ids = new Set();
    const categories = obj.categories.map((c) => {
      if (!c || !isStr(c.id, 64) || !c.id || ids.has(c.id)) fail('category id');
      if (!TYPES.includes(c.type)) fail('category type');
      ids.add(c.id);
      const out = {
        id: c.id,
        type: c.type,
        icon: isStr(c.icon, 8) && c.icon ? c.icon : '•',
        color: COLOR.test(c.color) ? c.color : '#64748b',
        archived: !!c.archived,
        rates: {},
      };
      if (c.key != null) out.key = isStr(c.key, 40) ? c.key : fail('category key');
      if (c.name != null) out.name = isStr(c.name, 60) ? c.name : fail('category name');
      if (KINDS.includes(c.lastKind)) out.lastKind = c.lastKind;
      if (c.askHours === true) out.askHours = true; // hours were written here before: offer the field at once
      if (typeof c.payroll === 'boolean') out.payroll = c.payroll; // wages paid later (TZ 68)
      if (c.lastPay === 'accrued') out.lastPay = 'accrued';
      if (c.rates && typeof c.rates === 'object') {
        for (const k of ['hourly', 'daily']) if (isNum(c.rates[k]) && c.rates[k] >= 0) out.rates[k] = c.rates[k];
      }
      return out;
    });
    const isMoney = (v) => isNum(v) && Math.abs(v) < 1e12;
    const rawAccounts = Array.isArray(obj.accounts) ? obj.accounts : [];
    if (rawAccounts.length > MAX_ACCOUNTS) fail('accounts');
    const byAccount = new Map();
    const accounts = rawAccounts.map((a) => {
      if (!a || !isStr(a.id, 64) || !a.id || a.id === MAIN || byAccount.has(a.id)) fail('account id');
      if (!isStr(a.name, MAX_ACCOUNT_NAME) || !a.name) fail('account name');
      if (!ACCOUNT_TYPES.includes(a.type)) fail('account type');
      if (!CUR.test(a.currency)) fail('account currency');
      if (!isMoney(a.opening)) fail('account opening');
      const out = { id: a.id, name: a.name, type: a.type, currency: a.currency, opening: round2(a.opening), archived: !!a.archived };
      byAccount.set(out.id, out);
      return out;
    });
    if (byAccount.has(s.lastAccountId)) settings.lastAccountId = s.lastAccountId;
    if (!Array.isArray(obj.transactions)) fail('transactions');
    const transactions = obj.transactions.map((t) => {
      if (!t || !isStr(t.id, 64) || !t.id || !isStr(t.postId, 64) || !t.postId) fail('tx id');
      if (!TYPES.includes(t.type)) fail('tx type');
      if (!isValidDate(t.date)) fail('tx date');
      if (!ids.has(t.categoryId)) fail('tx category');
      if (!KINDS.includes(t.kind)) fail('tx kind');
      if (!isNum(t.amount) || t.amount < 0 || t.amount >= 1e12) fail('tx amount');
      if (!CUR.test(t.currency)) fail('tx currency');
      if (!isNum(t.rate) || t.rate <= 0) fail('tx rate');
      const out = {
        id: t.id,
        postId: t.postId,
        type: t.type,
        date: t.date,
        categoryId: t.categoryId,
        kind: t.kind,
        amount: t.amount,
        currency: t.currency,
        rate: t.rate,
        note: isStr(t.note, 2000) ? t.note : '',
        createdAt: isNum(t.createdAt) ? t.createdAt : 0,
      };
      keepPhotos(t, out);
      if (isValidTime(t.time)) out.time = t.time;
      if (t.type === 'income' && t.kind !== 'hourly' && isHours(t.hours)) out.hours = t.hours;
      // refused rather than dropped: without its mark an unpaid day would turn into money received
      if (t.pay != null && t.pay !== '') {
        if (t.type !== 'income' || !PAY_KINDS.includes(t.pay)) fail('tx pay');
        out.pay = t.pay;
      }
      if (t.accountId != null && t.accountId !== MAIN) {
        const acc = byAccount.get(t.accountId);
        if (!acc || acc.currency !== t.currency) fail('tx account');
        out.accountId = acc.id;
      }
      if (t.kind !== 'sum') {
        if (!isNum(t.qty) || t.qty < 0 || !isNum(t.rate_in) || t.rate_in < 0) fail('tx calc');
        out.qty = t.qty;
        out.rate_in = t.rate_in;
      }
      return out;
    });
    const limitNotes = Array.isArray(obj.limitNotes)
      ? obj.limitNotes
          .filter((n) => n && /^\d{4}-\d{2}$/.test(n.month) && isStr(n.text, 2000) && isNum(n.ts))
          .map((n) => ({ month: n.month, text: n.text, ts: n.ts }))
      : [];
    const transferIds = new Set();
    const known = (id) => id === MAIN || byAccount.has(id);
    const transfers = (Array.isArray(obj.transfers) ? obj.transfers : []).map((t) => {
      if (!t || !isStr(t.id, 64) || !t.id || transferIds.has(t.id)) fail('transfer id');
      if (!isValidDate(t.date)) fail('transfer date');
      if (!known(t.from) || !known(t.to) || t.from === t.to) fail('transfer account');
      if (!isMoney(t.amount) || t.amount <= 0 || !isMoney(t.received) || t.received <= 0) fail('transfer amount');
      transferIds.add(t.id);
      const out = { id: t.id, date: t.date, from: t.from, to: t.to, amount: t.amount, received: t.received, note: isStr(t.note, 2000) ? t.note : '', createdAt: isNum(t.createdAt) ? t.createdAt : 0 };
      keepPhotos(t, out);
      if (isValidTime(t.time)) out.time = t.time;
      return out;
    });
    const rawGoals = Array.isArray(obj.goals) ? obj.goals : [];
    if (rawGoals.length > MAX_GOALS) fail('goals');
    const goalIds = new Set();
    const goals = rawGoals.map((g) => {
      if (!g || !isStr(g.id, 64) || !g.id || goalIds.has(g.id)) fail('goal id');
      if (!isStr(g.name, MAX_ACCOUNT_NAME) || !g.name) fail('goal name');
      if (!isMoney(g.target) || g.target <= 0) fail('goal target');
      if (!known(g.accountId)) fail('goal account');
      if (!Array.isArray(g.contributions) || g.contributions.length > MAX_GOAL_MOVES) fail('goal contributions');
      goalIds.add(g.id);
      return {
        id: g.id,
        name: g.name,
        target: round2(g.target),
        accountId: g.accountId,
        deadline: isValidDate(g.deadline) ? g.deadline : '',
        icon: isStr(g.icon, 8) && g.icon ? g.icon : '🎯',
        color: COLOR.test(g.color) ? g.color : '#0f766e',
        archived: !!g.archived,
        contributions: g.contributions.map((c) => {
          if (!c || !isValidDate(c.date) || !isMoney(c.amount) || !c.amount) fail('goal contribution');
          return { date: c.date, amount: c.amount };
        }),
      };
    });
    const templates = cleanTemplates(obj.templates, settings.base, categories, byAccount);
    const rawDebts = Array.isArray(obj.debts) ? obj.debts : [];
    if (rawDebts.length > MAX_DEBTS) fail('debts');
    const debtIds = new Set();
    /** Which account money went through: '' (none), 'main', or an account of the debt's currency. */
    const moved = (x, currency) => {
      if (x === '' || x == null) return '';
      if (x === MAIN) return MAIN;
      const acc = byAccount.get(x);
      if (!acc || acc.currency !== currency) fail('debt account');
      return acc.id;
    };
    const rateOf = (v) => (v == null ? 1 : isNum(v) && v > 0 ? v : fail('debt rate'));
    const when = (x, out) => {
      if (isValidTime(x.time)) out.time = x.time;
      return out;
    };
    const debts = rawDebts.map((d) => {
      if (!d || !isStr(d.id, 64) || !d.id || debtIds.has(d.id)) fail('debt id');
      if (!isStr(d.who, MAX_PLAN_NAME) || !d.who) fail('debt who');
      if (!DEBT_DIRS.includes(d.dir)) fail('debt direction');
      if (!isMoney(d.amount) || d.amount <= 0 || !CUR.test(d.currency)) fail('debt amount');
      if (!isValidDate(d.date)) fail('debt date');
      if (!Array.isArray(d.payments) || d.payments.length > MAX_DEBT_PAYMENTS) fail('debt payments');
      debtIds.add(d.id);
      const paymentIds = new Set();
      const out = {
        id: d.id, who: d.who, dir: d.dir, amount: round2(d.amount), currency: d.currency,
        accountId: moved(d.accountId, d.currency), rate: rateOf(d.rate), date: d.date,
        due: isValidDate(d.due) ? d.due : '', note: isStr(d.note, 500) ? d.note : '',
        forgiven: isMoney(d.forgiven) && d.forgiven > 0 ? round2(d.forgiven) : 0,
        ...(isValidDate(d.forgivenDate) ? { forgivenDate: d.forgivenDate } : {}),
        ...(isNum(d.forgivenRate) && d.forgivenRate > 0 ? { forgivenRate: d.forgivenRate } : {}),
        createdAt: isNum(d.createdAt) ? d.createdAt : 0,
        payments: d.payments.map((p) => {
          if (!p || !isStr(p.id, 64) || !p.id || paymentIds.has(p.id) || !isValidDate(p.date) || !isMoney(p.amount) || p.amount <= 0) fail('debt payment');
          paymentIds.add(p.id);
          const note = isStr(p.note, 500) && p.note ? { note: p.note } : {}; // optional: what this repayment was
          return when(p, { id: p.id, date: p.date, amount: round2(p.amount), accountId: moved(p.accountId, d.currency), rate: rateOf(p.rate), createdAt: isNum(p.createdAt) ? p.createdAt : 0, ...note });
        }),
      };
      return when(d, out);
    });
    const meters = cleanMeters(obj.meters, categories);
    const utilityKinds = cleanKinds(obj.utilityKinds);
    const gifts = cleanGifts(obj.gifts, categories);
    const shopping = cleanShopping(obj.shopping, categories);
    const regular = cleanRegular(obj.regular, settings.base, categories, byAccount);
    return { version: 1, settings, categories, transactions, limitNotes, accounts, transfers, goals, templates, shopping, regular, debts, meters, utilityKinds, gifts };
  }

  // ---------- adding a backup to what is already there ----------

  /**
   * Adds the records of `incoming` (both already through validateData) to `current` without touching what is there.
   * Same id = the same record, skipped. A record that only LOOKS like one of yours (same day, sum, category, note…) is
   * skipped too unless `keepSimilar`, counted one for one: two equal coffees in the file and one of yours adds one.
   * Returns { data, added: { entries, transfers, other, categories, accounts }, same, similar } or { err: 'base', base }.
   */
  function mergeData(current, incoming, opts) {
    const keepSimilar = !!(opts && opts.keepSimilar);
    const data = JSON.parse(JSON.stringify(current));
    const from = JSON.parse(JSON.stringify(incoming));
    const added = { entries: 0, transfers: 0, other: 0, categories: 0, accounts: 0 };
    let same = 0;
    let similar = 0;
    const hasMoney = data.transactions.length || data.transfers.length || data.goals.length || data.debts.length;
    if (data.settings.base !== from.settings.base) {
      if (hasMoney) return { err: 'base', base: from.settings.base };
      data.settings.base = from.settings.base;
    }
    const low = (x) => String(x || '').trim().toLocaleLowerCase();
    const freshId = (taken, id) => { let n = 2; let out = id; while (taken.has(out)) out = `${String(id).slice(0, 58)}-${n++}`; return out; };

    // categories: the same one by id, else the same standard one, else the same own name
    const catMap = new Map();
    const catIds = new Set(data.categories.map((c) => c.id));
    for (const c of from.categories) {
      const found = data.categories.find((x) => x.id === c.id && x.type === c.type)
        || (c.key ? data.categories.find((x) => x.key === c.key && x.type === c.type) : null)
        || (c.name ? data.categories.find((x) => x.type === c.type && low(x.name) === low(c.name)) : null);
      if (found) { catMap.set(c.id, found.id); continue; }
      const id = freshId(catIds, c.id);
      catIds.add(id);
      catMap.set(c.id, id);
      data.categories.push({ ...c, id });
      added.categories++;
    }
    const cat = (id) => (id && catMap.has(id) ? catMap.get(id) : id);

    // accounts: by id, else by name, kind and currency
    const accMap = new Map([[MAIN, MAIN]]);
    const accIds = new Set(data.accounts.map((a) => a.id));
    for (const a of from.accounts) {
      const found = data.accounts.find((x) => x.id === a.id && x.currency === a.currency) || data.accounts.find((x) => low(x.name) === low(a.name) && x.currency === a.currency && x.type === a.type);
      if (found) { accMap.set(a.id, found.id); continue; }
      const id = freshId(accIds, a.id);
      accIds.add(id);
      accMap.set(a.id, id);
      data.accounts.push({ ...a, id });
      added.accounts++;
    }
    const acc = (id) => (id && accMap.has(id) ? accMap.get(id) : id);

    /** `mine` are the records already there; `list` come from the file, translated. `look` = what makes two records look equal. */
    function join(mine, list, look, count) {
      const ids = new Set(mine.map((x) => x.id));
      const looks = new Map();
      for (const x of mine) looks.set(look(x), (looks.get(look(x)) || 0) + 1);
      for (const x of list) {
        if (ids.has(x.id)) { same++; continue; }
        const key = look(x);
        if (looks.get(key) > 0) {
          looks.set(key, looks.get(key) - 1);
          similar++;
          if (!keepSimilar) continue;
        }
        ids.add(x.id);
        mine.push(x);
        added[count]++;
      }
    }

    // entries go post by post: the lines of one entry are never split up
    for (const tx of from.transactions) {
      tx.categoryId = cat(tx.categoryId);
      if (tx.accountId) tx.accountId = acc(tx.accountId);
    }
    const posts = (txs) => {
      const by = new Map();
      for (const tx of txs) {
        if (!by.has(tx.postId)) by.set(tx.postId, { id: tx.postId, lines: [] });
        by.get(tx.postId).lines.push(tx);
      }
      return [...by.values()];
    };
    const lineLook = (tx) => [tx.type, tx.date, tx.categoryId, tx.amount, tx.currency, tx.accountId || '', low(tx.note), tx.pay || ''].join('|');
    const mine = posts(data.transactions);
    const before = mine.length;
    join(mine, posts(from.transactions), (p2) => p2.lines.map(lineLook).sort().join('/'), 'entries');
    const lineIds = new Set(data.transactions.map((x) => x.id));
    for (const p2 of mine.slice(before)) {
      for (const tx of p2.lines) {
        tx.id = freshId(lineIds, tx.id);
        lineIds.add(tx.id);
        data.transactions.push(tx);
      }
    }

    for (const x of from.transfers) { x.from = acc(x.from); x.to = acc(x.to); }
    join(data.transfers, from.transfers, (x) => [x.date, x.from, x.to, x.amount, x.received].join('|'), 'transfers');

    for (const g of from.goals) g.accountId = acc(g.accountId);
    join(data.goals, from.goals, (g) => [low(g.name), g.target].join('|'), 'other');
    for (const x of from.templates) {
      if (x.accountId) x.accountId = acc(x.accountId);
      for (const ln of x.lines) ln.categoryId = cat(ln.categoryId);
    }
    join(data.templates, from.templates, (x) => [x.type, low(x.name)].join('|'), 'other');
    for (const x of from.shopping) x.categoryId = cat(x.categoryId);
    join(data.shopping, from.shopping, (x) => [low(x.name), x.done].join('|'), 'other');
    for (const x of from.regular) { x.categoryId = cat(x.categoryId); if (x.accountId) x.accountId = acc(x.accountId); }
    join(data.regular, from.regular, (x) => [low(x.name), x.amount, x.currency].join('|'), 'other');
    for (const x of from.debts) {
      if (x.accountId) x.accountId = acc(x.accountId);
      for (const pay of x.payments) if (pay.accountId) pay.accountId = acc(pay.accountId);
    }
    join(data.debts, from.debts, (x) => [low(x.who), x.dir, x.amount, x.currency, x.date].join('|'), 'other');
    for (const x of from.meters) x.categoryId = cat(x.categoryId);
    join(data.meters, from.meters, (x) => low(x.name), 'other');
    for (const x of from.gifts) x.categoryId = cat(x.categoryId);
    join(data.gifts, from.gifts, (x) => [x.date, low(x.name)].join('|'), 'other');
    const noted = new Set(data.limitNotes.map((n) => `${n.month}|${n.ts}`));
    for (const n of from.limitNotes) if (!noted.has(`${n.month}|${n.ts}`)) { data.limitNotes.push(n); added.other++; }
    const kinds = new Set(data.utilityKinds.map((k) => k.key || low(k.name)));
    for (const k of from.utilityKinds) if (!kinds.has(k.key || low(k.name)) && data.utilityKinds.length < MAX_KINDS) data.utilityKinds.push(k);

    // settings stay yours; only what you have not filled in is taken from the file
    const s = data.settings;
    const t2 = from.settings;
    if (!s.openingBalance && t2.openingBalance) s.openingBalance = t2.openingBalance;
    if (!s.limit.enabled && !s.limit.amount) s.limit = t2.limit;
    for (const k of SECTIONS) if (t2.sections[k]) s.sections[k] = true;
    s.lastRates = { ...t2.lastRates, ...s.lastRates };
    s.walletRates = { ...t2.walletRates, ...s.walletRates };
    for (const c of t2.customCurrencies) if (!s.customCurrencies.includes(c) && s.customCurrencies.length < MAX_CUSTOM_CURRENCIES) s.customCurrencies.push(c);
    return { data: validateData(data), added, same, similar };
  }

  // ---------- backup reminder ----------

  /**
   * Is it time to remind about a backup? Once a month, shown at most once a day.
   * Never when the journal is empty or the user switched reminders off. If no backup was ever made, the reminder
   * waits until the oldest entry is from an earlier month (so a brand-new user is not nagged on day one).
   */
  function backupDue(settings, today, txs) {
    if (!txs.length || settings.backupRemind === false) return false;
    if (settings.backupAskedOn === today) return false;
    const month = monthKey(today);
    if (settings.lastBackup) return monthKey(settings.lastBackup) < month;
    const first = txs.reduce((m, tx) => (tx.date < m ? tx.date : m), txs[0].date);
    return monthKey(first) < month;
  }

  const icsEscape = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

  /** RFC 5545: a line is at most 75 octets; the rest continues on the next line that starts with a space. */
  function icsFold(line) {
    const out = [];
    let cur = '';
    let bytes = 0;
    for (const ch of line) {
      const cp = ch.codePointAt(0);
      const n = cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
      if (bytes + n > (out.length ? 74 : 75)) {
        out.push(cur);
        cur = '';
        bytes = 0;
      }
      cur += ch;
      bytes += n;
    }
    out.push(cur);
    return out.map((l, i) => (i ? ' ' + l : l)).join('\r\n');
  }

  /**
   * Calendar event (.ics) that repeats on the 1st of every month at 10:00 local time, starting next month, with an alert.
   * o = { today 'YYYY-MM-DD', summary, description, nowIso? }
   */
  function backupIcs(o) {
    const start = shiftMonth(monthKey(o.today), 1).replace('-', '') + '01T100000';
    const stamp = (o.nowIso || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+/, '');
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Kalita//Backup reminder//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      'UID:moneylog-backup-reminder@moneylog.local',
      'DTSTAMP:' + stamp,
      'DTSTART:' + start,
      'DURATION:PT15M',
      'RRULE:FREQ=MONTHLY;BYMONTHDAY=1',
      'SUMMARY:' + icsEscape(o.summary),
      'DESCRIPTION:' + icsEscape(o.description),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:' + icsEscape(o.summary),
      'TRIGGER:PT0S',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  // ---------- developer panel helpers (js/devtools.js) ----------

  /** The yellow TEST panel exists only on localhost, file:// or with ?test=1, never for regular users of the published app. */
  function isDevEnv(loc) {
    if (!loc) return false;
    if (loc.protocol === 'file:') return true;
    const host = String(loc.hostname || '');
    if (host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1') return true;
    return /[?&]test=1(&|$)/.test(String(loc.search || ''));
  }

  const daysInMonth = (key) => new Date(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0).getDate();

  /** A believable time of day for the n-th demo record. */
  const demoTime = (n) => pad(8 + ((n * 7) % 14)) + ':' + pad((n * 13) % 60);

  /**
   * Deterministic fake entries (same input -> same output) for the last `months` months, never later than today.
   * o = { today 'YYYY-MM-DD', pick(key, type) -> categoryId or '', base, foreign, fxRate (foreign -> base), months? }
   * Returns posts [{ type, date, currency, rate, lines: [{ categoryId, kind, amount, note, qty?, rate_in? }] }], oldest first.
   * A line whose category cannot be picked is dropped, so this never invents categories.
   */
  function demoPosts(o) {
    const months = o.months || 3;
    const cur = monthKey(o.today);
    let seed = 20260101;
    const rnd = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
      return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
    };
    const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const posts = [];
    const add = (type, date, lines, currency, rate) => {
      const ok = lines.filter((ln) => ln.categoryId);
      if (ok.length) posts.push({ type, date, time: demoTime(posts.length), currency: currency || o.base, rate: rate || 1, lines: ok });
    };
    const sum = (type, key, amount, note) => ({ categoryId: o.pick(key, type), kind: 'sum', amount, note: note || '' });
    const calc = (key, kind, qty, rateIn) => ({ categoryId: o.pick(key, 'income'), kind, qty, rate_in: rateIn, amount: round2(qty * rateIn), note: '', ...(kind === 'daily' ? { hours: qty * 8 } : {}) });

    for (let i = months - 1; i >= 0; i--) {
      const mk = shiftMonth(cur, -i);
      const last = mk === cur ? Number(o.today.slice(8, 10)) : daysInMonth(mk);
      const day = () => mk + '-' + pad(int(1, last));
      for (let k = 0; k < 8; k++) {
        const lines = [calc('salary', 'hourly', int(8, 20) / 2, 150)];
        if (rnd() < 0.5) lines.push(sum('income', 'tips', int(5, 40) * 10, 'demo'));
        add('income', day(), lines);
      }
      add('income', day(), [calc('extras', 'daily', int(1, 3), 600)]);
      add('income', day(), [sum('income', 'freelance', int(8, 30) * 100)]);
      for (let k = int(3, 5); k > 0; k--) add('expense', day(), [sum('expense', 'food', int(8, 60) * 10)]);
      for (let k = int(1, 2); k > 0; k--) add('expense', day(), [sum('expense', 'car', int(30, 150) * 10)]);
      add('expense', day(), [sum('expense', 'home', int(15, 35) * 100)]);
      for (let k = 0; k < 2; k++) add('expense', day(), [sum('expense', 'transport', int(3, 15) * 10)]);
      add('expense', day(), [sum('expense', 'health', int(10, 70) * 10)]);
      for (let k = int(1, 2); k > 0; k--) add('expense', day(), [sum('expense', 'fun', int(10, 80) * 10, 'demo')]);
      add('expense', day(), [sum('expense', 'food', int(5, 40))], o.foreign, o.fxRate);
    }
    return posts;
  }

  /**
   * The rest of the demo: accounts, entries on them, transfers and savings goals, so that every part of the app has
   * something to show. Deterministic. o = { today, base, foreign, fxRate, uid(), pick(key, type), now, names }.
   * Posts may carry `accountId`; a line may ask for `photos: n` pictures (the caller makes them). `months` (default 3):
   * how far back the monthly rhythm (card top-ups, card spending, saving) goes, like in demoPosts.
   */
  function demoExtra(o) {
    const ago = (days) => shiftDays(o.today, -days);
    const n = o.names;
    const account = (name, type, currency, opening, archived) => ({ id: o.uid(), name, type, currency, opening, archived: !!archived });
    const card = account(n.card, 'regular', o.base, 2000);
    const save = account(n.savings, 'savings', o.foreign, 500);
    const old = account(n.old, 'regular', o.base, 0, true); // emptied and put away: shows the archive

    const posts = [];
    const add = (type, days, lines, accountId, currency, rate) => {
      const ok = lines.filter((ln) => ln.categoryId);
      if (ok.length) posts.push({ type, date: ago(days), time: demoTime(posts.length + 5), currency: currency || o.base, rate: rate || 1, accountId: accountId || MAIN, lines: ok });
    };
    const line = (type, key, amount, note, more) => ({ categoryId: o.pick(key, type), kind: 'sum', amount, note: note || '', ...more });
    add('income', 48, [line('income', 'sick', 1800)]);
    // wages paid later: two days earned and paid off by the payment below, three still waiting, and a small advance
    add('income', 40, [line('income', 'vacPaid', 400, '', { pay: 'accrued', hours: 8 })]);
    add('income', 39, [line('income', 'vacPaid', 400, '', { pay: 'accrued', hours: 8 })]);
    for (const days of [4, 3, 2]) add('income', days, [line('income', 'sick', 400, '', { pay: 'accrued', hours: 8 })]);
    add('income', 1, [line('income', 'sick', 300, '', { pay: 'advance' })]);
    add('income', 33, [line('income', 'vacPaid', 3200)]);
    add('income', 21, [line('income', 'debtReturn', 500), line('income', 'otherIncome', 250)]);
    add('expense', 26, [line('expense', 'debtGiven', 700), line('expense', 'otherExpense', 120)]);
    add('expense', 12, [line('expense', 'food', 640, n.receipt, { photos: 2 }), line('expense', 'home', 210)], card.id);
    add('expense', 5, [line('expense', 'transport', 180)], card.id);
    add('expense', 1, [line('expense', 'fun', 350)], card.id);
    // the months before the recent weeks, for a longer history
    const earlier = [];
    for (let i = (o.months || 3) - 1; i >= 3; i--) earlier.push(shiftMonth(monthKey(o.today), -i));
    const on = (date) => dayNumber(o.today) - dayNumber(date); // days ago
    earlier.forEach((month, k) => {
      add('expense', on(month + '-08'), [line('expense', 'food', 420 + (k % 4) * 90), line('expense', 'home', 160 + (k % 3) * 60)], card.id);
      add('expense', on(month + '-19'), [line('expense', 'transport', 140 + (k % 5) * 20), line('expense', 'fun', 200 + (k % 2) * 150)], card.id);
      add('income', on(month + '-25'), [line('income', 'otherIncome', 4 + (k % 3), n.interest)], save.id, o.foreign, o.fxRate);
      if (k % 3 === 1) add('income', on(month + '-14'), [line('income', k % 2 ? 'sick' : 'vacPaid', 1500 + k * 120)]);
    });
    add('income', 17, [line('income', 'otherIncome', 15, n.interest)], save.id, o.foreign, o.fxRate);
    add('expense', 9, [line('expense', 'otherExpense', 20)], save.id, o.foreign, o.fxRate);

    let order = o.now || 0;
    const move = (days, from, to, amount, received, note) => ({ id: o.uid(), date: ago(days), from, to, amount, received: received === undefined ? amount : received, note: note || '', createdAt: order, time: demoTime(order++) });
    const transfers = [
      move(55, MAIN, card.id, 3000),
      move(50, MAIN, old.id, 500),
      move(45, old.id, MAIN, 500),
      move(40, MAIN, save.id, round2(100 * o.fxRate), 100),
      move(15, MAIN, card.id, 2000),
      move(6, save.id, MAIN, 30, round2(30 * o.fxRate)),
    ];
    earlier.forEach((month, k) => {
      transfers.push(move(on(month + '-03'), MAIN, card.id, 2000 + (k % 3) * 250));
      transfers.push(move(on(month + '-05'), MAIN, save.id, round2((40 + (k % 4) * 10) * o.fxRate), 40 + (k % 4) * 10));
    });

    const goal = (name, target, accountId, icon, color, deadline, moves, archived) => ({ id: o.uid(), name, target, accountId, deadline, icon, color, archived: !!archived, contributions: moves.map(([days, amount]) => ({ date: ago(days), amount })) });
    const goals = [
      goal(n.laptop, 1000, save.id, '💻', '#2563eb', addMonthsToDate(o.today, 5), [[38, 200], [14, 150], [4, -50]]),
      goal(n.gift, 1500, card.id, '🎁', '#db2777', '', [[13, 1000], [2, 500]]), // full: "spend it" can be tried
      goal(n.bike, 8000, MAIN, '🚲', '#0f766e', addMonthsToDate(o.today, 8), [[30, 1500], [8, 500]]),
      goal(n.phones, 900, MAIN, '🎧', '#7c3aed', '', [[36, 900]], true),
    ];
    const ready = (name, type, key, more) => ({ id: o.uid(), name, type, currency: o.base, lines: [{ categoryId: o.pick(key, type), kind: 'sum', note: '', ...more }] });
    const templates = [
      ready(n.coffee, 'expense', 'food', { amount: 60, note: n.coffee }),
      ready(n.shift, 'income', 'salary', { kind: 'hourly', qty: 8, rate_in: 150 }),
      ready(n.groceries, 'expense', 'food', {}), // no amount: it asks
    ].filter((t) => t.lines[0].categoryId);
    const item = (name, key, more) => ({ id: o.uid(), name, categoryId: key ? o.pick(key, 'expense') : '', keep: false, done: '', createdAt: order++, ...more });
    const shopping = [item(n.bags, 'home', { price: 45 }), item(n.coffee, 'food', { price: 320, keep: true, last: ago(9) }), item(n.bulbs, '', {}), item(n.filter, 'car', { price: 260, done: ago(3) })];
    const pay = (name, key, amount, unit, days) => ({ id: o.uid(), name, categoryId: o.pick(key, 'expense'), currency: o.base, amount, unit, every: 1, next: ago(-days), day: Number(ago(-days).slice(8, 10)) });
    const regular = [pay(n.rent, 'home', 8000, 'month', -1), pay(n.internet, 'home', 250, 'month', 4), pay(n.insurance, 'car', 3200, 'year', 70)];
    const debt = (who, dir, amount, days, due, back, more) => ({ id: o.uid(), who, dir, amount, currency: o.base, accountId: MAIN, rate: 1, date: ago(days), due: due === null ? '' : ago(-due), note: '', forgiven: 0, createdAt: order++, payments: back.map(([d, a, text]) => ({ id: o.uid(), date: ago(d), amount: a, accountId: MAIN, rate: 1, createdAt: order++, ...(text ? { note: text } : {}) })), ...more });
    const debts = [
      debt(n.debtorA, 'lent', 1500, 24, 12, [[7, 500, n.backNote]]),
      debt(n.lender, 'borrowed', 2000, 11, 9, []),
      debt(n.debtorB, 'lent', 800, 41, null, [[20, 500]], { forgiven: 300, forgivenDate: ago(3) }), // closed, partly forgiven
    ];
    const meter = (key, name, unit, tariff, start, steps) => {
      let value = start;
      return { id: o.uid(), name, kind: 'util-' + key, icon: builtinKind(key).icon, meter: true, mode: 'reading', unit, tariff, categoryId: o.pick('home', 'expense'), start, readings: steps.map(([days, used]) => { value += used; return { date: ago(days), value, used, tariff, amount: round2(used * tariff) }; }) };
    };
    const meters = [
      meter('electricity', n.light, n.kwh, 4.32, 12500, [[68, 140], [38, 165], [8, 188]]),
      meter('coldWater', n.water, n.m3, 30.38, 310, [[65, 6], [35, 5], [5, 7]]),
      { id: o.uid(), name: n.garbage, kind: 'util-garbage', icon: builtinKind('garbage').icon, meter: false, mode: 'sum', unit: '', tariff: 0, categoryId: o.pick('home', 'expense'), start: 0, readings: [{ date: ago(33), amount: 95 }, { date: ago(3), amount: 95 }] },
    ];
    const gift = (name, from, days, value, key) => ({ id: o.uid(), date: ago(days), time: demoTime(order), name, from, categoryId: o.pick(key, 'expense'), value, createdAt: order++ });
    const gifts = [gift(n.mug, n.lender, 4, 250, 'home'), gift(n.headset, n.debtorA, 52, 1200, 'fun')];
    return { accounts: [card, save, old], posts, transfers, goals, templates, shopping, regular, debts, meters, gifts };
  }

  /**
   * Removes the demo and nothing else. `marks` = { posts, accounts, transfers, goals, notes (ts), opening: {was, set},
   * limit: {was, set} }. A demo account that something of the user's own refers to stays (`kept`). A setting goes back
   * only if it still holds what the demo put there. Returns { data, posts, kept, left } and changes nothing itself.
   */
  function demoRemove(data, marks) {
    const set = (a) => new Set(a || []);
    const [posts, accs, moves, goals, notes] = [set(marks.posts), set(marks.accounts), set(marks.transfers), set(marks.goals), set(marks.notes)];
    const out = {
      ...data,
      transactions: data.transactions.filter((t) => !posts.has(t.postId)),
      transfers: (data.transfers || []).filter((t) => !moves.has(t.id)),
      goals: (data.goals || []).filter((g) => !goals.has(g.id)),
      templates: (data.templates || []).filter((t) => !set(marks.templates).has(t.id)),
      shopping: (data.shopping || []).filter((i) => !set(marks.shopping).has(i.id)),
      regular: (data.regular || []).filter((i) => !set(marks.regular).has(i.id)),
      debts: (data.debts || []).filter((i) => !set(marks.debts).has(i.id)),
      meters: (data.meters || []).filter((i) => !set(marks.meters).has(i.id)),
      gifts: (data.gifts || []).filter((i) => !set(marks.gifts).has(i.id)),
      limitNotes: (data.limitNotes || []).filter((x) => !notes.has(x.ts)),
      settings: { ...data.settings },
    };
    out.accounts = (data.accounts || []).filter((a) => !accs.has(a.id) || accountUsed(out, a.id));
    const kept = out.accounts.filter((a) => accs.has(a.id));
    const s = out.settings;
    if (marks.opening && s.openingBalance === marks.opening.set) s.openingBalance = marks.opening.was;
    // a section the demo switched on goes off again, unless something of the user's own is in it now
    s.sections = { ...s.sections };
    for (const k of marks.sections || []) if (!sectionUsed(out, k)) s.sections[k] = false;
    // wallet rates the demo's records gave: forgotten, unless one was typed since
    s.walletRates = Object.fromEntries(Object.entries(s.walletRates || {}).filter(([cur, own]) => !(own.seed && (marks.rates || []).includes(cur))));
    if (marks.limit && s.limit.enabled === marks.limit.set.enabled && s.limit.amount === marks.limit.set.amount) s.limit = { ...marks.limit.was };
    if (s.lastAccountId && !out.accounts.some((a) => a.id === s.lastAccountId)) s.lastAccountId = '';
    const removed = new Set(data.transactions.filter((t) => posts.has(t.postId)).map((t) => t.postId)).size;
    return { data: out, posts: removed, kept, left: { accounts: kept.map((a) => a.id) } };
  }

  return { KINDS, TYPES, round2, parseNum, ungroup, guessBase, isExpression, parseExpr, lineAmount, todayStr, isValidDate, isValidTime, nowTime, newerFirst, monthKey, shiftMonth, baseOf, summarize, breakdown, chartItems, ascending, donutLabelLayout, categoryEntries, canMoveToCategory, moveToCategory, setCategory, swipeDir, isHeic, cycle, groupMonth, normText, searchActive, lineMatches, totals, searchPosts, dayNumber, shiftDays, parseMoney, balanceSummary, balanceByDay, MAIN, ACCOUNT_TYPES, MAX_ACCOUNTS, MAX_ACCOUNT_NAME, accountIdOf, allAccounts, accountUsed, currentRate, seedWalletRates, lastMonth, MAX_GIFTS, giftsOf, walletSummary, walletSeries, dailyTotals, compareMonths, MAX_GOALS, MAX_GOAL_MOVES, MAX_TEMPLATES, MAX_TEMPLATE_NAME, templateLine, SECTIONS, MAX_SHOPPING, MAX_ITEM_NAME, shoppingTotal, shoppingLines, boughtItems, PERIODS, MAX_REGULAR, MAX_PLAN_NAME, nextDue, endOfMonth, duesUntil, upcoming, paymentIcs, DEBT_DIRS, MAX_DEBTS, MAX_DEBT_PAYMENTS, debtMoves, debtStats, debtTotals, FORGIVEN, forgivenEntries, statTxs, PAY_KINDS, isPayroll, movesMoney, payroll, payrollStat, waitingPay, waitingTotal, MAX_METERS, MAX_READINGS, MAX_KINDS, BUILTIN_KINDS, defaultKinds, builtinKind, meterLast, meterBill, goalSaved, goalStats, monthsUntil, reservedOn, RATE_SOURCES, RATE_CHOICES, rateSourceFor, rateUrl, parseRate, crossRate, lineLayout, monthlyTotals, lastMonths, periodTotals, thinPoints, addMonthsToDate, balanceAt, sliceBalance, rangeBounds, toCSV, limitStatus, perDay, hoursOf, isHours, validateData, mergeData, THEMES, LANG_CODES, PHOTO_ID, MAX_PHOTOS_PER_LINE, PHOTO_MAX_SIDE, PHOTO_THUMB_SIDE, ZIP_LIMITS, isPhotoId, photoPath, photoIds, photoOwners, shrinkSize, orphanPlan, dropMissingPhotos, jpegIsClean, crc32, zipParts, parseZip, parseBackupZip, CURRENCIES, MAX_CUSTOM_CURRENCIES, normalizeCurrency, addCustomCurrency, currencyList, ENTER_MODES, rankCategories, enterAction, backupDue, backupIcs, isDevEnv, demoPosts, demoExtra, demoRemove };
});
