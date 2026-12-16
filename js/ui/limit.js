/* Калита (Kalita) — user interface. The monthly spending limit: warning and notes. */
'use strict';

// ---------- spending limit ----------
function checkLimit(month, before) {
  const d = S.get();
  const lim = d.settings.limit;
  if (!lim.enabled || !(lim.amount > 0)) return;
  const spent = L.summarize(L.statTxs(d), month).expense;
  if (spent <= lim.amount) return;
  if (before > lim.amount) {
    toast(t('limit.toast', { sum: fmtBase(L.round2(spent - lim.amount)) }));
    return;
  }
  showLimitModal(month, spent);
}

function showLimitModal(month, spent) {
  const d = S.get();
  let note = '';
  let raise = String(Math.ceil(spent / 100) * 100);
  const keepNote = () => {
    if (note.trim()) {
      d.limitNotes.push({ month, text: note.trim(), ts: Date.now() });
      S.save();
    }
  };
  openSheet(
    (api) => [
      h('h2', null, '⚠️ ' + t('limit.title')),
      h('p', null, t('limit.text', { spent: fmtBase(spent), limit: fmtBase(d.settings.limit.amount) })),
      h('label', { class: 'field' }, h('span', null, t('limit.noteLabel')), h('textarea', { rows: '2', maxlength: '500', oninput: (e) => { note = e.target.value; } })),
      h('button', { class: 'btn primary block', onclick: () => { keepNote(); api.close(); render(); } }, t('limit.keep')),
      h(
        'div',
        { class: 'row' },
        h('label', { class: 'field' }, h('span', null, t('limit.raise')), h('input', { type: 'text', inputmode: 'decimal', value: raise, oninput: (e) => { raise = e.target.value; } })),
        h(
          'button',
          {
            class: 'btn fixed',
            onclick: () => {
              const v = L.parseNum(L.ungroup(raise, I18N.getLang()));
              if (!(v > 0)) return;
              d.settings.limit.amount = v;
              keepNote();
              S.save();
              api.close();
              render();
            },
          },
          'OK'
        )
      ),
      h('button', { class: 'btn danger block', onclick: () => { d.settings.limit.enabled = false; keepNote(); S.save(); api.close(); render(); } }, t('limit.disable')),
    ],
    { small: true, onEsc: (api) => { keepNote(); api.close(); render(); } }
  );
}

/**
 * The limit card opens this window: where the money stands against the limit, the notes ("why it went over") of the month,
 * and a field to add one more. Text typed but not saved is kept when the window is closed (same as the "limit exceeded" window).
 */
function openLimitWindow(month) {
  const d = S.get();
  let draft = '';
  const notesOf = () => d.limitNotes.filter((n) => n.month === month).sort((a, b) => b.ts - a.ts);
  function keepDraft() {
    if (!draft.trim()) return false;
    d.limitNotes.push({ month, text: draft.trim().slice(0, 500), ts: Date.now() });
    draft = '';
    S.save();
    return true;
  }
  function finish(api) {
    const saved = keepDraft();
    api.close();
    render();
    if (saved) toast(t('limit.noteSaved'));
  }
  const win = openSheet(
    (api) => {
      const lim = d.settings.limit;
      const spent = L.summarize(L.statTxs(d), month).expense;
      const st = L.limitStatus(spent, lim.amount);
      const notes = notesOf();
      const area = h('textarea', {
        rows: '3', maxlength: '500', 'data-key': 'note', placeholder: t('limit.notePlaceholder'), value: draft,
        oninput: (e) => { draft = e.target.value; add.disabled = !draft.trim(); },
      });
      const add = h('button', {
        class: 'btn primary block', type: 'button', disabled: !draft.trim(),
        onclick: () => { if (keepDraft()) { win.render(); render(); toast(t('limit.noteSaved')); const again = win.el.querySelector('[data-key="note"]'); if (again) again.focus(); } },
      }, t('limit.saveNote'));
      const bar = h('div', { class: 'bar' + (st.exceeded ? ' over' : '') }, h('i', { 'data-w': Math.min(100, Math.round(st.ratio * 100)) }));
      bar.firstChild.style.width = bar.firstChild.getAttribute('data-w') + '%';
      return [
        h('div', { class: 'sheethead' }, h('div', { class: 'cathead' }, h('h2', null, t('stats.limit')), h('div', { class: 'sub' }, monthLabel(month))), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => finish(api) }, '✕')),
        h('p', null, `${fmtBase(spent)} / ${fmtBase(lim.amount)}`),
        bar,
        h('div', { class: st.exceeded ? 'neg' : 'hint' }, st.exceeded ? t('stats.limitOver', { sum: fmtBase(st.over) }) : t('stats.limitLeft', { sum: fmtBase(L.round2(lim.amount - spent)) })),
        h('h3', { class: 'kgroup' }, t('stats.limitNotes')),
        notes.length
          ? h('div', { class: 'lnotes' }, notes.map((n) => h('div', { class: 'lnote' }, h('div', { class: 'lnbody' }, h('small', null, new Date(n.ts).toLocaleDateString(I18N.locale())), h('span', null, n.text)), h('button', {
            class: 'iconbtn lndel', type: 'button', 'aria-label': t('limit.deleteNote'), title: t('limit.deleteNote'),
            onclick: async () => {
              if (!(await confirmDialog(t('limit.deleteNoteConfirm'), t('common.delete'), true))) return;
              const at = d.limitNotes.indexOf(n);
              if (at >= 0) { d.limitNotes.splice(at, 1); S.save(); }
              if (openSheets.includes(win)) win.render();
              render();
            },
          }, trashIcon()))))
          : h('div', { class: 'hint' }, t('limit.noNotes')),
        h('label', { class: 'field' }, h('span', null, t('limit.addNote')), area),
        add,
        h('button', { class: 'btn block', type: 'button', onclick: () => finish(api) }, t('common.close')),
      ];
    },
    { dismissible: false, onEsc: (api) => finish(api) }
  );
}
