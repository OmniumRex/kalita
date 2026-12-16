/* Калита (Kalita) — user interface. Debts (Plans tab): who owes whom. The money moves on the account, it is not income or expense. */
'use strict';

const debtRowTitle = (m) => t(m.step === 'loan' ? 'debt.row.' + m.dir : m.dir === 'lent' ? 'debt.row.backToMe' : 'debt.row.backByMe', { who: m.who });

/** A repayment or a loan in the journal: grey like a transfer; the sign says which way the money went. */
function debtMoveRow(m) {
  const sign = m.sign > 0 ? '+' : '−';
  return h(
    'button',
    { class: 'post transfer debtmove', onclick: () => openDebtWindow(m.debtId) },
    h(
      'div',
      { class: 'line' },
      h('div', { class: 'dot' }, m.sign > 0 ? '↙' : '↗'),
      h('div', { class: 'mid' }, h('div', { class: 'name' }, debtRowTitle(m)), h('div', { class: 'sub' }, [m.time, t('debt.title'), m.note].filter(Boolean).join(' · '))),
      h('div', { class: 'amt' }, sign + fmt(m.amount, m.currency), m.accountId === L.MAIN && m.currency !== base() ? h('small', null, '≈ ' + fmtBase(L.round2(m.amount * m.rate))) : null)
    )
  );
}

/** A forgiven debt in the journal: how it is marked. */
const forgivenMark = (entry) => ({ ...entry, kind: 'forgiven', received: entry.amount });
function forgivenRow(e) {
  return h(
    'button',
    { class: 'post transfer forgiven', onclick: () => openDebtWindow(e.debtId) },
    h(
      'div',
      { class: 'line' },
      h('div', { class: 'dot' }, '○'),
      h('div', { class: 'mid' }, h('div', { class: 'name' }, `${t('debt.forgivenCat')}: ${e.note}`), h('div', { class: 'sub' }, t(e.type === 'expense' ? 'debt.forgivenAsExpense' : 'debt.forgivenAsIncome'))),
      h('div', { class: 'amt ' + (e.type === 'income' ? 'pos' : 'neg') }, (e.type === 'income' ? '+' : '−') + fmt(e.amount, e.currency))
    )
  );
}

/** Accounts a debt's money can go through: none, the main one (any currency), or one that holds this currency. */
function debtAccountSelect(f, currency, onChange) {
  const d = S.get();
  const list = d.accounts.filter((a) => (!a.archived || a.id === f.accountId) && (currency === null || a.currency === currency));
  return h(
    'label',
    { class: 'field' },
    h('span', null, t('debt.account')),
    h(
      'select',
      { 'data-key': 'debt-account', onchange: (e) => { f.accountId = e.target.value; onChange(); } },
      h('option', { value: '', selected: !f.accountId }, t('debt.noMoney')),
      h('option', { value: L.MAIN, selected: f.accountId === L.MAIN }, accName(L.allAccounts(d)[0])),
      list.map((a) => h('option', { value: a.id, selected: a.id === f.accountId }, `${accName(a)} (${a.currency})`))
    )
  );
}

/** Foreign money through the main account needs its rate, like an entry does. */
function debtRateField(f, currency, api) {
  if (f.accountId !== L.MAIN || currency === base()) return null;
  const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'data-key': 'debt-rate', placeholder: '0', value: f.rate, oninput: (e) => { f.rate = e.target.value; } });
  const button = nbuButton(() => ({ cur: currency, date: f.date }), f.nbu, (rate) => { f.rate = input.value = String(rate); });
  return [h('label', { class: 'field' }, h('span', null, t('form.fx', { cur: currency, base: base() })), input), button.el];
}
const rememberedRate = (currency) => {
  const last = S.get().settings.lastRates[currency];
  return last ? String(Number(last.toPrecision(8))) : '';
};

/** New debt (null) or the terms of an existing one. */
function openDebtEditor(old) {
  const d = S.get();
  const paid = old ? L.debtStats(old).paid : 0;
  const fixed = !!old && old.payments.length > 0; // repayments are in this currency: it may not change any more
  const f = old
    ? { dir: old.dir, who: old.who, amount: calcText(old.amount), currency: old.currency, accountId: old.accountId, rate: old.accountId === L.MAIN && old.currency !== base() ? String(old.rate) : '', date: old.date, time: old.time || '', due: old.due, note: old.note }
    : { dir: 'lent', who: '', amount: '', currency: base(), accountId: L.MAIN, rate: '', date: L.todayStr(), time: L.nowTime(), due: '', note: '' };
  const start = JSON.stringify(f);
  f.nbu = {};
  const dirty = () => JSON.stringify({ ...f, nbu: undefined }) !== start;
  let err = '';

  function save(api) {
    const who = f.who.trim().slice(0, L.MAX_PLAN_NAME);
    const amount = L.round2(readMoney(f.amount));
    const needsRate = f.accountId === L.MAIN && f.currency !== base();
    const rate = needsRate ? L.parseNum(f.rate) : 1;
    err = !who ? t('debt.errWho') : !(amount > 0) ? t(L.isExpression(f.amount) && Number.isNaN(amount) ? 'calc.bad' : 'err.positive') : old && amount < L.round2(paid + old.forgiven) ? t('debt.errLess', { sum: fmt(paid + old.forgiven, f.currency) }) : !(rate > 0) ? t('form.errRate') : !L.isValidDate(f.date) ? t('form.errDate') : !old && d.debts.length >= L.MAX_DEBTS ? t('debt.errMany', { n: L.MAX_DEBTS }) : '';
    if (err) return api.render();
    const out = { id: old ? old.id : S.uid(), who, dir: f.dir, amount, currency: f.currency, accountId: f.accountId, rate, date: f.date, due: L.isValidDate(f.due) ? f.due : '', note: f.note.trim(), forgiven: old ? old.forgiven : 0, createdAt: old ? old.createdAt : Date.now(), payments: old ? old.payments : [] };
    if (old && old.forgivenDate) out.forgivenDate = old.forgivenDate;
    if (old && old.forgivenRate) out.forgivenRate = old.forgivenRate;
    if (L.isValidTime(f.time)) out.time = f.time;
    if (needsRate) d.settings.lastRates[f.currency] = rate;
    S.saveDebt(out);
    state.month = L.monthKey(f.date);
    api.close();
    render();
    toast(t('debt.saved'));
  }

  openSheet(
    (api) => {
      const acc = d.accounts.find((a) => a.id === f.accountId);
      if (acc) f.currency = acc.currency;
      return [
        h('div', { class: 'sheethead' }, h('h2', null, t(old ? 'debt.edit' : 'debt.new')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
        h('div', { class: 'seg' }, L.DEBT_DIRS.map((k) => h('button', { type: 'button', 'data-dir': k, 'aria-pressed': f.dir === k ? 'true' : 'false', disabled: fixed, onclick: () => { f.dir = k; api.render(); } }, t('debt.dir.' + k)))),
        h('label', { class: 'field' }, h('span', null, t('debt.who')), h('input', { type: 'text', maxlength: String(L.MAX_PLAN_NAME), 'data-key': 'debt-who', placeholder: t('debt.whoPlaceholder'), value: f.who, oninput: (e) => { f.who = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
        h(
          'div',
          { class: 'row' },
          h('label', { class: 'field' }, h('span', null, t('form.amount')), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', 'data-key': 'debt-amount', placeholder: '0', value: f.amount, oninput: (e) => { f.amount = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
          h('label', { class: 'field' }, h('span', null, t('form.currency')), h('select', { 'data-key': 'debt-currency', disabled: !!acc || fixed, onchange: (e) => { f.currency = e.target.value; f.rate = rememberedRate(f.currency); f.nbu = {}; api.render(); } }, [...new Set([...curList(), f.currency])].map((c) => h('option', { value: c, selected: c === f.currency }, curLabel(c)))))
        ),
        debtAccountSelect(f, fixed ? f.currency : null, () => { const next = d.accounts.find((a) => a.id === f.accountId); if (next) f.currency = next.currency; if (!f.rate) f.rate = rememberedRate(f.currency); api.render(); }),
        debtRateField(f, f.currency, api),
        h('div', { class: 'whenrow' }, h('label', { class: 'field' }, h('span', null, t('form.date')), h('input', { type: 'date', 'data-key': 'debt-date', value: f.date, onchange: (e) => { f.date = e.target.value; } })), timeField(f)),
        h('label', { class: 'field' }, h('span', null, t('debt.due')), h('input', { type: 'date', 'data-key': 'debt-due', value: f.due, onchange: (e) => { f.due = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, t('form.note')), h('input', { type: 'text', maxlength: '500', 'data-key': 'debt-note', value: f.note, oninput: (e) => { f.note = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
        h('div', { class: 'hint' }, t('debt.hint')),
        err ? h('div', { class: 'err', role: 'alert' }, err) : null,
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
      ];
    },
    { onEsc: (api) => askDiscard(api, dirty()) }
  );
}

/** One debt: how much is left, "they paid back", the history, and what can be done with it. */
function openDebtWindow(id) {
  const d = S.get();
  const find = () => d.debts.find((x) => x.id === id);
  const first = find();
  const owed = L.debtStats(first).left;
  const f = { amount: owed ? calcText(owed) : '', accountId: first.accountId || L.MAIN, rate: first.currency !== base() ? rememberedRate(first.currency) || (first.rate !== 1 ? String(first.rate) : '') : '', date: L.todayStr(), time: L.nowTime(), note: '', nbu: {} };
  let touched = false;
  let err = '';

  function repay(api) {
    const debt = find();
    const { left } = L.debtStats(debt);
    const amount = L.round2(readMoney(f.amount));
    const needsRate = f.accountId === L.MAIN && debt.currency !== base();
    const rate = needsRate ? L.parseNum(f.rate) : 1;
    err = !(amount > 0) ? t(L.isExpression(f.amount) && Number.isNaN(amount) ? 'calc.bad' : 'err.positive') : amount > left ? t('debt.errOver', { sum: fmt(left, debt.currency) }) : !(rate > 0) ? t('form.errRate') : !L.isValidDate(f.date) ? t('form.errDate') : debt.payments.length >= L.MAX_DEBT_PAYMENTS ? t('goals.errFull') : '';
    if (err) return api.render();
    const payment = { id: S.uid(), date: f.date, amount, accountId: f.accountId, rate, createdAt: Date.now() };
    if (L.isValidTime(f.time)) payment.time = f.time;
    if (f.note.trim()) payment.note = f.note.trim().slice(0, 500);
    if (needsRate) d.settings.lastRates[debt.currency] = rate;
    S.saveDebt({ ...debt, payments: debt.payments.concat(payment) });
    const rest = L.debtStats(find()).left;
    f.amount = rest ? calcText(rest) : '';
    f.note = '';
    touched = false;
    render();
    api.render();
    toast(t(rest ? 'debt.partDone' : 'debt.closedToast'));
  }

  openSheet(
    (api) => {
      const debt = find();
      const st = L.debtStats(debt);
      const cur = debt.currency;
      const bar = h('i');
      bar.style.setProperty('width', Math.min(100, Math.round((100 * (debt.amount - st.left)) / debt.amount)) + '%');
      const out = [
        h('div', { class: 'sheethead' }, h('h2', null, debt.who), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, touched) }, '✕')),
        h('div', { class: 'hint' }, [t('debt.dir.' + debt.dir) + ': ' + fmt(debt.amount, cur), longDay(debt.date), debt.due ? t('debt.until', { date: longDay(debt.due) }) : '', debt.note].filter(Boolean).join(' · ')),
        h('div', { class: 'gsum' }, h('b', null, st.closed ? t('debt.closed') : fmt(st.left, cur)), st.closed ? null : h('span', null, ' ' + t('debt.left'))),
        h('div', { class: 'bar dbar' }, bar),
      ];
      if (!st.closed) {
        out.push(
          h('label', { class: 'field' }, h('span', null, `${t(debt.dir === 'lent' ? 'debt.gotBack' : 'debt.paidBack')} (${cur})`), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', 'data-key': 'repay-amount', value: f.amount, oninput: (e) => { f.amount = e.target.value; touched = true; }, onkeydown: enterSaves(() => repay(api)) })),
          debtAccountSelect(f, cur, () => api.render()),
          debtRateField(f, cur, api),
          h('div', { class: 'whenrow' }, h('label', { class: 'field' }, h('span', null, t('form.date')), h('input', { type: 'date', 'data-key': 'repay-date', value: f.date, onchange: (e) => { f.date = e.target.value; } })), timeField(f)),
          h('label', { class: 'field' }, h('span', null, t('form.note')), h('input', { type: 'text', maxlength: '500', 'data-key': 'repay-note', value: f.note, oninput: (e) => { f.note = e.target.value; touched = true; }, onkeydown: enterSaves(() => repay(api)) })),
          h('div', { class: 'actions' }, h('button', { class: 'btn primary repay', type: 'button', onclick: () => repay(api) }, t(debt.dir === 'lent' ? 'debt.recordBack' : 'debt.recordPaid')))
        );
      }
      if (err) out.push(h('div', { class: 'err', role: 'alert' }, err));
      if (debt.payments.length) {
        out.push(h('h3', { class: 'ghist' }, t('goals.history')));
        for (const p of debt.payments.slice().sort((a, b) => (a.date === b.date ? L.newerFirst(a, b) : a.date < b.date ? 1 : -1))) {
          out.push(
            h(
              'div',
              { class: 'gmove' },
              h('span', null, longDay(p.date), p.note ? h('small', null, p.note) : null),
              h('b', null, fmt(p.amount, cur)),
              h('button', { class: 'mini', type: 'button', 'aria-label': t('goals.removeMoveLabel', { date: longDay(p.date) }), onclick: async () => {
                if (!(await confirmDialog(t('debt.removePayment', { sum: fmt(p.amount, cur), date: longDay(p.date) }), t('common.delete'), true))) return;
                S.saveDebt({ ...find(), payments: find().payments.filter((x) => x.id !== p.id) });
                const rest = L.debtStats(find()).left;
                f.amount = rest ? calcText(rest) : '';
                render();
                api.render();
              } }, '✕')
            )
          );
        }
      }
      out.push(h('button', { class: 'btn block debtedit', type: 'button', onclick: () => { api.close(); openDebtEditor(find()); } }, t('debt.editButton')));
      if (!st.closed) {
        out.push(h('button', { class: 'btn block forgive', type: 'button', onclick: async () => {
          if (!(await confirmDialog(t(debt.dir === 'lent' ? 'debt.forgiveConfirm' : 'debt.writeOffConfirm', { sum: fmt(st.left, cur) }), t('debt.forgive'), false))) return;
          const now = find();
          const rate = now.currency === base() ? 1 : (L.currentRate(d, now.currency) || {}).rate || now.rate;
          S.saveDebt({ ...now, forgiven: L.round2(now.forgiven + L.debtStats(now).left), forgivenDate: L.todayStr(), forgivenRate: rate });
          f.amount = '';
          render();
          api.render();
        } }, t('debt.forgive')));
      }
      if (debt.forgiven > 0) {
        out.push(
          h('div', { class: 'hint forgivennote' }, t(debt.dir === 'lent' ? 'debt.forgivenNote' : 'debt.writtenOffNote', { sum: fmt(debt.forgiven, cur), date: longDay(debt.forgivenDate || debt.date) })),
          h('button', { class: 'btn block unforgive', type: 'button', onclick: () => {
            const { forgivenDate, forgivenRate, ...rest } = find();
            S.saveDebt({ ...rest, forgiven: 0 });
            f.amount = calcText(L.debtStats(find()).left);
            render();
            api.render();
          } }, t('debt.unforgive'))
        );
      }
      out.push(h('button', { class: 'btn danger block debtdelete', type: 'button', onclick: async () => {
        if (!(await confirmDialog(t('debt.deleteConfirm', { who: debt.who }), t('common.delete'), true))) return;
        S.deleteDebt(id);
        api.close();
        render();
      } }, t('debt.delete')));
      return out;
    },
    { onEsc: (api) => askDiscard(api, touched) }
  );
}

function debtsCard() {
  const d = S.get();
  const today = L.todayStr();
  const card = h('section', { class: 'card debts' });
  const totals = L.debtTotals(d);
  const open = d.debts.filter((x) => !L.debtStats(x).closed).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999') || b.createdAt - a.createdAt);
  const closed = d.debts.filter((x) => L.debtStats(x).closed);
  if (open.length) {
    card.append(h('div', { class: 'planhead' }, h('span', null, t('debt.toMe')), h('b', { class: 'owedtome' }, fmtBase(totals.toMe))));
    card.append(h('div', { class: 'planhead' }, h('span', null, t('debt.byMe')), h('b', { class: 'iowe' }, fmtBase(totals.byMe))));
    if (totals.unknown) card.append(h('div', { class: 'hint' }, t('debt.unknown', { n: totals.unknown })));
  } else card.append(h('div', { class: 'empty' }, t('debt.empty')));
  const row = (x) => {
    const st = L.debtStats(x);
    const late = !st.closed && !!x.due && x.due <= today;
    return h(
      'button',
      { class: 'debtrow' + (late ? ' late' : '') + (st.closed ? ' done' : ''), type: 'button', 'data-debt': x.id, onclick: () => openDebtWindow(x.id) },
      h('span', { class: 'payname' }, h('b', null, x.who), h('small', null, [t('debt.dir.' + x.dir), longDay(x.date), st.paid ? t('debt.repaidOf', { paid: fmt(st.paid, x.currency), all: fmt(x.amount, x.currency) }) : ''].filter(Boolean).join(' · ')), x.due && !st.closed ? h('small', { class: 'paywhen' }, t('debt.until', { date: longDay(x.due) }) + ' · ' + dueText(x.due)) : null),
      h('b', { class: 'debtleft' }, st.closed ? t('debt.closed') : fmt(st.left, x.currency))
    );
  };
  open.forEach((x) => card.append(row(x)));
  card.append(h('button', { class: 'btn link adddebt', type: 'button', onclick: () => openDebtEditor(null) }, t('debt.add')));
  if (closed.length) {
    card.append(h('button', { class: 'btn small closedtoggle', type: 'button', 'aria-expanded': state.closedOpen ? 'true' : 'false', onclick: () => { state.closedOpen = !state.closedOpen; render(); } }, t('debt.closedList', { n: closed.length })));
    if (state.closedOpen) closed.forEach((x) => card.append(row(x)));
  }
  return card;
}
