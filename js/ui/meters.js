/* Калита (Kalita) — user interface. Utilities (Plans tab): paid by the meter's reading or simply by the sum. */
'use strict';

/** 12500 or 12500,5: a meter's number. */
const reading = (n) => new Intl.NumberFormat(I18N.locale(), { maximumFractionDigits: 3 }).format(n);
const unitOf = (m) => (m.unit ? ' ' + m.unit : '');

/** A few icons for utilities: the ones of the built-in kinds and some for what people add themselves. */
const KIND_ICONS = ['⚡', '💧', '♨️', '🔥', '🌡️', '🗑️', '🏢', '🌐', '📺', '📞', '🔔', '🛗', '🅿️', '🧹', '🛡️', '🔧'];

/** The row of icons; the chosen one (f.icon) is marked. Marks in place, so nothing typed is lost. */
function kindIconPicker(f) {
  const box = h('div', { class: 'emojis kindicons', role: 'group', 'aria-label': t('settings.catIcon') });
  const mark = () => box.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.textContent === f.icon ? 'true' : 'false'));
  box.append(...KIND_ICONS.map((e) => h('button', { class: 'emoji', type: 'button', onclick: () => { f.icon = e; mark(); } }, e)));
  mark();
  return [h('div', { class: 'field' }, h('span', null, t('settings.catIcon'))), box];
}

/** A kind of utility as shown: built-in ones in the current language. */
function kindInfo(k) {
  const b = k.key ? L.builtinKind(k.key) : null;
  const standard = b && b.unit ? t('unit.' + b.unit) : '';
  // own words win over the built-in, translated ones
  return { id: k.id, key: k.key, meter: k.meter, icon: k.icon || (b ? b.icon : '🔧'), name: k.name || (b ? t('util.' + k.key) : ''), unit: k.unit != null ? k.unit : standard };
}
const kinds = () => S.get().utilityKinds.map(kindInfo);

function saveMeter(meter) {
  const d = S.get();
  const i = d.meters.findIndex((x) => x.id === meter.id);
  if (i < 0) d.meters.push(meter);
  else d.meters[i] = meter;
  S.save();
}

/** Paying: by the meter's new number, or just the sum on the bill. */
function openReadingWindow(id) {
  const d = S.get();
  const meter = d.meters.find((x) => x.id === id);
  const f = { mode: meter.meter ? meter.mode : 'sum', value: '', tariff: meter.tariff ? calcText(meter.tariff) : '', amount: '', date: L.todayStr() };
  let err = '';
  const typed = () => f.value.trim() !== '' || f.amount.trim() !== '';

  /** What is about to be recorded: { row, note, amount } or { err } or { ask: true } for a number smaller than the last. */
  function bill(replaced) {
    const value = f.value.trim() === '' ? null : L.parseNum(f.value);
    if (value !== null && Number.isNaN(value)) return { err: t('meter.errValue') };
    if (f.mode === 'reading') {
      const tariff = L.parseNum(f.tariff);
      if (value === null) return { err: t('meter.errValue') };
      if (!(tariff > 0)) return { err: t('meter.errTariff') };
      const b = L.meterBill(meter, value, replaced, tariff);
      if (!b) return { ask: true };
      return { row: b, tariff, note: `${meter.name}: ${reading(b.used)}${unitOf(meter)} × ${reading(b.tariff)}`, amount: b.amount };
    }
    const amount = L.round2(readMoney(f.amount));
    if (!(amount > 0)) return { err: t(L.isExpression(f.amount) && Number.isNaN(amount) ? 'calc.bad' : 'err.positive') };
    const row = { amount };
    if (value !== null) {
      // the number is only noted here; it must still make sense
      if (value < L.meterLast(meter)) return { err: t('meter.less') };
      row.value = value;
      row.used = L.round2(value - L.meterLast(meter));
    }
    return { row, note: meter.name, amount };
  }

  async function save(api, withExpense) {
    err = !L.isValidDate(f.date) ? t('form.errDate') : meter.readings.length >= L.MAX_READINGS ? t('goals.errFull') : '';
    if (err) return api.render();
    let b = bill(false);
    if (b.ask) {
      // smaller than the last one: either a typo or a new meter, only the person knows
      if (!(await confirmDialog(t('meter.lessConfirm', { last: reading(L.meterLast(meter)) }), t('meter.replaced'), false))) return;
      b = bill(true);
    }
    if (b.err) {
      err = b.err;
      return api.render();
    }
    const record = () => saveMeter({ ...meter, mode: f.mode, tariff: b.tariff || meter.tariff, readings: meter.readings.concat({ date: f.date, ...b.row }) });
    api.close();
    if (!withExpense || !b.amount) {
      record();
      render();
      return toast(t('meter.saved'));
    }
    openForm(null, { type: 'expense', anyAccount: true, quiet: true, date: f.date, currency: base(), lines: [{ categoryId: meter.categoryId, note: b.note, amount: b.amount }], onSaved: record });
  }

  openSheet(
    (api) => {
      const out = h('div', { class: 'meterbill', role: 'status' });
      const update = () => {
        if (f.mode !== 'reading') return;
        const b = f.value.trim() === '' || f.tariff.trim() === '' ? null : bill(false);
        out.textContent = !b || b.err ? '' : b.ask ? t('meter.less') : `${reading(b.row.used)}${unitOf(meter)} × ${reading(b.row.tariff)} = ${fmtBase(b.amount)}`;
      };
      queueMicrotask(update);
      const num = (key, label, props) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', 'data-key': 'meter-' + key, placeholder: '0', value: f[key], oninput: (e) => { f[key] = e.target.value; update(); }, onkeydown: enterSaves(() => save(api, true)), ...props }));
      const last = meter.meter ? h('div', { class: 'hint' }, t('meter.last', { value: reading(L.meterLast(meter)) + unitOf(meter) })) : null;
      return [
        h('div', { class: 'sheethead' }, h('h2', null, `${meter.icon} ${meter.name}`), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, typed()) }, '✕')),
        meter.meter ? h('div', { class: 'seg' }, ['reading', 'sum'].map((m) => h('button', { type: 'button', 'data-mode': m, 'aria-pressed': f.mode === m ? 'true' : 'false', onclick: () => { f.mode = m; err = ''; api.render(); } }, t('meter.mode.' + m)))) : null,
        last,
        f.mode === 'reading'
          ? [num('value', t('meter.new')), num('tariff', t('meter.tariff', { cur: base() })), out]
          : [num('amount', t('meter.sum', { cur: base() }), { 'data-calc': '1' }), meter.meter ? num('value', t('meter.optional')) : null],
        h('label', { class: 'field' }, h('span', null, t('form.date')), h('input', { type: 'date', 'data-key': 'meter-date', value: f.date, onchange: (e) => { f.date = e.target.value; } })),
        err ? h('div', { class: 'err', role: 'alert' }, err) : null,
        h('div', { class: 'actions' }, h('button', { class: 'btn primary meterpay', type: 'button', onclick: () => save(api, true) }, t('meter.expense'))),
        h('button', { class: 'btn block meteronly', type: 'button', onclick: () => save(api, false) }, t('meter.noExpense')),
      ];
    },
    { onEsc: (api) => askDiscard(api, typed()) }
  );
}

/** New utility (null) or its settings and history. */
function openMeterWindow(old) {
  const d = S.get();
  const list = kinds();
  const OTHER = 'other';
  const fromKind = (id) => {
    const k = list.find((x) => x.id === id);
    return k ? { kind: k.id, icon: k.icon, name: k.name, unit: k.unit, meter: k.meter } : { kind: OTHER, icon: '🔧', name: '', unit: '', meter: true };
  };
  const f = old
    ? { kind: old.kind, icon: old.icon, name: old.name, unit: old.unit, meter: old.meter, tariff: old.tariff ? calcText(old.tariff) : '', categoryId: old.categoryId, start: calcText(old.start), keep: false }
    : { ...fromKind(list.length ? list[0].id : OTHER), tariff: '', categoryId: visibleCats('expense').find((c) => c.key === 'home') ? visibleCats('expense').find((c) => c.key === 'home').id : '', start: '', keep: true };
  const start = JSON.stringify(f);
  const dirty = () => JSON.stringify(f) !== start;
  const find = () => (old ? d.meters.find((x) => x.id === old.id) : null);
  let err = '';

  function save(api) {
    const name = f.name.trim().slice(0, L.MAX_PLAN_NAME);
    const unit = f.unit.trim().slice(0, 12);
    const tariff = !f.meter || f.tariff.trim() === '' ? 0 : L.parseNum(f.tariff);
    const from = !f.meter || f.start.trim() === '' ? 0 : L.parseNum(f.start);
    err = !name ? t('meter.errName') : Number.isNaN(tariff) || (f.meter && !(tariff > 0)) ? t('meter.errTariff') : Number.isNaN(from) ? t('meter.errValue') : !old && d.meters.length >= L.MAX_METERS ? t('meter.errMany', { n: L.MAX_METERS }) : '';
    if (err) return api.render();
    let kind = f.kind === OTHER ? '' : f.kind;
    // an own kind can go into the list, to be picked next time
    if (!old && f.kind === OTHER && f.keep && d.utilityKinds.length < L.MAX_KINDS) {
      kind = S.uid();
      d.utilityKinds.push({ id: kind, name, unit: f.meter ? unit : '', meter: f.meter, ...(f.icon !== '🔧' ? { icon: f.icon } : {}) });
    }
    saveMeter({ id: old ? old.id : S.uid(), name, kind, icon: f.icon, meter: f.meter, mode: old ? old.mode : f.meter ? 'reading' : 'sum', unit: f.meter ? unit : '', tariff, categoryId: f.categoryId, start: from, readings: old ? find().readings : [] });
    api.close();
    render();
    toast(t('meter.saved'));
  }

  openSheet(
    (api) => {
      const meter = find();
      const field = (label, key, props) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', autocomplete: 'off', 'data-key': 'meter-' + key, value: f[key], oninput: (e) => { f[key] = e.target.value; }, onkeydown: enterSaves(() => save(api)), ...props }));
      const history = meter ? meter.readings.slice().reverse() : [];
      return [
        h('div', { class: 'sheethead' }, h('h2', null, t(old ? 'meter.edit' : 'meter.newTitle')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
        old
          ? null
          : h('label', { class: 'field' }, h('span', null, t('meter.kind')), h('select', { 'data-key': 'meter-kind', onchange: (e) => { Object.assign(f, fromKind(e.target.value)); err = ''; api.render(); } },
              list.map((k) => h('option', { value: k.id, selected: k.id === f.kind }, `${k.icon} ${k.name}`)),
              h('option', { value: OTHER, selected: f.kind === OTHER }, t('meter.other')))),
        field(t('meter.name'), 'name', { maxlength: String(L.MAX_PLAN_NAME), placeholder: t('meter.namePlaceholder') }),
        // a kind from the list brings its icon (changed in Settings); without one it is picked here
        (old ? !list.some((k) => k.id === old.kind) : f.kind === OTHER) ? kindIconPicker(f) : null,
        !old && f.kind === OTHER
          ? [
              h('label', { class: 'setrow' }, h('input', { type: 'checkbox', 'data-key': 'meter-has', checked: f.meter, onchange: (e) => { f.meter = e.target.checked; api.render(); } }), h('span', { class: 'grow' }, t('meter.hasMeter'))),
              h('label', { class: 'setrow' }, h('input', { type: 'checkbox', 'data-key': 'meter-keep', checked: f.keep, onchange: (e) => { f.keep = e.target.checked; } }), h('span', { class: 'grow' }, t('meter.keepKind'))),
            ]
          : null,
        f.meter
          ? [
              h('div', { class: 'row' }, field(t('meter.tariff', { cur: base() }), 'tariff', { inputmode: 'decimal', placeholder: '0' }), field(t('meter.unit'), 'unit', { maxlength: '12', placeholder: t('unit.kwh') })),
              meter && meter.readings.some((r) => r.value != null) ? null : field(t('meter.start'), 'start', { inputmode: 'decimal', placeholder: '0' }),
            ]
          : h('div', { class: 'hint' }, t('meter.bySumHint')),
        h('label', { class: 'field' }, h('span', null, t('form.category')), h('select', { 'data-key': 'meter-cat', onchange: (e) => { f.categoryId = e.target.value; } }, h('option', { value: '' }, t('shop.noCategory')), visibleCats('expense', [f.categoryId]).map((c) => h('option', { value: c.id, selected: c.id === f.categoryId }, `${c.icon} ${catName(c)}`)))),
        err ? h('div', { class: 'err', role: 'alert' }, err) : null,
        h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
        history.length
          ? [
              h('h3', { class: 'ghist' }, t('goals.history')),
              history.map((r, i) =>
                h('div', { class: 'gmove' },
                  // the date on its own line, the reading under it: a narrow phone never breaks it in the middle
                  h('span', null, longDay(r.date), r.value != null ? h('small', null, `${reading(r.value)}${unitOf(meter)}` + (r.used != null ? ` (+${reading(r.used)})` : '')) : null),
                  h('b', null, fmtBase(r.amount)),
                  // only the newest can be taken back: the ones before are what it was counted from
                  i === 0
                    ? h('button', { class: 'mini', type: 'button', 'aria-label': t('goals.removeMoveLabel', { date: longDay(r.date) }), onclick: async () => {
                        if (!(await confirmDialog(t('meter.removeConfirm', { date: longDay(r.date) }), t('common.delete'), true))) return;
                        saveMeter({ ...find(), readings: find().readings.slice(0, -1) });
                        render();
                        api.render();
                      } }, '✕')
                    : h('span', { class: 'mini invis' }))
              ),
            ]
          : null,
        old
          ? h('button', { class: 'btn danger block meterdelete', type: 'button', onclick: async () => {
              if (!(await confirmDialog(t('meter.deleteConfirm', { name: old.name }), t('common.delete'), true))) return;
              d.meters = d.meters.filter((x) => x.id !== old.id);
              S.save();
              api.close();
              render();
            } }, t('common.delete'))
          : null,
      ];
    },
    { onEsc: (api) => askDiscard(api, dirty()) }
  );
}

function metersCard() {
  const d = S.get();
  const card = h('section', { class: 'card meters' });
  if (!d.meters.length) card.append(h('div', { class: 'empty' }, t('meter.empty')));
  for (const m of d.meters) {
    const last = m.readings[m.readings.length - 1];
    card.append(
      h(
        'div',
        { class: 'payrow', 'data-meter': m.id },
        h('span', { class: 'accic', 'aria-hidden': 'true' }, m.icon),
        h('button', { class: 'payname', type: 'button', 'aria-label': t('shop.editOf', { name: m.name }), onclick: () => openMeterWindow(m) },
          h('b', null, m.name),
          h('small', null, last ? t('meter.lastBill', { date: longDay(last.date), sum: fmtBase(last.amount) }) : t('meter.neverPaid')),
          m.meter ? h('small', null, `${t('meter.number', { value: reading(L.meterLast(m)) + unitOf(m) })} · ${reading(m.tariff)} ${sym(base())}${m.unit ? '/' + m.unit : ''}`) : null),
        h('button', { class: 'btn small meterread', type: 'button', 'aria-label': t('meter.readOf', { name: m.name }), onclick: () => openReadingWindow(m.id) }, t('meter.read'))
      )
    );
  }
  card.append(h('button', { class: 'btn link addmeter', type: 'button', onclick: () => openMeterWindow(null) }, t('meter.add')));
  return card;
}

// ---------- Settings: the kinds offered when adding ----------

/** A new kind (null) or an existing one: its name, unit and whether it has a meter. */
function openKindWindow(old) {
  const d = S.get();
  const shown = old ? kindInfo(old) : { name: '', unit: '', meter: true, icon: '🔧' };
  const f = { name: shown.name, unit: shown.unit, meter: shown.meter, icon: shown.icon };
  const start = JSON.stringify(f);
  const dirty = () => JSON.stringify(f) !== start;
  let err = '';
  function save(api) {
    const name = f.name.trim().slice(0, L.MAX_PLAN_NAME);
    err = !name ? t('meter.errName') : !old && d.utilityKinds.length >= L.MAX_KINDS ? t('meter.errKinds', { n: L.MAX_KINDS }) : '';
    if (err) return api.render();
    const unit = f.meter ? f.unit.trim().slice(0, 12) : '';
    const out = { id: old ? old.id : S.uid(), meter: f.meter };
    if (old && old.key) {
      out.key = old.key;
      // only what differs from the built-in words is stored: the rest keeps following the language
      const built = kindInfo({ id: old.id, key: old.key, meter: f.meter });
      if (name !== built.name) out.name = name;
      if (f.meter && unit !== built.unit) out.unit = unit;
      if (f.icon !== built.icon) out.icon = f.icon;
    } else {
      out.name = name;
      out.unit = unit;
      if (f.icon !== '🔧') out.icon = f.icon;
    }
    d.utilityKinds = old ? d.utilityKinds.map((k) => (k.id === old.id ? out : k)) : d.utilityKinds.concat(out);
    // utilities already added have nowhere else to change their icon, so they follow their kind
    if (old && f.icon !== shown.icon) for (const x of d.meters) if (x.kind === old.id) x.icon = f.icon;
    S.save();
    api.close();
    render();
  }
  openSheet(
    (api) => [
      h('div', { class: 'sheethead' }, h('h2', null, t(old ? 'meter.kindEdit' : 'meter.kindNew')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => askDiscard(api, dirty()) }, '✕')),
      h('label', { class: 'field' }, h('span', null, t('meter.name')), h('input', { type: 'text', maxlength: String(L.MAX_PLAN_NAME), 'data-key': 'kind-name', value: f.name, oninput: (e) => { f.name = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
      h('label', { class: 'setrow' }, h('input', { type: 'checkbox', 'data-key': 'kind-meter', checked: f.meter, onchange: (e) => { f.meter = e.target.checked; api.render(); } }), h('span', { class: 'grow' }, t('meter.hasMeter'))),
      f.meter ? h('label', { class: 'field' }, h('span', null, t('meter.unit')), h('input', { type: 'text', maxlength: '12', 'data-key': 'kind-unit', placeholder: t('unit.kwh'), value: f.unit, oninput: (e) => { f.unit = e.target.value; }, onkeydown: enterSaves(() => save(api)) })) : null,
      kindIconPicker(f),
      err ? h('div', { class: 'err', role: 'alert' }, err) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
    ],
    { small: true, onEsc: (api) => askDiscard(api, dirty()) }
  );
}

/** Settings card with the list of kinds; null while the section is off. */
function kindsCard() {
  const d = S.get();
  if (!d.settings.sections.meters) return null;
  const folded = foldCard('kinds', 'kinds', t('meter.kindsTitle'));
  const card = folded.card;
  if (!folded.open) return card;
  for (const k of kinds()) {
    card.append(
      h(
        'div',
        { class: 'catrow', 'data-kind': k.id },
        h('span', { class: 'accic', 'aria-hidden': 'true' }, k.icon),
        h('div', { class: 'nm' }, k.name, h('small', { class: 'tplsub' }, k.meter ? t('meter.byReading', { unit: k.unit || '—' }) : t('meter.bySum'))),
        h('button', { class: 'mini kindedit', type: 'button', 'aria-label': t('settings.edit'), onclick: () => openKindWindow(d.utilityKinds.find((x) => x.id === k.id)) }, '✎'),
        h('button', { class: 'mini kindremove', type: 'button', 'aria-label': t('meter.kindRemove', { name: k.name }), onclick: () => { d.utilityKinds = d.utilityKinds.filter((x) => x.id !== k.id); S.save(); render(); } }, '✕')
      )
    );
  }
  card.append(h('button', { class: 'btn link addkind', type: 'button', onclick: () => openKindWindow(null) }, t('meter.kindAdd')));
  const missing = L.defaultKinds().filter((b) => !d.utilityKinds.some((x) => x.key === b.key));
  if (missing.length) card.append(h('button', { class: 'btn small kindsreset', type: 'button', onclick: () => { d.utilityKinds = d.utilityKinds.concat(missing); S.save(); render(); } }, t('meter.kindsRestore')));
  card.append(h('div', { class: 'hint' }, t('meter.kindsHint')));
  return card;
}
