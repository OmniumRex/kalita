/* Калита (Kalita) — user interface. Photos inside windows (entry lines and transfers). The storage itself is js/photos.js. */
'use strict';

// ---------- photos ----------
async function viewPhoto(id) {
  let url = null;
  try {
    url = await Photos.fullUrl(id);
  } catch (e) {
    /* handled below */
  }
  if (!url) return toast(t('photo.errMissing'));
  openSheet(
    (api) => [
      h('div', { class: 'sheethead' }, h('h2', null, t('photo.title')), h('button', { class: 'iconbtn', 'aria-label': t('common.close'), onclick: () => api.close() }, '✕')),
      h('img', { class: 'pfull', src: url, alt: t('photo.alt') }),
    ],
    { onClose: () => URL.revokeObjectURL(url) }
  );
}

// ---------- photos of an open window (entry lines and transfers) ----------
/** Deletes the given photos unless something saved still points to them. Never throws: a leftover is cleaned up later. */
function deleteUnused(ids) {
  if (!hasPhotos()) return;
  const used = new Set(L.photoIds(L.photoOwners(S.get())));
  const del = [...ids].filter((id) => !used.has(id));
  if (del.length) Photos.remove(del).then(() => Photos.forget(del)).catch(() => {});
}

/** Adds pictures to `holder.photos`; `pending` collects the new ones so that a cancelled window can take them back. */
async function addPhotos(api, holder, files, pending) {
  const room = L.MAX_PHOTOS_PER_LINE - holder.photos.length;
  if (files.length > room) toast(t('photo.errMax', { n: L.MAX_PHOTOS_PER_LINE }));
  const list = files.slice(0, Math.max(0, room));
  if (!list.length) return;
  toast(t('photo.busy'));
  let failed = 0;
  let noSpace = false;
  let heic = false;
  for (const file of list) {
    try {
      const id = await Photos.add(file);
      if (!openSheets.includes(api)) { Photos.remove([id]).catch(() => {}); continue; } // the window was closed meanwhile
      holder.photos.push(id);
      pending.add(id);
      holder.touched = true;
    } catch (e) {
      failed++;
      if (e && e.name === 'QuotaExceededError') noSpace = true;
      else if (L.isHeic(file.name, file.type)) heic = true;
    }
  }
  if (openSheets.includes(api)) api.render();
  if (failed) toast(noSpace ? t('photo.errSpace') : heic ? t('photo.errHeic') : t('photo.errRead'));
  else document.querySelectorAll('.toast').forEach((n) => n.remove());
}

function photoStrip(api, holder, pending) {
  if (!hasPhotos()) return null;
  const strip = h('div', { class: 'pstrip' });
  for (const id of holder.photos) {
    const img = h('img', { class: 'pthumb', alt: t('photo.alt'), width: '56', height: '56' });
    Photos.thumbUrl(id).then((u) => { if (u) img.src = u; else img.classList.add('missing'); }).catch(() => img.classList.add('missing'));
    strip.append(
      h(
        'div',
        { class: 'pwrap' },
        h('button', { class: 'pview', type: 'button', 'aria-label': t('photo.view'), onclick: () => viewPhoto(id) }, img),
        h(
          'button',
          {
            class: 'prm',
            type: 'button',
            'aria-label': t('photo.remove'),
            onclick: async () => {
              if (!(await confirmDialog(t('photo.removeConfirm'), t('photo.removeOk'), true))) return;
              holder.photos = holder.photos.filter((x) => x !== id);
              holder.touched = true;
              api.render();
            },
          },
          '✕'
        )
      )
    );
  }
  if (holder.photos.length < L.MAX_PHOTOS_PER_LINE) {
    const input = h('input', {
      type: 'file', accept: 'image/*', multiple: true, hidden: true, tabindex: '-1', 'aria-hidden': 'true',
      onchange: (e) => { const files = [...e.target.files]; e.target.value = ''; addPhotos(api, holder, files, pending); },
    });
    strip.append(h('button', { class: 'pbtn', type: 'button', onclick: () => input.click() }, '📷 ' + t('photo.add')), input);
  }
  return strip;
}
