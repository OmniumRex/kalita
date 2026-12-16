/* Калита (Kalita) — user interface. The window over a chart: the entries of one category. */
'use strict';

/**
 * Window over the statistics: the entries of one category in the month on screen.
 * Editing here is deliberately limited to moving an entry to another category (with Undo); everything else goes through the journal.
 */
/** `monthArg`: 'YYYY-MM', or '' for all time (the wallet's statistics); by default the month on screen. */
function openCategoryWindow(type, startId, monthArg) {
  const month = monthArg === undefined ? state.month : monthArg;
  let curId = startId;
  let onKey = null;
  let openId = null; // the entry whose actions are unfolded (one at a time)
  /** Categories in legend order (biggest first). The one on screen is kept even when it just became empty. */
  const order = () => {
    const ids = L.breakdown(L.summarize(L.statTxs(S.get()), month)[type + 'By']).map((i) => i.id);
    if (!ids.includes(curId)) ids.push(curId);
    return ids;
  };
  const label = (c) => (c ? c.icon + ' ' : '') + catName(c);
  const countText = (n) => t('catwin.count.' + new Intl.PluralRules(I18N.locale()).select(n), { n });

  function go(dir) {
    const ids = order();
    curId = ids[L.cycle(ids.length, ids.indexOf(curId), dir)];
    openId = null;
    win.render();
    win.el.scrollTop = 0;
    // the new category slides in from the side it was swiped/pressed towards
    win.el.classList.remove('slide-next', 'slide-prev');
    void win.el.offsetWidth;
    win.el.classList.add(dir > 0 ? 'slide-next' : 'slide-prev');
  }

  function move(tx, destId) {
    const d = S.get();
    const dest = catOf(destId);
    const next = L.moveToCategory(d.transactions, tx.id, dest);
    if (!next) return;
    const from = tx.categoryId;
    d.transactions = next;
    S.save();
    openId = null;
    render(); // the chart and totals behind the window
    win.render();
    toast(t('catwin.moved', { to: label(dest) }), {
      label: t('common.undo'),
      run: () => {
        const dd = S.get();
        dd.transactions = L.setCategory(dd.transactions, tx.id, from);
        S.save();
        render();
        if (openSheets.includes(win)) win.render();
      },
    });
  }

  function openInJournal(tx) {
    const m = L.monthKey(tx.date);
    const post = L.groupMonth(S.get().transactions, m).flatMap((day) => day.posts).find((p) => p.postId === tx.postId);
    win.close();
    state.month = m;
    state.tab = 'journal';
    render();
    scrollToTop();
    if (post) openForm(post);
  }

  /** Category list + an explicit "Move" button: arrow keys in a closed list change its value at once, that must not move anything. */
  function pickRow(tx, targets) {
    let dest = '';
    const btn = h('button', { class: 'btn small primary', disabled: true, onclick: () => dest && move(tx, dest) }, t('catwin.move'));
    const sel = h(
      'select',
      { 'aria-label': t('catwin.moveTo'), onchange: (e) => { dest = e.target.value; btn.disabled = !dest; } },
      h('option', { value: '' }, t('catwin.moveTo')),
      targets.map((c) => h('option', { value: c.id }, label(c)))
    );
    return [sel, btn];
  }

  /** One entry: date, photo thumbnail (if any), description, and on the right the amount with the rate / hours under it. */
  function entryRow(tx) {
    const under = [];
    if (tx.kind !== 'sum') under.push(`${tx.qty} ${t(tx.kind === 'hourly' ? 'journal.hours' : 'journal.days')} × ${tx.rate_in}`);
    if (tx.hours) under.push(`${fmtNum(tx.hours)} ${t('journal.hours')}`);
    if (tx.pay) under.push(t('wage.' + tx.pay));
    if (tx.full !== undefined && L.movesMoney(tx)) under.push(t('wage.got', { sum: fmt(tx.full, tx.currency) }));
    if (tx.currency !== base()) under.push('≈ ' + fmtBase(L.baseOf(tx)));
    const [yy, mm, dd] = tx.date.split('-');
    const targets = visibleCats(type).filter((c) => c.id !== tx.categoryId);
    const open = openId === tx.id;
    // a forgiven debt is not an entry: nothing to move or edit here, the row opens the debt itself
    const toggle = () => {
      if (tx.virtual) {
        win.close();
        return openDebtWindow(tx.debtId);
      }
      openId = open ? null : tx.id;
      win.render();
    };
    let thumb = null;
    if (tx.photos && tx.photos.length && hasPhotos()) {
      const img = h('img', { class: 'pthumb', alt: t('photo.alt'), width: '44', height: '44' });
      Photos.thumbUrl(tx.photos[0]).then((u) => { if (u) img.src = u; else img.classList.add('missing'); }).catch(() => img.classList.add('missing'));
      thumb = h('button', { class: 'cr-thumb', type: 'button', 'aria-label': t('photo.view'), onclick: () => viewPhoto(tx.photos[0]) }, img, tx.photos.length > 1 ? h('span', { class: 'cr-more' }, '+' + (tx.photos.length - 1)) : null);
    }
    return h(
      'div',
      { class: 'entryrow' + (open ? ' open' : '') },
      h(
        'div',
        { class: 'cr-line' },
        // every row has its date (a blank one reads as a mistake); another year is written under it
        h('span', { class: 'cr-date', onclick: toggle }, `${dd}.${mm}`, Number(yy) === new Date().getFullYear() ? null : h('small', null, yy), tx.time ? h('small', null, tx.time) : null),
        thumb,
        h(
          'button',
          { class: 'cr-head', type: 'button', 'aria-expanded': open ? 'true' : 'false', onclick: toggle },
          h('span', { class: 'cr-note' }, tx.note || ''),
          h('span', { class: 'cr-amt ' + (type === 'income' ? 'pos' : 'neg') }, fmt(tx.amount, tx.currency), under.map((u) => h('small', null, u)))
        )
      ),
      open ? h('div', { class: 'cr-act' }, pickRow(tx, targets), h('button', { class: 'btn small journal', onclick: () => openInJournal(tx) }, t('catwin.openJournal'))) : null
    );
  }

  const win = openSheet(
    () => {
      const d = S.get();
      const c = catOf(curId);
      const data = L.categoryEntries(L.statTxs(d), month, type, curId);
      const ids = order();
      const out = [
        h(
          'div',
          { class: 'sheethead' },
          h('div', { class: 'cathead' }, h('h2', null, label(c)), h('div', { class: 'sub' }, [month ? monthLabel(month) : t('wallet.allTime'), fmtBase(data.total), countText(data.count)].join(' · '))),
          h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => win.close() }, '✕')
        ),
      ];
      if (!data.count) out.push(h('div', { class: 'empty' }, t('catwin.empty')));
      for (const day of data.days) day.items.forEach((tx) => out.push(entryRow(tx)));
      if (ids.length > 1) {
        out.push(
          h(
            'div',
            { class: 'catnav' },
            h('button', { class: 'btn', 'aria-label': t('catwin.prev'), onclick: () => go(-1) }, '‹'),
            h('span', { class: 'pos' }, `${ids.indexOf(curId) + 1} / ${ids.length}`),
            h('button', { class: 'btn', 'aria-label': t('catwin.next'), onclick: () => go(1) }, '›')
          )
        );
      }
      return out;
    },
    { onClose: () => onKey && document.removeEventListener('keydown', onKey) }
  );
  // swipe left/right on the window = next/previous category (touch only; arrows and keys do the same)
  const swipeArea = win.el.parentElement; // the whole screen layer, also the dimmed part beside a short window
  swipeArea.classList.add('catwin');
  let touch0 = null;
  swipeArea.addEventListener('touchstart', (e) => {
    const tp = e.touches[0];
    touch0 = e.touches.length === 1 && !e.target.closest('select, input, textarea') ? { x: tp.clientX, y: tp.clientY } : null;
  }, { passive: true });
  swipeArea.addEventListener('touchcancel', () => { touch0 = null; }, { passive: true });
  swipeArea.addEventListener('touchend', (e) => {
    if (!touch0 || e.touches.length) return;
    const tp = e.changedTouches[0];
    const dir = L.swipeDir(touch0.x, touch0.y, tp.clientX, tp.clientY, window.innerWidth);
    touch0 = null;
    if (dir) go(dir);
  }, { passive: true });
  // ← → switch category on a keyboard (not while a list or field has the focus: there the arrows mean something else)
  onKey = (e) => {
    if (openSheets[openSheets.length - 1] !== win || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^(SELECT|INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      go(e.key === 'ArrowLeft' ? -1 : 1);
    }
  };
  document.addEventListener('keydown', onKey);
}
