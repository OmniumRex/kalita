/* Калита (Kalita) — user interface. The Plans tab (what is still ahead) and its shopping list. */
'use strict';

/** The parts of the Plans tab that exist, in their order. Each is switched on in Settings. */
const PLAN_SECTIONS = ['shopping', 'payments', 'debts', 'meters'];
const sectionsOn = () => PLAN_SECTIONS.filter((k) => S.get().settings.sections[k]);

function plansView() {
  const on = sectionsOn();
  if (!on.includes(state.plansTab)) state.plansTab = on[0];
  const wrap = h('main', null);
  if (on.length > 1) {
    wrap.append(h('div', { class: 'chips plantabs', role: 'group' }, on.map((k) => h('button', { class: 'chip', type: 'button', 'data-plan': k, 'aria-pressed': state.plansTab === k ? 'true' : 'false', onclick: () => { state.plansTab = k; render(); } }, t('plans.' + k)))));
  }
  if (state.plansTab === 'shopping') wrap.append(shoppingCard());
  if (state.plansTab === 'payments') wrap.append(paymentsCard());
  if (state.plansTab === 'debts') wrap.append(debtsCard());
  if (state.plansTab === 'meters') wrap.append(metersCard());
  return wrap;
}

/** Settings: which parts of the Plans tab are wanted. */
function sectionsCard() {
  const d = S.get();
  return h(
    'section',
    { class: 'card sections' },
    h('h3', null, t('plans.settingsTitle')),
    PLAN_SECTIONS.map((k) =>
      h('label', { class: 'setrow' }, h('input', { type: 'checkbox', 'data-section': k, checked: d.settings.sections[k], onchange: (e) => { d.settings.sections[k] = e.target.checked; S.save(); render(); } }), h('span', { class: 'grow' }, t('plans.' + k)))
    ),
    h('div', { class: 'hint' }, t('plans.settingsHint'))
  );
}

// ---------- shopping list ----------

/** The owner's way of shopping: tick an item, check the filled-in expense, save. */
function buyItems(items) {
  const ids = items.map((i) => i.id);
  openForm(null, {
    type: 'expense',
    anyAccount: true, // like any new entry: the account used last
    quiet: true, // closing without typing anything asks nothing
    lines: L.shoppingLines(items),
    onSaved: (gift) => markBought(ids, gift),
  });
}

function markBought(ids, gift) {
  S.get().shopping = L.boughtItems(S.get().shopping, ids, L.todayStr(), gift);
  S.save();
  state.picking = new Set();
}

/** Somebody gave them: recorded as gifts, no money. */
function giftItems(items) {
  openGiftWindow({ items: items.map((i) => ({ name: i.name, value: i.price, categoryId: i.categoryId })), onSaved: () => markBought(items.map((i) => i.id), true) });
}

function openItemWindow(item) {
  const d = S.get();
  const f = { name: item.name, categoryId: item.categoryId, price: item.price ? calcText(item.price) : '', keep: item.keep };
  const start = JSON.stringify(f);
  const dirty = () => JSON.stringify(f) !== start;
  let err = '';
  const change = (patch) => {
    d.shopping = d.shopping.map((i) => (i.id === item.id ? { ...i, ...patch } : i));
    S.save();
  };
  function save(api) {
    const name = f.name.trim().slice(0, L.MAX_ITEM_NAME);
    const price = f.price.trim() === '' ? 0 : L.round2(readMoney(f.price));
    err = !name ? t('shop.errName') : Number.isNaN(price) ? t(L.isExpression(f.price) ? 'calc.bad' : 'form.errAmount') : '';
    if (err) return api.render();
    d.shopping = d.shopping.map((i) => {
      if (i.id !== item.id) return i;
      const out = { ...i, name, categoryId: f.categoryId, keep: f.keep };
      delete out.price;
      if (price > 0) out.price = price;
      return out;
    });
    S.save();
    api.close();
    render();
  }
  openSheet(
    (api) => [
      h('div', { class: 'sheethead' }, h('h2', null, t('shop.itemTitle')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
      h('label', { class: 'field' }, h('span', null, t('shop.name')), h('input', { type: 'text', maxlength: String(L.MAX_ITEM_NAME), 'data-key': 'item-name', value: f.name, oninput: (e) => { f.name = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
      h('label', { class: 'field' }, h('span', null, t('shop.category')), h('select', { 'data-key': 'item-cat', onchange: (e) => { f.categoryId = e.target.value; } }, h('option', { value: '' }, t('shop.noCategory')), visibleCats('expense', [f.categoryId]).map((c) => h('option', { value: c.id, selected: c.id === f.categoryId }, `${c.icon} ${catName(c)}`)))),
      h('label', { class: 'field' }, h('span', null, t('shop.price', { cur: base() })), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', 'data-key': 'item-price', placeholder: '0', value: f.price, oninput: (e) => { f.price = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
      h('label', { class: 'setrow' }, h('input', { type: 'checkbox', 'data-key': 'item-keep', checked: f.keep, onchange: (e) => { f.keep = e.target.checked; } }), h('span', { class: 'grow' }, t('shop.keep'))),
      err ? h('div', { class: 'err', role: 'alert' }, err) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
      item.done ? null : h('button', { class: 'btn block nospend', type: 'button', onclick: () => { d.shopping = L.boughtItems(d.shopping, [item.id], L.todayStr()); S.save(); api.close(); render(); } }, t('shop.noSpend')),
      // rarely needed, so just a quiet line of text
      item.done ? null : h('button', { class: 'linkbtn togoal', type: 'button', onclick: () => {
        api.close();
        openGoalEditor(null, { name: f.name, target: f.price, onSaved: () => { d.shopping = d.shopping.filter((i) => i.id !== item.id); S.save(); } });
      } }, t('shop.toGoal')),
      h('button', { class: 'btn danger block itemdelete', type: 'button', onclick: async () => {
        if (!(await confirmDialog(t('shop.deleteConfirm', { name: item.name }), t('common.delete'), true))) return;
        d.shopping = d.shopping.filter((i) => i.id !== item.id);
        S.save();
        api.close();
        render();
      } }, t('common.delete')),
      item.done ? h('button', { class: 'btn block', type: 'button', onclick: () => { change({ done: '' }); api.close(); render(); } }, t('shop.back')) : null,
    ],
    { onEsc: (api) => askDiscard(api, dirty()) }
  );
}

function shoppingCard() {
  const d = S.get();
  const open = d.shopping.filter((i) => !i.done);
  const bought = d.shopping.filter((i) => i.done);
  if (state.picking && !open.length) state.picking = null;
  const picking = state.picking || (state.picking = new Set());
  for (const id of [...picking]) if (!open.some((i) => i.id === id)) picking.delete(id);
  const card = h('section', { class: 'card shopping' });

  const input = h('input', { type: 'text', maxlength: String(L.MAX_ITEM_NAME), 'data-key': 'shop-new', enterkeyhint: 'done', autocomplete: 'off', placeholder: t('shop.placeholder'), 'aria-label': t('shop.placeholder') });
  const add = () => {
    const name = input.value.trim();
    if (!name) return input.focus();
    if (d.shopping.length >= L.MAX_SHOPPING) return toast(t('shop.errMany', { n: L.MAX_SHOPPING }));
    d.shopping.push({ id: S.uid(), name: name.slice(0, L.MAX_ITEM_NAME), categoryId: '', keep: false, done: '', createdAt: Date.now() });
    S.save();
    render();
    document.querySelector('[data-key="shop-new"]').focus(); // the next item can be typed at once
  };
  // a list is typed in one go: here Enter always adds, whatever it does in the forms
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); add(); } });
  card.append(h('div', { class: 'addrow' }, input, h('button', { class: 'btn shopadd', type: 'button', 'aria-label': t('shop.add'), onclick: add }, '+')));

  const total = L.shoppingTotal(d.shopping);
  if (total) card.append(h('div', { class: 'hint shoptotal' }, t('shop.total', { sum: fmtBase(total) })));
  if (!open.length) card.append(h('div', { class: 'empty' }, t('shop.empty')));

  for (const item of open) {
    const c = item.categoryId ? catOf(item.categoryId) : null;
    const sub = [c ? `${c.icon} ${catName(c)}` : '', item.price ? '≈ ' + fmtBase(item.price) : '', item.keep ? t('shop.permanent') : '', item.last ? t('shop.last', { date: longDay(item.last) }) : ''].filter(Boolean).join(' · ');
    const on = picking.has(item.id);
    // a tick marks the item; several can be marked and bought in one go
    const tick = h('button', { class: 'tick', type: 'button', 'aria-pressed': on ? 'true' : 'false', 'aria-label': t('shop.pickOne', { name: item.name }), onclick: () => {
      if (on) picking.delete(item.id);
      else picking.add(item.id);
      render();
      const again = document.querySelector(`[data-item="${item.id}"] .tick`);
      if (again) again.focus({ preventScroll: true });
    } }, on ? '✓' : '');
    card.append(
      h(
        'div',
        { class: 'shoprow', 'data-item': item.id },
        tick,
        h('div', { class: 'shopname' }, h('b', null, item.name), sub ? h('small', null, sub) : null),
        h('button', { class: 'mini', type: 'button', 'aria-label': t('shop.editOf', { name: item.name }), onclick: () => openItemWindow(item) }, '✎')
      )
    );
  }

  // floats above the bottom bar, beside the + button: nothing on the page moves when it appears
  if (picking.size) {
    const chosen = open.filter((i) => picking.has(i.id));
    card.append(
      h(
        'div',
        { class: 'buybar' },
        h('button', { class: 'btn primary buypicked', type: 'button', onclick: () => buyItems(chosen) }, t('shop.buyPicked', { n: chosen.length })),
        h('button', { class: 'btn giftpicked', type: 'button', onclick: () => giftItems(chosen) }, t('shop.gifted'))
      )
    );
  }

  if (bought.length) {
    card.append(h('button', { class: 'btn small boughttoggle', type: 'button', 'aria-expanded': state.boughtOpen ? 'true' : 'false', onclick: () => { state.boughtOpen = !state.boughtOpen; render(); } }, t('shop.bought', { n: bought.length })));
    if (state.boughtOpen) {
      for (const item of bought.slice().sort((a, b) => (a.done < b.done ? 1 : -1))) {
        card.append(
          h(
            'div',
            { class: 'shoprow done', 'data-item': item.id },
            h('button', { class: 'tick', type: 'button', 'aria-pressed': 'true', 'aria-label': t('shop.backOf', { name: item.name }), title: t('shop.back'), onclick: () => { d.shopping = d.shopping.map((i) => (i.id === item.id ? { ...i, done: '', gift: false } : i)); S.save(); render(); } }, '✓'),
            h('div', { class: 'shopname' }, h('b', null, item.name), h('small', null, [longDay(item.done), item.gift ? t('gift.title') : ''].filter(Boolean).join(' · '))),
            h('button', { class: 'mini', type: 'button', 'aria-label': t('shop.editOf', { name: item.name }), onclick: () => openItemWindow(item) }, '✎')
          )
        );
      }
      card.append(h('button', { class: 'btn small clearbought', type: 'button', onclick: async () => {
        if (!(await confirmDialog(t('shop.clearConfirm'), t('shop.clear'), true))) return;
        d.shopping = d.shopping.filter((i) => !i.done);
        S.save();
        render();
      } }, t('shop.clear')));
    }
  }
  return card;
}
