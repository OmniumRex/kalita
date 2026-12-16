/* Калита (Kalita) — user interface. The calculator of amount fields (inputs with data-calc): a phone's number keyboard has no
   signs, so a strip with + - x : floats over the field once something is typed. It floats: nothing in the form moves. */
'use strict';

const CALC_SIGNS = ['+', '−', '×', '÷'];
let calc = null; // { input, bar, out } of the focused field

/** Money as typed in the interface language ("1.500" in German is fifteen hundred); it may be a little sum. */
const readMoney = (s) => L.parseExpr(L.ungroup(s, I18N.getLang()));

/** "165,5" ("165.5" in English): how a number is written back into a field, so that it is read back as the same number. */
const calcText = (n) => (I18N.getLang() === 'en' ? String(n) : String(n).replace('.', ','));

/** Fields of hours and days are counts, not money: no thousands marks there. */
const calcRead = (input) => (input.dataset.calc === 'count' ? L.parseExpr(input.value) : readMoney(input.value));

function calcUpdate() {
  const { input, bar, out } = calc;
  const value = input.value.trim();
  bar.classList.toggle('empty', value === '');
  const result = L.isExpression(value) ? calcRead(input) : null;
  out.textContent = result === null ? '' : Number.isNaN(result) ? '= …' : '= ' + calcText(result);
  // a field near the right edge gets the strip from its right side, so it stays inside the window
  bar.classList.remove('toright');
  const edge = (input.closest('.sheet') || document.documentElement).getBoundingClientRect().right - 6;
  if (bar.getBoundingClientRect().right > edge) bar.classList.add('toright');
}

/** Puts a sign at the cursor; a second sign in a row replaces the first. */
function calcSign(sign) {
  const { input } = calc;
  const from = input.selectionStart == null ? input.value.length : input.selectionStart;
  const before = input.value.slice(0, from).replace(/\s*[+\-−*×÷/]\s*$/, '');
  if (!before.trim()) return;
  input.value = before + sign + input.value.slice(input.selectionEnd == null ? from : input.selectionEnd);
  input.setSelectionRange(before.length + 1, before.length + 1);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function calcShow(input) {
  const host = input.closest('.field');
  if (!host) return;
  const out = h('output', null);
  const keep = (e) => e.preventDefault(); // a press on the strip must not take the cursor (and the keyboard) away
  const bar = h('span', { class: 'calcbar empty', role: 'group', 'aria-label': t('calc.label'), onpointerdown: keep, onmousedown: keep },
    CALC_SIGNS.map((sign) => h('button', { type: 'button', tabindex: '-1', 'data-sign': sign, onclick: (e) => { e.preventDefault(); calcSign(sign); } }, sign)),
    out);
  host.classList.add('calchost');
  host.append(bar);
  calc = { input, bar, out };
  calcUpdate();
}

/** Leaving the field: a finished sum becomes its result, so what will be saved is what is seen. */
function calcHide() {
  const { input, bar } = calc;
  calc = null;
  bar.remove();
  const result = L.isExpression(input.value) ? calcRead(input) : NaN;
  if (!Number.isNaN(result)) {
    input.value = calcText(result);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

document.addEventListener('focusin', (e) => {
  if (e.target.matches && e.target.matches('input[data-calc]') && (!calc || calc.input !== e.target)) calcShow(e.target);
});
document.addEventListener('focusout', (e) => {
  if (calc && e.target === calc.input) calcHide();
});
document.addEventListener('input', (e) => {
  if (calc && e.target === calc.input) calcUpdate();
});
