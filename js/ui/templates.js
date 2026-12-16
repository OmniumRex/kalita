/* Калита (Kalita) — user interface. Templates and repeating an entry: both open the entry window already filled in. */
'use strict';

/** A line of the entry form made from a saved line (a template, a repeated entry, a goal being spent). */
function filledLine(saved, type) {
  const cats = visibleCats(type);
  const own = cats.find((c) => c.id === saved.categoryId);
  const c = own || rankedCats(type)[0];
  const kind = type === 'income' ? saved.kind || 'sum' : 'sum';
  const text = (n) => (n == null ? '' : calcText(n));
  let rate = text(saved.rate_in);
  if (kind !== 'sum' && !rate && c && c.rates && c.rates[kind] != null) rate = calcText(c.rates[kind]);
  return { id: S.uid(), categoryId: c ? c.id : '', kind, qty: text(saved.qty), rate, hours: type === 'income' ? text(saved.hours) : '', pay: type === 'income' && (saved.pay === 'accrued' || saved.pay === 'advance') ? saved.pay : '', amount: kind === 'sum' ? text(saved.amount) : '', note: saved.note || '', photos: [], touched: true, lost: !!saved.categoryId && !own };
}

/** Lines of the form as template lines: only what was really typed. */
function typedLines(lines, type) {
  const num = (s, read = L.parseExpr) => {
    const n = read(s);
    return Number.isNaN(n) ? undefined : n;
  };
  return lines.map((ln) => L.templateLine({ categoryId: ln.categoryId, kind: ln.kind, note: ln.note.trim(), amount: num(ln.amount, readMoney), qty: num(ln.qty), rate_in: num(ln.rate, readMoney), hours: num(ln.hours || ''), pay: ln.pay }, type));
}

/** A small window asking for a template's name. */
function askTemplateName(start, onName) {
  const f = { name: start.slice(0, L.MAX_TEMPLATE_NAME) };
  let err = '';
  const save = (api) => {
    const name = f.name.trim();
    if (!name) {
      err = t('tpl.errName');
      return api.render();
    }
    api.close();
    onName(name);
  };
  const api = openSheet(
    (api) => [
      h('div', { class: 'sheethead' }, h('h2', null, t('tpl.nameTitle')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => api.close() }, '✕')),
      h('label', { class: 'field' }, h('span', null, t('tpl.name')), h('input', { type: 'text', maxlength: String(L.MAX_TEMPLATE_NAME), 'data-key': 'tpl-name', value: f.name, oninput: (e) => { f.name = e.target.value; }, onkeydown: enterSaves(() => save(api)) })),
      err ? h('div', { class: 'err', role: 'alert' }, err) : null,
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => save(api) }, t('common.save'))),
    ],
    { small: true }
  );
  api.el.querySelector('input').focus();
}

/** The buttons on top of a new entry; null when there are no templates. */
function templateRow(onPick) {
  const list = S.get().templates;
  if (!list.length) return null;
  return h(
    'div',
    { class: 'tplrow', role: 'group', 'aria-label': t('tpl.title') },
    list.map((tpl) => {
      const c = catOf(tpl.lines[0].categoryId);
      return h('button', { class: 'chip', type: 'button', 'data-tpl': tpl.id, onclick: () => onPick(tpl) }, (c ? c.icon + ' ' : '') + tpl.name);
    })
  );
}

/** Settings: rename, reorder and delete. Null while there is nothing to manage. */
function templatesCard() {
  const d = S.get();
  if (!d.templates.length) return null;
  const card = h('section', { class: 'card templates' }, h('h3', null, t('tpl.title')));
  const move = (i, dir) => {
    const list = d.templates;
    [list[i], list[i + dir]] = [list[i + dir], list[i]];
    S.save();
    render();
  };
  d.templates.forEach((tpl, i) => {
    const c = catOf(tpl.lines[0].categoryId);
    const amount = tpl.lines.reduce((s, l) => s + (l.kind === 'sum' ? l.amount || 0 : (l.qty || 0) * (l.rate_in || 0)), 0);
    card.append(
      h(
        'div',
        { class: 'catrow', 'data-tpl': tpl.id },
        h('div', { class: 'dot', cvar: c ? c.color : '#64748b' }, c ? c.icon : '•'),
        h('div', { class: 'nm' }, tpl.name, h('small', { class: 'tplsub' }, [t('type.' + tpl.type), c ? catName(c) : '', amount ? fmt(L.round2(amount), tpl.currency) : ''].filter(Boolean).join(' · '))),
        h('button', { class: 'mini', type: 'button', 'aria-label': t('settings.up'), disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        h('button', { class: 'mini', type: 'button', 'aria-label': t('settings.down'), disabled: i === d.templates.length - 1, onclick: () => move(i, 1) }, '↓'),
        h('button', { class: 'mini', type: 'button', 'aria-label': t('settings.edit'), onclick: () => askTemplateName(tpl.name, (name) => { S.saveTemplate({ ...tpl, name }); render(); }) }, '✎'),
        h('button', { class: 'mini', type: 'button', 'aria-label': t('common.delete'), onclick: async () => { if (!(await confirmDialog(t('tpl.deleteConfirm', { name: tpl.name }), t('common.delete'), true))) return; S.deleteTemplate(tpl.id); render(); } }, '✕')
      )
    );
  });
  return card;
}
