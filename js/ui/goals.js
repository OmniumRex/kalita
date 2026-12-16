/* Калита (Kalita) — user interface. Savings goals. */
'use strict';

// ---------- savings goals (TZ 16v): marks on the money of an account, nothing moves ----------
const GOAL_ICONS = ['🎯', '💻', '📱', '📺', '🎮', '📷', '🚗', '🏍️', '🚲', '✈️', '🏖️', '🏕️', '🏠', '🛋️', '🔨', '🛠️', '🎓', '🦷', '👓', '💍', '👶', '🐶', '🎁', '🛟'];

const goalCurrency = (g) => (accountById(g.accountId) || { currency: base() }).currency;

function goalBar(g, st) {
  const fill = h('i');
  fill.style.setProperty('width', Math.min(100, Math.round(st.ratio * 100)) + '%');
  const bar = h('div', { class: 'bar gbar', cvar: g.color }, fill);
  return bar;
}

/** "45% · 550 left · 275 a month until 1 June" */
function goalNote(g, st, cur) {
  const out = [Math.floor(st.ratio * 100) + '%'];
  out.push(st.done ? t('goals.done') : t('goals.left', { sum: walletMoney(st.left, cur) }));
  if (st.perMonth) out.push(t('goals.perMonth', { sum: walletMoney(st.perMonth, cur), date: longDate(g.deadline) }));
  if (st.overdue) out.push(t('goals.overdue', { date: longDate(g.deadline) }));
  return out.join(' · ');
}

function goalsCard() {
  const d = S.get();
  const add = h('button', { class: 'btn link addgoal', type: 'button', onclick: () => openGoalEditor(null) }, t('goals.add'));
  if (!d.goals.length) return add;
  const card = h('section', { class: 'card goals' }, h('h3', null, t('goals.title')));
  const row = (g) => {
    const st = L.goalStats(g, L.todayStr());
    const cur = goalCurrency(g);
    return h(
      'button',
      { class: 'goal' + (g.archived ? ' arch' : ''), type: 'button', 'data-goal': g.id, onclick: () => openGoalWindow(g.id) },
      h('span', { class: 'ghead' }, h('span', { class: 'accic', 'aria-hidden': 'true' }, g.icon), h('span', { class: 'accname' }, h('b', null, g.name), d.accounts.length ? h('small', null, accName(accountById(g.accountId))) : null), h('span', { class: 'accamt' }, h('b', null, walletMoney(st.saved, cur)), h('small', null, '/ ' + walletMoney(g.target, cur)))),
      goalBar(g, st),
      h('span', { class: 'gnote' + (st.overdue ? ' neg' : '') }, goalNote(g, st, cur))
    );
  };
  d.goals.filter((g) => !g.archived).forEach((g) => card.append(row(g)));
  card.append(add);
  const put = d.goals.filter((g) => g.archived);
  if (put.length) {
    card.append(h('button', { class: 'btn small', type: 'button', 'aria-expanded': state.goalArchive ? 'true' : 'false', onclick: () => { state.goalArchive = !state.goalArchive; render(); } }, t('goals.archiveList', { n: put.length })));
    if (state.goalArchive) put.forEach((g) => card.append(row(g)));
  }
  return card;
}

/** One goal: progress, "set aside" / "take back", the history of both, and what can be done with the goal. */
function openGoalWindow(id) {
  const d = S.get();
  const f = { amount: '', date: L.todayStr() };
  let err = '';

  async function move(api, g, sign) {
    const cur = goalCurrency(g);
    const amount = L.round2(readMoney(f.amount));
    const saved = L.goalSaved(g);
    err = !(amount > 0) ? t(L.isExpression(f.amount) && Number.isNaN(amount) ? 'calc.bad' : 'err.positive') : !L.isValidDate(f.date) ? t('form.errDate') : sign < 0 && amount > saved ? t('goals.errTake', { sum: fmt(saved, cur) }) : g.contributions.length >= L.MAX_GOAL_MOVES ? t('goals.errFull') : '';
    if (err) return api.render();
    if (sign > 0) {
      const free = L.walletSummary(d).rows.find((r) => r.account.id === g.accountId).free;
      // a warning, not a ban: the money may be on its way
      if (amount > free && !(await confirmDialog(t('goals.overFree', { sum: walletMoney(free, cur) }), t('goals.put'), false))) return;
    }
    S.saveGoal({ ...g, contributions: g.contributions.concat({ date: f.date, amount: sign * amount }) });
    f.amount = '';
    render();
    api.render();
    toast(t(sign > 0 ? 'goals.putDone' : 'goals.takeDone'));
  }

  openSheet(
    (api) => {
      const g = d.goals.find((x) => x.id === id);
      const cur = goalCurrency(g);
      const st = L.goalStats(g, L.todayStr());
      const free = L.walletSummary(d).rows.find((r) => r.account.id === g.accountId).free;
      const out = [
        h('div', { class: 'sheethead' }, h('h2', null, g.icon + ' ' + g.name), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, f.amount.trim() !== '') }, '✕')),
        h('div', { class: 'gsum' }, h('b', null, walletMoney(st.saved, cur)), h('span', null, ' / ' + walletMoney(g.target, cur))),
        goalBar(g, st),
        h('div', { class: 'hint gnote' + (st.overdue ? ' neg' : '') }, goalNote(g, st, cur)),
        h('div', { class: 'hint gfree' + (free < 0 && !walletHidden() ? ' neg' : '') }, (d.accounts.length ? accName(accountById(g.accountId)) + ' · ' : '') + t('goals.freeOn', { sum: walletMoney(free, cur) })),
      ];
      if (!g.archived) {
        out.push(
          h(
            'div',
            { class: 'row' },
            h('label', { class: 'field' }, h('span', null, `${t('form.amount')} (${cur})`), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', enterkeyhint: 'done', placeholder: '0', 'data-key': 'goal-amount', value: f.amount, oninput: (e) => { f.amount = e.target.value; }, onkeydown: enterSaves(() => move(api, g, 1)) })),
            h('label', { class: 'field' }, h('span', null, t('form.date')), h('input', { type: 'date', value: f.date, 'data-key': 'goal-date', onchange: (e) => { f.date = e.target.value; } }))
          ),
          h('div', { class: 'actions' }, h('button', { class: 'btn gtake', type: 'button', onclick: () => move(api, g, -1) }, t('goals.take')), h('button', { class: 'btn primary gput', type: 'button', onclick: () => move(api, g, 1) }, t('goals.put'))),
          h('div', { class: 'hint' }, t('goals.hint'))
        );
      }
      if (err) out.push(h('div', { class: 'err', role: 'alert' }, err));
      if (g.contributions.length) {
        out.push(h('h3', { class: 'ghist' }, t('goals.history')));
        g.contributions
          .map((c, i) => ({ c, i }))
          .sort((a, b) => (a.c.date === b.c.date ? b.i - a.i : a.c.date < b.c.date ? 1 : -1))
          .forEach(({ c, i }) => {
            const sum = (c.amount > 0 ? '+' : '−') + walletMoney(Math.abs(c.amount), cur);
            out.push(
              h(
                'div',
                { class: 'gmove' },
                h('span', null, longDate(c.date)),
                h('b', { class: c.amount > 0 ? 'pos' : 'neg' }, sum),
                h('button', { class: 'mini', type: 'button', 'aria-label': t('goals.removeMoveLabel', { date: longDate(c.date) }), onclick: async () => {
                  if (!(await confirmDialog(t('goals.removeMove', { sum, date: longDate(c.date) }), t('common.delete'), true))) return;
                  S.saveGoal({ ...g, contributions: g.contributions.filter((_, k) => k !== i) });
                  render();
                  api.render();
                } }, '✕')
              )
            );
          });
      }
      const act = (cls, label, onclick) => h('button', { class: 'btn block ' + cls, type: 'button', onclick }, label);
      if (st.saved > 0 && !g.archived) {
        out.push(act('gspend', t('goals.spend'), () => {
          api.close();
          openForm(null, { type: 'expense', accountId: g.accountId, lines: [{ amount: st.saved, note: g.name }], onSaved: () => S.saveGoal({ ...g, archived: true }) });
        }));
      }
      out.push(act('gedit', t('goals.editButton'), () => { api.close(); openGoalEditor(g); }));
      out.push(act('garch', t(g.archived ? 'goals.restore' : 'goals.archive'), () => {
        const acc = accountById(g.accountId);
        if (g.archived && acc.archived) return toast(t('goals.accountFirst', { name: accName(acc) }));
        S.saveGoal({ ...g, archived: !g.archived });
        api.close();
        render();
      }));
      out.push(act('danger gdelete', t('goals.delete'), async () => {
        if (!(await confirmDialog(t('goals.deleteConfirm', { name: g.name }), t('common.delete'), true))) return;
        S.deleteGoal(g.id);
        api.close();
        render();
      }));
      return out;
    },
    { onEsc: (api) => askDiscard(api, f.amount.trim() !== '') }
  );
}

/** New goal (null) or its name, target, account, deadline and look. */
/** `preset` (only for a new goal) = { name, target, onSaved }: from a shopping item. */
function openGoalEditor(old, preset) {
  const d = S.get();
  const open = L.allAccounts(d).filter((a) => !a.archived || (old && a.id === old.accountId));
  // money already set aside is in the account's currency: it may only move to an account with the same one
  const list = old && old.contributions.length ? open.filter((a) => a.currency === goalCurrency(old)) : open;
  const preferred = list.some((a) => a.id === state.walletAccount) ? state.walletAccount : (list.find((a) => a.type === 'savings') || list[0]).id;
  const f = old
    ? { name: old.name, target: calcText(old.target), accountId: old.accountId, deadline: old.deadline, icon: old.icon, color: old.color }
    : { name: (preset && preset.name) || '', target: (preset && preset.target) || '', accountId: preferred, deadline: '', icon: '🎯', color: PALETTE[0] };
  const start = JSON.stringify(f);
  const dirty = () => JSON.stringify(f) !== start;
  let err = '';

  function save(api) {
    const name = f.name.trim().slice(0, L.MAX_ACCOUNT_NAME);
    const target = L.round2(readMoney(f.target));
    err = !name ? t('goals.errName') : !(target > 0) ? t('goals.errTarget') : !old && d.goals.length >= L.MAX_GOALS ? t('goals.errMany', { n: L.MAX_GOALS }) : '';
    if (err) return api.render();
    S.saveGoal({ id: old ? old.id : S.uid(), name, target, accountId: f.accountId, deadline: L.isValidDate(f.deadline) ? f.deadline : '', icon: firstGrapheme(f.icon) || '🎯', color: f.color, archived: old ? old.archived : false, contributions: old ? old.contributions : [] });
    api.close();
    if (preset && preset.onSaved) preset.onSaved();
    render();
    toast(t(preset ? 'goals.savedToWallet' : 'goals.saved'));
  }

  openSheet(
    (api) => {
      const iconInput = h('input', { type: 'text', maxlength: '8', 'data-key': 'goal-icon', value: f.icon, oninput: (e) => { f.icon = e.target.value; } });
      const cur = (list.find((a) => a.id === f.accountId) || list[0]).currency;
      return [
        h('div', { class: 'sheethead' }, h('h2', null, t(old ? 'goals.edit' : 'goals.new')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
        h('label', { class: 'field' }, h('span', null, t('goals.name')), h('input', { type: 'text', maxlength: String(L.MAX_ACCOUNT_NAME), 'data-key': 'goal-name', placeholder: t('goals.namePlaceholder'), value: f.name, oninput: (e) => { f.name = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
        d.accounts.length
          ? h('label', { class: 'field' }, h('span', null, t('goals.account')), h('select', { 'data-key': 'goal-account', onchange: (e) => { f.accountId = e.target.value; api.render(); } }, list.map((a) => h('option', { value: a.id, selected: a.id === f.accountId }, `${accName(a)} (${a.currency})`))))
          : null,
        h('label', { class: 'field' }, h('span', null, t('goals.target', { cur })), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', enterkeyhint: 'done', 'data-key': 'goal-target', placeholder: '0', value: f.target, oninput: (e) => { f.target = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
        h('label', { class: 'field' }, h('span', null, t('goals.deadline')), h('input', { type: 'date', value: f.deadline, 'data-key': 'goal-deadline', onchange: (e) => { f.deadline = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, t('settings.catIcon')), iconInput),
        h('div', { class: 'emojis' }, GOAL_ICONS.map((e) => h('button', { class: 'emoji', type: 'button', onclick: () => { f.icon = e; iconInput.value = e; } }, e))),
        h('div', { class: 'field' }, h('span', null, t('settings.catColor'))),
        h('div', { class: 'swatches' }, PALETTE.map((c) => h('button', { class: 'swatch', type: 'button', cvar: c, 'aria-label': c, 'aria-pressed': f.color === c ? 'true' : 'false', onclick: () => { f.color = c; api.render(); } }))),
        err ? h('div', { class: 'err', role: 'alert' }, err) : null,
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
      ];
    },
    { onEsc: (api) => askDiscard(api, dirty()) }
  );
}
