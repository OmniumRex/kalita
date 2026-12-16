/* Калита (Kalita) — user interface. Regular payments (Plans tab): what comes again, "paid" opens the filled-in expense. */
'use strict';

const sortedPayments = () => S.get().regular.slice().sort((a, b) => (a.next < b.next ? -1 : a.next > b.next ? 1 : a.name.localeCompare(b.name)));
const duePayments = () => (S.get().settings.sections.payments ? sortedPayments().filter((r) => r.next <= L.todayStr()) : []);

/** "today", "in 3 days", "overdue by 2 days" */
function dueText(date) {
  const days = L.dayNumber(date) - L.dayNumber(L.todayStr());
  const n = Math.abs(days);
  const word = t('pay.days.' + new Intl.PluralRules(I18N.locale()).select(n), { n });
  return days === 0 ? t('pay.today') : t(days > 0 ? 'pay.in' : 'pay.late', { days: word });
}
const repeatText = (r) => t(r.every === 1 ? 'pay.every.' + r.unit : 'pay.everyN.' + r.unit, { n: r.every });

/** Moves a payment to its next date. */
function advancePayment(id) {
  const d = S.get();
  d.regular = d.regular.map((r) => (r.id === id ? { ...r, next: L.nextDue(r, r.next) } : r));
  S.save();
}

function payNow(item) {
  openForm(null, {
    type: 'expense',
    accountId: item.accountId || '',
    currency: item.currency,
    quiet: true,
    lines: [{ categoryId: item.categoryId, note: item.name, amount: item.amount }],
    onSaved: () => advancePayment(item.id),
  });
}

function openPaymentWindow(item) {
  const d = S.get();
  const today = L.todayStr();
  const f = item
    ? { name: item.name, amount: item.amount ? calcText(item.amount) : '', categoryId: item.categoryId, accountId: item.accountId || '', currency: item.currency, unit: item.unit, every: String(item.every), next: item.next }
    : { name: '', amount: '', categoryId: '', accountId: '', currency: base(), unit: 'month', every: '1', next: today };
  const start = JSON.stringify(f);
  const dirty = () => JSON.stringify(f) !== start;
  let err = '';
  /** The item as typed, or null with the message set. */
  function built() {
    const name = f.name.trim().slice(0, L.MAX_PLAN_NAME);
    const amount = f.amount.trim() === '' ? 0 : L.round2(readMoney(f.amount));
    const every = Number(f.every);
    err = !name ? t('pay.errName') : Number.isNaN(amount) ? t(L.isExpression(f.amount) ? 'calc.bad' : 'form.errAmount') : !Number.isInteger(every) || every < 1 || every > 36 ? t('pay.errEvery') : !L.isValidDate(f.next) ? t('form.errDate') : !item && d.regular.length >= L.MAX_REGULAR ? t('pay.errMany', { n: L.MAX_REGULAR }) : '';
    if (err) return null;
    // the day of month the payment keeps: a new date sets it, an untouched one keeps what it was (31 stays 31)
    const day = item && f.next === item.next ? item.day : Number(f.next.slice(8, 10));
    const acc = d.accounts.find((a) => a.id === f.accountId);
    const out = { id: item ? item.id : S.uid(), name, categoryId: f.categoryId, currency: acc ? acc.currency : f.currency, unit: f.unit, every, next: f.next, day };
    if (amount > 0) out.amount = amount;
    if (acc) out.accountId = acc.id;
    return out;
  }
  const store = (out) => {
    d.regular = item ? d.regular.map((r) => (r.id === item.id ? out : r)) : d.regular.concat(out);
    S.save();
  };
  function save(api) {
    const out = built();
    if (!out) return api.render();
    store(out);
    api.close();
    render();
    toast(t('pay.saved'));
  }

  openSheet(
    (api) => {
      const field = (label, control) => h('label', { class: 'field' }, h('span', null, label), control);
      const accounts = d.accounts.filter((a) => !a.archived || a.id === f.accountId);
      const acc = d.accounts.find((a) => a.id === f.accountId);
      return [
        h('div', { class: 'sheethead' }, h('h2', null, t(item ? 'pay.edit' : 'pay.new')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
        field(t('pay.name'), h('input', { type: 'text', maxlength: String(L.MAX_PLAN_NAME), 'data-key': 'pay-name', placeholder: t('pay.namePlaceholder'), value: f.name, oninput: (e) => { f.name = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
        h(
          'div',
          { class: 'row' },
          field(t('pay.amount'), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', 'data-key': 'pay-amount', placeholder: '0', value: f.amount, oninput: (e) => { f.amount = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
          field(t('form.currency'), h('select', { 'data-key': 'pay-currency', disabled: !!acc, onchange: (e) => { f.currency = e.target.value; } }, [...new Set([...curList(), f.currency])].map((c) => h('option', { value: c, selected: c === (acc ? acc.currency : f.currency) }, curLabel(c)))))
        ),
        field(t('form.category'), h('select', { 'data-key': 'pay-cat', onchange: (e) => { f.categoryId = e.target.value; } }, h('option', { value: '' }, t('shop.noCategory')), visibleCats('expense', [f.categoryId]).map((c) => h('option', { value: c.id, selected: c.id === f.categoryId }, `${c.icon} ${catName(c)}`)))),
        accounts.length
          ? field(t('form.account'), h('select', { 'data-key': 'pay-account', onchange: (e) => { f.accountId = e.target.value; api.render(); } }, h('option', { value: '', selected: !f.accountId }, accName(L.allAccounts(d)[0])), accounts.map((a) => h('option', { value: a.id, selected: a.id === f.accountId }, `${accName(a)} (${a.currency})`))))
          : null,
        h(
          'div',
          { class: 'row' },
          field(t('pay.everyField'), h('input', { type: 'text', inputmode: 'numeric', maxlength: '2', 'data-key': 'pay-every', value: f.every, oninput: (e) => { f.every = e.target.value; } })),
          field(t('pay.unit'), h('select', { 'data-key': 'pay-unit', onchange: (e) => { f.unit = e.target.value; } }, L.PERIODS.map((u) => h('option', { value: u, selected: u === f.unit }, t('pay.unit.' + u)))))
        ),
        field(t('pay.next'), h('input', { type: 'date', 'data-key': 'pay-next', value: f.next, onchange: (e) => { f.next = e.target.value; } })),
        err ? h('div', { class: 'err', role: 'alert' }, err) : null,
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
        h('button', { class: 'btn block paycal', type: 'button', onclick: () => {
          const out = built();
          if (!out) return api.render();
          download('kalita-payment.ics', L.paymentIcs({ item: out, today, summary: t('pay.icsTitle', { name: out.name }), description: t('pay.icsText') }), 'text/calendar;charset=utf-8');
          toast(t('settings.backupCalDone'));
        } }, t('settings.backupCal')),
        item
          ? [
              h('button', { class: 'btn block payskip', type: 'button', onclick: async () => {
                if (!(await confirmDialog(t('pay.skipConfirm', { date: longDay(L.nextDue(item, item.next)) }), t('pay.skip'), false))) return;
                advancePayment(item.id);
                api.close();
                render();
              } }, t('pay.skip')),
              h('button', { class: 'btn danger block paydelete', type: 'button', onclick: async () => {
                if (!(await confirmDialog(t('pay.deleteConfirm', { name: item.name }), t('common.delete'), true))) return;
                d.regular = d.regular.filter((r) => r.id !== item.id);
                S.save();
                api.close();
                render();
              } }, t('common.delete')),
            ]
          : null,
      ];
    },
    { onEsc: (api) => askDiscard(api, dirty()) }
  );
}

function paymentsCard() {
  const d = S.get();
  const today = L.todayStr();
  const card = h('section', { class: 'card payments' });
  const list = sortedPayments();
  const ahead = L.upcoming(d, today);
  if (list.length) {
    card.append(h('div', { class: 'planhead' }, h('span', null, t('pay.untilEnd')), h('b', { class: 'payahead' }, fmtBase(ahead.total))));
    if (ahead.unknown) card.append(h('div', { class: 'hint' }, t('pay.unknown', { n: ahead.unknown })));
  } else card.append(h('div', { class: 'empty' }, t('pay.empty')));
  for (const r of list) {
    const c = r.categoryId ? catOf(r.categoryId) : null;
    const late = r.next <= today;
    card.append(
      h(
        'div',
        { class: 'payrow' + (late ? ' late' : ''), 'data-pay': r.id },
        h('button', { class: 'payname', type: 'button', 'aria-label': t('shop.editOf', { name: r.name }), onclick: () => openPaymentWindow(r) },
          h('b', null, r.name),
          h('small', null, [r.amount ? fmt(r.amount, r.currency) : t('pay.noAmount'), c ? `${c.icon} ${catName(c)}` : '', repeatText(r)].filter(Boolean).join(' · ')),
          h('small', { class: 'paywhen' }, longDay(r.next) + ' · ' + dueText(r.next))),
        h('button', { class: 'btn small paydone' + (late ? ' primary' : ''), type: 'button', 'aria-label': t('pay.paidOf', { name: r.name }), onclick: () => payNow(r) }, t('pay.paid'))
      )
    );
  }
  card.append(h('button', { class: 'btn link addpay', type: 'button', onclick: () => openPaymentWindow(null) }, t('pay.add')));
  return card;
}

/** On the journal, when something is due: a quiet card, not a window that gets in the way. Null when nothing is. */
function dueBanner() {
  const d = S.get();
  const payments = duePayments();
  const debts = d.settings.sections.debts ? d.debts.filter((x) => x.due && x.due <= L.todayStr() && !L.debtStats(x).closed) : [];
  const names = payments.map((r) => r.name).concat(debts.map((x) => `${x.who} (${t('debt.title')})`));
  if (!names.length) return null;
  return h(
    'section',
    { class: 'card duebanner' },
    h('div', { class: 'duetext' }, h('b', null, t('pay.dueTitle')), h('small', null, names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : ''))),
    h('button', { class: 'btn small dueopen', type: 'button', onclick: () => { state.tab = 'plans'; state.plansTab = payments.length ? 'payments' : 'debts'; render(); scrollToTop(); } }, t('pay.open'))
  );
}
