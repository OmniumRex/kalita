/* Калита (Kalita) — user interface. Accounts and transfers between them. */
'use strict';

/** New transfer (null) or an existing one. Money moves between two accounts: it is not earned and not spent. */
function openTransferWindow(old) {
  const d = S.get();
  const list = L.allAccounts(d).filter((a) => !a.archived || (old && (a.id === old.from || a.id === old.to)));
  const preferred = list.some((a) => a.id === state.walletAccount) ? state.walletAccount : L.MAIN;
  const f = old
    ? { date: old.date, time: old.time || '', from: old.from, to: old.to, amount: calcText(old.amount), received: calcText(old.received), note: old.note, photos: (old.photos || []).slice() }
    : { date: L.todayStr(), time: L.nowTime(), from: preferred, to: '', amount: '', received: '', note: '', photos: [] };
  const pending = new Set(); // photos added in this window
  if (!old) {
    const others = list.filter((a) => a.id !== preferred);
    const sameMoney = list.find((a) => a.id === preferred).currency;
    f.to = (others.find((a) => a.currency === sameMoney) || others[0]).id; // the simplest transfer first: one currency, one amount
  }
  const start = JSON.stringify(f);
  let err = '';
  let rateEl = null;
  const nbu = {};
  const curOf = (id) => list.find((a) => a.id === id).currency;
  const two = () => curOf(f.from) !== curOf(f.to);

  /** "1 USD = 42 UAH", worked out from the two amounts, so a typo is visible at once. */
  function updateRate() {
    if (!rateEl) return;
    const out = readMoney(f.amount);
    const got = readMoney(f.received);
    let text = '';
    if (two() && out > 0 && got > 0) {
      // shown the natural way round: one unit of the foreign currency in the base one
      const [one, other, r] = curOf(f.from) === base() ? [curOf(f.to), curOf(f.from), out / got] : [curOf(f.from), curOf(f.to), got / out];
      text = t('wallet.rateLine', { cur: one, base: other, rate: fmtRate(r) });
    }
    rateEl.textContent = text;
  }

  const dirty = () => JSON.stringify(f) !== start;
  function save(api) {
    const amount = L.round2(readMoney(f.amount));
    const received = two() ? L.round2(readMoney(f.received)) : amount;
    err = !L.isValidDate(f.date) ? t('form.errDate') : f.from === f.to ? t('transfer.errSame') : !(amount > 0) ? t(L.isExpression(f.amount) && Number.isNaN(amount) ? 'calc.bad' : 'err.positive') : !(received > 0) ? t('transfer.errReceived', { cur: curOf(f.to) }) : '';
    if (err) {
      api.render();
      const missing = api.el.querySelector(`[data-key="tr-${amount > 0 ? 'received' : 'amount'}"]`);
      if (missing) missing.focus();
      return;
    }
    const transfer = { id: old ? old.id : S.uid(), date: f.date, from: f.from, to: f.to, amount, received, note: f.note.trim(), createdAt: old ? old.createdAt : Date.now() };
    if (f.photos.length) transfer.photos = f.photos.slice();
    if (L.isValidTime(f.time)) transfer.time = f.time;
    S.saveTransfer(transfer);
    state.month = L.monthKey(f.date);
    api.close();
    render();
    toast(t('transfer.saved'));
  }

  openSheet(
    (api) => {
      const select = (key, label) =>
        h(
          'label',
          { class: 'field' },
          h('span', null, label),
          h(
            'select',
            {
              'data-key': 'tr-' + key,
              onchange: (e) => {
                const other = key === 'from' ? 'to' : 'from';
                if (e.target.value === f[other]) f[other] = f[key]; // picking the other side's account swaps them
                f[key] = e.target.value;
                nbu.text = ''; // what the bank said was about other currencies
                api.render();
                const again = api.el.querySelector(`select[data-key="tr-${key}"]`);
                if (again) again.focus();
              },
            },
            list.map((a) => h('option', { value: a.id, selected: a.id === f[key] }, `${accName(a)} (${a.currency})`))
          )
        );
      // Enter on "sent" while "received" is still empty goes there instead of complaining
      const onEnter = (key) => enterSaves(() => {
        const next = key === 'amount' && two() && f.received.trim() === '' ? api.el.querySelector('[data-key="tr-received"]') : null;
        if (next) next.focus();
        else save(api);
      });
      const money = (key, label) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', enterkeyhint: key === 'amount' && two() && S.get().settings.enterMode !== 'ctrl' ? 'next' : 'done', placeholder: '0', 'data-key': 'tr-' + key, value: f[key], oninput: (e) => { f[key] = e.target.value; updateRate(); }, onkeydown: onEnter(key) }));
      // a starting figure from the official rate; an exchange office gives its own, so the field stays yours to correct
      const byBank = () =>
        nbuButton(
          () => (readMoney(f.amount) > 0 ? { cur: curOf(f.from), into: curOf(f.to), date: f.date } : { error: t('transfer.amountFirst') }),
          nbu,
          (rate) => {
            f.received = calcText(L.round2(readMoney(f.amount) * rate));
            const field = api.el.querySelector('[data-key="tr-received"]');
            if (field) field.value = f.received;
            updateRate();
            return t('transfer.byBank', { date: longDay(f.date), bank: bankName(rateSource()) });
          },
          true
        ).el;
      rateEl = h('div', { class: 'hint trrate', role: 'status' });
      queueMicrotask(updateRate);
      return [
        h('div', { class: 'sheethead' }, h('h2', null, t(old ? 'transfer.edit' : 'transfer.new')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
        h('div', { class: 'whenrow' }, h('label', { class: 'field' }, h('span', null, t('form.date')), h('input', { type: 'date', value: f.date, onchange: (e) => { f.date = e.target.value; } })), timeField(f)),
        select('from', t('transfer.from')),
        select('to', t('transfer.to')),
        ...(two()
          ? [money('amount', t('transfer.sent', { cur: curOf(f.from) })), money('received', t('transfer.received', { cur: curOf(f.to) })), rateEl, byBank()]
          : [money('amount', `${t('form.amount')} (${curOf(f.from)})`)]),
        h('label', { class: 'field' }, h('span', null, t('form.note')), h('input', { type: 'text', maxlength: '500', 'data-key': 'tr-note', value: f.note, oninput: (e) => { f.note = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
        photoStrip(api, f, pending),
        h('div', { class: 'hint' }, t('transfer.hint')),
        err ? h('div', { class: 'err', role: 'alert' }, err) : null,
        h(
          'div',
          { class: 'actions' },
          old
            ? h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (!(await confirmDialog(t('transfer.deleteConfirm'), t('common.delete'), true))) return; S.deleteTransfer(old.id); api.close(); render(); } }, t('common.delete'))
            : null,
          h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))
        ),
      ];
    },
    // whatever the way out: what is not saved in the data goes, what is saved stays
    { onEsc: (api) => askDiscard(api, dirty()), onClose: () => deleteUnused([...pending, ...((old && old.photos) || [])]) }
  );
}

// ---------- accounts (TZ 16b) ----------
const accName = (a) => a.name || t('account.main');

const accIcon = (a) => (a.type === 'savings' ? '🏦' : a.id === L.MAIN ? '👛' : '💳');

/** New account (id null), the main one (only name and opening balance) or an extra one. */
function openAccountWindow(id) {
  const d = S.get();
  const isMain = id === L.MAIN;
  const old = id ? L.allAccounts(d).find((a) => a.id === id) : null;
  const used = !!old && !isMain && L.accountUsed(d, id);
  const f = {
    name: old ? old.name : '',
    type: old ? old.type : 'regular',
    currency: old ? old.currency : base(),
    opening: old && old.opening ? calcText(old.opening) : '',
  };
  const start = JSON.stringify(f);
  let err = '';

  function save(api) {
    const name = f.name.trim().slice(0, L.MAX_ACCOUNT_NAME);
    const opening = L.parseMoney(f.opening.trim() === '' ? '0' : L.ungroup(f.opening, I18N.getLang()));
    err = Number.isNaN(opening) ? t('wallet.errNumber') : !name && !isMain ? t('account.errName') : !old && d.accounts.length >= L.MAX_ACCOUNTS ? t('account.errMany', { n: L.MAX_ACCOUNTS }) : '';
    if (err) return api.render();
    if (isMain) {
      d.settings.mainName = name;
      d.settings.openingBalance = opening;
      d.settings.walletIntroSeen = true;
      S.save();
    } else {
      S.saveAccount({ id: old ? old.id : S.uid(), name, type: f.type, currency: f.currency, opening, archived: old ? old.archived : false });
    }
    api.close();
    render();
    toast(t('account.saved'));
  }

  function currencyField(api) {
    if (used) return h('div', { class: 'field' }, h('span', null, t('form.currency') + ': ' + curLabel(f.currency)), h('div', { class: 'hint' }, t('account.locked')));
    return h(
      'label',
      { class: 'field' },
      h('span', null, t('form.currency')),
      h(
        'select',
        {
          'data-key': 'acc-currency',
          onchange: (e) => {
            if (e.target.value === '__other') {
              e.target.value = f.currency;
              otherCurrencyDialog((code) => { f.currency = code; api.render(); });
              return;
            }
            f.currency = e.target.value;
          },
        },
        [...new Set([...curList(), f.currency])].map((c) => h('option', { value: c, selected: c === f.currency }, curLabel(c))).concat(h('option', { value: '__other' }, t('cur.other')))
      )
    );
  }

  function removeButtons(api) {
    if (!old || isMain) return null;
    if (old.archived) return h('button', { class: 'btn block', type: 'button', onclick: () => { S.saveAccount({ ...old, archived: false }); api.close(); render(); } }, t('account.unarchive'));
    if (!used) {
      return h('button', { class: 'btn danger block', type: 'button', onclick: async () => {
        if (!(await confirmDialog(t('account.deleteConfirm', { name: accName(old) }), t('common.delete'), true))) return;
        S.deleteAccount(old.id);
        api.close();
        render();
      } }, t('account.delete'));
    }
    // money must never drop out of sight: only an empty account can be put away
    const empty = L.walletSummary(d).rows.find((r) => r.account.id === old.id).balance === 0;
    const goals = d.goals.some((g) => g.accountId === old.id && !g.archived);
    return h(
      'div',
      null,
      h('button', { class: 'btn block', type: 'button', disabled: !empty || goals, onclick: () => {
        if (d.settings.lastAccountId === old.id) d.settings.lastAccountId = '';
        S.saveAccount({ ...old, archived: true });
        api.close();
        render();
        toast(t('account.archivedToast'));
      } }, t('account.archive')),
      h('div', { class: 'hint' }, t(goals ? 'account.archiveGoals' : empty ? 'account.archiveHint' : 'account.archiveBalance'))
    );
  }

  openSheet(
    (api) => [
      h('div', { class: 'sheethead' }, h('h2', null, t(old ? 'account.edit' : 'account.new')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, JSON.stringify(f) !== start) }, '✕')),
      h('label', { class: 'field' }, h('span', null, t('account.name')), h('input', { type: 'text', maxlength: String(L.MAX_ACCOUNT_NAME), 'data-key': 'acc-name', placeholder: isMain ? t('account.main') : t('account.namePlaceholder'), value: f.name, oninput: (e) => { f.name = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
      isMain
        ? h('div', { class: 'hint' }, t('account.mainHint', { cur: base() }))
        : h(
            'div',
            null,
            h('div', { class: 'seg' }, L.ACCOUNT_TYPES.map((k) => h('button', { type: 'button', 'data-type': k, 'aria-pressed': f.type === k ? 'true' : 'false', onclick: () => { f.type = k; api.render(); } }, t('account.type.' + k)))),
            currencyField(api)
          ),
      signedInput(f, 'opening', t('account.opening'), enterSaves(() => save(api))),
      err ? h('div', { class: 'err', role: 'alert' }, err) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
      removeButtons(api),
    ],
    { onEsc: (api) => askDiscard(api, JSON.stringify(f) !== start) }
  );
}

/** The rate the wallet uses for one currency, typed by hand. It holds until a newer entry or transfer brings another. */
function openRateWindow(cur) {
  const d = S.get();
  const now = L.currentRate(d, cur);
  const f = { rate: now ? String(Number(now.rate.toPrecision(8))).replace('.', ',') : '' };
  const start = f.rate;
  let err = '';
  const nbu = {};
  function save(api) {
    const rate = L.parseNum(f.rate);
    if (!(rate > 0)) {
      err = t('form.errRate');
      return api.render();
    }
    d.settings.walletRates[cur] = { rate, date: L.todayStr(), ts: Date.now() };
    S.save();
    api.close();
    render();
  }
  openSheet(
    (api) => {
      const rateInput = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', 'data-key': 'acc-rate', placeholder: '0', value: f.rate, oninput: (e) => { f.rate = e.target.value; button.say(''); }, onkeydown: enterSaves(() => save(api)) });
      const button = nbuButton(() => ({ cur, date: L.todayStr() }), nbu, (rate) => { f.rate = rateInput.value = String(rate).replace('.', ','); });
      return [
      h('div', { class: 'sheethead' }, h('h2', null, t('wallet.rateTitle', { cur })), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, f.rate !== start) }, '✕')),
      h('label', { class: 'field' }, h('span', null, t('form.fx', { cur, base: base() })), rateInput),
      button.el,
      h('div', { class: 'hint' }, t('wallet.rateHint')),
      err ? h('div', { class: 'err', role: 'alert' }, err) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
      ];
    },
    { small: true, onEsc: (api) => askDiscard(api, f.rate !== start) }
  );
}

/** The list of accounts on the wallet tab; a tap on one shows only it on the balance chart. */
function accountsCard(sum) {
  const shown = sum.rows.filter((r) => !r.account.archived || r.balance !== 0); // an archived one with money is never hidden
  const several = shown.length > 1;
  const put = sum.rows.filter((r) => r.account.archived && r.balance === 0);
  const add = h('button', { class: 'btn link addacc', type: 'button', onclick: () => openAccountWindow(null) }, t('wallet.addAccount'));
  if (!several && !put.length) return add; // with one account the wallet looks as before, plus this button
  const card = h('section', { class: 'card accounts' }, h('h3', null, t('wallet.accounts')));
  if (several) {
    for (const r of shown) {
      const a = r.account;
      const foreign = a.currency !== base();
      card.append(
        h(
          'div',
          { class: 'accrow', 'data-acc': a.id },
          h(
            'button',
            { class: 'accpick', type: 'button', 'aria-pressed': state.walletAccount === a.id ? 'true' : 'false', onclick: () => { state.walletAccount = state.walletAccount === a.id ? '' : a.id; render(); } },
            h('span', { class: 'accic', 'aria-hidden': 'true' }, accIcon(a)),
            h('span', { class: 'accname' }, h('b', null, accName(a)), h('small', null, t('account.type.' + a.type) + ' · ' + a.currency + (a.archived ? ' · ' + t('account.archived') : ''))),
            h('span', { class: 'accamt' }, h('b', { class: !walletHidden() && r.balance < 0 ? 'neg' : '' }, walletMoney(r.balance, a.currency)), foreign && r.inBase !== null ? h('small', null, '≈ ' + walletMoney(r.inBase)) : null, r.reserved > 0 ? h('small', { class: 'afree' }, t('goals.freeShort', { sum: walletMoney(r.free, a.currency) })) : null)
          ),
          h('button', { class: 'mini', type: 'button', 'aria-label': t('account.editOf', { name: accName(a) }), onclick: () => openAccountWindow(a.id) }, '✎')
        )
      );
    }
    const curs = [...new Set(shown.map((r) => r.account.currency).filter((c) => c !== base()))];
    for (const c of curs) {
      const r = L.currentRate(S.get(), c);
      card.append(
        h(
          'div',
          { class: 'accrate' },
          h('span', { class: r ? 'hint' : 'err' }, r ? t('wallet.rateLine', { cur: c, rate: fmtRate(r.rate), base: base() }) : t('wallet.noRate', { cur: c }), r ? h('small', { class: 'ratewhen' }, r.source === 'record' ? t('wallet.rateFromRecords') : t('wallet.rateOn', { date: longDay(r.date) })) : null),
          h('button', { class: 'btn small', type: 'button', 'data-cur': c, onclick: () => openRateWindow(c) }, t(r ? 'wallet.rateChange' : 'wallet.rateSet'))
        )
      );
    }
  }
  const open = sum.rows.filter((r) => !r.account.archived);
  if (open.length > 1) card.append(h('button', { class: 'btn block dotransfer', type: 'button', onclick: () => openTransferWindow(null) }, '⇄ ' + t('transfer.title')));
  card.append(add);
  if (put.length) {
    card.append(h('button', { class: 'btn small', type: 'button', 'aria-expanded': state.walletArchive ? 'true' : 'false', onclick: () => { state.walletArchive = !state.walletArchive; render(); } }, t('account.archiveList', { n: put.length })));
    if (state.walletArchive) {
      for (const r of put) card.append(h('div', { class: 'accrow arch' }, h('span', { class: 'accname grow' }, h('b', null, accName(r.account))), h('button', { class: 'mini', type: 'button', 'aria-label': t('account.editOf', { name: accName(r.account) }), onclick: () => openAccountWindow(r.account.id) }, '✎')));
    }
  }
  return card;
}
