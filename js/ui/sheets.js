/* Калита (Kalita) — user interface. Windows: the stack, the Android Back button, confirm questions, small form parts. */
'use strict';

// ---------- sheets (modal windows) ----------
const openSheets = []; // stack, the last one is on top: Esc closes it

/**
 * The phone's Back button closes the top window instead of leaving the app. While at least one window is open there is
 * exactly ONE extra history entry (the marker). Back removes it: we close the top window and, if more are open, put the
 * marker back. When the last window is closed by hand (cross, Esc, buttons) the marker is removed with history.back(),
 * but only after the current tick, so "close a window, open another" in one go keeps the same marker (no race).
 */
const Back = (() => {
  let marker = false; // we are standing on our extra entry
  let inFlight = ''; // 'back' or 'forward': our own move, its popstate is awaited
  let wantPush = false; // a window was opened while going back
  let handling = false; // inside the user's Back: nothing may be pushed now
  let timer = false;
  const push = () => {
    try { history.pushState({ moneylogSheet: 1 }, ''); marker = true; } catch (e) { /* no history API: Back simply behaves as before */ }
  };
  return {
    opened() {
      if (marker || handling || inFlight === 'forward') return;
      if (inFlight) wantPush = true;
      else push();
    },
    closed() {
      if (openSheets.length || !marker || timer) return;
      timer = true;
      setTimeout(() => {
        timer = false;
        if (openSheets.length || !marker) return;
        marker = false;
        inFlight = 'back';
        history.back();
      }, 0);
    },
    popped() {
      if (inFlight === 'back') {
        inFlight = '';
        if (wantPush && openSheets.length && !marker) push();
        wantPush = false;
        return;
      }
      if (inFlight === 'forward') {
        inFlight = '';
        marker = true;
        this.closed(); // closed by hand meanwhile: take the entry away again
        return;
      }
      const ours = marker;
      marker = false; // the user pressed Back
      if (!openSheets.length) return;
      handling = true;
      openSheets[openSheets.length - 1].esc(); // same as Esc: windows with unsaved input ask first
      handling = false;
      if (!openSheets.length) return;
      // A window stays. Browsers skip over entries a page adds on its own, without a tap: the next Back would then
      // leave the app without asking. So we do not add one, we step forward onto the entry the tap made.
      if (!ours) return push();
      inFlight = 'forward';
      history.forward();
      setTimeout(() => { if (inFlight === 'forward') { inFlight = ''; if (openSheets.length) push(); } }, 1000);
    },
  };
})();

function openSheet(build, opts) {
  opts = opts || {};
  const layer = document.getElementById('layer');
  const sheet = h('div', { class: 'sheet' + (opts.small ? ' small' : '') });
  const backdrop = h('div', { class: 'backdrop' + (opts.small ? ' center' : ''), role: 'dialog', 'aria-modal': 'true' }, sheet);
  const api = {
    el: sheet,
    close() {
      const at = openSheets.indexOf(api);
      if (at >= 0) openSheets.splice(at, 1);
      backdrop.remove();
      if (at >= 0 && opts.onClose) opts.onClose();
      if (at >= 0) Back.closed();
      // windows can be stacked (form + currency picker): unlock the page only when the last one is gone
      if (!layer.querySelector('.backdrop')) document.documentElement.classList.remove('sheet-open');
    },
    esc() {
      if (opts.onEsc) opts.onEsc(api); // windows that must do something on the way out (decision dialogs, limit note)
      else api.close();
    },
    render() {
      const top = sheet.scrollTop;
      sheet.replaceChildren(...present(build(api)));
      sheet.scrollTop = top;
    },
  };
  if (opts.dismissible) backdrop.addEventListener('click', (e) => e.target === backdrop && api.close());
  api.render();
  layer.append(backdrop);
  openSheets.push(api);
  Back.opened();
  document.documentElement.classList.add('sheet-open'); // the page behind must not scroll while a window is open
  return api;
}

function confirmDialog(text, okLabel, danger) {
  return new Promise((resolve) => {
    openSheet(
      (api) => [
        h('p', null, text),
        h(
          'div',
          { class: 'actions' },
          h('button', { class: 'btn', onclick: () => { api.close(); resolve(false); } }, t('common.cancel')),
          h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => { api.close(); resolve(true); } }, okLabel)
        ),
      ],
      { small: true, onEsc: (api) => { api.close(); resolve(false); } }
    );
  });
}

/** Closing a small editing window with changes asks first, like the entry form. */
const askDiscard = (api, dirty) => {
  if (!dirty) return api.close();
  confirmDialog(t('form.discardConfirm'), t('form.discard'), true).then((ok) => { if (ok) api.close(); });
};

/** Puts the phone keyboard away. Focus stays on the window, so Esc and Ctrl+Enter go on working. */
function leaveField(el) {
  const box = el.closest('.sheet');
  if (!box) return el.blur();
  box.tabIndex = -1;
  box.focus({ preventScroll: true });
}

/** Enter in a field of a small window. With "close the keyboard" chosen in Settings it only leaves the field; Ctrl+Enter still saves. */
const enterSaves = (save) => (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  e.preventDefault();
  if (S.get().settings.enterMode === 'ctrl' && !e.ctrlKey && !e.metaKey) leaveField(e.target);
  else save();
};

/** The time of day next to a date. It may be left empty. */
function timeField(f) {
  return h('label', { class: 'field' }, h('span', null, t('form.time')), h('input', { type: 'time', value: f.time, 'data-key': 'time', oninput: (e) => { f.time = e.target.value; }, onchange: (e) => { f.time = e.target.value; } }));
}

/** Money that may be negative: a text field with a ± button (Android's decimal keyboard has no minus). */
function signedInput(f, key, label, onEnter) {
  const input = h('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', enterkeyhint: 'done', placeholder: '0', value: f[key], oninput: (e) => { f[key] = e.target.value; }, onkeydown: onEnter });
  const flip = () => {
    const v = input.value.trim();
    input.value = f[key] = /^[-−–]/.test(v) ? v.slice(1) : '-' + v;
    input.focus();
  };
  return h('div', { class: 'openrow' }, h('label', { class: 'field' }, h('span', null, label), input), h('button', { class: 'btn', type: 'button', 'aria-label': t('wallet.sign'), onclick: flip }, '±'));
}
