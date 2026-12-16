/* Калита (Kalita) — user interface. Category charts (donut and bars) and their card, used by Statistics and the Wallet. */
'use strict';

/** Donut with the name and percent written next to each sector (sectors under 5% are only in the list below). */
function donut(items, onPick) {
  const W = 360;
  const H = 250;
  const cx = W / 2;
  const cy = H / 2;
  const r = 56; // middle of the ring
  const sw = 22;
  const C = 2 * Math.PI * r;
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'donut', role: 'img', 'aria-hidden': 'true' });
  svg.append(svgEl('circle', { cx, cy, r, fill: 'none', 'stroke-width': sw, class: 'donut-bg' }));
  let acc = 0;
  for (const it of items) {
    const len = C * it.share;
    const seg = svgEl('circle', { cx, cy, r, fill: 'none', stroke: it.color, 'stroke-width': sw, 'stroke-dasharray': `${len} ${C - len}`, 'stroke-dashoffset': -acc, transform: `rotate(-90 ${cx} ${cy})` });
    if (onPick) {
      seg.setAttribute('class', 'seg-hit'); // the list below is the keyboard/screen-reader way in; the ring and labels are for the finger
      seg.addEventListener('click', () => onPick(it));
    }
    svg.append(seg);
    acc += len;
  }
  const lay = L.donutLabelLayout(items.map((it) => it.share), { cx, cy, r: r + sw / 2, top: 14, bottom: H - 14, minGap: 30, pad: 10 });
  for (const p of lay) {
    const it = items[p.i];
    const end = p.side === 'left';
    const g = svgEl('g', { class: onPick ? 'dlabel seg-hit' : 'dlabel' });
    g.append(svgEl('line', { x1: p.ax, y1: p.ay, x2: p.x - (end ? -4 : 4), y2: p.y - 4, class: 'dlead' }));
    const name = svgEl('text', { x: p.x, y: p.y - 2, 'text-anchor': end ? 'end' : 'start', class: 'dname' });
    name.textContent = trunc(it.name, 10);
    const pct = svgEl('text', { x: p.x, y: p.y + 11, 'text-anchor': end ? 'end' : 'start', class: 'dpct' });
    pct.textContent = Math.round(it.share * 100) + '%';
    g.append(name, pct);
    if (onPick) g.addEventListener('click', () => onPick(it));
    svg.append(g);
  }
  return svg;
}

/** After every render: show the biggest bar (it is on the right) first, and tell the user when there is more to the left. */
function fitBars() {
  document.querySelectorAll('.bars').forEach((el) => {
    el.scrollLeft = el.scrollWidth; // the biggest, on the right, first
    // the line under the bars keeps its place; it only shows when there is something to scroll to
    el.nextElementSibling.classList.toggle('invis', !(el.scrollWidth > el.clientWidth + 1));
  });
}

/** Where the user had scrolled each row of bars (by card title), so that redrawing the same screen keeps it. */
function barPlaces() {
  const places = new Map();
  document.querySelectorAll('.bars').forEach((el) => {
    const title = el.closest('.card').querySelector('h3').textContent;
    if (el.scrollLeft < el.scrollWidth - el.clientWidth - 1) places.set(title, el.scrollLeft);
  });
  return places;
}

/** Vertical bars, smallest on the left. Fixed bar width: a long row scrolls sideways instead of squeezing the labels. */
function bars(items, onPick, mask) {
  const sorted = L.ascending(items);
  const max = Math.max(...sorted.map((it) => it.total));
  const vals = sorted.map((it) => (mask ? MASK : fmtShort(it.total, base(), 1)));
  const colW = Math.min(150, Math.max(72, Math.ceil(Math.max(...vals.map((v) => v.length)) * 6.6) + 12));
  const row = h(
    'div',
    { class: 'bars', role: 'list', tabindex: '0', 'aria-label': t('stats.chartBars') },
    sorted.map((it, k) => {
      const bar = h('i', { class: 'bar', cvar: it.color });
      bar.style.setProperty('height', Math.max(3, Math.round((120 * it.total) / max)) + 'px');
      const col = h(
        'button',
        { class: 'barcol', type: 'button', role: 'listitem', 'aria-label': mask ? it.name : `${it.name}: ${fmtBase(it.total)}`, onclick: () => onPick(it) },
        h('span', { class: 'bartrack' }, h('span', { class: 'barval' }, vals[k]), bar),
        h('span', { class: 'barlbl' }, it.name)
      );
      col.style.setProperty('width', colW + 'px');
      return col;
    })
  );
  return row;
}

/**
 * Income or expense by category: donut or bars (the choice is in Settings), then the full list. `o.month`: the month the category
 * window opens for ('' = all time, used by the wallet; default = the month on screen). `o.mask`: hide the amounts (wallet's eye).
 */
function breakdownCard(title, by, type, o) {
  const d = S.get();
  const { month, mask } = o || {};
  const money = (n) => (mask ? MASK : fmtBase(n));
  const decorate = (it) => {
    const c = catOf(it.id);
    return { ...it, color: c ? c.color : '#64748b', name: (c ? c.icon + ' ' : '') + catName(c) };
  };
  const all = L.breakdown(by).map(decorate); // the list under the chart always shows every category
  const card = h('section', { class: 'card' }, h('h3', null, title));
  if (!all.length) {
    card.append(h('div', { class: 'hint' }, t(o && o.month === '' ? 'stats.emptyAll' : 'stats.empty'))); // '' = the all-time cards on the wallet
    return card;
  }
  const chart = L.chartItems(by, [...state.hidden]); // the chart itself skips the ones switched off
  const shown = chart.items.map(decorate);
  const pick = (it) => openCategoryWindow(type, it.id, month);
  // the line is always there (only hidden): switching a category off must not push the chart down
  card.append(h('div', { class: 'hiddenrow' + (chart.hidden ? '' : ' invis') }, h('span', null, t('stats.hidden', { n: chart.hidden })), h('button', { class: 'linkbtn', type: 'button', onclick: () => { all.forEach((it) => state.hidden.delete(it.id)); render(); } }, t('stats.showAll'))));
  const draw = (items, onPick) =>
    d.settings.chartType === 'bars'
      ? h('div', null, bars(items, onPick, mask), h('div', { class: 'hint barhint invis' }, '← ' + t('stats.scrollHint')))
      : h('div', { class: 'chartrow' }, donut(items, onPick));
  if (shown.length) card.append(draw(shown, pick));
  else {
    // everything switched off: the chart of everything holds the place, unseen, with the explanation over it
    const ghost = h('div', { class: 'invis', 'aria-hidden': 'true' }, draw(all, null));
    card.append(h('div', { class: 'ghostbox' }, ghost, h('div', { class: 'hint over' }, t('stats.allHidden'))));
  }
  card.append(
    h(
      'div',
      { class: 'legend' },
      all.map((it) => {
        const off = state.hidden.has(it.id);
        return h(
          'div',
          { class: 'legline' + (off ? ' off' : '') },
          h(
            'button',
            { class: 'legrow', type: 'button', 'aria-label': t('catwin.open', { name: it.name }), onclick: () => pick(it) },
            h('span', { class: 'sw', cvar: it.color }),
            h('span', { class: 'n' }, it.name),
            h('span', { class: 'p' }, Math.round(it.share * 100) + '%'),
            h('span', { class: 'a' }, money(it.total))
          ),
          h(
            'button',
            {
              class: 'eye',
              type: 'button',
              'data-cat': it.id,
              'aria-pressed': off ? 'false' : 'true',
              'aria-label': t('stats.onChart', { name: it.name }),
              onclick: () => {
                if (off) state.hidden.delete(it.id);
                else state.hidden.add(it.id);
                render();
                const again = document.querySelector(`.eye[data-cat="${it.id}"]`); // the view is rebuilt: keep the keyboard where it was
                if (again) again.focus({ preventScroll: true });
              },
            },
            eyeIcon(!off)
          )
        );
      })
    )
  );
  return card;
}
