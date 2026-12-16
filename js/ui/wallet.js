/* Калита (Kalita) — user interface. The Wallet tab: balance, balance line, monthly income and expenses. */
'use strict';

// ---------- wallet (TZ 16a) ----------
const shortDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Intl.DateTimeFormat(I18N.locale(), { day: 'numeric', month: 'short', year: '2-digit' }).format(new Date(y, m - 1, d));
};

/** The wallet's eye button hides every amount on that tab (someone looking over your shoulder). */
const walletHidden = () => !!S.get().settings.walletHidden;

const MASK = '•••';

const walletMoney = (n, cur) => (walletHidden() ? MASK : fmt(n, cur || base()));

const fmtAxis = (n, cur) => (walletHidden() ? MASK : fmtShort(n, cur || base(), Math.abs(n) >= 1e5 ? 2 : 1));

/** A big balance must never wrap or be cut: shrink the font until it fits the card. */
function fitWallet() {
  document.querySelectorAll('.walbig').forEach((el) => {
    el.style.removeProperty('font-size');
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && size > 12) {
      size -= 1;
      el.style.setProperty('font-size', size + 'px');
    }
  });
}

const longDate = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Intl.DateTimeFormat(I18N.locale(), { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(y, m - 1, d));
};

/**
 * Balance over time (SVG), drawn as a STEP line (the balance stays the same until the day something happens), so what is
 * drawn is exactly what a tap shows. Press / drag a finger or move the mouse over it, or use the arrow keys, and `onPick(date, balance)`
 * says what the balance was at the end of that day. The lowest and highest point are labelled, dates stand under the ends.
 */
function balanceLine(points, cur, onPick) {
  const W = 360;
  const H = 190;
  const PB = 36;
  const lay = L.lineLayout(points, { w: W, h: H, padL: 10, padR: 10, padT: 28, padB: PB });
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'walline', role: 'img', tabindex: '0', 'aria-label': (walletHidden() ? t('wallet.chartLine') : t('wallet.lineLabel', { min: walletMoney(lay.min.balance, cur), max: walletMoney(lay.max.balance, cur) })) + '. ' + t('wallet.chartKeys') });
  const first = lay.pts[0];
  const last = lay.pts[lay.pts.length - 1];
  if (lay.zeroY !== null) svg.append(svgEl('line', { x1: 10, x2: W - 10, y1: lay.zeroY, y2: lay.zeroY, class: 'walzero' }));
  const steps = [first];
  for (let k = 1; k < lay.pts.length; k++) steps.push({ x: lay.pts[k].x, y: lay.pts[k - 1].y }, lay.pts[k]);
  const path = steps.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  svg.append(svgEl('polygon', { points: `${first.x.toFixed(1)},${H - PB} ${path} ${last.x.toFixed(1)},${H - PB}`, class: 'walarea' }));
  svg.append(svgEl('polyline', { points: path, fill: 'none', class: 'walpath' }));
  const mark = (p, above) => {
    svg.append(svgEl('circle', { cx: p.x, cy: p.y, r: 3.5, class: 'waldot' }));
    const anchor = p.x < 60 ? 'start' : p.x > W - 60 ? 'end' : 'middle';
    const x = anchor === 'start' ? Math.max(10, p.x - 4) : anchor === 'end' ? Math.min(W - 10, p.x + 4) : p.x;
    const tx = svgEl('text', { x, y: above ? p.y - 9 : p.y + 16, 'text-anchor': anchor, class: 'walval' });
    tx.textContent = fmtAxis(p.balance, cur);
    svg.append(tx);
  };
  mark(lay.max, true);
  if (lay.min.balance !== lay.max.balance) mark(lay.min, false);
  const d0 = svgEl('text', { x: 10, y: H - 8, 'text-anchor': 'start', class: 'walx' });
  d0.textContent = shortDate(points[0].date);
  const d1 = svgEl('text', { x: W - 10, y: H - 8, 'text-anchor': 'end', class: 'walx' });
  d1.textContent = shortDate(points[points.length - 1].date);
  svg.append(d0, d1);
  // the cursor: a vertical line and a ring on the line
  const cursor = svgEl('g', { class: 'walcur off' });
  const curLine = svgEl('line', { y1: 16, y2: H - PB, class: 'walcurline' });
  const curDot = svgEl('circle', { r: 5.5, class: 'walcurdot' });
  cursor.append(curLine, curDot);
  svg.append(cursor);
  let curDate = null;
  function pick(date) {
    const p = lay.at(date);
    curDate = p.date;
    curLine.setAttribute('x1', p.x);
    curLine.setAttribute('x2', p.x);
    curDot.setAttribute('cx', p.x);
    curDot.setAttribute('cy', p.y);
    cursor.classList.remove('off');
    onPick(p.date, p.balance);
  }
  const xOf = (e) => {
    const r = svg.getBoundingClientRect();
    return ((e.clientX - r.left) * W) / (r.width || W);
  };
  svg.addEventListener('pointerdown', (e) => {
    svg.classList.add('ptr'); // no focus ring after a tap or click; the keyboard brings it back
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* not essential */ }
    pick(lay.dateAt(xOf(e)));
  });
  svg.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'mouse' || e.buttons) pick(lay.dateAt(xOf(e))); // a mouse follows the pointer, a finger only while pressed
  });
  svg.addEventListener('keydown', (e) => {
    svg.classList.remove('ptr');
    const step = { ArrowLeft: -1, ArrowRight: 1, PageDown: -7, PageUp: 7 }[e.key];
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (step) pick(L.shiftDays(curDate || last.date, step * (e.shiftKey ? 7 : 1)));
    else if (e.key === 'Home') pick(first.date);
    else if (e.key === 'End') pick(last.date);
    else return;
    e.preventDefault();
  });
  return svg;
}

/** The balance chart with its time window ("3 / 6 / 12 months", all time, one month, or from-to dates) and the readout above it. */
function balanceCard(allPoints, account, choices) {
  const wr = state.walletRange;
  const card = h('section', { class: 'card' });
  const today = L.todayStr();
  // the series starts one day before the first entry or transfer
  const firstDate = allPoints.length > 1 ? allPoints[1].date : today;
  const lastDate = allPoints.length ? allPoints[allPoints.length - 1].date : today;
  const cur = account ? account.currency : base();
  const MODES = ['3m', '6m', '12m', 'all', 'month', 'custom'];
  let focusKey = null;

  function months() {
    const out = [];
    for (let m = L.monthKey(firstDate); m <= L.monthKey(today); m = L.shiftMonth(m, 1)) out.push(m);
    return out.reverse();
  }

  function draw() {
    if (wr.mode === 'month' && !wr.month) wr.month = L.monthKey(today);
    if (wr.mode === 'custom') {
      wr.from = wr.from || L.addMonthsToDate(today, -1);
      wr.to = wr.to || today;
    }
    const b = L.rangeBounds(wr.mode, { today, firstDate, lastDate, month: wr.month, from: wr.from, to: wr.to });
    const readout = h('div', { class: 'walread', role: 'status', 'aria-live': 'polite' }, t('wallet.pick'));
    const select = choices
      ? h(
          'select',
          {
            'data-key': 'chart-account',
            'aria-label': t('wallet.chartWhose'),
            onchange: (e) => {
              state.walletAccount = e.target.value;
              render();
              const again = document.querySelector('[data-key="chart-account"]');
              if (again) again.focus();
            },
          },
          h('option', { value: '' }, t('wallet.chartAll')),
          choices.map((a) => h('option', { value: a.id, selected: !!account && a.id === account.id }, accName(a)))
        )
      : null;
    const kids = [cardHead(t('wallet.chartLine'), select)];
    kids.push(
      h(
        'div',
        { class: 'chips', role: 'group', 'aria-label': t('wallet.rangeLabel') },
        MODES.map((m) => h('button', { class: 'chip', type: 'button', 'data-key': 'mode:' + m, 'aria-pressed': wr.mode === m ? 'true' : 'false', onclick: () => { wr.mode = m; focusKey = 'mode:' + m; draw(); } }, t('wallet.range.' + m)))
      )
    );
    // one slot of one height for whatever the chosen window needs, so the chart below stays where it is
    let slot;
    if (wr.mode === 'month') {
      slot = h('label', { class: 'field' }, h('span', null, t('wallet.rangeMonth')), h('select', { 'data-key': 'month', onchange: (e) => { wr.month = e.target.value; focusKey = 'month'; draw(); } }, months().map((m) => h('option', { value: m, selected: m === wr.month }, monthLabel(m)))));
    } else if (wr.mode === 'custom') {
      const dateInput = (key, label) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'date', value: wr[key], 'data-key': key, onchange: (e) => { wr[key] = e.target.value; focusKey = key; draw(); } }));
      slot = h('div', { class: 'daterow' }, dateInput('from', t('wallet.from')), dateInput('to', t('wallet.to')));
    } else {
      slot = h('div', { class: 'rangetext' }, b ? `${longDate(b.from)} – ${longDate(b.to)}` : '');
    }
    kids.push(h('div', { class: 'rangeslot' }, slot), readout);
    /** The chart's place keeps its size when there is nothing to draw. */
    const empty = (cls, text) => h('div', { class: 'walempty ' + cls }, h('span', null, text));
    if (!allPoints.length) kids.push(empty('hint', t('wallet.noOps')));
    else if (!b) kids.push(h('div', { class: 'walempty err', role: 'alert' }, h('span', null, t('wallet.rangeBad'))));
    else {
      const pts = L.sliceBalance(allPoints, b.from, b.to, 120);
      kids.push(balanceLine(pts, cur, (date, bal) => { readout.textContent = t('wallet.at', { date: longDate(date), sum: walletMoney(bal, cur) }); readout.classList.add('picked'); }));
    }
    card.replaceChildren(...kids);
    if (focusKey) {
      const el = card.querySelector(`[data-key="${focusKey}"]`);
      if (el) el.focus();
      focusKey = null;
    }
  }
  draw();
  return card;
}

/** Income and expense side by side for the last few months, spread over the width of the card (no scrolling). */
function monthBars(months) {
  const max = Math.max(1, ...months.map((m) => Math.max(m.income, m.expense)));
  const hgt = (v) => (v > 0 ? Math.max(3, Math.round((110 * v) / max)) : 0);
  const figure = (cls, sign, n) => {
    const el = h('div', { class: 'mval ' + cls, title: walletHidden() ? '' : sign + fmtBase(n) }, sign + (walletHidden() ? MASK : fmtBase(n)));
    el._n = n;
    el._sign = sign;
    return el;
  };
  return h(
    'div',
    { class: 'mbars', role: 'list', 'aria-label': t('wallet.chartMonths') },
    months.map((m) => {
      const [y, mo] = m.month.split('-').map(Number);
      const name = new Intl.DateTimeFormat(I18N.locale(), { month: 'short' }).format(new Date(y, mo - 1, 1)).replace('.', '');
      const bi = h('i', { class: 'mbar inc' });
      bi.style.setProperty('height', hgt(m.income) + 'px');
      const be = h('i', { class: 'mbar exp' });
      be.style.setProperty('height', hgt(m.expense) + 'px');
      return h(
        'div',
        { class: 'mcol', role: 'listitem', 'data-month': m.month, 'aria-label': walletHidden() ? `${name} ${y}` : `${name} ${y}: +${fmtBase(m.income)}, −${fmtBase(m.expense)}` },
        h('div', { class: 'mtrack' }, bi, be),
        h('div', { class: 'mlbl' }, name),
        figure('pos', '+', m.income),
        figure('neg', '−', m.expense)
      );
    })
  );
}

/** The figures under the months share one size; a long one is rounded, then shortened, never cut or overlapped. */
function fitMonths() {
  document.querySelectorAll('.mbars').forEach((row) => {
    const vals = [...row.querySelectorAll('.mval')];
    if (walletHidden() || !vals.length || !vals[0].clientWidth) return;
    const over = () => vals.some((v) => v.scrollWidth > v.clientWidth + 0.5);
    for (let level = 0; level <= 2; level++) {
      vals.forEach((v) => { v.textContent = v._sign + fmtShort(v._n, base(), level); });
      for (let px = 12; px >= 9.5; px -= 0.5) {
        vals.forEach((v) => v.style.setProperty('font-size', px + 'px'));
        if (!over()) return;
      }
    }
  });
}

/** A card title with its control on the right: the control stays in place whatever the card shows. */
const cardHead = (title, control) => h('div', { class: 'cardhead' }, h('h3', null, title), control);

/**
 * The longer view behind "More": the last 12 months, one year, or everything. Totals on top (the same three tiles as
 * in the journal), then one row per month; a row opens that month in Statistics.
 */
function openMonthsWindow() {
  const d = S.get();
  let range = '12';
  openSheet((api) => {
    const all = L.monthlyTotals(L.statTxs(d), L.todayStr());
    const years = [...new Set(all.map((m) => m.month.slice(0, 4)))].reverse();
    const list = range === '12' ? all.slice(-12) : range === 'all' ? all : all.filter((m) => m.month.startsWith(range));
    const sum = L.periodTotals(list);
    const max = Math.max(1, ...list.map((m) => Math.max(m.income, m.expense)));
    const money = (sign, n) => sign + (walletHidden() ? MASK : fmtBase(n));
    const signed = (n) => money(n > 0 ? '+' : n < 0 ? '−' : '', Math.abs(n));
    const bar = (cls, v) => {
      const i = h('i', { class: cls });
      i.style.setProperty('width', (v > 0 ? Math.max(1, (100 * v) / max) : 0) + '%');
      return h('span', { class: 'mline' }, i);
    };
    const chip = (value, label) => h('button', { class: 'chip', type: 'button', 'data-range': value, 'aria-pressed': range === value ? 'true' : 'false', onclick: () => { range = value; api.render(); api.el.querySelector(`[data-range="${value}"]`).focus(); } }, label);
    const rows = [];
    let year = '';
    for (const m of list.slice().reverse()) {
      const y = m.month.slice(0, 4);
      if (range === 'all' && y !== year) {
        year = y;
        const of = L.periodTotals(list.filter((x) => x.month.startsWith(y)));
        rows.push(h('div', { class: 'myear' }, h('b', null, y), h('span', null, `${money('+', of.income)} · ${money('−', of.expense)}`)));
      }
      rows.push(
        h(
          'button',
          { class: 'mrow', type: 'button', 'data-month': m.month, onclick: () => { api.close(); state.month = m.month; state.tab = 'stats'; render(); scrollToTop(); } },
          h('span', { class: 'mname' }, monthLabel(m.month), h('small', null, t('stats.balance') + ': ' + signed(L.round2(m.income - m.expense)))),
          h('span', { class: 'mfig' }, h('span', { class: 'pos' }, money('+', m.income)), h('span', { class: 'neg' }, money('−', m.expense))),
          bar('inc', m.income),
          bar('exp', m.expense)
        )
      );
    }
    const tiles = summaryBoxes(walletHidden() ? { income: 0, expense: 0, balance: 0 } : sum);
    if (walletHidden()) tiles.querySelectorAll('.v').forEach((v) => { v.textContent = MASK; v.removeAttribute('title'); });
    queueMicrotask(() => { if (!walletHidden()) fitSummary(); });
    return [
      h('div', { class: 'sheethead' }, h('h2', null, t('months.title')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => api.close() }, '✕')),
      h('div', { class: 'chips', role: 'group', 'aria-label': t('wallet.rangeLabel') }, chip('12', t('wallet.range.12m')), years.map((y) => chip(y, y)), chip('all', t('wallet.range.all'))),
      tiles,
      rows,
    ];
  });
}

/**
 * Where the opening balance is typed. On the wallet tab it appears only as the first-visit hint (under the balance) and goes
 * away for good once dealt with; afterwards it is edited in Settings (`inSettings`).
 */
function openingCard(inSettings) {
  const st = S.get().settings;
  const seen = inSettings || st.walletIntroSeen;
  const err = h('div', { class: 'err', role: 'alert' });
  const input = h('input', {
    type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', placeholder: '0', 'aria-label': t('wallet.opening'),
    value: st.openingBalance ? calcText(st.openingBalance) : '',
    // a setting, not a new record, with no window to hold the text: Enter keeps it, or a typed sum would be lost
    onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); save(); } },
  });
  function save() {
    const n = L.parseMoney(input.value.trim() === '' ? '0' : L.ungroup(input.value, I18N.getLang()));
    if (Number.isNaN(n)) {
      err.textContent = t('wallet.errNumber');
      input.focus();
      return;
    }
    st.openingBalance = n;
    st.walletIntroSeen = true;
    S.save();
    render();
    toast(t('wallet.saved'));
  }
  const flip = () => {
    const v = input.value.trim();
    input.value = /^[-−–]/.test(v) ? v.slice(1) : '-' + v;
    input.focus();
  };
  return h(
    'section',
    { class: 'card' + (seen ? '' : ' intro') },
    h('h3', null, t(seen ? (S.get().accounts.length ? 'wallet.openingMain' : 'wallet.opening') : 'wallet.introTitle')),
    h('p', { class: 'hint' }, t(seen ? 'wallet.openingHint' : 'wallet.introHint')),
    h('div', { class: 'openrow' }, h('label', { class: 'field' }, h('span', null, t('wallet.field', { cur: base() })), input), h('button', { class: 'btn', type: 'button', 'aria-label': t('wallet.sign'), onclick: flip }, '±')),
    err,
    h(
      'div',
      { class: 'openactions' }, // not "actions": e2e selectors such as '.actions .btn.primary' must keep matching the entry form only
      seen ? null : h('button', { class: 'btn', type: 'button', onclick: () => { st.walletIntroSeen = true; S.save(); render(); } }, t('wallet.later')),
      h('button', { class: 'btn primary', type: 'button', onclick: save }, t('common.save'))
    )
  );
}

function walletView() {
  const d = S.get();
  const txs = L.statTxs(d); // for the income / expense figures; balances come from the accounts
  const sum = L.balanceSummary(txs, d.settings.openingBalance);
  const all = L.walletSummary(d);
  const multi = all.rows.some((r) => r.account.id !== L.MAIN && (!r.account.archived || r.balance !== 0));
  // one formula with the accounts: "opening + income - expense" misses money that only moved (debts, old transfers)
  const total = all.total;
  const ahead = d.settings.sections.payments ? L.upcoming(d, L.todayStr()) : { total: 0, unknown: 0 };
  const owed = d.settings.sections.debts ? L.debtTotals(d) : { toMe: 0, byMe: 0 };
  const wait = L.waitingTotal(d);
  const wrap = h('main', null);
  const row = (k, v, cls) => h('div', { class: 'walrow' }, h('span', null, k), h('b', { class: cls || '' }, v));
  const part = (k, v) => row(k, walletMoney(v), v < 0 && !walletHidden() ? 'neg' : '');
  // on show: the balance, what it is made of and what is free. The rest is a tap away (owner's request: nine rows were too many)
  const open = !!state.unfolded.wallet;
  const more = h('div', { class: 'walmore' + (open ? '' : ' hidden') },
    // The opening balance belongs to one account and foreign money changes with the rate, so it is shown only for one account.
    !multi && sum.opening !== 0 ? row(t('wallet.opening'), walletMoney(sum.opening), sum.opening < 0 && !walletHidden() ? 'neg' : '') : null,
    row(t('wallet.income'), walletHidden() ? MASK : '+' + fmtBase(sum.income), walletHidden() ? '' : 'pos'),
    row(t('wallet.expense'), walletHidden() ? MASK : '−' + fmtBase(sum.expense), walletHidden() ? '' : 'neg'),
    // what is already spoken for: set aside for goals, and still to be paid this month
    all.reserved > 0 ? part(t('goals.reserved'), all.reserved) : null,
    ahead.total > 0 ? part(t('pay.untilEnd'), ahead.total) : null,
    ahead.unknown ? h('div', { class: 'hint' }, t('pay.unknown', { n: ahead.unknown })) : null,
    // debts are not part of the balance (that is the money at hand): they are said next to it
    owed.toMe > 0 ? part(t('debt.toMe'), owed.toMe) : null,
    owed.byMe > 0 ? part(t('debt.byMe'), owed.byMe) : null,
    h('div', { class: 'hint' }, t(multi ? 'wallet.inBaseNow' : 'wallet.inBase', { cur: base() })));
  const toggle = h('button', { class: 'btn link walmorebtn', type: 'button', 'aria-expanded': open ? 'true' : 'false', onclick: () => {
    const now = !state.unfolded.wallet;
    state.unfolded.wallet = now;
    more.classList.toggle('hidden', !now);
    toggle.setAttribute('aria-expanded', now ? 'true' : 'false');
    toggle.textContent = t(now ? 'wallet.less' : 'wallet.details');
  } }, t(open ? 'wallet.less' : 'wallet.details'));
  wrap.append(
    h(
      'section',
      { class: 'card wallet-hero' },
      h('div', { class: 'k' }, t('wallet.balance')),
      h('div', { class: 'walbig ' + (walletHidden() ? '' : total < 0 ? 'neg' : 'pos'), title: walletHidden() ? '' : fmtBase(total) }, walletMoney(total)),
      multi && all.rows.some((r) => r.account.type === 'savings' && (!r.account.archived || r.balance !== 0)) ? [part(t('wallet.regular'), all.regular), part(t('wallet.savings'), all.savings)] : null,
      all.reserved > 0 || ahead.total > 0 ? part(t('goals.free'), L.round2(total - all.reserved - ahead.total)) : null,
      // earned and not paid yet: not money at hand, so it is said apart; a tap shows the days
      wait.count ? h('button', { class: 'walrow waitrow', type: 'button', onclick: openWageWindow }, h('span', null, t('wage.waiting') + ' ›'), h('b', null, walletMoney(wait.total))) : null,
      // money left out of the total is a warning: never folded away
      multi && all.missing.length ? h('div', { class: 'err', role: 'alert' }, t('wallet.notCounted', { list: all.missing.join(', ') })) : null,
      toggle,
      more
    )
  );
  if (!d.settings.walletIntroSeen) wrap.append(openingCard(false));
  wrap.append(accountsCard(all));
  wrap.append(goalsCard());

  const account = multi ? L.allAccounts(d).find((a) => a.id === state.walletAccount) : null;
  if (!account) state.walletAccount = '';
  if (!txs.length && !d.transfers.length && !L.debtMoves(d).length) {
    wrap.append(h('div', { class: 'empty' }, t('wallet.empty')));
    return wrap;
  }
  const points = L.walletSeries(d, account ? account.id : '', { today: L.todayStr(), maxPoints: Infinity }); // the card cuts out its window and thins it itself
  const shown = all.rows.filter((r) => !r.account.archived || r.balance !== 0).map((r) => r.account);
  wrap.append(balanceCard(points, account, multi ? shown : null));
  if (!txs.length) return wrap;
  wrap.append(
    h(
      'section',
      { class: 'card' },
      cardHead(t('wallet.chartMonths'), h('button', { class: 'btn small months-more', type: 'button', onclick: openMonthsWindow }, t('wallet.more'))),
      h('div', { class: 'mleg' }, h('span', { class: 'pos' }, '■ ' + t('stats.income')), h('span', { class: 'neg' }, '■ ' + t('stats.expense'))),
      monthBars(L.lastMonths(L.monthlyTotals(txs, L.todayStr()), L.todayStr(), 4))
    )
  );
  // all-time statistics by category: the same cards as in Statistics, for the whole journal
  const byCat = L.summarize(txs, '');
  const opts = { month: '', mask: walletHidden() };
  wrap.append(breakdownCard(t('wallet.incomeBy'), byCat.incomeBy, 'income', opts), breakdownCard(t('wallet.expenseBy'), byCat.expenseBy, 'expense', opts));
  return wrap;
}
