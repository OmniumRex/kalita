/* Калита (Kalita) — user interface. The journal tab: month tiles, entry and transfer rows, search. */
'use strict';

// ---------- journal ----------
function summaryBoxes(sum) {
  // the exact amount stays in the tooltip; fitSummary() may show a shorter form when the tile is too narrow
  const box = (k, n, cls) => {
    const v = h('div', { class: 'v ' + (cls || ''), title: fmtBase(n) }, fmtBase(n));
    v._n = n;
    return h('div', { class: 'box' }, h('div', { class: 'k' }, k), v);
  };
  return h(
    'div',
    { class: 'summary' },
    box(t('stats.income'), sum.income, 'pos'),
    box(t('stats.expense'), sum.expense, 'neg'),
    box(t('stats.balance'), sum.balance, sum.balance < 0 ? 'neg' : 'pos')
  );
}

/**
 * An amount must never be torn in the middle of a number. The three tiles share one font size: the largest one
 * (15px down to 10px) at which the longest amount fits on a single line. If it does not fit even at 10px, show
 * whole units, then a compact form (98.8M). Only on a very narrow screen the text may wrap, between number and currency.
 */
function fitSummary() {
  document.querySelectorAll('.summary').forEach((row) => {
    const vals = [...row.querySelectorAll('.v')];
    if (!vals.length || !vals[0].clientWidth) return; // not visible
    const cur = base();
    const over = () => vals.some((v) => v.scrollWidth > v.clientWidth + 0.5);
    const setSize = (px) => vals.forEach((v) => v.style.setProperty('font-size', px + 'px'));
    for (let level = 0; level <= 2; level++) {
      vals.forEach((v) => {
        v.textContent = fmtShort(v._n, cur, level);
        v.classList.remove('wrap');
      });
      for (let px = 15; px >= 10; px -= 0.5) {
        setSize(px);
        if (!over()) return;
      }
    }
    setSize(10);
    vals.forEach((v) => {
      v.textContent = v.textContent.replace(/\u00a0/g, ' ');
      v.classList.add('wrap');
    });
  });
}

/** `first` = the first line of its entry: the time is written once per entry. `wage` = Logic.payroll of all entries. */
function lineRow(tx, first, wage) {
  const c = catOf(tx.categoryId);
  const sub = [];
  const pay = []; // a line of its own that may wrap: cut off, it would not say what happened to the money
  if (tx.pay === 'accrued') pay.push(t('wage.accrued') + ' · ' + t(wage.owed.has(tx.id) ? 'wage.stateWaiting' : wage.counted.get(tx.id) < tx.amount ? 'wage.writeoff' : 'wage.statePaid'));
  else if (tx.pay) pay.push(t('wage.' + tx.pay));
  if (tx.pay !== 'writeoff' && wage.covered.has(tx.id)) pay.push(t('wage.covered', { sum: fmt(wage.covered.get(tx.id), tx.currency) }));
  if (first && tx.time) sub.push(tx.time);
  const acc = tx.accountId && S.get().accounts.find((a) => a.id === tx.accountId);
  if (acc) sub.push(accIcon(acc) + ' ' + acc.name);
  if (tx.photos && tx.photos.length) sub.push('📷 ' + tx.photos.length);
  if (tx.kind !== 'sum') sub.push(`${tx.qty} ${t(tx.kind === 'hourly' ? 'journal.hours' : 'journal.days')} × ${tx.rate_in}`);
  if (tx.hours) sub.push(`${fmtNum(tx.hours)} ${t('journal.hours')}`);
  if (tx.note) sub.push(tx.note);
  const noMoney = !L.movesMoney(tx); // earned or written off: grey, nothing came in
  const sign = tx.pay === 'writeoff' ? '' : tx.type === 'income' ? '+' : '−';
  const foreign = tx.currency !== base();
  return h(
    'div',
    { class: 'line' },
    h('div', { class: 'dot', cvar: c ? c.color : '#64748b' }, c ? c.icon : '•'),
    h('div', { class: 'mid' }, h('div', { class: 'name' }, catName(c)), pay.length ? h('div', { class: 'sub paysub' }, pay.join(' · ')) : null, sub.length ? h('div', { class: 'sub' }, sub.join(' · ')) : null),
    h('div', { class: 'amt ' + (noMoney ? 'wait' : tx.type === 'income' ? 'pos' : 'neg') }, sign + fmt(tx.amount, tx.currency), foreign ? h('small', null, '≈ ' + fmtBase(L.baseOf(tx))) : null)
  );
}

const accountById = (id) => L.allAccounts(S.get()).find((a) => a.id === id);

const transferName = (tr) => `${accName(accountById(tr.from))} → ${accName(accountById(tr.to))}`;

/** A transfer in the journal: grey, because it is neither income nor expense. */
function transferRow(tr) {
  const from = accountById(tr.from);
  const to = accountById(tr.to);
  return h(
    'button',
    { class: 'post transfer', onclick: () => openTransferWindow(tr) },
    h(
      'div',
      { class: 'line' },
      h('div', { class: 'dot' }, '⇄'),
      h('div', { class: 'mid' }, h('div', { class: 'name' }, transferName(tr)), h('div', { class: 'sub' }, [tr.time || '', t('transfer.title'), tr.photos && tr.photos.length ? '📷 ' + tr.photos.length : '', from.currency !== to.currency ? t('transfer.at', { rate: fmtRate(from.currency === base() ? tr.amount / tr.received : tr.received / tr.amount) }) : '', tr.note].filter(Boolean).join(' · '))),
      h('div', { class: 'amt' }, fmt(tr.amount, from.currency), from.currency !== to.currency ? h('small', null, '→ ' + fmt(tr.received, to.currency)) : null)
    )
  );
}

/** "Tue, 5 March", with the year when it is not this year (a search reaches into past years). */
function dayLabelY(dateStr) {
  const y = Number(dateStr.slice(0, 4));
  return dayLabel(dateStr) + (y === new Date().getFullYear() ? '' : ' ' + y);
}

/** A gift as a journal row: it can be found by its value like a transfer by its amount. */
const giftMark = (g) => ({ ...g, kind: 'gift', amount: g.value || 0, received: g.value || 0, note: g.name });

function journalView() {
  const d = S.get();
  const sumSlot = h('div');
  const body = h('div');
  const filters = h('div');
  const info = h('div');
  const nameOf = (tx) => {
    const acc = tx.accountId && d.accounts.find((a) => a.id === tx.accountId);
    return catName(catOf(tx.categoryId)) + (acc ? ' \n ' + acc.name : '');
  };

  /** Month view, or (while a search or filter is on) the results over all months. */
  function fill() {
    const f = state.search;
    const active = L.searchActive(f);
    const nav = document.querySelector('.monthnav');
    if (nav) nav.classList.toggle('hidden', active);
    let days;
    let sum;
    info.replaceChildren();
    const wage = L.payroll(d.transactions);
    const counted = new Map(L.statTxs(d).map((x) => [x.id, x]));
    if (active) {
      const r = L.searchPosts(d.transactions, f, nameOf, 0, { transfers: d.transfers.concat(L.debtMoves(d), L.forgivenEntries(d).map(forgivenMark), d.gifts.map(giftMark)), textOf: (tr) => (tr.kind === 'gift' ? `${t('gift.title')} ${tr.name} ${tr.from}` : tr.kind === 'forgiven' ? `${t('debt.forgivenCat')} ${tr.note}` : tr.kind === 'debt' ? `${t('debt.title')} ${debtRowTitle(tr)}` : `${t('transfer.title')} ${transferName(tr)}`), adjust: (tx) => counted.get(tx.id) || tx });
      days = r.days;
      sum = r.sum;
      info.append(h('div', { class: 'hint sresults', role: 'status' }, t('search.found', { n: r.count }) + ' · ' + t('search.allMonths')));
      if (r.count > r.shown) info.append(h('div', { class: 'hint' }, t('search.more', { shown: r.shown })));
    } else {
      days = L.groupMonth(d.transactions, state.month, d.transfers.concat(L.debtMoves(d), L.forgivenEntries(d).map(forgivenMark), d.gifts.map(giftMark))); // moved money and forgiven debts: rows of their own
      sum = L.summarize(L.statTxs(d), state.month);
    }
    sumSlot.replaceChildren(summaryBoxes(sum));
    body.replaceChildren();
    if (!days.length) body.append(h('div', { class: 'empty' }, t(active ? 'search.empty' : 'journal.empty')));
    for (const day of days) {
      // a forgiven debt is income or expense of its day, like in the tiles above; moved money is neither
      const lost = day.transfers.filter((x) => x.kind === 'forgiven').reduce((n, x) => n + (x.type === 'income' ? 1 : -1) * x.amount * x.rate, 0);
      // a wage paying off earned days counts only what was not counted then
      const twice = day.posts.reduce((n, p) => n + p.lines.reduce((m, l) => m + (l.amount - (counted.get(l.id) || l).amount) * l.rate, 0), 0);
      const total = L.round2(day.net - twice + (active ? 0 : lost));
      const net = day.posts.length || lost ? h('span', { class: total < 0 ? 'neg' : 'pos' }, (total > 0 ? '+' : total < 0 ? '−' : '') + fmtBase(Math.abs(total))) : null; // a day with only transfers earned and spent nothing
      body.append(h('div', { class: 'day', 'data-date': day.date }, h('span', null, active ? dayLabelY(day.date) : dayLabel(day.date)), net));
      const items = [
        ...day.posts.map((p) => ({ time: p.time, createdAt: p.createdAt, el: () => h('button', { class: 'post', onclick: () => openForm(p.allLines ? { ...p, lines: p.allLines } : p) }, p.lines.map((tx, i) => lineRow(tx, i === 0, wage))) })),
        ...day.transfers.map((tr) => ({ time: tr.time, createdAt: tr.createdAt, el: () => (tr.kind === 'debt' ? debtMoveRow(tr) : tr.kind === 'forgiven' ? forgivenRow(tr) : tr.kind === 'gift' ? giftRow(tr) : transferRow(tr)) })),
      ];
      for (const it of items.sort(L.newerFirst)) body.append(it.el());
    }
    fitSummary();
  }

  // categories that have entries or are visible: the search looks into history, so hidden ones with entries stay selectable
  const used = new Set(d.transactions.map((x) => x.categoryId));
  const catOption = (c) => h('option', { value: c.id, selected: state.search.categoryId === c.id }, catName(c) + (c.archived ? ` (${t('search.hiddenCat')})` : ''));
  function renderFilters() {
    const f = state.search;
    if (!f.open) return filters.replaceChildren();
    const group = (type) => h('optgroup', { label: t('type.' + type) }, d.categories.filter((c) => c.type === type && (!c.archived || used.has(c.id))).map(catOption));
    filters.replaceChildren(
      h(
        'div',
        { class: 'card sfilters' },
        h('div', { class: 'seg' }, ['all', 'income', 'expense'].map((k) => h('button', { type: 'button', 'aria-pressed': f.type === k ? 'true' : 'false', onclick: () => { f.type = k; renderFilters(); fill(); } }, t(k === 'all' ? 'search.all' : 'type.' + k)))),
        h('label', { class: 'field' }, h('span', null, t('form.category')), h('select', { onchange: (e) => { f.categoryId = e.target.value; fill(); } }, h('option', { value: '' }, t('search.allCats')), group('income'), group('expense'))),
        h('button', { class: 'btn small', type: 'button', onclick: () => { state.search = { q: '', type: 'all', categoryId: '', open: true }; render(); } }, t('search.reset'))
      )
    );
  }

  const input = h('input', {
    type: 'text', value: state.search.q, enterkeyhint: 'search', autocomplete: 'off', spellcheck: 'false', placeholder: t('search.placeholder'), 'aria-label': t('search.label'),
    oninput: (e) => { state.search.q = e.target.value; clear.classList.toggle('hidden', !e.target.value); fill(); },
    onkeydown: (e) => { if (e.key === 'Escape' && input.value) { e.preventDefault(); clearIt(); } else if (e.key === 'Enter') input.blur(); },
  });
  const clear = h('button', { class: 'sclear' + (state.search.q ? '' : ' hidden'), type: 'button', 'aria-label': t('search.clear'), onclick: () => clearIt() }, '✕');
  function clearIt() {
    state.search.q = '';
    input.value = '';
    clear.classList.add('hidden');
    fill();
    input.focus();
  }
  const toggle = h('button', { class: 'btn small', type: 'button', 'aria-pressed': state.search.open ? 'true' : 'false', onclick: () => { state.search.open = !state.search.open; toggle.setAttribute('aria-pressed', state.search.open ? 'true' : 'false'); renderFilters(); } }, t('search.filter'));
  renderFilters();
  fill();
  return h('main', null, dueBanner(), sumSlot, h('div', { class: 'searchbar' }, h('div', { class: 'sfield' }, h('span', { class: 'sico', 'aria-hidden': 'true' }, '🔍'), input, clear), toggle), filters, info, body);
}
