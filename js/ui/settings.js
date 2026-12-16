/* Калита (Kalita) — user interface. The Settings tab, the category editor, the keyboard guide and the monthly backup reminder. */
'use strict';

/** The keyboard guide: what every key does, in a small window over Settings. Everything listed here is really implemented (and tested). */
function openKeysGuide() {
  const kbd = (k) => h('kbd', null, k);
  const combo = (keys) => h('span', { class: 'kcombo' }, keys.flatMap((k, i) => (i ? [h('span', { class: 'kplus' }, '+'), kbd(k)] : [kbd(k)])));
  const alt = (list) => h('span', { class: 'kalt' }, list.flatMap((c, i) => (i ? [h('span', { class: 'kor' }, t('keys.or')), combo(c)] : [combo(c)])));
  const GROUPS = [
    ['keys.gAll', [
      [[['Tab'], ['Shift', 'Tab']], 'keys.tab'],
      [[['Enter'], ['Space']], 'keys.press'],
      [[['Esc']], 'keys.esc'],
      [[['Alt', '←']], 'keys.back'],
    ]],
    ['keys.gForm', [
      [[['Ctrl', 'Enter'], ['⌘', 'Enter']], 'keys.save'],
      [[['Enter']], 'keys.enter'],
      [[['←', '→'], ['↑', '↓']], 'keys.formCats'],
    ]],
    ['keys.gCat', [
      [[['←'], ['→']], 'keys.catArrows'],
    ]],
    ['keys.gChart', [
      [[['←'], ['→']], 'keys.chartDays'],
      [[['Shift', '←'], ['Shift', '→']], 'keys.chartWeek'],
      [[['Home'], ['End']], 'keys.chartEnds'],
    ]],
  ];
  openSheet(
    (api) => [
      h('div', { class: 'sheethead' }, h('h2', null, t('keys.title')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => api.close() }, '✕')),
      ...GROUPS.flatMap(([title, rows]) => [
        h('h3', { class: 'kgroup' }, t(title)),
        h('dl', { class: 'keys' }, rows.flatMap(([combos, text]) => [h('dt', null, alt(combos)), h('dd', null, t(text))])),
      ]),
      h('p', { class: 'hint' }, t('keys.touch')),
      h('button', { class: 'btn primary block', type: 'button', onclick: () => api.close() }, t('common.ok')),
    ],
    { dismissible: true }
  );
}

// ---------- settings ----------
/** A new base currency (only possible with nothing recorded): every remembered rate was relative to the old one. */
function changeBase(code) {
  const st = S.get().settings;
  if (code !== st.base) {
    st.base = code;
    st.lastRates = {};
    st.walletRates = {};
  }
  S.save();
  render();
}

/** A card whose long content is folded away until its title is tapped. */
function foldCard(key, cls, title) {
  const open = !!state.unfolded[key];
  const card = h(
    'section',
    { class: 'card fold ' + cls },
    h('h3', null, h('button', { type: 'button', class: 'foldbtn', 'data-fold': key, 'aria-expanded': open ? 'true' : 'false', onclick: () => {
      state.unfolded[key] = !open;
      render();
      const again = document.querySelector(`[data-fold="${key}"]`);
      if (again) again.focus({ preventScroll: true });
    } }, h('span', null, title), h('span', { 'aria-hidden': 'true' }, open ? '▾' : '▸')))
  );
  return { card, open };
}

/** Reads and checks a backup file. Returns { valid, pics }; throws when it is not a backup of this app. */
async function readBackup(file) {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  const isZip = head[0] === 0x50 && head[1] === 0x4b; // "PK": a backup with photos, whatever the file is called
  if (!isZip) {
    if (file.size > 20 * 1024 * 1024) throw new Error('too big');
    return { valid: L.validateData(JSON.parse(await file.text())), pics: new Map() };
  }
  if (file.size > L.ZIP_LIMITS.maxTotal + 64 * 1024 * 1024) throw new Error('too big');
  toast(t('settings.importReading'));
  const parsed = L.parseBackupZip(new Uint8Array(await file.arrayBuffer()));
  return { valid: L.validateData(JSON.parse(parsed.json)), pics: parsed.photos };
}

/** Photos first, one by one. Returns the ids now on the device, or null when there is no room (the data stays untouched). */
async function storePhotos(data, pics) {
  const have = new Set();
  if (!hasPhotos()) return have;
  (await Photos.list()).forEach((p) => have.add(p.id)); // photos that are already on this device stay linked
  for (const id of L.photoIds(L.photoOwners(data))) {
    const bytes = pics.get(id);
    if (!bytes || have.has(id)) continue;
    let rec = null;
    try {
      rec = await Photos.fromBackup(id, bytes);
    } catch (err) {
      continue; // not a readable picture: the entry keeps its data, only the link goes
    }
    try {
      await Photos.put(rec);
    } catch (err) {
      toast(t('settings.importSpace'));
      return null;
    }
    have.add(id);
  }
  return have;
}

/** The previous state is kept one step back; if writing fails nothing changes. */
function putData(data) {
  S.savePrev();
  if (!S.replaceAll(data)) {
    toast(t('settings.importErr'));
    return false;
  }
  I18N.setLang(S.get().settings.lang);
  render();
  return true;
}

async function restoreBackup({ valid, pics }) {
  const have = await storePhotos(valid, pics);
  if (!have) return;
  const fixed = L.dropMissingPhotos(valid, have);
  if (putData(fixed.data)) toast(fixed.dropped ? t('settings.importDropped', { n: fixed.dropped }) : t('settings.importOk'));
}

/** Shows what would be added and asks before doing it. */
function addFromBackup({ valid, pics }) {
  const f = { similar: false };
  const count = () => L.mergeData(S.get(), valid, { keepSimilar: f.similar });
  const first = count();
  if (first.err) return toast(t('merge.errBase', { cur: first.base }));
  if (!Object.values(first.added).some(Boolean) && !first.similar) return toast(t('merge.nothing'));
  const sheet = openSheet((api) => {
    const r = count();
    const line = (key, n) => (n ? h('div', { class: 'walrow' }, h('span', null, t(key)), h('b', null, String(n))) : null);
    return [
      h('div', { class: 'sheethead' }, h('h2', null, t('settings.merge')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => api.close() }, '✕')),
      h('div', { class: 'hint' }, t('merge.hint')),
      h('div', { class: 'mergesum' }, line('merge.entries', r.added.entries), line('merge.transfers', r.added.transfers), line('merge.other', r.added.other), line('merge.accounts', r.added.accounts), line('merge.cats', r.added.categories), line('merge.same', r.same), f.similar ? null : line('merge.skipped', r.similar)),
      r.similar ? h('label', { class: 'setrow' }, h('input', { type: 'checkbox', 'data-key': 'merge-similar', checked: f.similar, onchange: (e) => { f.similar = e.target.checked; api.render(); } }), h('span', { class: 'grow' }, t('merge.similarToo', { n: r.similar }))) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary mergeadd', type: 'button', disabled: !Object.values(r.added).some(Boolean), onclick: async () => {
        api.close();
        const result = count();
        const have = await storePhotos(result.data, pics);
        if (!have) return;
        // only links brought by the file can be empty: your own photos are on the device
        if (putData(L.dropMissingPhotos(result.data, have).data)) toast(t('merge.done'));
      } }, t('merge.add'))),
    ];
  }, { small: true });
  return sheet;
}

function settingsView() {
  const d = S.get();
  const wrap = h('main', null);

  // general
  const hasTx = d.transactions.length > 0 || d.transfers.length > 0 || d.goals.length > 0 || d.debts.length > 0;
  const general = h('section', { class: 'card' }, h('h3', null, t('settings.general')));
  general.append(...present([
    h(
      'label',
      { class: 'field' },
      h('span', null, t('settings.language')),
      h('select', { onchange: (e) => { d.settings.lang = e.target.value; I18N.setLang(d.settings.lang); S.save(); render(); } }, I18N.LANGS.map((l) => h('option', { value: l.code, selected: l.code === d.settings.lang }, l.label)))
    ),
    h(
      'label',
      { class: 'field' },
      h('span', null, t('settings.theme')),
      h('select', { onchange: (e) => { d.settings.theme = e.target.value; S.save(); render(); } }, L.THEMES.map((m) => h('option', { value: m, selected: m === d.settings.theme }, t('settings.theme.' + m))))
    ),
    h(
      'label',
      { class: 'field' },
      h('span', null, t('settings.chartType')),
      h('select', { 'data-key': 'chartType', onchange: (e) => { d.settings.chartType = e.target.value; S.save(); } }, ['donut', 'bars'].map((k) => h('option', { value: k, selected: k === d.settings.chartType }, t('stats.chart.' + k))))
    ),
    h(
      'label',
      { class: 'field' },
      h('span', null, t('settings.baseCurrency')),
      h(
        'select',
        {
          disabled: hasTx,
          onchange: (e) => {
            if (e.target.value === '__other') {
              e.target.value = d.settings.base; // the list shows the real currency until a code is entered
              otherCurrencyDialog((code) => { changeBase(code); });
              return;
            }
            changeBase(e.target.value);
          },
        },
        curList()
          .map((c) => h('option', { value: c, selected: c === d.settings.base }, curLabel(c)))
          .concat(h('option', { value: '__other' }, t('cur.other')))
      )
    ),
    hasTx ? h('div', { class: 'hint' }, t('settings.baseLocked')) : null,
    h(
      'label',
      { class: 'field' },
      h('span', null, t('settings.rateSource')),
      h(
        'select',
        { 'data-key': 'rateSource', onchange: (e) => { d.settings.rateSource = e.target.value; S.save(); render(); } },
        L.RATE_CHOICES.map((c) =>
          h('option', { value: c, selected: c === d.settings.rateSource }, c === 'auto' ? t('rate.auto', { name: t('rate.src.' + L.rateSourceFor({ base: d.settings.base })) }) : c === 'off' ? t('rate.off') : t('rate.src.' + c))
        )
      )
    ),
    h('div', { class: 'hint' }, t('settings.rateSourceHint'))
  ]));
  if (state.installEvent) {
    general.append(h('button', { class: 'btn block', onclick: async () => { const ev = state.installEvent; state.installEvent = null; ev.prompt(); render(); } }, '📲 ' + t('settings.install')));
  }

  // limit
  const limitCard = (
    h(
      'section',
      { class: 'card' },
      h('h3', null, t('settings.limitTitle')),
      h('label', { class: 'setrow' }, h('input', { type: 'checkbox', checked: d.settings.limit.enabled, onchange: (e) => { d.settings.limit.enabled = e.target.checked; S.save(); } }), h('span', { class: 'grow' }, t('settings.limitOn'))),
      h(
        'label',
        { class: 'field' },
        h('span', null, `${t('settings.limitAmount')} (${d.settings.base})`),
        h('input', {
          type: 'text',
          inputmode: 'decimal',
          value: d.settings.limit.amount ? calcText(d.settings.limit.amount) : '',
          onchange: (e) => {
            const v = L.parseNum(L.ungroup(e.target.value, I18N.getLang()));
            d.settings.limit.amount = Number.isNaN(v) ? 0 : v;
            S.save();
          },
        })
      ),
      h('div', { class: 'hint' }, t('settings.limitHint'))
    )
  );

  // keyboard
  const keyboardCard = (
    h(
      'section',
      { class: 'card' },
      h('h3', null, t('settings.keyboard')),
      h(
        'label',
        { class: 'field' },
        h('span', null, t('settings.enterMode')),
        h('select', { onchange: (e) => { d.settings.enterMode = e.target.value; S.save(); } }, L.ENTER_MODES.map((m) => h('option', { value: m, selected: m === d.settings.enterMode }, t('settings.enterMode.' + m))))
      ),
      h('div', { class: 'hint' }, t('settings.keyboardHint')),
      h('button', { class: 'btn block', type: 'button', onclick: openKeysGuide }, t('keys.open'))
    )
  );

  // backup reminder
  const lastB = d.settings.lastBackup;
  const lastLabel = lastB ? new Date(...lastB.split('-').map((x, i) => (i === 1 ? Number(x) - 1 : Number(x)))).toLocaleDateString(I18N.locale()) : '';
  const reminderCard = (
    h(
      'section',
      { class: 'card' },
      h('h3', null, t('settings.backupTitle')),
      h('label', { class: 'setrow' }, h('input', { type: 'checkbox', checked: d.settings.backupRemind, onchange: (e) => { d.settings.backupRemind = e.target.checked; S.save(); } }), h('span', { class: 'grow' }, t('settings.backupRemind'))),
      h('div', { class: 'hint' }, lastB ? t('settings.backupLast', { date: lastLabel }) : t('settings.backupNone')),
      h(
        'button',
        {
          class: 'btn block',
          onclick: () => {
            download('kalita-backup-reminder.ics', L.backupIcs({ today: L.todayStr(), summary: t('backup.icsTitle'), description: t('backup.icsText') }), 'text/calendar;charset=utf-8');
            toast(t('settings.backupCalDone'));
          },
        },
        '📅 ' + t('settings.backupCal')
      ),
      h('div', { class: 'hint' }, t('settings.backupCalHint'))
    )
  );

  // categories
  const folded = foldCard('cats', 'categories', `${t('settings.categories')} (${d.categories.filter((c) => !c.archived).length})`);
  const cats = folded.card;
  if (folded.open) {
    cats.append(
      h(
        'div',
        { class: 'seg' },
        ['income', 'expense'].map((tp) => h('button', { 'aria-pressed': state.catTab === tp ? 'true' : 'false', onclick: () => { state.catTab = tp; render(); } }, t('type.' + tp)))
      )
    );
    const all = d.categories.filter((c) => c.type === state.catTab);
    const active = all.filter((c) => !c.archived);
    const archived = all.filter((c) => c.archived);
    const move = (c, dir) => {
      const j = active.indexOf(c) + dir;
      if (j < 0 || j >= active.length) return;
      const a = d.categories.indexOf(c);
      const b = d.categories.indexOf(active[j]);
      [d.categories[a], d.categories[b]] = [d.categories[b], d.categories[a]];
      S.save();
      render();
    };
    const row = (c, i) =>
      h(
        'div',
        { class: 'catrow' + (c.archived ? ' arch' : '') },
        h('div', { class: 'dot', cvar: c.color }, c.icon),
        h('div', { class: 'nm' }, catName(c)),
        c.archived
          ? h('button', { class: 'btn', onclick: () => { c.archived = false; S.save(); render(); } }, t('common.restore'))
          : [
              h('button', { class: 'mini', 'aria-label': t('settings.up'), disabled: i === 0, onclick: () => move(c, -1) }, '↑'),
              h('button', { class: 'mini', 'aria-label': t('settings.down'), disabled: i === active.length - 1, onclick: () => move(c, 1) }, '↓'),
              h('button', { class: 'mini', 'aria-label': t('settings.edit'), onclick: () => openCategoryEditor(c) }, '✎'),
            ]
      );
    active.forEach((c, i) => cats.append(row(c, i)));
    cats.append(h('button', { class: 'btn link', onclick: () => openCategoryEditor(null) }, t('settings.catAdd')));
    if (archived.length) {
      cats.append(h('h3', null, t('settings.catArchived')));
      archived.forEach((c) => cats.append(row(c, 0)));
    }
  }

  // photos (only when there are some)
  let photosCard = null;
  if (hasPhotos()) {
    const info = h('div', { class: 'hint' }, '…');
    const card = h('section', { class: 'card', hidden: true }, h('h3', null, t('settings.photosTitle')), info);
    const del = h(
      'button',
      {
        class: 'btn danger block',
        onclick: async () => {
          if (!(await confirmDialog(t('settings.photosDeleteConfirm'), t('settings.photosDelete'), true))) return;
          try {
            await Photos.clear();
          } catch (err) {
            return toast(t('backup.err'));
          }
          d.transactions = d.transactions.map(({ photos, ...rest }) => rest);
          d.transfers = d.transfers.map(({ photos, ...rest }) => rest);
          d.gifts = d.gifts.map(({ photos, ...rest }) => rest);
          S.save();
          render();
          toast(t('settings.photosDeleted'));
        },
      },
      trashIcon(), ' ' + t('settings.photosDelete')
    );
    card.append(del);
    photosCard = card;
    Photos.stats().then(async (st) => {
      if (!st.count || !card.isConnected) return;
      const mb = st.bytes / (1024 * 1024);
      const size = mb < 1 ? Math.max(1, Math.round(st.bytes / 1024)) + ' ' + t('settings.kb') : (mb < 10 ? mb.toFixed(1) : Math.round(mb)) + ' ' + t('settings.mb');
      info.textContent = t('settings.photosInfo', { n: st.count, size });
      const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted().catch(() => true) : true;
      if (!persisted) card.insertBefore(h('div', { class: 'hint' }, t('settings.photosNotPersistent')), del);
      card.hidden = false;
    }).catch(() => {});
  }

  // data
  // two ways in from the same kind of file: replace everything, or add what is not there yet
  let adding = false;
  const fileInput = h('input', {
    type: 'file',
    accept: 'application/json,.json,application/zip,.zip,text/plain,.txt', // .txt: a copy sent through "Share"
    hidden: true,
    onchange: async (e) => {
      const file = e.target.files[0];
      e.target.value = '';
      if (!file) return;
      try {
        // The file is untrusted: it is fully checked before anything on the device is touched.
        const read = await readBackup(file);
        if (adding) addFromBackup(read);
        else if (await confirmDialog(t('settings.importConfirm'), t('settings.import'), true)) await restoreBackup(read);
      } catch (err) {
        toast(t('settings.importErr'));
      }
    },
  });
  const stamp = L.todayStr();
  const dataCard = (
    h(
      'section',
      { class: 'card' },
      h('h3', null, t('settings.data')),
      h('button', { class: 'btn block', onclick: () => download(`kalita-${stamp}.csv`, L.toCSV(L.statTxs(d), (id) => catName(catOf(id)), { accounts: L.allAccounts(d), accountName: accName, transfers: d.transfers, debtMoves: L.debtMoves(d), gifts: d.gifts }), 'text/csv;charset=utf-8') }, '📄 ' + t('settings.exportCsv')),
      h('button', { class: 'btn block', onclick: async () => { const r = await exportBackup(); render(); if (backupNote(r)) toast(backupNote(r)); } }, '💾 ' + t('settings.exportJson')),
      canShareFiles() ? h('button', { class: 'btn block sharebtn', onclick: () => shareBackup(() => render()) }, '📤 ' + t('backup.send')) : null,
      h('button', { class: 'btn block restorebtn', onclick: () => { adding = false; fileInput.click(); } }, '📥 ' + t('settings.import')),
      h('button', { class: 'btn block mergebtn', onclick: () => { adding = true; fileInput.click(); } }, '➕ ' + t('settings.merge')),
      h('div', { class: 'hint' }, t('settings.importHint')),
      fileInput,
      S.hasPrev()
        ? h(
            'button',
            {
              class: 'btn block',
              onclick: async () => {
                if (!(await confirmDialog(t('settings.restorePrevConfirm'), t('settings.restorePrev'), true))) return;
                if (S.swapPrev()) { I18N.setLang(S.get().settings.lang); render(); toast(t('settings.restorePrevOk')); } else toast(t('settings.importErr'));
              },
            },
            '↩️ ' + t('settings.restorePrev')
          )
        : null,
      S.hasPrev() ? h('div', { class: 'hint' }, t('settings.restorePrevHint')) : null,
      h('div', { class: 'hint' }, t('settings.about'))
    )
  );
  // deleting everything stands alone at the very bottom, away from "restore"
  const wipeCard = h('section', { class: 'card' },
      h(
        'button',
        {
          class: 'btn danger block',
          onclick: async () => {
            if (await confirmDialog(t('settings.wipeConfirm'), t('settings.wipe'), true)) {
              const photoIdsBefore = L.photoIds(L.photoOwners(S.get()));
              S.wipe();
              I18N.setLang(S.get().settings.lang);
              render();
              if (hasPhotos()) Photos.clear().then(() => Photos.forget(photoIdsBefore)).catch(() => toast(t('settings.wipePhotosErr')));
            }
          },
        },
        trashIcon(), ' ' + t('settings.wipe')
      )
  );

  // by importance: what is used and what protects the data first, set-once things below
  // (a card may be still loading its content, so the order is fixed here, not by who is ready)
  wrap.append(...present([cats, templatesCard(), limitCard, sectionsCard(), kindsCard(), dataCard, reminderCard, general, openingCard(true), keyboardCard, photosCard, wipeCard]));
  return wrap;
}

function firstGrapheme(s) {
  s = s.trim();
  if (!s) return '';
  if (window.Intl && Intl.Segmenter) return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)][0].segment;
  return Array.from(s).slice(0, 2).join('');
}

function openCategoryEditor(cat) {
  const d = S.get();
  const isNew = !cat;
  const f = { name: cat ? catName(cat) : '', icon: cat ? cat.icon : '📦', color: cat ? cat.color : PALETTE[0], payroll: L.isPayroll(cat) };
  const income = (cat ? cat.type : state.catTab) === 'income';
  /** Kept only where it says something the category does not say by itself. */
  const setPayroll = (c) => {
    if (!income) return;
    if (f.payroll) c.payroll = true;
    else if (c.key === 'salary') c.payroll = false;
    else delete c.payroll;
  };
  let err = '';
  openSheet(
    function build(api) {
      const iconInput = h('input', { type: 'text', maxlength: '8', value: f.icon, oninput: (e) => { f.icon = e.target.value; } });
      const out = [
        h('div', { class: 'sheethead' }, h('h2', null, isNew ? t('settings.catNew') : t('settings.catEdit')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => api.close() }, '✕')),
        h('label', { class: 'field' }, h('span', null, t('settings.catName')), h('input', { type: 'text', maxlength: '40', value: f.name, oninput: (e) => { f.name = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, t('settings.catIcon')), iconInput),
        h('div', { class: 'emojis many' }, EMOJIS.map((e) => h('button', { class: 'emoji', onclick: () => { f.icon = e; iconInput.value = e; } }, e))),
        h('div', { class: 'field' }, h('span', null, t('settings.catColor'))),
        h('div', { class: 'swatches' }, PALETTE.map((c) => h('button', { class: 'swatch', cvar: c, 'aria-label': c, 'aria-pressed': f.color === c ? 'true' : 'false', onclick: () => { f.color = c; api.render(); } }))),
      ];
      if (income) {
        out.push(
          h('label', { class: 'setrow' }, h('input', { type: 'checkbox', 'data-key': 'cat-payroll', checked: f.payroll, onchange: (e) => { f.payroll = e.target.checked; } }), h('span', { class: 'grow' }, t('settings.catPayroll'))),
          h('div', { class: 'hint' }, t('settings.catPayrollHint'))
        );
      }
      if (err) out.push(h('div', { class: 'err', role: 'alert' }, err));
      const actions = h('div', { class: 'actions' });
      if (!isNew) {
        actions.append(
          h(
            'button',
            {
              class: 'btn danger',
              onclick: async () => {
                const used = S.isCategoryUsed(cat.id);
                if (!(await confirmDialog(used ? t('settings.catDeleteUsed') : t('settings.catDeleteFree'), t('common.delete'), true))) return;
                if (used) cat.archived = true;
                else d.categories.splice(d.categories.indexOf(cat), 1);
                S.save();
                api.close();
                render();
              },
            },
            t('common.delete')
          )
        );
      }
      actions.append(
        h(
          'button',
          {
            class: 'btn primary',
            onclick: () => {
              const name = f.name.trim();
              if (!name) {
                err = t('settings.catNameRequired');
                api.render();
                return;
              }
              const icon = firstGrapheme(f.icon) || '📦';
              if (isNew) {
                const made = { id: S.uid(), type: state.catTab, name, icon, color: f.color, archived: false, rates: {} };
                setPayroll(made);
                d.categories.push(made);
              } else {
                if (!(cat.key && name === t('cat.' + cat.key))) cat.name = name;
                else delete cat.name;
                cat.icon = icon;
                cat.color = f.color;
                setPayroll(cat);
              }
              S.save();
              api.close();
              render();
            },
          },
          t('common.save')
        )
      );
      out.push(actions);
      return out;
    },
    {}
  );
}

// ---------- monthly backup reminder ----------
function maybeRemindBackup() {
  const d = S.get();
  const today = L.todayStr();
  if (!L.backupDue(d.settings, today, d.transactions)) return;
  d.settings.backupAskedOn = today; // at most once a day, however the window gets closed
  S.save();
  openSheet(
    (api) => [
      h('h2', null, '💾 ' + t('backup.title')),
      h('p', null, t('backup.text')),
      h('button', { class: 'btn primary block', onclick: async () => { const r = await exportBackup(); if (!r.ok) return; api.close(); render(); toast(backupNote(r) || t('backup.saved')); } }, t('backup.now')),
      canShareFiles() ? h('button', { class: 'btn block sharenow', onclick: () => shareBackup(() => { api.close(); render(); }) }, '📤 ' + t('backup.send')) : null,
      h('button', { class: 'btn block', onclick: () => api.close() }, t('backup.later')),
      h('button', { class: 'btn block', onclick: () => { d.settings.backupRemind = false; S.save(); api.close(); render(); } }, t('backup.never')),
    ],
    { small: true, dismissible: true }
  );
}
