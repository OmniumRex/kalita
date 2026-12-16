/* Калита (Kalita) — user interface. Gifts: things received for free. A record to look back at, never money. */
'use strict';

/**
 * A new gift (o.items = [{ name, value?, categoryId?, photos? }], with o.date/o.time and o.onSaved) or an existing one
 * (o.gift). Several items are saved as several gifts from the same person on the same day.
 */
function openGiftWindow(o) {
  const d = S.get();
  const old = o.gift || null;
  const items = old ? [old] : o.items;
  const single = items.length === 1;
  const f = {
    name: single ? items[0].name || '' : '',
    value: single && items[0].value ? calcText(items[0].value) : '',
    from: old ? old.from : '',
    date: old ? old.date : o.date || L.todayStr(),
    time: old ? old.time || '' : o.time != null ? o.time : L.nowTime(),
    photos: single ? (items[0].photos || []).slice() : [],
  };
  const start = JSON.stringify(f);
  const dirty = () => JSON.stringify(f) !== start;
  const pending = new Set();
  let err = '';

  function save(api) {
    const name = f.name.trim().slice(0, L.MAX_ITEM_NAME);
    const value = f.value.trim() === '' ? 0 : L.round2(readMoney(f.value));
    err = single && !name ? t('gift.errName') : Number.isNaN(value) ? t(L.isExpression(f.value) ? 'calc.bad' : 'form.errAmount') : !L.isValidDate(f.date) ? t('form.errDate') : d.gifts.length + items.length > L.MAX_GIFTS ? t('gift.errMany', { n: L.MAX_GIFTS }) : '';
    if (err) return api.render();
    const made = items.map((it, i) => {
      const gift = { id: old ? old.id : S.uid(), date: f.date, name: single ? name : it.name, from: f.from.trim().slice(0, L.MAX_PLAN_NAME), categoryId: it.categoryId || '', createdAt: old ? old.createdAt : Date.now() + i };
      if (L.isValidTime(f.time)) gift.time = f.time;
      const worth = single ? value : it.value;
      if (worth > 0) gift.value = worth;
      const photos = single ? f.photos : it.photos || [];
      if (photos.length) gift.photos = photos.slice();
      return gift;
    });
    d.gifts = old ? d.gifts.map((g) => (g.id === old.id ? made[0] : g)) : d.gifts.concat(made);
    S.save();
    state.month = L.monthKey(f.date);
    api.close();
    if (o.onSaved) o.onSaved();
    render();
    toast(t('gift.saved'));
  }

  openSheet(
    (api) => [
      h('div', { class: 'sheethead' }, h('h2', null, t(old ? 'gift.edit' : 'gift.new')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
      single
        ? h('label', { class: 'field' }, h('span', null, t('gift.name')), h('input', { type: 'text', maxlength: String(L.MAX_ITEM_NAME), 'data-key': 'gift-name', value: f.name, oninput: (e) => { f.name = e.target.value; }, onkeydown: enterSaves(() => save(api)) }))
        : h('p', { class: 'hint giftlist' }, items.map((i) => i.name).join(', ')),
      h('label', { class: 'field' }, h('span', null, t('gift.from')), h('input', { type: 'text', maxlength: String(L.MAX_PLAN_NAME), 'data-key': 'gift-from', value: f.from, oninput: (e) => { f.from = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
      h('div', { class: 'whenrow' }, h('label', { class: 'field' }, h('span', null, t('form.date')), h('input', { type: 'date', 'data-key': 'gift-date', value: f.date, onchange: (e) => { f.date = e.target.value; } })), timeField(f)),
      single ? h('label', { class: 'field' }, h('span', null, t('gift.value', { cur: base() })), h('input', { type: 'text', inputmode: 'decimal', 'data-calc': '1', autocomplete: 'off', 'data-key': 'gift-value', placeholder: '0', value: f.value, oninput: (e) => { f.value = e.target.value; }, onkeydown: enterSaves(() => save(api)) })) : null,
      single ? photoStrip(api, f, pending) : null,
      h('div', { class: 'hint' }, t('gift.hint')),
      err ? h('div', { class: 'err', role: 'alert' }, err) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
      old
        ? h('button', { class: 'btn danger block giftdelete', type: 'button', onclick: async () => {
            if (!(await confirmDialog(t('gift.deleteConfirm', { name: old.name }), t('common.delete'), true))) return;
            d.gifts = d.gifts.filter((g) => g.id !== old.id);
            S.save();
            api.close();
            render();
          } }, t('common.delete'))
        : null,
    ],
    { onEsc: (api) => askDiscard(api, dirty()), onClose: () => deleteUnused([...pending, ...items.flatMap((i) => i.photos || [])]) }
  );
}

/** A gift in the journal: grey, it cost nothing. */
function giftRow(g) {
  return h(
    'button',
    { class: 'post transfer gift', onclick: () => openGiftWindow({ gift: S.get().gifts.find((x) => x.id === g.id) }) },
    h(
      'div',
      { class: 'line' },
      h('div', { class: 'dot' }, '🎁'),
      h('div', { class: 'mid' }, h('div', { class: 'name' }, `${t('gift.title')}: ${g.name}`), h('div', { class: 'sub' }, [g.time, g.photos && g.photos.length ? '📷 ' + g.photos.length : '', g.from ? t('gift.by', { from: g.from }) : ''].filter(Boolean).join(' · '))),
      h('div', { class: 'amt' }, g.value ? h('small', null, '≈ ' + fmtBase(g.value)) : null)
    )
  );
}

const giftLine = (g) =>
  h(
    'button',
    { class: 'debtrow giftitem', type: 'button', 'data-gift': g.id, onclick: () => openGiftWindow({ gift: S.get().gifts.find((x) => x.id === g.id) }) },
    h('span', { class: 'payname' }, h('b', null, g.name), h('small', null, [longDay(g.date), g.from ? t('gift.by', { from: g.from }) : ''].filter(Boolean).join(' · '))),
    h('span', { class: 'debtleft' }, g.value ? '≈ ' + fmtBase(g.value) : '')
  );

/** Every gift, year by year. */
function openGiftsWindow() {
  openSheet((api) => {
    const all = L.giftsOf(S.get(), '');
    const rows = [];
    let year = '';
    for (const g of all.list) {
      if (g.date.slice(0, 4) !== year) {
        year = g.date.slice(0, 4);
        const of = L.giftsOf(S.get(), year);
        rows.push(h('div', { class: 'myear' }, h('b', null, year), h('span', null, `${of.list.length}${of.value ? ' · ≈ ' + fmtBase(of.value) : ''}`)));
      }
      rows.push(giftLine(g));
    }
    return [h('div', { class: 'sheethead' }, h('h2', null, t('gift.all')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => api.close() }, '✕')), rows.length ? rows : h('div', { class: 'empty' }, t('gift.none'))];
  });
}

/** Statistics: the gifts of the month on screen; null while there has never been one. */
function giftsCard() {
  const d = S.get();
  if (!d.gifts.length) return null;
  const month = L.giftsOf(d, state.month);
  const card = h('section', { class: 'card gifts' }, cardHead(t('gift.month'), h('button', { class: 'btn small giftsall', type: 'button', onclick: openGiftsWindow }, t('gift.allShort', { n: d.gifts.length }))));
  if (!month.list.length) card.append(h('div', { class: 'hint' }, t('gift.noneMonth')));
  month.list.forEach((g) => card.append(giftLine(g)));
  if (month.value) card.append(h('div', { class: 'hint giftsum' }, t('gift.total', { sum: fmtBase(month.value) })));
  return card;
}
