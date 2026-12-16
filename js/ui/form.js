/* Калита (Kalita) — user interface. The window of a new or edited entry. */
'use strict';

// ---------- add / edit form ----------
/** The categories to offer, the usual ones first. */
const rankedCats = (type, extraIds) => L.rankCategories(visibleCats(type, extraIds), S.get().transactions, type, L.todayStr());
/** How many tiles are on show before "All": two rows of four, the last one being the button. */
const TILES = 7;

function newLine(type, d) {
  const cats = rankedCats(type);
  const c = cats[0];
  const ln = { id: S.uid(), categoryId: c ? c.id : '', kind: 'sum', qty: '', rate: '', hours: '', pay: '', amount: '', note: '', photos: [] };
  applyCatDefaults(ln, type, true);
  return ln;
}

function applyCatDefaults(ln, type, fresh) {
  const c = catOf(ln.categoryId);
  if (type !== 'income' || !c) {
    ln.kind = 'sum';
    ln.pay = '';
    return;
  }
  // a day rate is written down as "earned" evening after evening: the next new line starts the same way
  if (fresh) ln.pay = L.isPayroll(c) ? c.lastPay || '' : '';
  ln.kind = c.lastKind || 'sum';
  if (ln.kind !== 'sum') {
    ln.rate = c.rates && c.rates[ln.kind] != null ? calcText(c.rates[ln.kind]) : '';
    if (ln.kind === 'daily' && !ln.qty) ln.qty = '1';
  }
}

function formFromPost(p) {
  const cur = p.currency;
  return {
    postId: p.postId,
    type: p.type,
    date: p.date,
    time: p.lines[0].time || '', // '' stays '' : a time is never made up for an old entry
    currency: cur,
    rate: cur !== base() ? String(p.rate) : '',
    accountId: p.lines[0].accountId || '', // '' = the main account
    lines: p.lines.map((tx) => ({
      id: tx.id,
      categoryId: tx.categoryId,
      kind: tx.kind,
      qty: tx.kind === 'sum' ? '' : String(tx.qty),
      rate: tx.kind === 'sum' ? '' : calcText(tx.rate_in),
      amount: calcText(tx.amount),
      hours: tx.hours ? String(tx.hours) : '',
      pay: tx.pay || '',
      note: tx.note || '',
      photos: (tx.photos || []).slice(),
    })),
  };
}

/** `preset` (only for a new entry) = { type, accountId?, currency?, lines, onSaved? }: the window opens already filled in. */
function openForm(post, preset) {
  const d = S.get();
  const editing = !!post;
  const f = editing ? formFromPost(post) : { postId: null, type: d.settings.lastType, date: L.todayStr(), time: L.nowTime(), currency: base(), rate: '', accountId: '', lines: [] };
  if (!editing) f.lines.push(newLine(f.type, d));
  // Lines of the type that is NOT on screen are parked here, so switching Expense/Income never loses typed values.
  f.drafts = {};
  // photos: `pending` = added in this window (stored already, not saved with the entry yet), `orig` = the ones the entry had when opened
  f.pending = new Set();
  f.orig = new Set(L.photoIds(post ? post.lines : []));
  let err = '';
  let totalEl = null;
  let nbu = {}; // the last answer of the rate button: { text, date }
  let nbuSay = null;

  /** The extra account the form points at, or null for the main one (which takes any currency). */
  const formAccount = () => d.accounts.find((a) => a.id === f.accountId) || null;
  /** A rate belongs to a currency: a new currency never inherits the previous one's rate, it gets its own last one. */
  function setCurrency(c) {
    if (c === f.currency) return;
    const last = c === base() ? null : d.settings.lastRates[c]; // the last one really used, never the wallet's
    f.rate = last ? String(Number(last.toPrecision(8))) : '';
    f.currency = c;
    nbu = {}; // what the bank said was about the previous currency
  }
  function setAccount(id) {
    const was = formAccount();
    f.accountId = id === L.MAIN ? '' : id;
    const acc = formAccount();
    if (acc) setCurrency(acc.currency); // an extra account holds only its own currency
    else if (was) setCurrency(base()); // back on the main one: the currency the account forced must not stick
  }
  /** Which account (and, on the main one, which currency) a saved filling asks for. */
  function useAccountOf(saved) {
    const wanted = saved.anyAccount ? d.settings.lastAccountId : saved.accountId;
    const acc = d.accounts.find((a) => a.id === wanted && !a.archived);
    setAccount(acc ? acc.id : L.MAIN);
    if (!acc && saved.currency) setCurrency(saved.currency);
  }
  /** Puts the lines of a template or of a repeated entry into the window. */
  function fill(saved) {
    switchType(saved.type);
    f.lines = saved.lines.map((l) => filledLine(l, saved.type));
    if (saved.quiet) f.lines.forEach((ln) => { ln.touched = false; }); // nothing typed yet: closing asks nothing
    if (f.lines.some((ln) => ln.lost)) toast(t('tpl.catGone'));
    useAccountOf(saved);
    if (L.isValidDate(saved.date)) f.date = saved.date;
  }
  if (preset) fill(preset);
  else if (!editing && d.accounts.some((a) => a.id === d.settings.lastAccountId && !a.archived)) setAccount(d.settings.lastAccountId);

  function switchType(tp) {
    if (f.type === tp) return;
    f.drafts[f.type] = f.lines;
    f.type = tp;
    f.lines = f.drafts[tp] || [newLine(tp, d)];
    delete f.drafts[tp];
  }
  const draftsByType = () => ({ ...f.drafts, [f.type]: f.lines });
  // "filled" = the user typed something into the line (a prefilled rate alone does not count)
  const lineFilled = (ln) => !!ln.touched && ([ln.amount, ln.qty, ln.rate, ln.hours, ln.note].some((v) => String(v).trim() !== '') || ln.photos.length > 0);
  const hasFilled = (tp) => !!draftsByType()[tp] && draftsByType()[tp].some(lineFilled);

  function updateTotals() {
    let total = 0;
    for (const ln of f.lines) {
      const a = L.lineAmount(ln, I18N.getLang());
      if (ln._totalEl) ln._totalEl.textContent = Number.isNaN(a) ? '' : fmt(a, f.currency);
      if (!Number.isNaN(a)) total += a;
    }
    if (totalEl) totalEl.textContent = fmt(L.round2(total), f.currency);
  }

  function pickCurrency(api) {
    function choose(c) {
      setCurrency(c);
      pick.close();
      api.render();
    }
    const pick = openSheet(
      (pick) => [
        h('div', { class: 'sheethead' }, h('h2', null, t('form.currency')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => pick.close() }, '✕')),
        h(
          'div',
          { class: 'emojis' },
          curList()
            .map((c) =>
              h(
                'button',
                {
                  class: 'btn',
                  'aria-pressed': c === f.currency ? 'true' : 'false',
                  onclick: () => choose(c),
                },
                curLabel(c)
              )
            )
            .concat(h('button', { class: 'btn', onclick: () => otherCurrencyDialog(choose) }, t('cur.other')))
        ),
      ],
      { small: true, dismissible: true }
    );
  }

  /** Category tiles under the amount. With more than 8 of them the rare ones wait behind "All"; a chosen rare one takes the last place. */
  function categoryTiles(api, ln, idx, all) {
    let shown = all;
    if (all.length > TILES + 1 && !ln.allCats) {
      shown = all.slice(0, TILES);
      const chosen = all.find((x) => x.id === ln.categoryId);
      if (chosen && !shown.includes(chosen)) shown[TILES - 1] = chosen;
    }
    const again = (sel) => {
      api.render();
      // the window is rebuilt: a keyboard user stays where they were
      const el = api.el.querySelectorAll('.linecard')[idx];
      const back = el && el.querySelector(sel);
      if (back) back.focus({ preventScroll: true });
    };
    const choose = (x) => {
      const was = ln.categoryId;
      ln.categoryId = x.id;
      ln.allCats = false;
      applyCatDefaults(ln, f.type);
      // another category: its own habit for a new entry; a saved one keeps its mark while the category has them
      if (x.id !== was) ln.pay = f.type === 'income' && L.isPayroll(x) ? (editing ? ln.pay || '' : x.lastPay || '') : '';
      again(`[data-cat="${x.id}"]`);
    };
    // one Tab stop for the whole group (the chosen tile), arrows move inside it, like any set of radio buttons
    const stop = shown.some((x) => x.id === ln.categoryId) ? ln.categoryId : shown[0] && shown[0].id;
    const tiles = shown.map((x, i) =>
      h('button', { class: 'cattile', type: 'button', 'data-cat': x.id, tabindex: x.id === stop ? '0' : '-1', 'aria-pressed': x.id === ln.categoryId ? 'true' : 'false', onclick: () => choose(x), onkeydown: (e) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!step) return;
        e.preventDefault();
        choose(shown[L.cycle(shown.length, i, step)]);
      } }, h('span', { class: 'dot', cvar: x.color }, x.icon), h('span', { class: 'catname' }, catName(x))));
    if (all.length > TILES + 1) {
      tiles.push(h('button', { class: 'cattile allcats', type: 'button', 'aria-expanded': ln.allCats ? 'true' : 'false', onclick: () => { ln.allCats = !ln.allCats; again('.allcats'); } },
        h('span', { class: 'dot' }, ln.allCats ? '▴' : '⋯'), h('span', { class: 'catname' }, ln.allCats ? t('form.lessCats') : t('form.allCats', { n: all.length }))));
    }
    return h('div', { class: 'cattiles', role: 'group', 'aria-label': t('form.category') }, tiles.length ? tiles : h('div', { class: 'hint' }, t('form.errCategory')));
  }

  /** What the chosen kind of pay means for the money; for the wage itself, how much of what was earned it will pay off. */
  function wageHint(ln) {
    if (ln.pay === 'accrued') return t('wage.accruedHint');
    if (ln.pay === 'advance') return t('wage.advanceHint');
    const others = d.transactions.filter((x) => x.postId !== f.postId);
    const g = L.waitingPay(others, f.date).find((x) => x.categoryId === ln.categoryId && x.currency === f.currency);
    return g && g.due ? t('wage.coverHint', { sum: fmt(g.due, f.currency) }) : '';
  }
  function refreshWageHints() {
    for (const ln of f.lines) if (ln._wageHint) ln._wageHint.textContent = wageHint(ln);
  }
  /** "Wage / Earned / Advance" under the categories, for a category with wages paid later. */
  function wageRow(api, ln, idx) {
    ln._wageHint = null;
    if (ln.pay === 'writeoff') return [h('div', { class: 'hint wagehint' }, t('wage.writeoffHint'))];
    const row = h('div', { class: 'wagechips', role: 'group', 'aria-label': t('wage.kindLabel') },
      ['', 'accrued', 'advance'].map((k) => h('button', { class: 'chip', type: 'button', 'data-pay': k || 'wage', 'aria-pressed': (ln.pay || '') === k ? 'true' : 'false', onclick: () => {
        ln.pay = k;
        api.render();
        const back = api.el.querySelectorAll('.linecard')[idx].querySelector(`[data-pay="${k || 'wage'}"]`);
        if (back) back.focus({ preventScroll: true });
      } }, t('wage.' + (k || 'wage')))));
    ln._wageHint = h('div', { class: 'hint wagehint' }, wageHint(ln));
    return [row, ln._wageHint];
  }

  function lineCard(api, ln, idx) {
    const used = f.lines.map((x) => x.categoryId);
    const cats = rankedCats(f.type, used);
    const c = catOf(ln.categoryId);
    const many = f.lines.length > 1;
    // with several lines only one shows its tiles, the others show their category in a small button
    const open = !many || f.openLine === ln.id;
    const card = h('div', { class: 'linecard' });
    if (many) {
      card.append(h('div', { class: 'linehead' },
        h('button', { class: 'chip catchip', type: 'button', 'data-cat': ln.categoryId, 'aria-expanded': open ? 'true' : 'false', onclick: () => { f.openLine = open ? '' : ln.id; api.render(); } }, `${c ? c.icon + ' ' : ''}${catName(c)}${ln.pay ? ' · ' + t('wage.' + ln.pay) : ''} ${open ? '▴' : '▾'}`),
        h('button', { class: 'mini', type: 'button', 'aria-label': t('form.removeLine'), onclick: () => { f.lines.splice(idx, 1); api.render(); } }, '✕')));
    }

    if (f.type === 'income') {
      card.append(
        h(
          'div',
          { class: 'seg' },
          ['sum', 'hourly', 'daily'].map((k) =>
            h(
              'button',
              {
                'aria-pressed': ln.kind === k ? 'true' : 'false',
                onclick: () => {
                  if (k === ln.kind) return;
                  if (k === 'sum') {
                    const a = L.lineAmount(ln, I18N.getLang());
                    if (!ln.amount && !Number.isNaN(a)) ln.amount = calcText(a);
                  } else {
                    ln.rate = c && c.rates && c.rates[k] != null ? calcText(c.rates[k]) : '';
                    if (k === 'daily' && !ln.qty) ln.qty = '1';
                  }
                  ln.kind = k;
                  api.render();
                },
              },
              t('form.kind.' + k)
            )
          )
        )
      );
    }

    const input = (key, label, ph) =>
      h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': key === 'qty' || key === 'hours' ? 'count' : '1', autocomplete: 'off', placeholder: ph || '0', value: ln[key], oninput: (e) => { ln[key] = e.target.value; ln.touched = true; updateTotals(); } }));

    if (ln.kind === 'sum') {
      const amount = input('amount', t('form.amount'));
      amount.classList.add('bigamount');
      card.append(amount);
    } else {
      card.append(
        h(
          'div',
          { class: 'row' },
          input('qty', t(ln.kind === 'hourly' ? 'form.hours' : 'form.days')),
          h('span', { class: 'times fixed' }, '×'),
          input('rate', t(ln.kind === 'hourly' ? 'form.rateHour' : 'form.rateDay'))
        )
      );
    }
    if (open) card.append(categoryTiles(api, ln, idx, cats));
    ln._wageHint = null;
    if (open && f.type === 'income' && (L.isPayroll(c) || ln.pay)) card.append(...wageRow(api, ln, idx));
    // hours worked (an hourly line already asks them as its quantity): at once for a day rate, else one tap away
    if (f.type === 'income' && ln.kind !== 'hourly') {
      if (ln.kind === 'daily' || ln.showHours || ln.hours || (c && c.askHours)) {
        const field = input('hours', t('form.hoursWorked'));
        field.classList.add('hoursfield');
        card.append(field);
      } else {
        card.append(h('button', { class: 'chip addhours', type: 'button', onclick: () => {
          ln.showHours = true;
          api.render();
          const box = api.el.querySelectorAll('.linecard')[idx].querySelector('.hoursfield input');
          if (box) box.focus();
        } }, t('form.addHours')));
      }
    }
    card.append(h('label', { class: 'field' }, h('span', null, t('form.note')), h('input', { type: 'text', maxlength: '500', value: ln.note, oninput: (e) => { ln.note = e.target.value; ln.touched = true; } })));
    card.append(...present([photoStrip(api, ln, f.pending)]));
    ln._totalEl = h('div', { class: 'linetotal' });
    if (f.lines.length > 1) card.append(ln._totalEl);
    return card;
  }

  /** Validates the lines of one type. Returns { lines } or { err }. */
  function collect(tp, formLines) {
    const lines = [];
    for (const ln of formLines) {
      const c = catOf(ln.categoryId);
      if (!c) return { err: t('form.errCategory') };
      const amount = L.lineAmount(ln, I18N.getLang());
      if (Number.isNaN(amount)) return { err: t([ln.amount, ln.qty, ln.rate].some(L.isExpression) ? 'calc.bad' : 'form.errAmount') };
      if (tp === 'expense' && amount <= 0) return { err: t('form.errAmountPositive') };
      const kind = tp === 'income' ? ln.kind : 'sum';
      const out = { categoryId: ln.categoryId, kind, amount, note: ln.note.trim(), photos: ln.photos.slice() };
      if (kind !== 'sum') {
        out.qty = L.parseExpr(ln.qty);
        out.rate_in = readMoney(ln.rate);
      }
      if (tp === 'income' && kind !== 'hourly' && String(ln.hours || '').trim()) {
        const hours = L.parseExpr(ln.hours);
        if (!L.isHours(hours)) return { err: t('form.errHours') };
        out.hours = hours;
      }
      if (tp === 'income' && ln.pay) out.pay = ln.pay;
      lines.push(out);
    }
    return { lines };
  }

  function submit(api) {
    err = '';
    const isBase = f.currency === base();
    const rate = isBase ? 1 : L.parseNum(f.rate);
    if (!L.isValidDate(f.date)) err = t('form.errDate');
    else if (!(rate > 0)) err = t('form.errRate');
    if (!L.isValidDate(f.date)) f.moreOpen = true; // the field to fix must be on show

    // Which types to save: editing = the one post; new entry = every type the user filled in (expense and/or income in one go).
    // Nothing typed at all -> check the visible form, so the usual "enter an amount" error shows.
    let types = [f.type];
    if (!editing) {
      const filled = ['expense', 'income'].filter(hasFilled);
      if (filled.length) types = filled;
    }
    const posts = [];
    if (!err) {
      for (const tp of types) {
        const res = collect(tp, draftsByType()[tp]);
        if (res.err) {
          err = res.err;
          switchType(tp); // show the form that has the problem
          break;
        }
        posts.push({ tp, lines: res.lines });
      }
    }
    if (err) {
      api.render();
      // keyboard users: land on the first empty number field instead of losing focus
      const empty = [...api.el.querySelectorAll('.linecard input[inputmode]')].find((x) => !x.value.trim());
      if (empty) empty.focus();
      return;
    }
    const month = L.monthKey(f.date);
    const before = L.summarize(L.statTxs(d), month).expense;
    // remember rates / last choices so next time the form is pre-filled
    for (const p of posts) {
      if (p.tp !== 'income') continue;
      for (const ln of p.lines) {
        const c = catOf(ln.categoryId);
        c.lastKind = ln.kind;
        if (ln.hours) c.askHours = true;
        if (ln.kind !== 'sum') c.rates[ln.kind] = ln.rate_in;
        if (!editing && L.isPayroll(c)) {
          if (ln.pay === 'accrued') c.lastPay = 'accrued';
          else delete c.lastPay;
        }
      }
    }
    if (!isBase) d.settings.lastRates[f.currency] = rate;
    d.settings.lastType = posts.some((p) => p.tp === f.type) ? f.type : posts[0].tp;
    if (!editing) d.settings.lastAccountId = f.accountId;
    let ok = true;
    for (const p of posts) {
      ok = S.savePost({ postId: f.postId || S.uid(), type: p.tp, date: f.date, time: f.time, currency: f.currency, rate, accountId: f.accountId, lines: p.lines }) && ok;
    }
    if (ok) deleteUnused([...f.pending, ...f.orig]); // removed or unused photos leave the device
    api.close();
    state.month = month;
    if (ok && preset && preset.onSaved && posts.some((p) => p.tp === preset.type)) preset.onSaved();
    render();
    if (ok) toast(t('form.saved'));
    if (posts.some((p) => p.tp === 'expense')) checkLimit(month, before);
  }

  // keyboard: fields in Tab order (the DOM order is the logical order: date, rate, category, amount, note)
  const formFields = (root) => [...root.querySelectorAll('input:not([type=checkbox]):not([type=file]), select')].filter((x) => !x.disabled);
  /** On-screen keyboard: the Enter key is labelled by what it will do ("Done" / "Next" / plain enter). */
  function applyEnterHints(root) {
    const fields = formFields(root);
    const mode = d.settings.enterMode;
    fields.forEach((el, i) => {
      if (el.tagName === 'INPUT') el.setAttribute('enterkeyhint', mode === 'next' && i < fields.length - 1 ? 'next' : 'done');
    });
  }
  /** Closing with typed-in values asks first: Esc or a stray tap on the cross must not throw an entry away. */
  function tryClose(api) {
    const dirty = editing ? f.lines.some((ln) => ln.touched) : ['expense', 'income'].some(hasFilled);
    if (!dirty) {
      deleteUnused(f.pending); // a photo that was added and taken out again must not stay behind
      return api.close();
    }
    confirmDialog(t('form.discardConfirm'), t('form.discard'), true).then((ok) => {
      if (!ok) return;
      deleteUnused(f.pending); // what was added in this window goes away, what the entry already had stays
      api.close();
    });
  }
  function onFormKey(api, e) {
    if (e.key !== 'Enter' || e.isComposing) return;
    const ctrl = e.ctrlKey || e.metaKey;
    const el = e.target;
    const fields = formFields(api.el);
    if (!ctrl && el.tagName !== 'INPUT' && el.tagName !== 'SELECT') return; // buttons keep their own Enter
    const act = L.enterAction(d.settings.enterMode, { ctrl, select: el.tagName === 'SELECT', last: fields.indexOf(el) === fields.length - 1 });
    e.preventDefault(); // also stops the browser from opening/closing the native category list on its own
    if (act === 'save') submit(api);
    else if (act === 'next') {
      const nx = fields[fields.indexOf(el) + 1];
      if (nx) nx.focus();
    } else if (el.tagName === 'INPUT') leaveField(el); // nothing to do but put the keyboard away
  }

  async function applyTemplate(api, tpl) {
    // what was typed by hand in this window is not thrown away without asking
    const typed = hasFilled(tpl.type) && !draftsByType()[tpl.type].every((ln) => ln.fromTemplate);
    if (typed && !(await confirmDialog(t('tpl.replaceConfirm'), t('tpl.replace'), false))) return;
    fill(tpl);
    f.lines.forEach((ln) => { ln.fromTemplate = true; ln.touched = true; });
    err = '';
    api.render();
    const empty = [...api.el.querySelectorAll('.linecard input[data-calc]')].find((x) => !x.value.trim());
    if (empty) empty.focus();
  }

  /** Nothing was paid: what is in the window is recorded as a gift (name from the note or the category). */
  function asGift(api) {
    const items = f.lines.map((ln) => {
      const value = readMoney(ln.amount);
      return { name: (ln.note.trim() || catName(catOf(ln.categoryId))).slice(0, L.MAX_ITEM_NAME), value: value > 0 ? L.round2(value * (f.currency === base() ? 1 : L.parseNum(f.rate) || 0)) : 0, categoryId: ln.categoryId, photos: ln.photos };
    });
    openGiftWindow({ items, date: f.date, time: f.time, onSaved: () => {
      api.close();
      deleteUnused([...f.pending, ...f.orig]); // photos the gift did not take
      if (preset && preset.onSaved) preset.onSaved(true);
    } });
  }

  function saveAsTemplate(api) {
    if (d.templates.length >= L.MAX_TEMPLATES) return toast(t('tpl.errMany', { n: L.MAX_TEMPLATES }));
    if (f.lines.some((ln) => !catOf(ln.categoryId))) return toast(t('form.errCategory'));
    const first = f.lines[0];
    askTemplateName(first.note.trim() || catName(catOf(first.categoryId)), (name) => {
      const tpl = { id: S.uid(), name, type: f.type, currency: f.currency, lines: typedLines(f.lines, f.type) };
      if (formAccount()) tpl.accountId = f.accountId;
      S.saveTemplate(tpl);
      api.render();
      toast(t('tpl.saved'));
    });
  }

  /** The saved entry once more, dated now, open to be checked. Changes typed into the old one are not carried over. */
  async function repeat(api) {
    if (f.lines.some((ln) => ln.touched) && !(await confirmDialog(t('form.repeatConfirm'), t('form.repeat'), false))) return;
    deleteUnused(f.pending);
    api.close();
    openForm(null, { type: post.type, accountId: post.lines[0].accountId || '', currency: post.currency, lines: post.lines });
  }

  const sheet = openSheet(function build(api) {
    const head = h('div', { class: 'sheethead' }, h('h2', null, editing ? t('form.editTitle') : t('form.newTitle')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => tryClose(api) }, '✕'));
    const out = [head];
    if (!editing && !preset) out.push(templateRow((tpl) => applyTemplate(api, tpl)));
    if (!editing) {
      out.push(
        h(
          'div',
          { class: 'seg' },
          ['expense', 'income'].map((tp) =>
            h(
              'button',
              {
                'aria-pressed': f.type === tp ? 'true' : 'false',
                // marks the tab that is hidden right now but already has typed values
                class: f.type !== tp && hasFilled(tp) ? 'has-draft' : null,
                onclick: () => {
                  if (f.type === tp) return;
                  switchType(tp);
                  err = '';
                  api.render();
                },
              },
              t('type.' + tp)
            )
          )
        )
      );
    }
    // the account field exists only when there is a choice (archived ones only for the entry that is already there)
    const choice = d.accounts.filter((a) => !a.archived || a.id === f.accountId);
    const today = L.todayStr();
    const day = !L.isValidDate(f.date) ? t('form.date') : f.date === today ? t('when.today') : f.date === L.shiftDays(today, -1) ? t('when.yesterday') : longDay(f.date);
    const where = choice.length ? accName(L.allAccounts(d).find((a) => a.id === (f.accountId || L.MAIN))) : '';
    out.push(
      h(
        'div',
        { class: 'whenbar' },
        h('button', { class: 'whenline', type: 'button', 'aria-expanded': f.moreOpen ? 'true' : 'false', 'aria-label': t('form.whenLabel'), onclick: () => { f.moreOpen = !f.moreOpen; api.render(); api.el.querySelector('.whenline').focus({ preventScroll: true }); } },
          h('span', { class: 'whentext' }, [day, f.time].filter(Boolean).join(', ') + (where ? ` · ${where}` : '')), h('span', { class: 'fixed' }, f.moreOpen ? '▴' : '▾')),
        formAccount()
          ? h('button', { class: 'cur fixed', 'aria-label': t('form.currency'), title: t('form.currencyOfAccount'), disabled: true }, sym(f.currency))
          : h('button', { class: 'cur fixed', 'aria-label': t('form.currency'), onclick: () => pickCurrency(api) }, sym(f.currency) + ' ▾')
      )
    );
    if (f.moreOpen) {
      out.push(
        h(
          'div',
          { class: 'whenrow' },
          h('label', { class: 'field' }, h('span', null, t('form.date')), h('input', { type: 'date', value: f.date, onchange: (e) => {
            f.date = e.target.value;
            // only the words in the line change: rebuilding the window would close the phone's date picker
            const text = api.el.querySelector('.whentext');
            if (text && L.isValidDate(f.date)) text.textContent = [longDay(f.date), f.time].filter(Boolean).join(', ') + (where ? ` · ${where}` : '');
            refreshWageHints();
            if (nbu.date && nbu.date !== f.date && nbuSay) nbuSay(t('nbu.stale', { date: longDay(nbu.date) })); // the number in the field is for another day
          } })),
          timeField(f)
        )
      );
      if (choice.length) {
        out.push(
          h(
            'label',
            { class: 'field' },
            h('span', null, t('form.account')),
            h(
              'select',
              {
                'data-key': 'account',
                onchange: (e) => {
                  setAccount(e.target.value);
                  api.render();
                  const again = api.el.querySelector('select[data-key="account"]');
                  if (again) again.focus();
                },
              },
              L.allAccounts(d)
                .filter((a) => a.id === L.MAIN || choice.includes(a))
                .map((a) => h('option', { value: a.id, selected: a.id === (f.accountId || L.MAIN) }, accName(a) + (a.id === L.MAIN ? '' : ` (${a.currency})`)))
            )
          )
        );
      }
    }
    nbuSay = null;
    if (f.currency !== base()) {
      const rateInput = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '0', value: f.rate, oninput: (e) => { f.rate = e.target.value; nbu.date = ''; nbuSay(''); } });
      const button = nbuButton(() => ({ cur: f.currency, date: f.date }), nbu, (rate) => { f.rate = rateInput.value = String(rate); });
      nbuSay = button.say;
      out.push(h('label', { class: 'field' }, h('span', null, t('form.fx', { cur: f.currency, base: base() })), rateInput), button.el);
    }
    f.lines.forEach((ln, i) => out.push(lineCard(api, ln, i)));
    out.push(h('button', { class: 'btn link', onclick: () => { const ln = newLine(f.type, d); f.lines.push(ln); f.openLine = ln.id; api.render(); } }, t('form.addLine')));
    out.push(
      h(
        'div',
        { class: 'formextra' },
        editing ? h('button', { class: 'btn small repeat', type: 'button', onclick: () => repeat(api) }, t('form.repeat')) : null,
        h('button', { class: 'btn small tplsave', type: 'button', onclick: () => saveAsTemplate(api) }, t('tpl.save')),
        !editing && f.type === 'expense' ? h('button', { class: 'btn small giftbtn', type: 'button', onclick: () => asGift(api) }, t('gift.this')) : null
      )
    );
    totalEl = h('span', null);
    // one plain sum needs no total: the amount itself is in front of the eyes
    const single = f.lines.length === 1 && f.lines[0].kind === 'sum';
    const foot = h('div', { class: 'formfoot' }, h('div', { class: 'totalbar' + (single ? ' hidden' : '') }, h('span', null, t('form.total')), totalEl), err ? h('div', { class: 'err', role: 'alert' }, err) : null);
    const actions = h('div', { class: 'actions' });
    if (editing) {
      actions.append(
        h(
          'button',
          {
            class: 'btn danger',
            onclick: async () => {
              if (await confirmDialog(t('form.deleteConfirm'), t('common.delete'), true)) {
                if (S.deletePost(f.postId)) deleteUnused([...f.pending, ...f.orig]);
                api.close();
                render();
              }
            },
          },
          t('common.delete')
        )
      );
    }
    actions.append(h('button', { class: 'btn primary', onclick: () => submit(api) }, t('common.save')));
    foot.append(actions);
    out.push(foot);
    queueMicrotask(() => { updateTotals(); applyEnterHints(api.el); });
    return out;
  }, { onEsc: tryClose });

  sheet.el.addEventListener('keydown', (e) => onFormKey(sheet, e));
  if (!editing) {
    const first = sheet.el.querySelector('.linecard input[inputmode]');
    if (first) first.focus();
  }
}
