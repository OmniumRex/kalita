/* Калита (Kalita) — user interface. The Statistics tab: by day, month against month. */
'use strict';

// ---------- by day (TZ 9) and month against month (TZ 10) ----------
/** Expense / income switch of a statistics card. Chips, not "seg": the entry form's selectors must stay unique. */
const typeChips = (key, redraw) =>
  h('div', { class: 'chips', role: 'group' }, ['expense', 'income'].map((tp) => h('button', { class: 'chip', type: 'button', 'data-key': key + ':' + tp, 'aria-pressed': state[key] === tp ? 'true' : 'false', onclick: () => { state[key] = tp; redraw(key + ':' + tp); } }, t('type.' + tp))));

/** A card that redraws itself in place and gives the focus back to the control that was used. */
function liveCard(cls, build) {
  const card = h('section', { class: 'card ' + cls });
  function redraw(focus) {
    if (card.offsetHeight) card.style.setProperty('min-height', card.offsetHeight + 'px'); // never shrinks under the finger: the page would jump
    card.replaceChildren(...present(build(redraw)));
    const el = focus && card.querySelector(`[data-key="${focus}"]`);
    if (el) el.focus();
  }
  redraw();
  return card;
}

function openDayInJournal(date) {
  state.search = { q: '', type: 'all', categoryId: '', open: false };
  state.tab = 'journal';
  state.month = L.monthKey(date);
  render();
  const el = document.querySelector(`.day[data-date="${date}"]`);
  if (el) el.scrollIntoView({ block: 'start' });
}

/** One bar per day. Press or drag over it (or use the arrow keys) to read a day. */
function dayChart(days, type, onPick) {
  const W = 360;
  const H = 150;
  const PL = 8;
  const PT = 18;
  const PB = 18;
  const step = (W - PL * 2) / days.length;
  const max = Math.max(...days.map((d) => d[type]), 0);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'daychart ' + type, role: 'img', tabindex: '0', 'aria-label': t('days.chartLabel') });
  const mark = svgEl('rect', { y: PT - 4, width: step, height: H - PT - PB + 4, class: 'daymark off' });
  svg.append(mark, svgEl('line', { x1: PL, x2: W - PL, y1: H - PB, y2: H - PB, class: 'walzero' }));
  days.forEach((d, i) => {
    const v = d[type];
    if (v > 0) {
      const hgt = Math.max(2, ((H - PT - PB) * v) / max);
      svg.append(svgEl('rect', { x: PL + i * step + 1, y: H - PB - hgt, width: Math.max(1, step - 2), height: hgt, rx: 1.5, class: 'daybar' }));
    }
    if (i === 0 || (i + 1) % 5 === 0) {
      const lbl = svgEl('text', { x: PL + i * step + step / 2, y: H - 5, 'text-anchor': 'middle', class: 'walx' });
      lbl.textContent = String(i + 1);
      svg.append(lbl);
    }
  });
  if (max > 0) {
    const top = svgEl('text', { x: PL, y: 11, class: 'walval' });
    top.textContent = fmtShort(max, base(), max >= 1e5 ? 2 : 1);
    svg.append(top);
  }
  let cur = -1;
  function pick(i) {
    cur = Math.min(days.length - 1, Math.max(0, i));
    mark.setAttribute('x', PL + cur * step);
    mark.classList.remove('off');
    onPick(days[cur]);
  }
  const indexOf = (e) => {
    const r = svg.getBoundingClientRect();
    return Math.floor((((e.clientX - r.left) * W) / (r.width || W) - PL) / step);
  };
  svg.addEventListener('pointerdown', (e) => {
    svg.classList.add('ptr');
    try { svg.setPointerCapture(e.pointerId); } catch (err) { /* not essential */ }
    pick(indexOf(e));
  });
  svg.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' || e.buttons) pick(indexOf(e)); });
  svg.addEventListener('keydown', (e) => {
    svg.classList.remove('ptr');
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const move = { ArrowLeft: -1, ArrowRight: 1, PageDown: -7, PageUp: 7 }[e.key];
    if (move) pick(cur < 0 ? 0 : cur + move * (e.shiftKey ? 7 : 1));
    else if (e.key === 'Home') pick(0);
    else if (e.key === 'End') pick(days.length - 1);
    else return;
    e.preventDefault();
  });
  return { svg, pick };
}

function daysCard() {
  return liveCard('days', (redraw) => {
    const type = state.dayType;
    const days = L.dailyTotals(L.statTxs(S.get()), state.month);
    const today = L.todayStr();
    const thisMonth = L.monthKey(today);
    // the average is over the days that have happened, not over the whole month that is still going
    const passed = state.month < thisMonth ? days.length : state.month === thisMonth ? Number(today.slice(8, 10)) : 0;
    const total = L.round2(days.reduce((s, d) => s + d[type], 0));
    const out = [h('h3', null, t('days.title')), typeChips('dayType', redraw)];
    const top = days.reduce((a, b) => (b[type] > a[type] ? b : a));
    const readout = h('div', { class: 'walread', role: 'status', 'aria-live': 'polite' }, t(total ? 'days.pick' : 'stats.empty'));
    const open = h('button', { class: 'btn small dayopen invis', type: 'button' }, t('days.open'));
    const chart = dayChart(days, type, (d) => {
      state.daySel = d.date;
      readout.textContent = t('days.at', { date: longDate(d.date), sum: fmtBase(d[type]), n: d.count });
      readout.classList.add('picked');
      open.classList.toggle('invis', !d.count);
      open.onclick = () => openDayInJournal(d.date);
    });
    out.push(readout, chart.svg, open);
    out.push(h('div', { class: 'hint daysum' }, total ? [passed ? t('days.average', { sum: fmtBase(L.round2(total / passed)) }) : null, t('days.top', { date: longDate(top.date), sum: fmtBase(top[type]) })].filter(Boolean).join(' · ') : ' '));
    if (state.daySel.startsWith(state.month)) chart.pick(Number(state.daySel.slice(8, 10)) - 1);
    return out;
  });
}

function compareCard() {
  return liveCard('compare', (redraw) => {
    const txs = L.statTxs(S.get());
    const today = L.todayStr();
    const thisMonth = L.monthKey(today);
    const month = state.month;
    // every month since the first entry can be chosen; the previous one is offered first
    const first = txs.reduce((a, x) => (x.date < a ? x.date : a), today).slice(0, 7);
    const months = [];
    for (let m = first; m <= thisMonth; m = L.shiftMonth(m, 1)) if (m !== month) months.push(m);
    const prev = L.shiftMonth(month, -1);
    if (!months.includes(prev)) months.push(prev);
    months.sort().reverse();
    const other = months.includes(state.cmpWith) ? state.cmpWith : prev;
    const running = month === thisMonth || other === thisMonth;
    const upTo = running && state.cmpSameDays ? Number(today.slice(8, 10)) : 0;
    const r = L.compareMonths(txs, month, other, upTo);
    const type = state.cmpType;

    const out = [
      h('h3', null, t('cmp.title')),
      h('label', { class: 'field' }, h('span', null, t('cmp.with', { month: monthLabel(month) })), h('select', { 'data-key': 'cmpWith', onchange: (e) => { state.cmpWith = e.target.value === prev ? '' : e.target.value; redraw('cmpWith'); } }, months.map((m) => h('option', { value: m, selected: m === other }, monthLabel(m))))),
    ];
    if (running) {
      out.push(h('label', { class: 'setrow' }, h('input', { type: 'checkbox', checked: state.cmpSameDays, 'data-key': 'cmpSame', onchange: (e) => { state.cmpSameDays = e.target.checked; redraw('cmpSame'); } }), h('span', { class: 'grow' }, t('cmp.sameDays', { n: Number(today.slice(8, 10)) }))));
    }
    /** name | this month, under it what it was and the change; spending more is red, earning more is green */
    const line = (name, c, good, onclick, isBalance) => {
      const cls = !c.diff || !good ? 'muted' : (c.diff > 0) === (good > 0) ? 'pos' : 'neg';
      const change = (c.diff > 0 ? '+' : c.diff < 0 ? '−' : '') + fmtBase(Math.abs(c.diff)) + (isBalance ? '' : c.pct === null ? '' : ` (${c.pct > 0 ? '+' : c.pct < 0 ? '−' : ''}${Math.abs(c.pct)}%)`);
      // a new category says so once, under its name: said beside the sum it crowded the name out on a narrow phone
      const before = !isBalance && !c.was && c.now ? t('cmp.new') : t('cmp.was', { sum: fmtBase(c.was) });
      const kids = [
        h('span', { class: 'cmp-name' }, name, h('small', null, before)),
        h('span', { class: 'cmp-val' }, h('b', null, fmtBase(c.now)), h('small', { class: cls }, change)),
      ];
      return onclick ? h('button', { class: 'cmprow', type: 'button', onclick }, kids) : h('div', { class: 'cmprow' }, kids);
    };
    out.push(line(t('stats.income'), r.income, 1), line(t('stats.expense'), r.expense, -1), line(t('stats.balance'), r.balance, 1, null, true));
    out.push(h('h3', { class: 'cmp-cats' }, t('cmp.byCat')), typeChips('cmpType', redraw));
    const rows = r[type + 'By'];
    if (!rows.length) out.push(h('div', { class: 'hint' }, t('cmp.empty')));
    for (const row of rows) {
      const c = catOf(row.id);
      out.push(line((c ? c.icon + ' ' : '') + catName(c), row, type === 'income' ? 1 : -1, () => openCategoryWindow(type, row.id, month)));
    }
    return out;
  });
}

function statsView() {
  const d = S.get();
  const sum = L.summarize(L.statTxs(d), state.month);
  const wrap = h('main', null, summaryBoxes(sum));
  // once any hours are written the line stays in its place (0 in an empty month): leafing through months moves nothing
  if (L.hoursOf(d.transactions, '') > 0) wrap.append(h('div', { class: 'workhours' }, h('span', null, t('stats.hours')), h('b', null, `${fmtNum(L.hoursOf(d.transactions, state.month))} ${t('journal.hours')}`)));
  const lim = d.settings.limit;
  if (lim.enabled && lim.amount > 0) {
    const st = L.limitStatus(sum.expense, lim.amount);
    const openIt = () => openLimitWindow(state.month);
    const card = h(
      'section',
      { class: 'card clickable', role: 'button', tabindex: '0', 'aria-label': t('limit.tapHint'), onclick: openIt, onkeydown: (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); openIt(); } } },
      h('h3', null, `${t('stats.limit')}: ${fmtBase(sum.expense)} / ${fmtBase(lim.amount)}`),
      h('div', { class: 'bar' + (st.exceeded ? ' over' : '') }, h('i', { 'data-w': Math.min(100, Math.round(st.ratio * 100)) })),
      h('div', { class: st.exceeded ? 'neg' : 'hint' }, st.exceeded ? t('stats.limitOver', { sum: fmtBase(st.over) }) : t('stats.limitLeft', { sum: fmtBase(L.round2(lim.amount - sum.expense)) }))
    );
    // only the month that is running can still be steered
    const each = !st.exceeded && state.month === L.monthKey(L.todayStr()) ? L.perDay(L.round2(lim.amount - sum.expense), L.todayStr()) : null;
    if (each) card.append(h('div', { class: 'perday' }, t('stats.limitPerDay', { sum: fmtBase(each.amount) })));
    const notes = d.limitNotes.filter((n) => n.month === state.month);
    if (notes.length) {
      card.append(h('h3', null, t('stats.limitNotes')));
      notes.forEach((n) => card.append(h('div', { class: 'note' }, h('small', null, new Date(n.ts).toLocaleDateString(I18N.locale())), n.text)));
    }
    card.append(h('div', { class: 'hint tap' }, t('limit.tapHint')));
    wrap.append(card);
    const fill = card.querySelector('.bar > i');
    fill.style.width = fill.getAttribute('data-w') + '%';
  }
  wrap.append(breakdownCard(t('stats.incomeBy'), sum.incomeBy, 'income'), breakdownCard(t('stats.expenseBy'), sum.expenseBy, 'expense'));
  if (L.statTxs(d).length) wrap.append(daysCard(), compareCard());
  wrap.append(...present([giftsCard()]));
  return wrap;
}
