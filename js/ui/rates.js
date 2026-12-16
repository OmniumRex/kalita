/* Калита (Kalita) — user interface. The bank rate button: the only network request the app makes. */
'use strict';

// ---------- the official exchange rate, asked only when the button is pressed ----------
/** A rate for people: six meaningful digits, so 44,5249 and 0,0224593 both stay readable. */
const fmtRate = (r) => new Intl.NumberFormat(I18N.locale(), { maximumSignificantDigits: 6 }).format(r);

const longDay = (date) => date.split('-').reverse().join('.');

const rateSource = () => L.rateSourceFor(S.get().settings); // '' = switched off in Settings

const bankName = (source) => t('bank.' + source);

/** { rate } of one unit of `cur` in `into` (the base currency unless given) on `date`, or { error: 'none' | 'net' }. */
async function fetchRate(source, cur, date, into) {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), 10000);
  const inHome = async (c) => {
    if (c === L.RATE_SOURCES[source].home) return 1;
    const url = L.rateUrl(source, c, date);
    if (!url) return null;
    // no cookies, no page address: the bank learns the currency and the date
    const res = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', signal: stop.signal });
    if (res.status === 404 || res.status === 400) return null; // the banks' way to say "no such rate"
    if (!res.ok) throw new Error('http ' + res.status);
    return L.parseRate(source, await res.text(), c, date);
  };
  try {
    const [one, other] = await Promise.all([inHome(cur), inHome(into || base())]);
    return one && other ? { rate: L.crossRate(one, other) } : { error: 'none' };
  } catch (e) {
    return { error: 'net' };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The bank's rate button with its status line (null element when rates from the internet are switched off). `want()` says what to ask ({cur, date}); an answer is dropped when the
 * window moved on meanwhile (other currency or date). `keep` holds what was said, so a redraw of the window keeps it.
 */
function nbuButton(want, keep, onRate, forTransfer) {
  const source = rateSource();
  if (!source) return { el: null, say: () => {} };
  const bank = bankName(source);
  const status = h('div', { class: 'hint nbustat', role: 'status' }, keep.text || '');
  const say = (text) => { keep.text = text; status.textContent = text; };
  const btn = h('button', { class: 'btn small nbubtn', type: 'button', onclick: async () => {
    const q = want();
    if (q.error) return say(q.error);
    if (!L.isValidDate(q.date)) return say(t('form.errDate'));
    btn.disabled = true;
    say(t('nbu.asking'));
    const r = await fetchRate(source, q.cur, q.date, q.into);
    btn.disabled = false;
    const now = want();
    if (now.cur !== q.cur || now.date !== q.date || now.into !== q.into) return say('');
    if (r.error) return say(t(r.error === 'none' ? 'nbu.none' : 'nbu.offline', { cur: q.into ? `${q.cur} → ${q.into}` : q.cur, date: longDay(q.date), bank }));
    keep.date = q.date;
    const said = onRate(r.rate);
    say(said || t('nbu.done', { date: longDay(q.date), rate: fmtRate(r.rate), bank }));
  } }, t(forTransfer ? 'transfer.nbu' : 'nbu.button', { bank }));
  return { el: h('div', { class: 'nbu' }, btn, h('div', { class: 'hint' }, t('nbu.privacy', { bank })), status), say };
}
