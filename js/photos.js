/* Калита (Kalita) — photos. Stored on this device only, in IndexedDB (localStorage is far too small for pictures).
   Nothing here ever touches the network. A photo is shrunk and re-encoded when it is added, which also drops
   everything hidden in the original file (EXIF: GPS position, phone model, time). */
(function (g) {
  'use strict';
  const L = g.Logic;
  const DB_NAME = 'moneylog-photos';
  const STORE = 'photos';
  const DAY = 86400000;
  const GRACE = 7 * DAY; // a photo nobody points to is kept this long before it is deleted
  const MAX_SOURCE = 40 * 1024 * 1024; // refuse absurdly big source files before decoding them
  const MAX_PIXELS = 100e6;

  const available = () => !!g.indexedDB;

  let dbp = null;
  function open() {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const r = g.indexedDB.open(DB_NAME, 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
        r.onsuccess = () => {
          r.result.onversionchange = () => { r.result.close(); dbp = null; };
          resolve(r.result);
        };
        r.onerror = () => reject(r.error);
        r.onblocked = () => reject(new Error('blocked'));
      });
      dbp.catch(() => { dbp = null; });
    }
    return dbp;
  }

  /** Runs `work(store)` in one transaction and resolves when the transaction is really committed (or rejects, e.g. out of space). */
  function run(mode, work) {
    return open().then(
      (db) =>
        new Promise((resolve, reject) => {
          const t = db.transaction(STORE, mode);
          const box = { value: undefined };
          t.oncomplete = () => resolve(box.value);
          t.onerror = () => reject(t.error);
          t.onabort = () => reject(t.error || new Error('aborted'));
          work(t.objectStore(STORE), box);
        })
    );
  }

  const put = (rec) => run('readwrite', (s) => { s.put(rec); });
  const get = (id) => run('readonly', (s, box) => { const r = s.get(id); r.onsuccess = () => { box.value = r.result; }; });
  const remove = (ids) => (ids.length ? run('readwrite', (s) => { ids.forEach((id) => s.delete(id)); }) : Promise.resolve());
  const clear = () => run('readwrite', (s) => { s.clear(); });
  /** [{ id, size, createdAt, orphanSince }] without reading any picture data. */
  const list = () =>
    run('readonly', (s, box) => {
      const r = s.getAll();
      r.onsuccess = () => { box.value = r.result.map((p) => ({ id: p.id, size: p.full ? p.full.size : 0, createdAt: p.createdAt, orphanSince: p.orphanSince })); };
    }).then((v) => v || []);
  const stats = () => list().then((all) => ({ count: all.length, bytes: all.reduce((a, p) => a + p.size, 0) }));

  /** Stamps or clears the "nobody points to this" mark. */
  function setOrphan(ids, value) {
    if (!ids.length) return Promise.resolve();
    return run('readwrite', (s) => {
      ids.forEach((id) => {
        const r = s.get(id);
        r.onsuccess = () => {
          const rec = r.result;
          if (!rec) return;
          if (value) rec.orphanSince = value; else delete rec.orphanSince;
          s.put(rec);
        };
      });
    });
  }

  /** Housekeeping: photos that no entry points to are deleted after a week (a safety net for mistakes), never right away. */
  async function gc(txs, now) {
    if (!available()) return null;
    const plan = L.orphanPlan(await list(), txs, now || Date.now(), GRACE);
    await setOrphan(plan.mark, now || Date.now());
    await setOrphan(plan.clear, 0);
    await remove(plan.remove);
    forget(plan.remove);
    return plan;
  }

  // ---- showing pictures: thumbnails are cached as object URLs, full pictures are made on demand and released by the caller
  const thumbs = new Map();
  async function thumbUrl(id) {
    if (thumbs.has(id)) return thumbs.get(id);
    const rec = await get(id);
    if (!rec || !rec.thumb) return null;
    const url = g.URL.createObjectURL(rec.thumb);
    thumbs.set(id, url);
    return url;
  }
  async function fullUrl(id) {
    const rec = await get(id);
    return rec && rec.full ? g.URL.createObjectURL(rec.full) : null;
  }
  function forget(ids) {
    for (const id of ids) {
      if (thumbs.has(id)) { g.URL.revokeObjectURL(thumbs.get(id)); thumbs.delete(id); }
    }
  }

  // ---- shrinking
  async function decode(blob) {
    if (g.createImageBitmap) {
      try {
        return await g.createImageBitmap(blob); // the browser applies the camera's rotation itself
      } catch (e) { /* fall through to <img> */ }
    }
    const url = g.URL.createObjectURL(blob);
    try {
      const img = new g.Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    } finally {
      g.URL.revokeObjectURL(url);
    }
  }

  function draw(src, sw, sh, w, h) {
    const c = g.document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; // a transparent PNG must not turn black in a JPEG
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, sw, sh, 0, 0, w, h);
    return c;
  }
  const toJpeg = (canvas, q) =>
    new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('encode'))), 'image/jpeg', q));

  /**
   * Any picture (camera, gallery) -> { full, thumb, w, h }. Longest side 1600 px, JPEG, no metadata; thumbnail 240 px.
   * `quality` 0.8 for new photos. Throws on anything that is not a readable picture.
   */
  async function shrink(blob, quality) {
    if (blob.size > MAX_SOURCE) throw new Error('too big');
    const bmp = await decode(blob);
    try {
      const sw = bmp.width;
      const sh = bmp.height;
      if (!(sw > 0 && sh > 0) || sw * sh > MAX_PIXELS) throw new Error('bad size');
      const big = L.shrinkSize(sw, sh, L.PHOTO_MAX_SIDE);
      const small = L.shrinkSize(sw, sh, L.PHOTO_THUMB_SIDE);
      const full = await toJpeg(draw(bmp, sw, sh, big.w, big.h), quality || 0.8);
      const thumb = await toJpeg(draw(bmp, sw, sh, small.w, small.h), 0.7);
      return { full, thumb, w: big.w, h: big.h };
    } finally {
      if (bmp.close) bmp.close();
    }
  }

  /** A new photo from the camera or gallery: shrink, store, return its id. */
  async function add(file) {
    const s = await shrink(file, 0.8);
    const id = g.Store.uid();
    await put({ id, full: s.full, thumb: s.thumb, w: s.w, h: s.h, createdAt: Date.now() });
    return id;
  }

  /**
   * A photo read from a backup file (untrusted bytes): it must decode as a picture. A plain JPEG that is already small
   * enough and carries no metadata is kept byte for byte (no loss at every backup round trip); anything else is re-encoded.
   * Returns a ready record, nothing is stored yet.
   */
  async function fromBackup(id, bytes) {
    if (bytes.length > L.ZIP_LIMITS.maxFileSize) throw new Error('too big');
    const blob = new g.Blob([bytes], { type: 'image/jpeg' });
    const bmp = await decode(blob);
    let w;
    let h;
    try {
      w = bmp.width;
      h = bmp.height;
      if (!(w > 0 && h > 0) || w * h > MAX_PIXELS) throw new Error('bad size');
    } finally {
      if (bmp.close) bmp.close();
    }
    const fits = Math.max(w, h) <= L.PHOTO_MAX_SIDE;
    if (fits && L.jpegIsClean(bytes)) {
      const s = await shrink(blob, 0.7); // only for the thumbnail
      return { id, full: blob, thumb: s.thumb, w, h, createdAt: Date.now() };
    }
    const s = await shrink(blob, 0.9);
    return { id, full: s.full, thumb: s.thumb, w: s.w, h: s.h, createdAt: Date.now() };
  }

  /** The stored picture as bytes (for the backup file), or null. */
  async function bytesOf(id) {
    const rec = await get(id);
    return rec && rec.full ? new Uint8Array(await rec.full.arrayBuffer()) : null;
  }

  g.Photos = { available, put, get, remove, clear, list, stats, gc, thumbUrl, fullUrl, forget, add, fromBackup, bytesOf, GRACE };
})(window);
