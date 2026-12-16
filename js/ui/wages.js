/* Калита (Kalita) — user interface. Wages paid later: what is earned and waiting, and writing off what will never come. */
'use strict';

// ---------- waiting pay (TZ 68) ----------
function openWageWindow() {
  /** Writes off the days dated up to today: a record of its own, so deleting it brings them back. */
  async function writeOff(g, win) {
    if (!(await confirmDialog(t('wage.writeoffConfirm', { sum: fmt(g.due, g.currency) }), t('wage.writeoffBtn'), true))) return;
    const ok = S.savePost({ postId: S.uid(), type: 'income', date: L.todayStr(), time: L.nowTime(), currency: g.currency, rate: L.currentRate(S.get(), g.currency).rate, accountId: '', lines: [{ categoryId: g.categoryId, kind: 'sum', amount: g.due, note: '', pay: 'writeoff' }] });
    render();
    win.render();
    if (ok) toast(t('wage.writtenOff'));
  }
  openSheet((win) => {
    const groups = L.waitingPay(S.get().transactions, L.todayStr());
    const out = [h('div', { class: 'sheethead' }, h('h2', null, t('wage.waiting')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => win.close() }, '✕'))];
    if (!groups.length) out.push(h('div', { class: 'empty' }, t('wage.none')));
    else out.push(h('p', { class: 'hint' }, t('wage.windowHint')));
    for (const g of groups) {
      const c = catOf(g.categoryId);
      out.push(
        h(
          'section',
          { class: 'card wagegroup' },
          h('div', { class: 'walrow' }, h('span', null, (c ? c.icon + ' ' : '') + catName(c)), h('b', null, fmt(g.total, g.currency))),
          g.items.map((it) => h('div', { class: 'walrow waititem' }, h('span', null, [dayLabelY(it.tx.date), it.tx.hours ? `${fmtNum(it.tx.hours)} ${t('journal.hours')}` : '', it.tx.note].filter(Boolean).join(' · ')), h('b', null, fmt(it.left, g.currency)))),
          h(
            'div',
            { class: 'openactions' }, // not "actions": e2e selectors such as '.actions .btn.primary' belong to the entry form
            h('button', { class: 'btn wagewriteoff', type: 'button', disabled: !g.due, onclick: () => writeOff(g, win) }, t('wage.writeoffBtn')),
            h('button', { class: 'btn primary wagepay', type: 'button', onclick: () => { win.close(); openForm(null, { type: 'income', quiet: true, currency: g.currency, lines: [{ categoryId: g.categoryId, kind: 'sum' }] }); } }, t('wage.record'))
          )
        )
      );
    }
    return out;
  }, { dismissible: true });
}
