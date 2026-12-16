// Run: node tests/logic.test.js
const assert = require('assert');
const L = require('../js/logic.js');

let n = 0;
const test = (name, fn) => {
  fn();
  n++;
  console.log('ok -', name);
};

test('parseNum: decimals, spaces, commas, garbage, negatives', () => {
  assert.strictEqual(L.parseNum('1 200,50'), 1200.5);
  assert.strictEqual(L.parseNum('1200.5'), 1200.5);
  assert.strictEqual(L.parseNum('0'), 0);
  assert.strictEqual(L.parseNum('.5'), 0.5);
  assert.ok(Number.isNaN(L.parseNum('')));
  assert.ok(Number.isNaN(L.parseNum('abc')));
  assert.ok(Number.isNaN(L.parseNum('-5')));
  assert.ok(Number.isNaN(L.parseNum('1e5')));
  assert.ok(Number.isNaN(L.parseNum('1.2.3')));
  assert.ok(Number.isNaN(L.parseNum(null)));
});

test('ungroup: thousands marks of de, es and en; everything else is left alone', () => {
  const read = (v, lang) => L.parseExpr(L.ungroup(v, lang));
  for (const lang of ['de', 'es']) {
    assert.strictEqual(read('1.500', lang), 1500);
    assert.strictEqual(read('12.345.678', lang), 12345678);
    assert.strictEqual(read('1.500,50', lang), 1500.5);
    assert.strictEqual(read('1.500+2.000', lang), 3500);
    assert.strictEqual(read('1.50', lang), 1.5); // two digits after the dot: a decimal point as before
    assert.strictEqual(read('0.500', lang), 0.5);
    assert.strictEqual(read('1500,5', lang), 1500.5);
    assert.strictEqual(read('1,500', lang), 1.5); // a comma is the decimal mark here
  }
  assert.strictEqual(read('1,500', 'en'), 1500);
  assert.strictEqual(read('1,234,567.89', 'en'), 1234567.89);
  assert.strictEqual(read('12,50', 'en'), 12.5);
  assert.strictEqual(read('1.500', 'en'), 1.5);
  for (const lang of ['ru', 'uk', 'pl', 'fr', undefined]) assert.strictEqual(read('1.500', lang), 1.5, String(lang));
  assert.strictEqual(L.parseMoney(L.ungroup('-1.500', 'de')), -1500);
  assert.strictEqual(L.lineAmount({ kind: 'sum', amount: '1.500' }, 'de'), 1500);
  assert.strictEqual(L.lineAmount({ kind: 'hourly', qty: '1.500', rate: '1.000' }, 'de'), 1500); // hours are a count, the rate is money
  assert.strictEqual(L.ungroup(5, 'de'), 5);
});

test('guessBase: the time zone first, then the country of the language, then the language', () => {
  assert.strictEqual(L.guessBase('ru-RU', 'Europe/Kyiv'), 'UAH');
  assert.strictEqual(L.guessBase('en-US', 'Europe/Kiev'), 'UAH');
  assert.strictEqual(L.guessBase('ru-RU', 'Europe/Moscow'), 'RUB');
  assert.strictEqual(L.guessBase('en-US', 'Europe/Berlin'), 'EUR');
  assert.strictEqual(L.guessBase('uk-UA', 'Europe/Warsaw'), 'PLN');
  assert.strictEqual(L.guessBase('es-MX', 'America/Mexico_City'), 'USD'); // a country we do not list
  assert.strictEqual(L.guessBase('fr-CA', 'America/Toronto'), 'USD');
  assert.strictEqual(L.guessBase('de-CH', ''), 'CHF');
  assert.strictEqual(L.guessBase('en-GB', undefined), 'GBP');
  assert.strictEqual(L.guessBase('pl', ''), 'PLN');
  assert.strictEqual(L.guessBase('de', ''), 'EUR');
  assert.strictEqual(L.guessBase('', ''), 'USD');
});

test('lineAmount: sum / hourly / daily', () => {
  assert.strictEqual(L.lineAmount({ kind: 'sum', amount: '350,5' }), 350.5);
  assert.strictEqual(L.lineAmount({ kind: 'hourly', qty: '7,5', rate: '150' }), 1125);
  assert.strictEqual(L.lineAmount({ kind: 'daily', qty: '2', rate: '1200' }), 2400);
  assert.strictEqual(L.lineAmount({ kind: 'hourly', qty: '0', rate: '150' }), 0);
  assert.ok(Number.isNaN(L.lineAmount({ kind: 'hourly', qty: '', rate: '150' })));
  assert.ok(Number.isNaN(L.lineAmount({ kind: 'sum', amount: '' })));
});

test('round2 avoids float noise', () => {
  assert.strictEqual(L.round2(0.1 + 0.2), 0.3);
  assert.strictEqual(L.round2(1.005), 1.01);
});

test('dates and months', () => {
  assert.strictEqual(L.todayStr(new Date(2026, 11, 5)), '2026-12-05');
  assert.ok(L.isValidDate('2026-02-28'));
  assert.ok(!L.isValidDate('2026-02-30'));
  assert.ok(!L.isValidDate('2026-2-3'));
  assert.ok(!L.isValidDate(''));
  assert.strictEqual(L.monthKey('2026-12-15'), '2026-12');
  assert.strictEqual(L.shiftMonth('2026-12', 1), '2027-01');
  assert.strictEqual(L.shiftMonth('2026-01', -1), '2025-12');
  assert.strictEqual(L.shiftMonth('2026-03', 0), '2026-03');
});

const mk = (o) =>
  Object.assign({ id: Math.random().toString(36), postId: 'p', type: 'income', date: '2026-12-10', categoryId: 'a', kind: 'sum', amount: 0, currency: 'UAH', rate: 1, note: '', createdAt: 1 }, o);

test('summarize: month filter, categories, currency rate', () => {
  const txs = [
    mk({ categoryId: 'salary', amount: 1000 }),
    mk({ categoryId: 'tips', amount: 250.5 }),
    mk({ categoryId: 'tips', amount: 10, currency: 'USD', rate: 41.5 }), // 415
    mk({ type: 'expense', categoryId: 'food', amount: 300.25 }),
    mk({ type: 'expense', categoryId: 'car', amount: 100, date: '2026-12-31' }),
    mk({ categoryId: 'salary', amount: 99999, date: '2026-11-30' }), // other month
    mk({ categoryId: 'salary', amount: 99999, date: '2027-01-01' }), // other month
  ];
  const s = L.summarize(txs, '2026-12');
  assert.strictEqual(s.income, 1665.5);
  assert.strictEqual(s.expense, 400.25);
  assert.strictEqual(s.balance, 1265.25);
  assert.deepStrictEqual(s.incomeBy, { salary: 1000, tips: 665.5 });
  assert.deepStrictEqual(s.expenseBy, { food: 300.25, car: 100 });
});

test('summarize: empty month is all zeros', () => {
  const s = L.summarize([], '2026-12');
  assert.deepStrictEqual([s.income, s.expense, s.balance], [0, 0, 0]);
});

test('breakdown: sorted, shares sum to 1, zero removed', () => {
  const b = L.breakdown({ a: 25, b: 75, z: 0 });
  assert.deepStrictEqual(b.map((x) => x.id), ['b', 'a']);
  assert.strictEqual(b[0].share, 0.75);
  assert.strictEqual(b.reduce((a, x) => a + x.share, 0), 1);
  assert.deepStrictEqual(L.breakdown({}), []);
});

test('groupMonth: groups by day and post, newest first, net per day', () => {
  const txs = [
    mk({ postId: 'p1', date: '2026-12-10', categoryId: 'salary', amount: 1000, createdAt: 10 }),
    mk({ postId: 'p1', date: '2026-12-10', categoryId: 'tips', amount: 200, createdAt: 11 }),
    mk({ postId: 'p2', type: 'expense', date: '2026-12-10', categoryId: 'food', amount: 50, createdAt: 20 }),
    mk({ postId: 'p3', date: '2026-12-12', categoryId: 'tips', amount: 5, createdAt: 30 }),
    mk({ postId: 'p4', date: '2026-11-12', amount: 5, createdAt: 40 }),
  ];
  const days = L.groupMonth(txs, '2026-12');
  assert.deepStrictEqual(days.map((d) => d.date), ['2026-12-12', '2026-12-10']);
  assert.strictEqual(days[1].net, 1150);
  assert.deepStrictEqual(days[1].posts.map((p) => p.postId), ['p2', 'p1']);
  assert.strictEqual(days[1].posts[1].lines.length, 2);
});

test('toCSV: header, BOM, escaping, formula guard', () => {
  const txs = [
    mk({ categoryId: 'c1', amount: 100, note: 'say "hi"; ok' }),
    mk({ categoryId: 'c1', amount: 5, note: '=HYPERLINK("x")', createdAt: 2 }),
    mk({ categoryId: 'c2', kind: 'hourly', qty: 7.5, rate_in: 150, amount: 1125, createdAt: 3 }),
  ];
  const csv = L.toCSV(txs, (id) => (id === 'c1' ? 'Tips' : '+Weird'));
  assert.ok(csv.startsWith('﻿date;type;category'));
  const lines = csv.trim().split('\r\n');
  assert.strictEqual(lines.length, 4);
  assert.ok(lines[1].includes('"say ""hi""; ok"'));
  assert.ok(lines[2].includes(`"'=HYPERLINK(""x"")"`) || lines[2].includes("'=HYPERLINK"));
  assert.ok(lines[3].includes("'+Weird"));
  assert.ok(lines[3].includes(';hourly;7.5;150;1125;'));
});

test('limitStatus', () => {
  assert.deepStrictEqual(L.limitStatus(5000, 10000), { ratio: 0.5, over: 0, exceeded: false });
  assert.deepStrictEqual(L.limitStatus(10000, 10000), { ratio: 1, over: 0, exceeded: false });
  const s = L.limitStatus(10500.5, 10000);
  assert.ok(s.exceeded);
  assert.strictEqual(s.over, 500.5);
  assert.strictEqual(L.limitStatus(5, 0).exceeded, false);
});

const good = () => ({
  version: 1,
  settings: { lang: 'en', base: 'UAH', limit: { enabled: true, amount: 10000 }, lastRates: { USD: 41.5 }, lastType: 'income' },
  categories: [
    { id: 'c1', type: 'income', key: 'tips', icon: '🪙', color: '#d97706', archived: false, rates: { hourly: 150 } },
    { id: 'c2', type: 'expense', name: 'Custom', icon: 'X', color: '#000000', archived: true, rates: {} },
  ],
  transactions: [
    { id: 't1', postId: 'p1', type: 'income', date: '2026-12-10', categoryId: 'c1', kind: 'hourly', qty: 7.5, rate_in: 150, amount: 1125, currency: 'UAH', rate: 1, note: 'ok', createdAt: 1 },
  ],
  limitNotes: [{ month: '2026-12', text: 'car repair', ts: 1 }],
});

test('validateData accepts good data and round-trips through JSON', () => {
  const v = L.validateData(JSON.parse(JSON.stringify(good())));
  assert.strictEqual(v.transactions.length, 1);
  assert.strictEqual(v.categories[0].rates.hourly, 150);
  assert.strictEqual(v.settings.limit.amount, 10000);
  assert.strictEqual(v.limitNotes.length, 1);
});

test('validateData rejects broken data', () => {
  const bad = [
    null, [], 'x', {}, { version: 2 },
    (() => { const g = good(); g.transactions[0].categoryId = 'nope'; return g; })(),
    (() => { const g = good(); g.transactions[0].date = '2026-13-40'; return g; })(),
    (() => { const g = good(); g.transactions[0].amount = -5; return g; })(),
    (() => { const g = good(); g.transactions[0].amount = 'abc'; return g; })(),
    (() => { const g = good(); g.transactions[0].rate = 0; return g; })(),
    (() => { const g = good(); g.transactions[0].currency = 'usd'; return g; })(),
    (() => { const g = good(); g.transactions[0].kind = 'weird'; return g; })(),
    (() => { const g = good(); delete g.transactions[0].qty; return g; })(),
    (() => { const g = good(); g.categories[1].id = 'c1'; return g; })(),
    (() => { const g = good(); g.categories[0].type = 'other'; return g; })(),
    (() => { const g = good(); g.categories = 'x'; return g; })(),
  ];
  bad.forEach((b, i) => assert.throws(() => L.validateData(b), /Invalid data/, 'case ' + i));
});

test('validateData normalizes odd-but-harmless fields', () => {
  const g = good();
  g.settings.lang = 'xx';
  g.settings.base = 'not';
  g.categories[0].color = 'red';
  const v = L.validateData(g);
  assert.strictEqual(v.settings.lang, 'ru');
  assert.strictEqual(v.settings.base, 'UAH');
  assert.strictEqual(v.categories[0].color, '#64748b');
});

test('isDevEnv: only localhost, file:// and ?test=1', () => {
  const at = (protocol, hostname, search) => L.isDevEnv({ protocol, hostname, search: search || '' });
  assert.ok(at('file:', ''));
  assert.ok(at('http:', 'localhost'));
  assert.ok(at('http:', '127.0.0.1'));
  assert.ok(at('http:', '[::1]'));
  assert.ok(at('https:', 'user.github.io', '?test=1'));
  assert.ok(at('https:', 'user.github.io', '?a=1&test=1'));
  assert.ok(at('https:', 'user.github.io', '?test=1&a=1'));
  assert.ok(!at('https:', 'user.github.io'));
  assert.ok(!at('https:', 'user.github.io', '?test=10'));
  assert.ok(!at('https:', 'user.github.io', '?contest=1'));
  assert.ok(!at('https:', 'user.github.io', '?test=0'));
  assert.ok(!at('http:', '192.168.0.5'));
  assert.ok(!at('https:', 'localhost.evil.com'));
  assert.ok(!L.isDevEnv(null));
});

test('demoPosts: deterministic, valid, covers 3 months, never in the future', () => {
  const pick = (key, type) => type + ':' + key;
  const o = { today: '2026-12-15', pick, base: 'UAH', foreign: 'USD', fxRate: 41.5 };
  const posts = L.demoPosts(o);
  assert.deepStrictEqual(posts, L.demoPosts(o), 'same input must give the same output');
  assert.ok(posts.length >= 60, 'enough entries to make stats interesting: ' + posts.length);
  assert.deepStrictEqual([...new Set(posts.map((p) => p.date.slice(0, 7)))].sort(), ['2026-10', '2026-11', '2026-12']);
  for (const p of posts) {
    assert.ok(L.isValidDate(p.date), p.date);
    assert.ok(p.date <= '2026-12-15', 'not in the future: ' + p.date);
    assert.ok(p.type === 'income' || p.type === 'expense');
    assert.ok(p.lines.length >= 1);
    for (const ln of p.lines) {
      assert.ok(ln.categoryId.startsWith(p.type + ':'), 'category matches post type');
      assert.ok(ln.amount > 0);
      if (ln.kind !== 'sum') assert.strictEqual(ln.amount, L.round2(ln.qty * ln.rate_in));
      assert.strictEqual(L.lineAmount({ kind: ln.kind, qty: String(ln.qty), rate: String(ln.rate_in), amount: String(ln.amount) }), ln.amount);
    }
  }
  assert.ok(posts.some((p) => p.type === 'income' && p.lines.length > 1), 'has multi-line income posts');
  assert.ok(posts.some((p) => p.lines.some((l) => l.kind === 'hourly')) && posts.some((p) => p.lines.some((l) => l.kind === 'daily')));
  const foreign = posts.filter((p) => p.currency === 'USD');
  assert.strictEqual(foreign.length, 3, 'one foreign-currency expense per month');
  assert.ok(foreign.every((p) => p.type === 'expense' && p.rate === 41.5));
  assert.ok(posts.filter((p) => p.currency === 'UAH').every((p) => p.rate === 1));
});

test('demoPosts: first day of the month and missing categories are handled', () => {
  const pick = (key, type) => type + ':' + key;
  const early = L.demoPosts({ today: '2026-03-01', pick, base: 'UAH', foreign: 'USD', fxRate: 41.5 });
  assert.ok(early.every((p) => p.date <= '2026-03-01'));
  assert.ok(early.some((p) => p.date.startsWith('2026-01')) && early.some((p) => p.date === '2026-03-01'));
  assert.deepStrictEqual(L.demoPosts({ today: '2026-12-15', pick: () => '', base: 'UAH', foreign: 'USD', fxRate: 41.5 }), []);
  const noFood = L.demoPosts({ today: '2026-12-15', pick: (k, t) => (k === 'food' ? '' : t + ':' + k), base: 'UAH', foreign: 'USD', fxRate: 41.5 });
  assert.ok(noFood.length > 0 && noFood.every((p) => p.lines.every((l) => l.categoryId !== '')));
});

test('demoPosts: fits the data model (validateData) and gives sensible monthly totals', () => {
  const keys = { income: ['salary', 'tips', 'extras', 'freelance'], expense: ['food', 'car', 'home', 'transport', 'health', 'fun'] };
  const categories = [];
  for (const type of Object.keys(keys)) for (const k of keys[type]) categories.push({ id: type + ':' + k, type, key: k, icon: '•', color: '#000000', archived: false, rates: {} });
  const posts = L.demoPosts({ today: '2026-12-15', pick: (k, t) => t + ':' + k, base: 'UAH', foreign: 'USD', fxRate: 41.5 });
  const transactions = [];
  posts.forEach((p, i) =>
    p.lines.forEach((ln, j) => {
      const tx = { id: 'tx' + i + '_' + j, postId: 'post' + i, type: p.type, date: p.date, categoryId: ln.categoryId, kind: ln.kind, amount: ln.amount, currency: p.currency, rate: p.rate, note: ln.note, createdAt: i * 10 + j };
      if (ln.kind !== 'sum') {
        tx.qty = ln.qty;
        tx.rate_in = ln.rate_in;
      }
      transactions.push(tx);
    })
  );
  const data = L.validateData({ version: 1, settings: { lang: 'en', base: 'UAH', limit: { enabled: false, amount: 0 }, lastRates: {}, lastType: 'expense' }, categories, transactions, limitNotes: [] });
  assert.strictEqual(data.transactions.length, transactions.length);
  for (const m of ['2026-10', '2026-11', '2026-12']) {
    const s = L.summarize(data.transactions, m);
    assert.ok(s.income > 0 && s.expense > 0, m + ' has both income and expense');
  }
});

test('validateData: backup-reminder fields are optional and normalized', () => {
  const old = L.validateData(good()); // data saved before the reminder existed: no such fields
  assert.strictEqual(old.settings.lastBackup, '');
  assert.strictEqual(old.settings.backupAskedOn, '');
  assert.strictEqual(old.settings.backupRemind, true);
  const g = good();
  Object.assign(g.settings, { lastBackup: '2026-12-01', backupAskedOn: '2026-12-15', backupRemind: false });
  const v = L.validateData(JSON.parse(JSON.stringify(g)));
  assert.deepStrictEqual([v.settings.lastBackup, v.settings.backupAskedOn, v.settings.backupRemind], ['2026-12-01', '2026-12-15', false]);
  const junk = good();
  Object.assign(junk.settings, { lastBackup: '2026-13-40', backupAskedOn: 5, backupRemind: 'no' });
  const w = L.validateData(junk);
  assert.deepStrictEqual([w.settings.lastBackup, w.settings.backupAskedOn, w.settings.backupRemind], ['', '', true]);
});

test('backupDue: once a month, once a day, never for empty or switched-off', () => {
  const tx = (date) => ({ date });
  const st = (o) => Object.assign({ lastBackup: '', backupAskedOn: '', backupRemind: true }, o);
  const txs = [tx('2026-11-20'), tx('2026-12-02')];
  // backup made this month -> quiet; made last month -> due on the 1st and later
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-12-01' }), '2026-12-15', txs), false);
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-12-31' }), '2026-12-31', txs), false);
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-11-30' }), '2026-12-01', txs), true);
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-11-15' }), '2026-12-20', txs), true);
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-12-31' }), '2027-01-01', txs), true, 'year boundary');
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-01-05' }), '2027-01-01', txs), true, 'same month a year later');
  // at most once a day
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-11-15', backupAskedOn: '2026-12-20' }), '2026-12-20', txs), false);
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-11-15', backupAskedOn: '2026-12-20' }), '2026-12-21', txs), true);
  // switched off / empty journal
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-11-15', backupRemind: false }), '2026-12-20', txs), false);
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-11-15' }), '2026-12-20', []), false);
  // a clock set back before the last backup never triggers it
  assert.strictEqual(L.backupDue(st({ lastBackup: '2026-12-10' }), '2026-11-05', txs), false);
  // never backed up: wait until the oldest entry is from an earlier month
  assert.strictEqual(L.backupDue(st(), '2026-12-15', [tx('2026-12-02')]), false, 'brand-new user is not nagged');
  assert.strictEqual(L.backupDue(st(), '2027-01-01', [tx('2026-12-02')]), true);
  assert.strictEqual(L.backupDue(st(), '2026-12-15', txs), true, 'older data, never backed up');
  assert.strictEqual(L.backupDue({}, '2026-12-15', txs), true, 'settings without the new fields behave like defaults');
});

test('backupIcs: monthly event on the 1st, valid line format, escaping, folding', () => {
  const ics = L.backupIcs({ today: '2026-12-15', nowIso: '2026-12-15T09:30:45.123Z', summary: 'Money Log: backup; now, please', description: 'Line one\nLine two \\ end' });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'only CRLF line breaks');
  const lines = ics.split('\r\n');
  assert.ok(lines.includes('DTSTART:20270101T100000'), 'starts on the 1st of next month at 10:00');
  assert.ok(lines.includes('RRULE:FREQ=MONTHLY;BYMONTHDAY=1'));
  assert.ok(lines.includes('DTSTAMP:20261215T093045Z'));
  assert.ok(lines.includes('BEGIN:VALARM') && lines.includes('TRIGGER:PT0S') && lines.includes('END:VALARM'));
  assert.ok(lines.includes('SUMMARY:Money Log: backup\\; now\\, please'), 'commas and semicolons escaped');
  assert.ok(lines.includes('DESCRIPTION:Line one\\nLine two \\\\ end'), 'newline and backslash escaped');
  // December today -> January next year; January today -> February
  assert.ok(L.backupIcs({ today: '2027-01-31', summary: 's', description: 'd' }).includes('DTSTART:20270201T100000'));
  // long Cyrillic text: every physical line is at most 75 bytes and unfolding gives the original back
  const long = 'Money Log: сделай резервную копию и сохрани её в надёжное место, например в облако или на флешку';
  const folded = L.backupIcs({ today: '2026-12-15', summary: long, description: 'd' });
  const bytes = (s) => new TextEncoder().encode(s).length;
  folded.split('\r\n').forEach((l) => assert.ok(bytes(l) <= 75, 'line too long: ' + bytes(l)));
  const unfolded = folded.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('SUMMARY:' + long.replace(/,/g, '\\,')), 'unfolding restores the text without splitting characters');
});

test('rankCategories: the most used in the last 90 days first, the rest as in the settings', () => {
  const cats = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const tx = (categoryId, date, type) => ({ categoryId, date, type: type || 'expense' });
  const order = (txs) => L.rankCategories(cats, txs, 'expense', '2026-12-16').map((c) => c.id).join('');
  assert.strictEqual(order([]), 'abcd');
  assert.strictEqual(order([tx('c', '2026-12-01'), tx('c', '2026-12-02'), tx('b', '2026-12-03')]), 'cbad');
  assert.strictEqual(order([tx('d', '2026-01-01'), tx('d', '2026-01-02'), tx('b', '2026-12-03')]), 'bacd', 'old habits do not count');
  assert.strictEqual(order([tx('d', '2026-12-01', 'income')]), 'abcd', 'the other type does not count');
});

test('enterAction: the three Enter modes, Ctrl+Enter, category list', () => {
  const cases = [
    ['save', {}, 'save'], ['save', { last: true }, 'save'],
    ['next', {}, 'next'], ['next', { last: true }, 'save'],
    ['ctrl', {}, 'none'], ['ctrl', { last: true }, 'none'],
    ['bogus', {}, 'save'], [undefined, {}, 'save'],
  ];
  for (const [mode, ctx, want] of cases) assert.strictEqual(L.enterAction(mode, ctx), want, mode + ' ' + JSON.stringify(ctx));
  for (const mode of L.ENTER_MODES) {
    assert.strictEqual(L.enterAction(mode, { ctrl: true }), 'save', 'Ctrl+Enter always saves: ' + mode);
    assert.strictEqual(L.enterAction(mode, { ctrl: true, last: false }), 'save');
    assert.strictEqual(L.enterAction(mode, { select: true }), 'next', 'Enter on the category list never saves: ' + mode);
    assert.strictEqual(L.enterAction(mode, { select: true, last: true }), 'next');
  }
  assert.strictEqual(L.enterAction('save'), 'save', 'no context at all');
});

test('validateData: enterMode is optional, valid values kept, junk reset to "save"', () => {
  const withMode = (m) => { const o = good(); if (m !== undefined) o.settings.enterMode = m; return L.validateData(JSON.parse(JSON.stringify(o))).settings.enterMode; };
  assert.strictEqual(withMode(undefined), 'save', 'old data without the field');
  for (const m of ['save', 'next', 'ctrl']) assert.strictEqual(withMode(m), m);
  for (const m of ['', 'SAVE', 'enter', 5, null, {}, ['next']]) assert.strictEqual(withMode(m), 'save', JSON.stringify(m));
});

test('mergeData: adds what is missing, never changes what is there', () => {
  const clean = (o) => L.validateData(JSON.parse(JSON.stringify(o)));
  const mine = clean(good());
  const sum = (d) => d.transactions.length;
  // the same file again adds nothing
  let r = L.mergeData(mine, clean(good()));
  assert.deepStrictEqual([r.added.entries, r.same, r.similar, sum(r.data)], [0, 1, 0, 1]);
  assert.strictEqual(mine.transactions.length, 1, 'the input is not touched');

  const other = good();
  other.categories = [
    { id: 'zz', type: 'income', key: 'tips', icon: '🪙', color: '#d97706', archived: false, rates: {} }, // the standard one under another id
    { id: 'c1', type: 'expense', name: 'Квас', icon: 'P', color: '#000000', archived: false, rates: {} }, // same id as my income category
    { id: 'c9', type: 'expense', name: 'custom', icon: 'X', color: '#000000', archived: false, rates: {} },
  ];
  other.accounts = [{ id: 'k', name: 'Card', type: 'regular', currency: 'UAH', opening: 100, archived: false }];
  other.transactions = [
    { id: 'n1', postId: 'q1', type: 'income', date: '2025-01-02', categoryId: 'zz', kind: 'sum', amount: 50, currency: 'UAH', rate: 1, note: '', createdAt: 2 },
    { id: 'n2', postId: 'q2', type: 'expense', date: '2025-01-03', categoryId: 'c1', kind: 'sum', amount: 7, currency: 'UAH', rate: 1, note: 'a', createdAt: 3, accountId: 'k' },
    { id: 'n3', postId: 'q3', type: 'expense', date: '2025-01-03', categoryId: 'c9', kind: 'sum', amount: 8, currency: 'UAH', rate: 1, note: '', createdAt: 4 },
    // looks exactly like my entry, twice: one is taken for mine, the second is added
    { id: 'n4', postId: 'q4', type: 'income', date: '2026-12-10', categoryId: 'zz', kind: 'sum', amount: 1125, currency: 'UAH', rate: 1, note: 'ok', createdAt: 5 },
    { id: 'n5', postId: 'q5', type: 'income', date: '2026-12-10', categoryId: 'zz', kind: 'sum', amount: 1125, currency: 'UAH', rate: 1, note: 'OK ', createdAt: 6 },
  ];
  other.settings.openingBalance = 500;
  r = L.mergeData(mine, clean(other));
  assert.deepStrictEqual([r.added.entries, r.same, r.similar, r.added.accounts, r.added.categories], [4, 0, 1, 1, 1]);
  const byId = (id) => r.data.transactions.find((x) => x.id === id);
  assert.strictEqual(byId('n1').categoryId, 'c1', 'the standard category is matched by its key');
  assert.strictEqual(byId('n3').categoryId, 'c2', 'an own category is matched by its name');
  const beer = r.data.categories.find((c) => c.name === 'Квас');
  assert.ok(beer.id !== 'c1' && byId('n2').categoryId === beer.id, 'a clashing id gets a new one');
  assert.strictEqual(byId('n2').accountId, 'k');
  assert.strictEqual(r.data.settings.openingBalance, 500, 'taken because mine was empty');
  assert.strictEqual(r.data.settings.lang, 'en');
  assert.strictEqual(L.mergeData(mine, clean(other), { keepSimilar: true }).added.entries, 5);
  // and the result can be merged with the same file again without doubling
  const again = L.mergeData(r.data, clean(other));
  assert.strictEqual(again.added.entries, 0, JSON.stringify(again.added));

  const dollars = good(); dollars.settings.base = 'USD';
  assert.deepStrictEqual(L.mergeData(mine, clean(dollars)), { err: 'base', base: 'USD' });
  const empty = clean({ ...good(), transactions: [], limitNotes: [] });
  assert.strictEqual(L.mergeData(empty, clean(dollars)).data.settings.base, 'USD', 'nothing counted yet: the file decides');
});

test('perDay: the rest of the limit over the days left, rounded down', () => {
  assert.deepStrictEqual(L.perDay(3000, '2026-12-17'), { days: 15, amount: 200 });
  assert.deepStrictEqual(L.perDay(100, '2026-12-01'), { days: 31, amount: 3.22 });
  assert.deepStrictEqual(L.perDay(1000, '2026-12-30'), { days: 2, amount: 500 });
  assert.strictEqual(L.perDay(1000, '2026-12-31'), null, 'the last day');
  assert.strictEqual(L.perDay(0, '2026-12-01'), null);
  assert.strictEqual(L.perDay(-5, '2026-12-01'), null);
  assert.strictEqual(L.perDay(0.1, '2026-12-01'), null, 'less than a kopek a day');
  assert.deepStrictEqual(L.perDay(280, '2028-02-02'), { days: 28, amount: 10 }, 'a leap February');
});

test('hours worked: counted per month, kept by import, templates and CSV', () => {
  const tx = (date, kind, extra) => ({ date, type: 'income', kind, ...extra });
  const list = [tx('2026-12-01', 'hourly', { qty: 7.5 }), tx('2026-12-02', 'daily', { qty: 1, hours: 9 }), tx('2026-12-03', 'sum', { hours: 4.25 }), tx('2026-12-04', 'sum'), tx('2026-11-30', 'sum', { hours: 100 }), { date: '2026-12-05', type: 'expense', kind: 'sum', hours: 50 }];
  assert.strictEqual(L.hoursOf(list, '2026-12'), 20.75);
  assert.strictEqual(L.hoursOf(list, ''), 120.75);
  assert.strictEqual(L.hoursOf(list, '2026-10'), 0);

  const o = good();
  o.transactions = [
    { ...o.transactions[0], id: 'a', hours: 99 }, // an hourly line: its quantity is the hours
    { id: 'b', postId: 'b', type: 'income', date: '2026-12-11', categoryId: 'c1', kind: 'sum', amount: 900, currency: 'UAH', rate: 1, hours: 8, createdAt: 2 },
    { id: 'c', postId: 'c', type: 'expense', date: '2026-12-11', categoryId: 'c2', kind: 'sum', amount: 5, currency: 'UAH', rate: 1, hours: 8, createdAt: 3 },
    { id: 'd', postId: 'd', type: 'income', date: '2026-12-12', categoryId: 'c1', kind: 'sum', amount: 5, currency: 'UAH', rate: 1, hours: 'x', createdAt: 4 },
  ];
  o.categories[0].askHours = true;
  o.templates = [{ id: 'tp', name: 'Shift', type: 'income', currency: 'UAH', lines: [{ categoryId: 'c1', kind: 'sum', amount: 900, hours: 8, note: '' }] }];
  const v = L.validateData(JSON.parse(JSON.stringify(o)));
  assert.deepStrictEqual(v.transactions.map((t) => t.hours), [undefined, 8, undefined, undefined]);
  assert.strictEqual(v.categories[0].askHours, true);
  assert.strictEqual(v.templates[0].lines[0].hours, 8);
  const csv = L.toCSV(v.transactions, (id) => id).split('\r\n');
  assert.ok(csv[0].endsWith(';note;hours'), csv[0]);
  assert.ok(csv.find((r) => r.includes('900')).endsWith(';8'), 'the day with 8 hours');
  assert.ok(csv.find((r) => r.includes('1125')).endsWith(';7.5') || csv.find((r) => r.includes('1125')).endsWith(';7,5'), 'hourly: its quantity');
  assert.ok(!L.toCSV([v.transactions[2]], (id) => id).split('\r\n')[0].includes('hours'), 'no hours, no column');
});

test('normalizeCurrency: 3 Latin letters only, upper-cased', () => {
  assert.strictEqual(L.normalizeCurrency('chf'), 'CHF');
  assert.strictEqual(L.normalizeCurrency('  Try '), 'TRY');
  assert.strictEqual(L.normalizeCurrency('JPY'), 'JPY');
  for (const bad of ['EU', 'EURO', '12A', '', '   ', 'гри', 'ßaa', 'ıii', 'A B', 'A-B', null, undefined, 5, {}]) assert.strictEqual(L.normalizeCurrency(bad), '', JSON.stringify(bad));
});

test('addCustomCurrency: adds once, ignores known codes, refuses junk and a 21st code', () => {
  let r = L.addCustomCurrency([], 'jpy');
  assert.deepStrictEqual(r, { list: ['JPY'], code: 'JPY' });
  r = L.addCustomCurrency(['JPY'], 'JPY');
  assert.deepStrictEqual(r, { list: ['JPY'], code: 'JPY' }, 'no duplicate');
  r = L.addCustomCurrency([], 'usd');
  assert.deepStrictEqual(r, { list: [], code: 'USD' }, 'built-in code is selectable but not stored');
  assert.deepStrictEqual(L.addCustomCurrency([], 'EURO'), { error: 'code' });
  const full = Array.from({ length: 20 }, (_, i) => 'AA' + String.fromCharCode(65 + i));
  assert.deepStrictEqual(L.addCustomCurrency(full, 'ZZZ'), { error: 'max' });
  assert.deepStrictEqual(L.addCustomCurrency(full, 'AAA'), { list: full, code: 'AAA' }, 'an existing one still works when the list is full');
  const before = ['JPY'];
  L.addCustomCurrency(before, 'ISK');
  assert.deepStrictEqual(before, ['JPY'], 'input list is not mutated');
});

test('currencyList: built-in, own, base, and codes already used in entries, no repeats', () => {
  assert.deepStrictEqual(L.currencyList({ base: 'UAH', customCurrencies: [] }, []), L.CURRENCIES);
  const got = L.currencyList({ base: 'JPY', customCurrencies: ['ISK', 'INR'] }, [{ currency: 'SGD' }, { currency: 'ISK' }, { currency: 'USD' }, { currency: 'AUD' }]);
  assert.deepStrictEqual(got, [...L.CURRENCIES, 'ISK', 'INR', 'JPY', 'AUD', 'SGD']);
  assert.deepStrictEqual(L.currencyList({ base: 'UAH' }, null), L.CURRENCIES, 'settings without the field');
});

test('validateData: customCurrencies is optional and cleaned', () => {
  const run = (v) => { const o = good(); if (v !== undefined) o.settings.customCurrencies = v; return L.validateData(JSON.parse(JSON.stringify(o))).settings.customCurrencies; };
  assert.deepStrictEqual(run(undefined), [], 'old data');
  assert.deepStrictEqual(run(['ISK', 'INR']), ['ISK', 'INR']);
  assert.deepStrictEqual(run(['ISK', 'isk', 'ISK', 'USD', 'EU', 5, null, 'JPY', 'CHF']), ['ISK', 'JPY'], 'junk, repeats and built-in dropped');
  assert.deepStrictEqual(run('ISK'), [], 'not an array');
  assert.deepStrictEqual(run({}), []);
  assert.strictEqual(run(Array.from({ length: 30 }, (_, i) => 'AA' + String.fromCharCode(65 + (i % 26)) + '').map((x, i) => 'A' + String.fromCharCode(65 + (i % 26)) + String.fromCharCode(65 + Math.floor(i / 26)))).length, 20, 'capped at 20');
});

const catTx = (id, o) => ({ id, postId: 'p' + id, type: 'expense', date: '2026-05-10', categoryId: 'c1', kind: 'sum', amount: 10, currency: 'UAH', rate: 1, note: '', createdAt: 1000 + Number(id.replace(/\D/g, '') || 0), ...o });

test('categoryEntries: filters by month, type and category; newest first; total equals summarize', () => {
  const txs = [
    catTx('t1', { date: '2026-05-03', amount: 100 }),
    catTx('t2', { date: '2026-05-20', amount: 50, currency: 'USD', rate: 41.5 }),
    catTx('t3', { date: '2026-05-20', amount: 7.25, createdAt: 5000 }),
    catTx('t4', { date: '2026-04-30', amount: 999 }), // other month
    catTx('t5', { date: '2026-05-11', categoryId: 'c2', amount: 888 }), // other category
    catTx('t6', { date: '2026-05-12', type: 'income', amount: 777 }), // same category id, other type
    catTx('t7', { date: '2026-06-01', amount: 555 }),
  ];
  const r = L.categoryEntries(txs, '2026-05', 'expense', 'c1');
  assert.strictEqual(r.count, 3);
  assert.deepStrictEqual(r.days.map((d) => d.date), ['2026-05-20', '2026-05-03']);
  assert.deepStrictEqual(r.days[0].items.map((x) => x.id), ['t3', 't2'], 'same day: the latest entered first');
  assert.strictEqual(r.total, L.round2(100 + 50 * 41.5 + 7.25));
  assert.strictEqual(r.total, L.summarize(txs, '2026-05').expenseBy.c1, 'equals the figure the legend shows');
  assert.strictEqual(L.summarize(txs, '2026-05').incomeBy.c1, 777);
  assert.strictEqual(L.categoryEntries(txs, '2026-05', 'income', 'c1').total, 777);
  const none = L.categoryEntries(txs, '2026-03', 'expense', 'c1');
  assert.deepStrictEqual(none, { total: 0, count: 0, days: [] });
  assert.deepStrictEqual(L.categoryEntries([], '2026-05', 'expense', 'c1'), { total: 0, count: 0, days: [] });
  const before = JSON.stringify(txs); L.categoryEntries(txs, '2026-05', 'expense', 'c1'); assert.strictEqual(JSON.stringify(txs), before, 'input is not reordered');
});

test('categoryEntries: the total matches summarize even with awkward fractions', () => {
  const txs = [catTx('t1', { amount: 0.1 }), catTx('t2', { amount: 0.2 }), catTx('t3', { amount: 33.333, rate: 3 })];
  const r = L.categoryEntries(txs, '2026-05', 'expense', 'c1');
  assert.strictEqual(r.total, L.summarize(txs, '2026-05').expenseBy.c1);
});

test('moveToCategory: only to a visible category of the same type; only that one entry changes', () => {
  const txs = [catTx('t1', { postId: 'P', categoryId: 'c1' }), catTx('t2', { postId: 'P', categoryId: 'c3' }), catTx('t3', { postId: 'Q', categoryId: 'c1' })];
  const exp2 = { id: 'c2', type: 'expense', archived: false };
  const out = L.moveToCategory(txs, 't1', exp2);
  assert.strictEqual(out.find((x) => x.id === 't1').categoryId, 'c2');
  assert.strictEqual(out.find((x) => x.id === 't2').categoryId, 'c3', 'the other line of the same post is untouched');
  assert.strictEqual(out.find((x) => x.id === 't3').categoryId, 'c1');
  assert.strictEqual(txs[0].categoryId, 'c1', 'original array is not mutated');
  assert.deepStrictEqual({ ...out[0], categoryId: 'c1' }, txs[0], 'nothing else about the entry changes');
  assert.strictEqual(L.moveToCategory(txs, 't1', { id: 'c9', type: 'income', archived: false }), null, 'income category for an expense');
  assert.strictEqual(L.moveToCategory(txs, 't1', { id: 'c9', type: 'expense', archived: true }), null, 'hidden category');
  assert.strictEqual(L.moveToCategory(txs, 't1', { id: 'c1', type: 'expense', archived: false }), null, 'same category');
  assert.strictEqual(L.moveToCategory(txs, 'nope', exp2), null, 'unknown entry');
  assert.strictEqual(L.moveToCategory(txs, 't1', undefined), null);
  assert.strictEqual(L.setCategory(out, 't1', 'c1').find((x) => x.id === 't1').categoryId, 'c1', 'undo');
});

test('cycle: wraps around both ways', () => {
  assert.strictEqual(L.cycle(4, 3, 1), 0);
  assert.strictEqual(L.cycle(4, 0, -1), 3);
  assert.strictEqual(L.cycle(4, 1, 1), 2);
  assert.strictEqual(L.cycle(1, 0, 1), 0);
  assert.strictEqual(L.cycle(0, 0, 1), 0);
});

test('chartItems: switched-off categories leave the chart only; shares are recomputed on the rest', () => {
  const by = { a: 600, b: 300, c: 100 };
  const all = L.chartItems(by, []);
  assert.deepStrictEqual(all.items.map((x) => x.id), ['a', 'b', 'c']);
  assert.strictEqual(all.hidden, 0);
  const noA = L.chartItems(by, ['a']);
  assert.deepStrictEqual(noA.items.map((x) => x.id), ['b', 'c']);
  assert.strictEqual(noA.hidden, 1);
  assert.ok(Math.abs(noA.items[0].share - 0.75) < 1e-12 && Math.abs(noA.items[1].share - 0.25) < 1e-12);
  for (const hid of [[], ['a'], ['b', 'c'], ['zzz']]) {
    const r = L.chartItems(by, hid); if (r.items.length) assert.ok(Math.abs(r.items.reduce((s, x) => s + x.share, 0) - 1) < 1e-12, 'shares add up to 1: ' + hid);
  }
  const everything = L.chartItems(by, ['a', 'b', 'c']);
  assert.deepStrictEqual(everything, { items: [], hidden: 3 }, 'all switched off: nothing to draw, nothing breaks');
  assert.strictEqual(L.chartItems(by, ['zzz']).hidden, 0, 'an id that is not in this chart is not counted');
  assert.deepStrictEqual(L.chartItems({}, ['a']), { items: [], hidden: 0 });
  assert.deepStrictEqual(L.chartItems(by, undefined).items.length, 3);
  assert.deepStrictEqual(by, { a: 600, b: 300, c: 100 }, 'input untouched');
});

test('ascending: smallest first, stable on ties, input not changed', () => {
  const items = [{ id: 'a', total: 5 }, { id: 'b', total: 1 }, { id: 'c', total: 5 }, { id: 'd', total: 3 }];
  assert.deepStrictEqual(L.ascending(items).map((x) => x.id), ['b', 'd', 'a', 'c']);
  assert.deepStrictEqual(items.map((x) => x.id), ['a', 'b', 'c', 'd']);
  assert.deepStrictEqual(L.ascending([]), []);
});

test('donutLabelLayout: small sectors unlabelled, sides by position, no overlaps, inside the box', () => {
  const o = { cx: 180, cy: 125, r: 72, minShare: 0.05, minGap: 26, top: 14, bottom: 236 };
  const two = L.donutLabelLayout([0.5, 0.5], o);
  assert.deepStrictEqual(two.map((x) => [x.i, x.side]), [[0, 'right'], [1, 'left']]);
  assert.ok(Math.abs(two[0].ax - 252) < 1e-9 && Math.abs(two[0].ay - 125) < 1e-9, 'first sector middle is at 3 o\'clock');
  assert.strictEqual(two[0].x, 180 + 72 + 12);
  assert.strictEqual(two[1].x, 180 - 72 - 12);
  assert.strictEqual(L.donutLabelLayout([1], o).length, 1, 'a single full ring gets its label');
  const small = L.donutLabelLayout([0.6, 0.35, 0.04, 0.01], o);
  assert.deepStrictEqual(small.map((x) => x.i), [0, 1], 'under 5% has no label');
  assert.deepStrictEqual(L.donutLabelLayout([], o), []);
  // crowded: many neighbouring sectors on one side must still keep the distance and stay inside
  const crowd = [0.3, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.06, 0.1];
  const lay = L.donutLabelLayout(crowd, o);
  for (const side of ['left', 'right']) {
    const ys = lay.filter((x) => x.side === side).map((x) => x.y).sort((a, b) => a - b);
    for (let k = 1; k < ys.length; k++) assert.ok(ys[k] - ys[k - 1] >= 26 - 1e-9, side + ' gap ' + (ys[k] - ys[k - 1]));
    ys.forEach((y) => assert.ok(y >= 14 - 1e-9 && y <= 236 + 1e-9, side + ' inside ' + y));
  }
  assert.ok(lay.length >= 6, 'most labels survive');
  // far more labels than fit on a side: the smallest are dropped, the rest still fit
  const many = Array.from({ length: 19 }, () => 0.052).concat([0.012]);
  const lay2 = L.donutLabelLayout(many, o);
  for (const side of ['left', 'right']) {
    const ys = lay2.filter((x) => x.side === side).map((x) => x.y).sort((a, b) => a - b);
    for (let k = 1; k < ys.length; k++) assert.ok(ys[k] - ys[k - 1] >= 26 - 1e-9);
    ys.forEach((y) => assert.ok(y >= 14 - 1e-9 && y <= 236 + 1e-9));
  }
});

test('validateData: chartType is optional, only donut/bars', () => {
  const run = (v) => { const o = good(); if (v !== undefined) o.settings.chartType = v; return L.validateData(JSON.parse(JSON.stringify(o))).settings.chartType; };
  assert.strictEqual(run(undefined), 'donut');
  assert.strictEqual(run('bars'), 'bars');
  assert.strictEqual(run('donut'), 'donut');
  for (const v of ['pie', '', 5, null, {}]) assert.strictEqual(run(v), 'donut');
});

const bytes = (s) => new TextEncoder().encode(s);
const concat = (parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const mkzip = (files) => concat(L.zipParts(files));
const PID = 'a1b2c3d4-e5f6-4789-a0b1-c2d3e4f5a6b7';

test('crc32: the standard check value', () => {
  assert.strictEqual(L.crc32(bytes('123456789')), 0xcbf43926);
  assert.strictEqual(L.crc32(new Uint8Array(0)), 0);
});

test('zip: write then read gives the same files (empty file, binary, Cyrillic name)', () => {
  const bin = Uint8Array.from({ length: 70000 }, (_, i) => (i * 7 + 3) % 256);
  const files = [{ name: 'data.json', data: bytes('{"a":"привет"}') }, { name: 'photos/' + PID + '.jpg', data: bin }, { name: 'empty.txt', data: new Uint8Array(0) }, { name: 'папка/файл.txt', data: bytes('x') }];
  const back = L.parseZip(mkzip(files));
  assert.deepStrictEqual(back.map((f) => f.name), files.map((f) => f.name));
  back.forEach((f, i) => assert.deepStrictEqual(Array.from(f.data), Array.from(files[i].data), f.name));
  assert.deepStrictEqual(L.parseZip(mkzip([])), [], 'an archive with no files');
});

test('zip: refuses broken, tampered and hostile archives', () => {
  const good = mkzip([{ name: 'data.json', data: bytes('{}') }, { name: 'photos/' + PID + '.jpg', data: bytes('JPEGDATA') }]);
  const bad = (u8, why) => assert.throws(() => L.parseZip(u8), /Invalid zip/, why);
  bad(new Uint8Array(0), 'empty'); bad(bytes('not a zip at all, just text of some length'), 'text');
  bad(good.slice(0, good.length - 5), 'truncated');
  bad(good.slice(0, 40), 'cut in the middle');
  const flip = good.slice(); flip[30 + 'data.json'.length] ^= 0xff; bad(flip, 'content changed: checksum');
  const mk = (name) => mkzip([{ name, data: bytes('x') }]);
  for (const evil of ['../evil.txt', 'a/../../evil', '/etc/passwd', 'C:/x', 'a\\b', 'x\0y']) bad(mk(evil), 'path ' + JSON.stringify(evil));
  bad(mkzip([{ name: 'a', data: bytes('1') }, { name: 'a', data: bytes('2') }]), 'duplicate names');
  // deflate / encrypted / zip64 markers
  const patch = (off, val, size = 2) => { const z = mkzip([{ name: 'f', data: bytes('abc') }]); const cd = z.length - 22 - (46 + 1); const dv = new DataView(z.buffer); if (size === 2) dv.setUint16(cd + off, val, true); else dv.setUint32(cd + off, val, true); return z; };
  bad(patch(10, 8), 'deflate'); bad(patch(8, 1), 'encrypted'); bad(patch(20, 0xffffffff, 4), 'zip64 size');
  // sizes that lie: a "bomb" claims huge content, or points outside the file
  const lie = patch(24, 0x7fffffff, 4); const dv = new DataView(lie.buffer); dv.setUint32(lie.length - 22 - 47 + 20, 0x7fffffff, true); bad(lie, 'huge claimed size');
  const many = mkzip(Array.from({ length: 6 }, (_, i) => ({ name: 'f' + i, data: bytes('x') })));
  assert.throws(() => L.parseZip(many, { maxFiles: 5 }), /too many/);
  assert.throws(() => L.parseZip(mkzip([{ name: 'a', data: new Uint8Array(100) }]), { maxFileSize: 50 }), /too big/);
  assert.throws(() => L.parseZip(mkzip([{ name: 'a', data: new Uint8Array(40) }, { name: 'b', data: new Uint8Array(40) }]), { maxTotal: 60 }), /too big/);
  // a stray folder entry is skipped, not an error
  assert.deepStrictEqual(L.parseZip(mkzip([{ name: 'photos/', data: new Uint8Array(0) }, { name: 'x', data: bytes('1') }])).map((f) => f.name), ['x']);
});

test('parseBackupZip: data.json + photos/<id>.jpg, everything else ignored', () => {
  const z = mkzip([{ name: 'data.json', data: bytes('{"version":1}') }, { name: 'photos/' + PID + '.jpg', data: bytes('J') }, { name: 'photos/x.jpg', data: bytes('bad id') }, { name: 'readme.txt', data: bytes('hi') }, { name: 'photos/' + PID + '.png', data: bytes('png') }]);
  const r = L.parseBackupZip(z);
  assert.strictEqual(r.json, '{"version":1}');
  assert.deepStrictEqual([...r.photos.keys()], [PID]);
  assert.strictEqual(r.ignored, 3);
  assert.throws(() => L.parseBackupZip(mkzip([{ name: 'photos/' + PID + '.jpg', data: bytes('J') }])), /data\.json is missing/);
  assert.throws(() => L.parseBackupZip(mkzip([{ name: 'data.json', data: Uint8Array.from([0xff, 0xfe, 0xfd]) }])), /not text/);
});

test('validateData: photos on an entry are optional, ids checked, at most 5, no repeats', () => {
  const run = (ph) => { const o = good(); const tx = o.transactions[0]; if (ph !== undefined) tx.photos = ph; return L.validateData(JSON.parse(JSON.stringify(o))).transactions[0]; };
  assert.ok(!('photos' in run(undefined)), 'old data: no field at all');
  assert.deepStrictEqual(run([PID]).photos, [PID]);
  assert.deepStrictEqual(run([PID, PID, 'short', '../../etc', 5, null, '<img src=x>']).photos, [PID], 'junk and repeats dropped');
  assert.ok(!('photos' in run([])) && !('photos' in run('x')) && !('photos' in run(['bad'])), 'nothing valid: no field');
  const six = Array.from({ length: 8 }, (_, i) => 'photo-id-' + i);
  assert.strictEqual(run(six).photos.length, 5);
  assert.ok(L.isPhotoId(PID) && !L.isPhotoId('a/b') && !L.isPhotoId('') && !L.isPhotoId(undefined) && !L.isPhotoId('x'.repeat(65)));
});

test('photoIds / dropMissingPhotos: a missing file never costs the entry', () => {
  const txs = [{ id: '1', photos: ['p1', 'p2'] }, { id: '2' }, { id: '3', photos: ['p2', 'p3'] }];
  assert.deepStrictEqual(L.photoIds(txs).sort(), ['p1', 'p2', 'p3']);
  assert.deepStrictEqual(L.photoIds([]), []);
  const { data, dropped } = L.dropMissingPhotos({ transactions: txs, keep: 1 }, new Set(['p2']));
  assert.strictEqual(dropped, 2);
  assert.deepStrictEqual(data.transactions.map((t) => t.photos), [['p2'], undefined, ['p2']]);
  assert.strictEqual(data.transactions.length, 3);
  assert.strictEqual(data.keep, 1);
  assert.deepStrictEqual(txs[0].photos, ['p1', 'p2'], 'input untouched');
  const all = L.dropMissingPhotos({ transactions: [{ id: 'a', photos: ['z'] }] }, new Set());
  assert.ok(!('photos' in all.data.transactions[0]));
});

test('orphanPlan: unused photos wait a grace period before they are deleted', () => {
  const day = 86400000; const now = 1000 * day;
  const txs = [{ photos: ['used', 'back', 'lost'] }];
  const stored = [{ id: 'used' }, { id: 'back', orphanSince: now - 2 * day }, { id: 'new-orphan' }, { id: 'young', orphanSince: now - 1 * day }, { id: 'old', orphanSince: now - 8 * day }];
  const p = L.orphanPlan(stored, txs, now, 7 * day);
  assert.deepStrictEqual(p, { mark: ['new-orphan'], clear: ['back'], remove: ['old'], missing: ['lost'] });
  assert.deepStrictEqual(L.orphanPlan([], [], now, day), { mark: [], clear: [], remove: [], missing: [] });
  assert.deepStrictEqual(L.orphanPlan([{ id: 'x', orphanSince: now - day }], [], now, day).remove, ['x'], 'exactly the grace period counts');
});

test('shrinkSize: fits into the square, never enlarges, keeps proportions', () => {
  assert.deepStrictEqual(L.shrinkSize(4000, 3000, 1600), { w: 1600, h: 1200 });
  assert.deepStrictEqual(L.shrinkSize(3000, 4000, 1600), { w: 1200, h: 1600 });
  assert.deepStrictEqual(L.shrinkSize(800, 600, 1600), { w: 800, h: 600 });
  assert.deepStrictEqual(L.shrinkSize(100000, 1, 1600), { w: 1600, h: 1 }, 'never zero');
});

test('jpegIsClean: finds EXIF/GPS, XMP and comments; accepts plain JPEG; refuses junk', () => {
  const seg = (m, len, id) => { const body = new Array(len).fill(1); if (id) [...id].forEach((c, k) => { body[k] = c.charCodeAt(0); }); return [0xff, m, (len + 2) >> 8, (len + 2) & 255, ...body]; };
  const jpeg = (...segs) => Uint8Array.from([0xff, 0xd8, ...segs.flat(), 0xff, 0xda, 0, 2, 9, 9, 0xff, 0xd9]);
  const jfif = () => seg(0xe0, 14, 'JFIF\0');
  assert.strictEqual(L.jpegIsClean(jpeg(jfif(), seg(0xdb, 65), seg(0xc0, 15))), true, 'JFIF + tables + frame');
  assert.strictEqual(L.jpegIsClean(jpeg(jfif(), seg(0xe2, 40, 'ICC_PROFILE\0'), seg(0xdb, 65))), true, 'what browsers write: JFIF + colour profile');
  assert.strictEqual(L.jpegIsClean(jpeg(jfif(), seg(0xe2, 40, 'MPF\0'))), false, 'APP2 that is not a colour profile');
  assert.strictEqual(L.jpegIsClean(jpeg(seg(0xe0, 14, 'JFXX\0'))), false, 'JFXX can carry a thumbnail');
  assert.strictEqual(L.jpegIsClean(jpeg(jfif(), seg(0xe1, 30, 'Exif\0\0'))), false, 'EXIF (APP1)');
  assert.strictEqual(L.jpegIsClean(jpeg(seg(0xe1, 30, 'http://ns.adobe.com/xap/1.0/\0'))), false, 'XMP (APP1)');
  assert.strictEqual(L.jpegIsClean(jpeg(jfif(), seg(0xed, 10))), false, 'APP13');
  assert.strictEqual(L.jpegIsClean(jpeg(jfif(), seg(0xfe, 5))), false, 'comment');
  assert.strictEqual(L.jpegIsClean(bytes('GIF89a....')), false);
  assert.strictEqual(L.jpegIsClean(new Uint8Array(0)), false);
  assert.strictEqual(L.jpegIsClean(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff])), false, 'a segment longer than the file');
});

test('validateData: theme is optional, auto/light/dark only', () => {
  const run = (v) => { const o = good(); if (v !== undefined) o.settings.theme = v; return L.validateData(JSON.parse(JSON.stringify(o))).settings.theme; };
  assert.strictEqual(run(undefined), 'auto');
  for (const v of ['auto', 'light', 'dark']) assert.strictEqual(run(v), v);
  for (const v of ['blue', '', 'DARK', 1, null, {}]) assert.strictEqual(run(v), 'auto', JSON.stringify(v));
});

test('swipeDir: horizontal, long enough, not from the screen edge', () => {
  const W = 390;
  assert.strictEqual(L.swipeDir(300, 400, 150, 410, W), 1, 'left = next');
  assert.strictEqual(L.swipeDir(100, 400, 260, 390, W), -1, 'right = previous');
  assert.strictEqual(L.swipeDir(300, 400, 260, 400, W), 0, 'too short');
  assert.strictEqual(L.swipeDir(300, 400, 220, 620, W), 0, 'mostly vertical (scrolling)');
  assert.strictEqual(L.swipeDir(300, 400, 200, 470, W), 0, 'diagonal: dy too big for dx');
  assert.strictEqual(L.swipeDir(300, 400, 200, 450, W), 1, 'a bit diagonal is still fine');
  assert.strictEqual(L.swipeDir(10, 400, 200, 400, W), 0, 'starts at the left edge: system Back gesture');
  assert.strictEqual(L.swipeDir(W - 10, 400, 100, 400, W), 0, 'starts at the right edge');
  assert.strictEqual(L.swipeDir(24, 400, 200, 400, W), -1, 'just inside the edge strip is fine');
  assert.strictEqual(L.swipeDir(200, 400, 200, 400, W), 0, 'a tap');
  assert.strictEqual(L.swipeDir(300, 400, 150, 400, W, { minDx: 200 }), 0, 'threshold can be changed');
});

test('isHeic: by type or by extension', () => {
  assert.ok(L.isHeic('IMG_1.HEIC', '') && L.isHeic('a.heif', 'application/octet-stream') && L.isHeic('x', 'image/heic') && L.isHeic('x', 'image/HEIF'));
  assert.ok(!L.isHeic('a.jpg', 'image/jpeg') && !L.isHeic('', '') && !L.isHeic(undefined, undefined) && !L.isHeic('heic.jpg', 'image/jpeg'));
});

// ---------- wallet (TZ 16a) ----------
const wtx = (date, type, amount, rate, extra) => ({ id: 'x' + Math.random(), postId: 'p' + date + type + amount, type, date, categoryId: 'c', kind: 'sum', amount, currency: 'UAH', rate: rate === undefined ? 1 : rate, note: '', createdAt: 1, ...extra });

test('balanceSummary: opening + income - expenses, in the base currency', () => {
  assert.deepStrictEqual(L.balanceSummary([], 0), { opening: 0, income: 0, expense: 0, balance: 0 });
  assert.strictEqual(L.balanceSummary([], 500).balance, 500, 'only the opening balance');
  const txs = [wtx('2026-01-05', 'income', 1000), wtx('2026-01-06', 'expense', 250.5), wtx('2026-02-01', 'expense', 100, 1)];
  assert.deepStrictEqual(L.balanceSummary(txs, 200), { opening: 200, income: 1000, expense: 350.5, balance: 849.5 });
  assert.strictEqual(L.balanceSummary(txs, -2000).balance, -1350.5, 'a negative opening balance (debt)');
  assert.strictEqual(L.balanceSummary(txs).balance, 649.5, 'no opening balance given = 0');
});

test('balanceSummary: foreign currency goes through its own rate', () => {
  const txs = [wtx('2026-01-05', 'income', 100, 41.5, { currency: 'USD' }), wtx('2026-01-06', 'expense', 10, 42, { currency: 'USD' }), wtx('2026-01-07', 'expense', 50)];
  const r = L.balanceSummary(txs, 0);
  assert.strictEqual(r.income, 4150);
  assert.strictEqual(r.expense, 470);
  assert.strictEqual(r.balance, 3680);
});

test('balanceSummary: cents do not drift (0.1 + 0.2 and many small lines)', () => {
  const txs = [wtx('2026-01-01', 'income', 0.1), wtx('2026-01-01', 'income', 0.2)];
  assert.strictEqual(L.balanceSummary(txs, 0).balance, 0.3);
  const many = Array.from({ length: 1000 }, (_, i) => wtx('2026-01-01', 'income', 0.01, 1, { postId: 'q' + i }));
  assert.strictEqual(L.balanceSummary(many, 0).balance, 10);
});

test('parseMoney: sign and decimals', () => {
  assert.strictEqual(L.parseMoney('1500'), 1500);
  assert.strictEqual(L.parseMoney(' 1 500,25 '), 1500.25);
  assert.strictEqual(L.parseMoney('-300'), -300);
  assert.strictEqual(L.parseMoney('−300,5'), -300.5, 'typographic minus');
  assert.strictEqual(L.parseMoney('0'), 0);
  for (const bad of ['', '-', 'abc', '1e5', '1.2.3', '--5', '+5', null, undefined, 5, '1000000000000']) assert.ok(Number.isNaN(L.parseMoney(bad)), String(bad));
});

test('dayNumber / shiftDays: month ends, leap years, clock changes', () => {
  assert.strictEqual(L.dayNumber('2026-03-02') - L.dayNumber('2026-03-01'), 1);
  assert.strictEqual(L.shiftDays('2026-03-01', -1), '2026-02-28');
  assert.strictEqual(L.shiftDays('2024-03-01', -1), '2024-02-29');
  assert.strictEqual(L.shiftDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(L.shiftDays('2026-03-29', 1), '2026-03-30', 'across the EU clock change');
  assert.strictEqual(L.shiftDays('2026-01-01', 365), '2027-01-01');
});

test('balanceByDay: start point, running balance, today', () => {
  assert.deepStrictEqual(L.balanceByDay([], 100, { today: '2026-05-01' }), []);
  const txs = [wtx('2026-01-05', 'income', 1000), wtx('2026-01-05', 'expense', 100), wtx('2026-01-08', 'expense', 400)];
  assert.deepStrictEqual(L.balanceByDay(txs, 50), [
    { date: '2026-01-04', balance: 50 },
    { date: '2026-01-05', balance: 950 },
    { date: '2026-01-08', balance: 550 },
  ]);
  const withToday = L.balanceByDay(txs, 50, { today: '2026-01-20' });
  assert.deepStrictEqual(withToday[withToday.length - 1], { date: '2026-01-20', balance: 550 }, 'the line goes on to today');
  assert.strictEqual(L.balanceByDay(txs, 50, { today: '2026-01-06' }).length, 3, 'today before the last entry adds nothing');
  assert.strictEqual(L.balanceByDay(txs, 50, { today: '2026-01-08' }).length, 3, 'today = last day adds nothing');
  assert.strictEqual(L.balanceByDay(txs, 50)[2].balance, L.balanceSummary(txs, 50).balance, 'the last point equals the balance');
  assert.ok(L.balanceByDay(txs, 0, { today: 'garbage' }).length === 3, 'bad today ignored');
});

test('balanceByDay: thinning keeps the first, last, lowest and highest point', () => {
  const txs = [];
  for (let i = 0; i < 400; i++) txs.push(wtx(L.shiftDays('2025-01-01', i), i % 2 ? 'expense' : 'income', i === 200 ? 90000 : 100 + (i % 7), 1, { postId: 'z' + i }));
  txs.push(wtx('2026-03-01', 'expense', 123456, 1, { postId: 'deep' }));
  const full = L.balanceByDay(txs, 0, { maxPoints: 100000 });
  const thin = L.balanceByDay(txs, 0, { maxPoints: 120 });
  assert.ok(thin.length <= 120 && thin.length >= 100, 'thinned to about the limit: ' + thin.length);
  const bal = (a) => a.map((p) => p.balance);
  assert.strictEqual(Math.max(...bal(thin)), Math.max(...bal(full)), 'the highest point survives');
  assert.strictEqual(Math.min(...bal(thin)), Math.min(...bal(full)), 'the lowest point survives');
  assert.deepStrictEqual(thin[0], full[0]);
  assert.deepStrictEqual(thin[thin.length - 1], full[full.length - 1]);
  assert.deepStrictEqual(thin.map((p) => p.date), [...thin.map((p) => p.date)].sort(), 'still in time order');
});

test('lineLayout: x follows time, y follows value, zero line only when crossed', () => {
  const o = { w: 300, h: 100, padL: 10, padR: 10, padT: 10, padB: 10 };
  const up = L.lineLayout([{ date: '2026-01-01', balance: 0 }, { date: '2026-01-11', balance: 50 }, { date: '2026-01-21', balance: 100 }], o);
  assert.deepStrictEqual(up.pts.map((p) => [p.x, p.y]), [[10, 90], [150, 50], [290, 10]]);
  assert.strictEqual(up.zeroY, null, 'does not cross zero');
  assert.strictEqual(up.max.balance, 100);
  assert.strictEqual(up.min.balance, 0);
  const cross = L.lineLayout([{ date: '2026-01-01', balance: -100 }, { date: '2026-01-02', balance: 100 }], o);
  assert.strictEqual(cross.zeroY, 50, 'zero is in the middle');
  const flat = L.lineLayout([{ date: '2026-01-01', balance: 70 }, { date: '2026-01-05', balance: 70 }], o);
  assert.deepStrictEqual(flat.pts.map((p) => p.y), [50, 50], 'a flat line sits in the middle');
  assert.strictEqual(flat.zeroY, null);
  const uneven = L.lineLayout([{ date: '2026-01-01', balance: 0 }, { date: '2026-01-02', balance: 5 }, { date: '2026-01-31', balance: 9 }], o);
  assert.ok(uneven.pts[1].x < 25, 'one day of thirty is a short step: ' + uneven.pts[1].x);
  assert.deepStrictEqual(L.lineLayout([], o), { pts: [], zeroY: null, min: null, max: null });
  const one = L.lineLayout([{ date: '2026-01-01', balance: 5 }], o);
  assert.strictEqual(one.pts.length, 1);
  assert.ok(Number.isFinite(one.pts[0].x) && Number.isFinite(one.pts[0].y), 'one point does not divide by zero');
});

test('monthlyTotals: continuous months with zeros, up to the current one', () => {
  assert.deepStrictEqual(L.monthlyTotals([], '2026-05-10'), []);
  const txs = [wtx('2025-11-20', 'income', 100), wtx('2026-02-03', 'expense', 40, 2), wtx('2026-02-04', 'income', 10.5)];
  assert.deepStrictEqual(L.monthlyTotals(txs, '2026-02-15'), [
    { month: '2025-11', income: 100, expense: 0 },
    { month: '2025-12', income: 0, expense: 0 },
    { month: '2026-01', income: 0, expense: 0 },
    { month: '2026-02', income: 10.5, expense: 80 },
  ]);
  const upto = L.monthlyTotals(txs, '2026-04-01');
  assert.strictEqual(upto.length, 6, 'empty months up to now are shown');
  assert.strictEqual(upto[5].month, '2026-04');
  assert.strictEqual(L.monthlyTotals(txs, '2025-01-01').length, 4, 'today before the data changes nothing');
  assert.strictEqual(L.monthlyTotals(txs)[3].month, '2026-02');
});

test('groupMonth still works after the posts helper was extracted', () => {
  const g = L.groupMonth([wtx('2026-01-05', 'income', 10, 1, { postId: 'A' }), wtx('2026-02-05', 'income', 10, 1, { postId: 'B' })], '2026-01');
  assert.strictEqual(g.length, 1);
  assert.strictEqual(g[0].posts[0].postId, 'A');
});

test('validateData: openingBalance and walletIntroSeen are optional', () => {
  const run = (k, v) => { const o = good(); if (v !== undefined) o.settings[k] = v; return L.validateData(JSON.parse(JSON.stringify(o))).settings[k]; };
  assert.strictEqual(run('openingBalance'), 0);
  assert.strictEqual(run('openingBalance', 1500.256), 1500.26);
  assert.strictEqual(run('openingBalance', -300), -300, 'negative allowed');
  for (const v of ['5', null, NaN, Infinity, 1e12, -1e13, {}, []]) assert.strictEqual(run('openingBalance', v), 0, String(v));
  assert.strictEqual(run('walletIntroSeen'), false);
  assert.strictEqual(run('walletIntroSeen', true), true);
  for (const v of ['true', 1, null]) assert.strictEqual(run('walletIntroSeen', v), false, String(v));
  assert.strictEqual(run('walletHidden'), false);
  assert.strictEqual(run('walletHidden', true), true);
  for (const v of ['true', 1, null, {}]) assert.strictEqual(run('walletHidden', v), false, String(v));
});

test('i18n: every language has exactly the same keys, no empty strings, same {placeholders}', () => {
  require('../js/i18n.js');
  const { DICT, LANGS } = globalThis.I18N;
  const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  const base = DICT.ru;
  for (const code of Object.keys(DICT)) {
    const d = DICT[code];
    const missing = Object.keys(base).filter((k) => !(k in d));
    const extra = Object.keys(d).filter((k) => !(k in base));
    assert.deepStrictEqual(missing, [], code + ' misses keys');
    assert.deepStrictEqual(extra, [], code + ' has extra keys');
    for (const k of Object.keys(d)) {
      assert.ok(typeof d[k] === 'string' && d[k].trim() !== '', code + ': empty ' + k);
      assert.strictEqual(ph(d[k]), ph(base[k]), code + ': placeholders differ in ' + k);
    }
  }
  assert.deepStrictEqual(LANGS.map((l) => l.code).sort(), Object.keys(DICT).sort(), 'every dictionary is in the language list');
  assert.deepStrictEqual([...L.LANG_CODES].sort(), Object.keys(DICT).sort(), 'validateData accepts exactly these languages');
  for (const l of LANGS) assert.ok(/^[a-z]{2}-[A-Z]{2}$/.test(l.locale), l.code + ' locale');
});

test('validateData: language is one of the supported ones', () => {
  const run = (v) => { const o = good(); o.settings.lang = v; return L.validateData(JSON.parse(JSON.stringify(o))).settings.lang; };
  for (const v of ['ru', 'en', 'uk', 'pl', 'de', 'es', 'fr']) assert.strictEqual(run(v), v);
  for (const v of ['it', '', 'UK', null, 5]) assert.strictEqual(run(v), 'ru', String(v));
});

test('plural forms: every language has the four catwin.count forms and the selector can reach them', () => {
  const { DICT, LANGS } = globalThis.I18N;
  for (const l of LANGS) {
    for (const f of ['one', 'few', 'many', 'other']) assert.ok(DICT[l.code]['catwin.count.' + f] || l.code === 'en', l.code + ' ' + f);
    const pr = new Intl.PluralRules(l.locale);
    for (const n of [0, 1, 2, 5, 11, 21, 22, 25, 101]) assert.ok(('catwin.count.' + pr.select(n)) in (DICT[l.code]), l.code + ' ' + n + ' -> ' + pr.select(n));
  }
});

// ---------- journal search (TZ 8) ----------
const sx = (id, post, date, type, cat, amount, note, extra) => ({ id, postId: post, type, date, categoryId: cat, kind: 'sum', amount, currency: 'UAH', rate: 1, note: note || '', createdAt: Number(id.slice(1)), ...extra });
const SNAME = { f: 'Продукты', c: 'Авто', s: 'Ставка / зарплата', t: 'Чаевые' };
const sname = (tx) => SNAME[tx.categoryId] || '';
const STX = [
  sx('x1', 'A', '2026-03-05', 'expense', 'f', 1500, 'Сильпо, молоко'),
  sx('x2', 'B', '2026-03-06', 'expense', 'c', 500.5, 'Заправка'),
  sx('x3', 'C', '2026-04-01', 'income', 's', 30000, ''),
  sx('x4', 'C', '2026-04-01', 'income', 't', 700, 'Чаевые за вечер'),
  sx('x5', 'D', '2026-04-02', 'expense', 'f', 85, 'ЁЛКА', { currency: 'USD', rate: 41 }),
];
const ids = (r) => r.days.flatMap((d) => d.posts.flatMap((p) => p.lines.map((l) => l.id)));

test('searchActive: an empty search is not a search', () => {
  assert.ok(!L.searchActive(null) && !L.searchActive({}) && !L.searchActive({ q: '   ', type: 'all', categoryId: '' }));
  assert.ok(L.searchActive({ q: 'a' }) && L.searchActive({ type: 'income' }) && L.searchActive({ categoryId: 'f' }));
});

test('lineMatches: words in note / category / currency / date, all words must match', () => {
  const m = (q, tx, extra) => L.lineMatches(tx, { q, ...(extra || {}) }, sname);
  assert.ok(m('молоко', STX[0]) && m('МОЛОКО', STX[0]) && m('молок', STX[0]), 'note, any case, part of a word');
  assert.ok(m('продукты', STX[0]) && m('авто', STX[1]), 'category name');
  assert.ok(m('сильпо молоко', STX[0]) && !m('сильпо заправка', STX[0]), 'AND over words');
  assert.ok(m('usd', STX[4]) && !m('usd', STX[0]), 'currency code');
  assert.ok(m('2026-04', STX[2]) && !m('2026-04', STX[0]), 'date');
  assert.ok(m('елка', STX[4]) && m('ёлка', STX[4]) && m('ёлка', { ...STX[4], note: 'елка' }), 'ё = е both ways');
  assert.ok(m('', STX[0]) && m('   ', STX[0]), 'empty query matches everything');
  assert.ok(!m('нет такого', STX[0]));
});

test('lineMatches: numbers match inside the amount, not the base-currency value', () => {
  const m = (q, tx) => L.lineMatches(tx, { q }, sname);
  assert.ok(m('500', STX[0]) && m('1500', STX[0]) && !m('600', STX[0]) && m('150', STX[0]) && m('500', STX[1]) && m('500,5', STX[1]) && m('500.5', STX[1]), 'comma or dot');
  assert.ok(m('85', STX[4]) && !m('3485', STX[4]), 'own amount, not 85 x 41');
  assert.ok(m('молоко 1500', STX[0]) && !m('молоко 999', STX[0]), 'number and word together');
  assert.doesNotThrow(() => m('.', STX[0]), 'a lone dot does not crash');
  assert.ok(m('.', STX[1]) && !m('.', STX[0]), 'a lone dot just means "has a fraction"');
});

test('lineMatches: type and category filters', () => {
  const m = (f, tx) => L.lineMatches(tx, f, sname);
  assert.ok(m({ type: 'income' }, STX[2]) && !m({ type: 'income' }, STX[0]) && m({ type: 'all' }, STX[0]));
  assert.ok(m({ categoryId: 'f' }, STX[0]) && !m({ categoryId: 'f' }, STX[1]));
  assert.ok(m({ type: 'expense', categoryId: 'f', q: 'молоко' }, STX[0]) && !m({ type: 'income', categoryId: 'f' }, STX[0]));
});

test('totals: income, expense, balance in the base currency', () => {
  assert.deepStrictEqual(L.totals([]), { income: 0, expense: 0, balance: 0 });
  assert.deepStrictEqual(L.totals(STX), { income: 30700, expense: 1500 + 500.5 + 3485, balance: 30700 - 5485.5 });
});

test('searchPosts: all months, grouped like the journal, newest first', () => {
  const r = L.searchPosts(STX, { q: '', type: 'all', categoryId: '' }, sname);
  assert.strictEqual(r.count, 5);
  assert.deepStrictEqual(r.days.map((d) => d.date), ['2026-04-02', '2026-04-01', '2026-03-06', '2026-03-05']);
  assert.strictEqual(ids(r).length, 5, 'every line once');
  assert.deepStrictEqual(ids(r).slice(0, 1).concat(ids(r).slice(3)), ['x5', 'x2', 'x1'], 'newest day first');
  const r2 = L.searchPosts(STX, { q: 'продукты' }, sname);
  assert.strictEqual(r2.count, 2);
  assert.deepStrictEqual(ids(r2), ['x5', 'x1'], 'both months');
  assert.deepStrictEqual(r2.sum, { income: 0, expense: 1500 + 3485, balance: -(1500 + 3485) });
});

test('searchPosts: only the matching lines of a post are shown, the whole post stays reachable for editing', () => {
  const r = L.searchPosts(STX, { q: 'чаевые' }, sname);
  const posts = r.days.flatMap((d) => d.posts);
  assert.strictEqual(posts.length, 1);
  assert.deepStrictEqual(posts[0].lines.map((l) => l.id), ['x4'], 'the tips line only (category name and note both say it)');
  assert.deepStrictEqual(posts[0].allLines.map((l) => l.id).sort(), ['x3', 'x4'], 'the post has both lines');
  assert.strictEqual(r.days[0].net, 700, 'the day net counts the shown lines');
});

test('searchPosts: nothing found, and the cap on shown lines', () => {
  const none = L.searchPosts(STX, { q: 'zzz' }, sname);
  assert.deepStrictEqual([none.count, none.shown, none.days.length], [0, 0, 0]);
  const many = Array.from({ length: 700 }, (_, i) => sx('x' + (1000 + i), 'P' + i, L.shiftDays('2024-01-01', i), 'expense', 'f', 10 + i, 'кофе'));
  const r = L.searchPosts(many, { q: 'кофе' }, sname);
  assert.strictEqual(r.count, 700, 'count covers every match');
  assert.strictEqual(r.shown, 300);
  assert.strictEqual(ids(r).length, 300);
  assert.strictEqual(r.days[0].date, L.shiftDays('2024-01-01', 699), 'the newest are the ones shown');
  assert.strictEqual(r.sum.expense, many.reduce((s, x) => s + x.amount, 0), 'totals cover all 700');
  assert.strictEqual(L.searchPosts(many, { q: 'кофе' }, sname, 50).shown, 50);
});

test('groupMonth is unchanged by the daysOf extraction', () => {
  const g = L.groupMonth(STX, '2026-04');
  assert.deepStrictEqual(g.map((d) => [d.date, d.net]), [['2026-04-02', -3485], ['2026-04-01', 30700]]);
});

// ---------- wallet chart: interaction and time window ----------
test('addMonthsToDate: month ends and years', () => {
  assert.strictEqual(L.addMonthsToDate('2026-05-31', -3), '2026-02-28');
  assert.strictEqual(L.addMonthsToDate('2024-05-31', -3), '2024-02-29');
  assert.strictEqual(L.addMonthsToDate('2026-01-15', -3), '2025-10-15');
  assert.strictEqual(L.addMonthsToDate('2026-12-15', -12), '2025-12-15');
  assert.strictEqual(L.addMonthsToDate('2026-03-31', 1), '2026-04-30');
});

test('balanceAt: end-of-day balance, a step line', () => {
  const pts = [{ date: '2026-01-04', balance: 50 }, { date: '2026-01-05', balance: 950 }, { date: '2026-01-08', balance: 550 }];
  assert.strictEqual(L.balanceAt(pts, '2026-01-01'), 50, 'before the start: the opening balance');
  assert.strictEqual(L.balanceAt(pts, '2026-01-05'), 950, 'on the day itself: after that day\'s entries');
  assert.strictEqual(L.balanceAt(pts, '2026-01-07'), 950, 'between points: unchanged');
  assert.strictEqual(L.balanceAt(pts, '2026-02-01'), 550, 'after the end');
  assert.strictEqual(L.balanceAt([], '2026-01-01'), 0);
});

test('sliceBalance: start point, inner points, end point', () => {
  const pts = [{ date: '2026-01-04', balance: 50 }, { date: '2026-01-05', balance: 950 }, { date: '2026-01-08', balance: 550 }, { date: '2026-02-10', balance: 600 }];
  assert.deepStrictEqual(L.sliceBalance(pts, '2026-01-06', '2026-01-31'), [
    { date: '2026-01-06', balance: 950 },
    { date: '2026-01-08', balance: 550 },
    { date: '2026-01-31', balance: 550 },
  ], 'window after the first entries: starts from the balance of the day before');
  assert.deepStrictEqual(L.sliceBalance(pts, '2026-01-05', '2026-01-05'), [{ date: '2026-01-05', balance: 50 }, { date: '2026-01-05', balance: 950 }], 'one day: from the balance before to the balance after');
  assert.deepStrictEqual(L.sliceBalance(pts, '2025-12-01', '2025-12-31'), [{ date: '2025-12-01', balance: 50 }, { date: '2025-12-31', balance: 50 }], 'window before all data: the opening balance, flat');
  assert.strictEqual(L.sliceBalance(pts, '2026-02-01', '2026-01-01').length, 0, 'from after to');
  assert.strictEqual(L.sliceBalance([], '2026-01-01', '2026-02-01').length, 0);
  assert.strictEqual(L.sliceBalance(pts, 'x', '2026-02-01').length, 0);
  const whole = L.sliceBalance(pts, '2026-01-04', '2026-02-10');
  assert.strictEqual(whole[whole.length - 1].balance, 600, 'the end of the window equals the balance then');
});

test('sliceBalance: thinning keeps lowest and highest', () => {
  const pts = Array.from({ length: 500 }, (_, i) => ({ date: L.shiftDays('2025-01-01', i), balance: i === 250 ? -999 : i === 100 ? 99999 : i }));
  const r = L.sliceBalance(pts, '2025-01-01', L.shiftDays('2025-01-01', 499), 60);
  assert.ok(r.length <= 60);
  assert.ok(r.some((p) => p.balance === -999) && r.some((p) => p.balance === 99999));
});

test('rangeBounds: presets, all time, a month, custom', () => {
  const o = { today: '2026-12-15', firstDate: '2026-02-03', lastDate: '2026-12-10' };
  assert.deepStrictEqual(L.rangeBounds('3m', o), { from: '2026-09-15', to: '2026-12-15' });
  assert.deepStrictEqual(L.rangeBounds('6m', o), { from: '2026-06-15', to: '2026-12-15' });
  assert.deepStrictEqual(L.rangeBounds('12m', o), { from: '2025-12-15', to: '2026-12-15' });
  assert.deepStrictEqual(L.rangeBounds('all', o), { from: '2026-02-03', to: '2026-12-15' });
  assert.deepStrictEqual(L.rangeBounds('all', { ...o, lastDate: '2027-01-05' }), { from: '2026-02-03', to: '2027-01-05' }, 'entries dated in the future are inside "all"');
  assert.deepStrictEqual(L.rangeBounds('all', { today: '2026-12-15' }), { from: '2026-12-15', to: '2026-12-15' }, 'no data at all');
  assert.deepStrictEqual(L.rangeBounds('month', { ...o, month: '2026-10' }), { from: '2026-10-01', to: '2026-10-31' });
  assert.deepStrictEqual(L.rangeBounds('month', { ...o, month: '2026-02' }), { from: '2026-02-01', to: '2026-02-28' });
  assert.deepStrictEqual(L.rangeBounds('month', { ...o, month: '2026-12' }), { from: '2026-12-01', to: '2026-12-15' }, 'the current month ends today');
  assert.deepStrictEqual(L.rangeBounds('custom', { ...o, from: '2026-03-01', to: '2026-03-01' }), { from: '2026-03-01', to: '2026-03-01' });
  for (const bad of [{ from: '2026-04-01', to: '2026-03-01' }, { from: '', to: '2026-03-01' }, { from: 'x', to: 'y' }]) assert.strictEqual(L.rangeBounds('custom', { ...o, ...bad }), null);
  assert.strictEqual(L.rangeBounds('month', { ...o, month: '' }), null);
  assert.strictEqual(L.rangeBounds('month', { ...o, month: '2026-13' }), null);
  assert.strictEqual(L.rangeBounds('nonsense', o), null);
  assert.strictEqual(L.rangeBounds('3m', { today: 'bad' }), null);
});

test('lineLayout: dateAt / at turn a finger position into a date and a balance', () => {
  const pts = [{ date: '2026-01-01', balance: 0 }, { date: '2026-01-11', balance: 100 }, { date: '2026-01-21', balance: 40 }];
  const lay = L.lineLayout(pts, { w: 300, h: 100, padL: 10, padR: 10, padT: 10, padB: 10 });
  assert.strictEqual(lay.dateAt(10), '2026-01-01');
  assert.strictEqual(lay.dateAt(290), '2026-01-21');
  assert.strictEqual(lay.dateAt(150), '2026-01-11');
  assert.strictEqual(lay.dateAt(-50), '2026-01-01', 'left of the chart: clamped');
  assert.strictEqual(lay.dateAt(999), '2026-01-21', 'right of the chart: clamped');
  assert.strictEqual(lay.dateAt(80), '2026-01-06');
  assert.deepStrictEqual([lay.at('2026-01-11').x, lay.at('2026-01-11').y, lay.at('2026-01-11').balance], [150, 10, 100]);
  assert.strictEqual(lay.at('2026-01-06').balance, 0, 'between points the balance is the earlier one (a step)');
  assert.strictEqual(lay.at('2026-01-30').date, '2026-01-21', 'after the end: clamped');
  assert.strictEqual(lay.at('2025-01-30').balance, 0);
  for (let x = 0; x <= 300; x += 7) assert.strictEqual(lay.at(lay.dateAt(x)).date, lay.dateAt(x));
  const one = L.lineLayout([{ date: '2026-01-01', balance: 5 }], { w: 300, h: 100 });
  assert.strictEqual(one.dateAt(100), '2026-01-01');
});

// ---------- accounts and transfers (TZ 16b) ----------

/** Main account in UAH, a UAH card, a USD savings account. */
const withAccounts = (extra) => ({
  version: 1,
  settings: { base: 'UAH', openingBalance: 1000, lastRates: {}, walletRates: {} },
  categories: [{ id: 'i', type: 'income', key: 'salary' }, { id: 'e', type: 'expense', key: 'food' }],
  accounts: [
    { id: 'card', name: 'Card', type: 'regular', currency: 'UAH', opening: 200, archived: false },
    { id: 'usd', name: 'Stash', type: 'savings', currency: 'USD', opening: 100, archived: false },
  ],
  transactions: [],
  transfers: [],
  limitNotes: [],
  ...extra,
});
const atx = (id, date, type, amount, more) => ({ id, postId: id, type, date, categoryId: type === 'income' ? 'i' : 'e', kind: 'sum', amount, currency: 'UAH', rate: 1, note: '', createdAt: 1, ...more });
const usdTx = (id, date, type, amount, rate, more) => atx(id, date, type, amount, { accountId: 'usd', currency: 'USD', rate, ...more });
const move = (id, date, from, to, amount, received, createdAt) => ({ id, date, from, to, amount, received: received === undefined ? amount : received, note: '', createdAt: createdAt || 2 });
const clean = (o) => L.validateData(JSON.parse(JSON.stringify(o)));

test('accounts: data saved before them loads with everything on the main account', () => {
  const v = L.validateData(good());
  assert.deepStrictEqual(v.accounts, []);
  assert.deepStrictEqual(v.transfers, []);
  assert.deepStrictEqual([v.settings.mainName, v.settings.lastAccountId, v.settings.walletRates], ['', '', {}]);
  assert.ok(v.transactions.every((x) => !('accountId' in x)));
  const sum = L.walletSummary(v);
  assert.strictEqual(sum.rows.length, 1);
  assert.strictEqual(sum.total, L.balanceSummary(v.transactions, v.settings.openingBalance).balance);
});

test('accounts: validateData keeps good ones and "main" means no accountId', () => {
  const v = clean(withAccounts({
    transactions: [atx('a', '2026-01-05', 'expense', 10, { accountId: 'main' }), atx('b', '2026-01-05', 'expense', 10, { accountId: 'card' })],
    transfers: [move('t1', '2026-01-06', 'main', 'usd', 400, 10)],
  }));
  assert.ok(!('accountId' in v.transactions[0]));
  assert.strictEqual(v.transactions[1].accountId, 'card');
  assert.strictEqual(v.accounts.length, 2);
  assert.strictEqual(v.transfers[0].received, 10);
  assert.deepStrictEqual(clean(v), v, 'round trip');
  const o = withAccounts();
  o.settings.lastAccountId = 'card';
  o.settings.mainName = 'Cash';
  o.settings.walletRates = { USD: { rate: 41, date: '2026-01-01', ts: 5 }, bad: { rate: 1, date: '2026-01-01' }, EUR: { rate: -1, date: '2026-01-01' } };
  const w = clean(o);
  assert.deepStrictEqual([w.settings.lastAccountId, w.settings.mainName, Object.keys(w.settings.walletRates)], ['card', 'Cash', ['USD']]);
  o.settings.lastAccountId = 'gone';
  assert.strictEqual(clean(o).settings.lastAccountId, '');
});

test('accounts: validateData refuses broken accounts, transfers and links', () => {
  const acc = (patch) => withAccounts({ accounts: [{ id: 'card', name: 'Card', type: 'regular', currency: 'UAH', opening: 0, ...patch }] });
  const bad = [
    acc({ id: 'main' }), acc({ id: '' }), acc({ name: '' }), acc({ name: 'x'.repeat(41) }), acc({ type: 'loan' }), acc({ currency: 'uah' }), acc({ opening: '5' }), acc({ opening: 1e12 }),
    withAccounts({ accounts: [withAccounts().accounts[0], withAccounts().accounts[0]] }),
    withAccounts({ transactions: [atx('a', '2026-01-05', 'expense', 1, { accountId: 'nope' })] }),
    withAccounts({ transactions: [atx('a', '2026-01-05', 'expense', 1, { accountId: 'usd' })] }), // UAH entry on a USD account
    withAccounts({ transfers: [move('t', '2026-01-05', 'card', 'card', 1)] }),
    withAccounts({ transfers: [move('t', '2026-01-05', 'card', 'nope', 1)] }),
    withAccounts({ transfers: [move('t', '2026-13-05', 'card', 'main', 1)] }),
    withAccounts({ transfers: [move('t', '2026-01-05', 'card', 'main', 0)] }),
    withAccounts({ transfers: [move('t', '2026-01-05', 'card', 'main', 5, -5)] }),
    withAccounts({ transfers: [move('t', '2026-01-05', 'card', 'main', 5), move('t', '2026-01-05', 'card', 'main', 5)] }),
  ];
  bad.forEach((b, i) => assert.throws(() => clean(b), /Invalid data/, 'case ' + i));
});

test('accounts: balances per account, totals split into regular and savings', () => {
  const d = clean(withAccounts({
    transactions: [
      atx('a', '2026-01-02', 'income', 5000),
      atx('b', '2026-01-03', 'expense', 300, { accountId: 'card' }),
      atx('c', '2026-01-03', 'expense', 2, { currency: 'USD', rate: 40 }), // foreign cash from the main account: counted in UAH
      usdTx('d', '2026-01-04', 'income', 5, 41),
    ],
    transfers: [move('t1', '2026-01-05', 'main', 'card', 1000), move('t2', '2026-01-06', 'main', 'usd', 420, 10)],
  }));
  const sum = L.walletSummary(d);
  const bal = Object.fromEntries(sum.rows.map((r) => [r.account.id, r.balance]));
  assert.deepStrictEqual(bal, { main: 1000 + 5000 - 80 - 1000 - 420, card: 200 - 300 + 1000, usd: 115 });
  const usd = sum.rows.find((r) => r.account.id === 'usd');
  assert.strictEqual(usd.rate.rate, 42, 'the newest source is the transfer: 420 UAH for 10 USD');
  assert.strictEqual(usd.inBase, 115 * 42);
  assert.deepStrictEqual([sum.regular, sum.savings, sum.total, sum.missing], [4500 + 900, 4830, 10230, []]);
  assert.ok(L.accountUsed(d, 'card') && L.accountUsed(d, 'usd'));
  assert.ok(!L.accountUsed(clean(withAccounts()), 'card'));
});

test('accounts: a transfer is neither income nor expense', () => {
  const txs = [atx('a', '2026-01-02', 'income', 500), atx('b', '2026-01-03', 'expense', 100)];
  const without = clean(withAccounts({ transactions: txs }));
  const d = clean(withAccounts({ transactions: txs, transfers: [move('t', '2026-01-04', 'main', 'card', 250)] }));
  assert.deepStrictEqual(L.summarize(d.transactions, '2026-01'), L.summarize(without.transactions, '2026-01'));
  assert.strictEqual(L.walletSummary(d).total, L.walletSummary(without).total, 'same currency: the total does not move');
});

test('accounts: the wallet has its own rate; entries and transfers never move it', () => {
  const none = L.walletSummary(clean(withAccounts()));
  assert.deepStrictEqual([none.missing, none.total, none.rows[2].inBase, none.rows[2].rate], [['USD'], 1200, null, null]);
  const d = withAccounts({ transactions: [usdTx('a', '2026-01-10', 'income', 1, 40), usdTx('b', '2026-01-01', 'income', 1, 30, { createdAt: 99 })] });
  assert.deepStrictEqual([L.currentRate(clean(d), 'USD').rate, L.currentRate(clean(d), 'USD').source], [40, 'record'], 'none set: the newest record by date');
  const v = clean(d);
  assert.strictEqual(L.seedWalletRates(v, '2026-01-11'), true);
  assert.deepStrictEqual(v.settings.walletRates.USD, { rate: 40, date: '2026-01-10', ts: 1, seed: true });
  v.transactions.push(usdTx('c', '2026-01-13', 'income', 1, 45));
  v.transfers.push(move('t', '2026-01-14', 'usd', 'main', 2, 100));
  assert.strictEqual(L.seedWalletRates(v, '2026-01-15'), false);
  assert.strictEqual(L.currentRate(clean(v), 'USD').rate, 40, 'later records change nothing, also after a restart');
  v.settings.walletRates.USD = { rate: 44, date: '2026-01-16', ts: 5 };
  assert.deepStrictEqual([L.currentRate(clean(v), 'USD').rate, L.currentRate(clean(v), 'USD').source], [44, 'wallet']);
  const sell = withAccounts({ transfers: [move('t', '2026-01-14', 'usd', 'main', 2, 100)] });
  assert.strictEqual(L.currentRate(clean(sell), 'USD').rate, 50, 'selling 2 USD for 100 UAH');
  const remembered = withAccounts();
  remembered.settings.lastRates = { USD: 39 };
  const w = clean(remembered);
  assert.strictEqual(L.currentRate(w, 'USD').rate, 39);
  L.seedWalletRates(w, '2026-01-20');
  assert.strictEqual(w.settings.walletRates.USD.date, '2026-01-20');
  assert.strictEqual(L.currentRate(w, 'UAH').rate, 1);
  w.settings.walletRates.EUR = { rate: 50, date: '2026-01-01', ts: 1 };
  w.accounts = w.accounts.filter((a) => a.currency !== 'USD');
  assert.strictEqual(L.seedWalletRates(w, '2026-01-21'), true);
  assert.deepStrictEqual(Object.keys(w.settings.walletRates), ['EUR'], 'a frozen rate without an account is forgotten, a typed one stays');
});

test('walletSeries: one account in its currency, all of them at the wallet rate', () => {
  const d = clean(withAccounts({
    transactions: [usdTx('a', '2026-01-02', 'income', 10, 40)],
    transfers: [move('t', '2026-01-05', 'main', 'usd', 500, 10)],
  }));
  assert.deepStrictEqual(L.walletSeries(d, 'usd', { today: '2026-01-07' }), [
    { date: '2026-01-01', balance: 100 },
    { date: '2026-01-02', balance: 110 },
    { date: '2026-01-05', balance: 120 },
    { date: '2026-01-07', balance: 120 },
  ]);
  const all = L.walletSeries(d, '', { today: '2026-01-07' });
  assert.deepStrictEqual(all, [
    { date: '2026-01-01', balance: 1200 + 100 * 50 },
    { date: '2026-01-02', balance: 1200 + 110 * 50 },
    { date: '2026-01-05', balance: 700 + 120 * 50 },
    { date: '2026-01-07', balance: 700 + 120 * 50 },
  ]);
  assert.strictEqual(all[all.length - 1].balance, L.walletSummary(d).total, 'the chart ends at the shown total');
  assert.deepStrictEqual(L.walletSeries(d, 'card', { today: '2026-01-07' }), [], 'nothing happened on this account');
});

test('journal: transfers sit on their day but never change its net or the totals', () => {
  const txs = [atx('a', '2026-01-02', 'expense', 100)];
  const trs = [move('t1', '2026-01-02', 'main', 'card', 50, 50, 5), move('t2', '2026-01-09', 'main', 'usd', 400, 10), move('t3', '2026-02-01', 'main', 'card', 1)];
  const days = L.groupMonth(txs, '2026-01', trs);
  assert.deepStrictEqual(days.map((d) => [d.date, d.net, d.posts.length, d.transfers.map((t) => t.id).join()]), [['2026-01-09', 0, 0, 't2'], ['2026-01-02', -100, 1, 't1']]);
  assert.deepStrictEqual(L.groupMonth(txs, '2026-01')[0].transfers, []);
});

test('search: transfers are found by text, account name or either amount, and hidden by type and category filters', () => {
  const txs = [atx('a', '2026-01-02', 'expense', 100, { note: 'bread' })];
  const trs = [{ ...move('t1', '2026-01-05', 'main', 'usd', 400, 10), note: 'for the trip' }];
  const run = (f) => L.searchPosts(txs, { q: '', type: 'all', categoryId: '', ...f }, () => 'Food', 0, { transfers: trs, textOf: () => 'transfer main stash' });
  const found = (f) => run(f).days.reduce((k, d) => k + d.transfers.length, 0);
  assert.deepStrictEqual([found({ q: 'trip' }), found({ q: 'stash' }), found({ q: '400' }), found({ q: '10' }), found({ q: 'bread' })], [1, 1, 1, 1, 0]);
  assert.deepStrictEqual([found({ type: 'expense' }), found({ categoryId: 'e' }), found({ q: 'stash bread' })], [0, 0, 0]);
  const all = run({ q: 'a' });
  assert.deepStrictEqual([all.count, all.shown, all.sum.expense, all.sum.income], [2, 2, 100, 0]);
});

test('toCSV: account columns and transfer rows appear only when there is something to say', () => {
  const data = clean(withAccounts({
    transactions: [atx('a', '2026-01-02', 'expense', 100, { createdAt: 1 }), usdTx('b', '2026-01-04', 'income', 5, 40)],
    transfers: [{ ...move('t', '2026-01-03', 'main', 'usd', 400, 10), note: '=cmd' }],
  }));
  const extra = { accounts: L.allAccounts(data), accountName: (a) => a.name || 'Main', transfers: data.transfers };
  const lines = L.toCSV(data.transactions, () => 'Cat', extra).slice(1).trim().split('\r\n').map((l) => l.split(';'));
  assert.deepStrictEqual(lines[0].slice(-4), ['account', 'to_account', 'to_amount', 'to_currency']);
  assert.ok(lines.every((l) => l.length === 15));
  assert.deepStrictEqual(lines.slice(1).map((l) => l[0]), ['2026-01-02', '2026-01-03', '2026-01-04'], 'sorted by date together');
  assert.deepStrictEqual(lines[2], ['2026-01-03', 'transfer', '', '', '', '', '400', 'UAH', '', '', "'=cmd", 'Main', 'Stash', '10', 'USD']);
  assert.deepStrictEqual([lines[1][11], lines[3][11]], ['Main', 'Stash']);
  const plain = clean(withAccounts({ accounts: [], transactions: [atx('a', '2026-01-02', 'expense', 1)] }));
  assert.strictEqual(L.toCSV(plain.transactions, () => 'Cat', { accounts: L.allAccounts(plain), accountName: () => 'x', transfers: [] }), L.toCSV(plain.transactions, () => 'Cat'));
});

test('rate source: chosen, or by the base currency; the address holds only currency and dates', () => {
  const by = (base, rateSource) => L.rateSourceFor({ base, rateSource });
  assert.deepStrictEqual(['UAH', 'PLN', 'NOK', 'GEL', 'BYN', 'EUR', 'CZK', 'USD'].map((b) => by(b, 'auto')), ['nbu', 'nbp', 'norges', 'nbg', 'nbrb', 'ecb', 'ecb', 'ecb']);
  assert.deepStrictEqual([by('UAH', 'ecb'), by('UAH', 'off'), by('UAH', undefined), by('UAH', 'junk')], ['ecb', '', 'nbu', 'nbu']);
  assert.strictEqual(L.rateUrl('nbu', 'USD', '2026-09-01'), 'https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?valcode=USD&date=20260901&json');
  assert.strictEqual(L.rateUrl('nbp', 'USD', '2026-09-01'), 'https://api.nbp.pl/api/exchangerates/rates/a/usd/2026-08-22/2026-09-01/?format=json');
  assert.strictEqual(L.rateUrl('ecb', 'USD', '2026-09-01'), 'https://data-api.ecb.europa.eu/service/data/EXR/D.USD.EUR.SP00.A?startPeriod=2026-08-22&endPeriod=2026-09-01&format=csvdata&detail=dataonly');
  for (const source of Object.keys(L.RATE_SOURCES)) {
    assert.ok(L.rateUrl(source, 'USD', '2026-09-01').startsWith('https://'));
    for (const [c, d] of [['usd', '2026-09-01'], ['USD&x=1', '2026-09-01'], ['USD', '2026-13-01'], ['USD', '']]) assert.strictEqual(L.rateUrl(source, c, d), '');
  }
  assert.strictEqual(L.rateUrl('nope', 'USD', '2026-09-01'), '');
});

test('parseRate: every bank\'s real answer, junk refused, the last day before a weekend', () => {
  const p = (source, body, cur = 'USD', date = '2026-09-01') => L.parseRate(source, typeof body === 'string' ? body : JSON.stringify(body), cur, date);
  assert.strictEqual(p('nbu', [{ r030: 840, txt: 'x', rate: 44.5249, cc: 'USD', exchangedate: '01.09.2026' }]), 44.5249);
  assert.strictEqual(p('nbp', { table: 'A', code: 'USD', rates: [{ effectiveDate: '2026-08-28', mid: 3.7209 }, { effectiveDate: '2026-08-31', mid: 3.71 }, { effectiveDate: '2026-09-02', mid: 9 }] }), 3.71);
  const ecb = 'KEY,FREQ,CURRENCY,CURRENCY_DENOM,EXR_TYPE,EXR_SUFFIX,TIME_PERIOD,OBS_VALUE\r\nEXR.D.CZK.EUR.SP00.A,D,CZK,EUR,SP00,A,2026-08-28,24.148\r\nEXR.D.CZK.EUR.SP00.A,D,CZK,EUR,SP00,A,2026-09-01,24.159\r\n';
  assert.strictEqual(p('ecb', ecb, 'CZK'), 1 / 24.159);
  assert.strictEqual(p('ecb', ecb, 'CZK', '2026-08-30'), 1 / 24.148, 'Sunday: the rate of Friday');
  const norges = 'FREQ;Frequency;BASE_CUR;Base Currency;QUOTE_CUR;Quote Currency;TENOR;Tenor;DECIMALS;CALCULATED;UNIT_MULT;Unit Multiplier;COLLECTION;Collection Indicator;TIME_PERIOD;OBS_VALUE\nB;Business;SEK;Swedish krona;NOK;Norwegian krone;SP;Spot;2;false;2;Hundreds;C;x;2026-09-01;98.14';
  assert.strictEqual(p('norges', norges, 'SEK'), 0.9814, 'quoted per hundred');
  assert.strictEqual(p('nbg', [{ date: 'x', currencies: [{ code: 'RUB', quantity: 100, rate: 3.0261 }] }], 'RUB'), 0.030261);
  assert.strictEqual(p('nbrb', { Cur_Abbreviation: 'RUB', Cur_Scale: 100, Cur_OfficialRate: 3.5527 }, 'RUB'), 0.035527);
  for (const source of Object.keys(L.RATE_SOURCES)) {
    for (const junk of ['', 'not json', '<html></html>', '{}', '[]', 'null', '[null]']) assert.strictEqual(p(source, junk), null, source + ' ' + junk);
  }
  assert.strictEqual(p('nbu', [{ cc: 'USD', rate: '44' }]), null);
  assert.strictEqual(p('nbu', [{ cc: 'USD', rate: -1 }]), null);
  assert.strictEqual(p('nbu', [{ cc: 'EUR', rate: 50 }]), null);
  assert.strictEqual(L.crossRate(1, 44.5249), 0.022459343);
  assert.strictEqual(L.crossRate(50, 40), 1.25);
});

test('validateData: rateSource is optional, known values only; new currencies are built in', () => {
  const run = (v) => { const o = good(); if (v !== undefined) o.settings.rateSource = v; return L.validateData(JSON.parse(JSON.stringify(o))).settings.rateSource; };
  assert.deepStrictEqual([run(), run('ecb'), run('off'), run('evil')], ['auto', 'ecb', 'off', 'auto']);
  for (const c of ['CHF', 'SEK', 'NOK', 'DKK', 'HUF', 'RON', 'MDL', 'GEL', 'BYN', 'TRY']) assert.ok(L.CURRENCIES.includes(c), c);
});

// ---------- savings goals (TZ 16v) ----------
const goal = (id, more) => ({ id, name: 'Laptop', target: 1000, accountId: 'main', deadline: '', icon: '💻', color: '#2563eb', archived: false, contributions: [], ...more });
const put = (date, amount) => ({ date, amount });

test('goals: optional in the data, validated, round-trip', () => {
  assert.deepStrictEqual(L.validateData(good()).goals, []);
  const v = clean(withAccounts({ goals: [goal('g1', { contributions: [put('2026-01-05', 100), put('2026-01-06', -40)] }), goal('g2', { accountId: 'usd', deadline: 'junk', icon: '', color: 'red' })] }));
  assert.deepStrictEqual([v.goals[0].contributions.length, v.goals[1].deadline, v.goals[1].icon, v.goals[1].color], [2, '', '🎯', '#0f766e']);
  assert.deepStrictEqual(clean(v), v);
  const bad = [
    goal('g', { name: '' }), goal('g', { target: 0 }), goal('g', { target: '5' }), goal('g', { accountId: 'nope' }), goal('g', { contributions: null }),
    goal('g', { contributions: [put('2026-13-01', 1)] }), goal('g', { contributions: [put('2026-01-01', 0)] }), goal('g', { contributions: [put('2026-01-01', 'x')] }),
  ];
  bad.forEach((g, i) => assert.throws(() => clean(withAccounts({ goals: [g] })), /Invalid data/, 'case ' + i));
  assert.throws(() => clean(withAccounts({ goals: [goal('g'), goal('g')] })), /Invalid data/);
});

test('goalStats: saved, left, percent, per month until the deadline', () => {
  const g = goal('g', { contributions: [put('2026-01-05', 300), put('2026-02-05', -50)] });
  const s = L.goalStats(g, '2026-03-10');
  assert.deepStrictEqual([s.saved, s.left, s.ratio, s.done, s.overdue, s.perMonth], [250, 750, 0.25, false, false, null]);
  assert.strictEqual(L.goalStats({ ...g, deadline: '2026-06-10' }, '2026-03-10').perMonth, 250, 'three months left');
  assert.strictEqual(L.goalStats({ ...g, deadline: '2026-06-11' }, '2026-03-10').perMonth, 187.5, 'a day more is a fourth instalment');
  assert.strictEqual(L.goalStats({ ...g, deadline: '2026-03-10' }, '2026-03-10').perMonth, 750, 'today: all at once');
  assert.strictEqual(L.goalStats({ ...g, target: 1000.01, deadline: '2026-05-20' }, '2026-03-10').perMonth, 250.01, 'rounded up, never short');
  const late = L.goalStats({ ...g, deadline: '2026-03-09' }, '2026-03-10');
  assert.deepStrictEqual([late.overdue, late.perMonth], [true, null]);
  const over = L.goalStats(goal('g', { target: 200, deadline: '2020-01-01', contributions: [put('2026-01-05', 300)] }), '2026-03-10');
  assert.deepStrictEqual([over.done, over.left, over.ratio, over.overdue], [true, 0, 1.5, false]);
});

test('goals mark money, they do not move it: free = balance - set aside, archived holds nothing', () => {
  const base = withAccounts({ transactions: [usdTx('a', '2026-01-02', 'income', 50, 40)] });
  const without = L.walletSummary(clean(base));
  const d = clean({ ...base, goals: [
    goal('g1', { contributions: [put('2026-01-05', 100)] }),
    goal('g2', { contributions: [put('2026-01-05', 250)] }),
    goal('g3', { accountId: 'usd', contributions: [put('2026-01-05', 20)] }),
    goal('g4', { archived: true, contributions: [put('2026-01-05', 999)] }),
  ] });
  const sum = L.walletSummary(d);
  const row = (id) => sum.rows.find((r) => r.account.id === id);
  assert.deepStrictEqual([row('main').reserved, row('main').free, row('usd').reserved, row('usd').free, row('card').reserved], [350, 650, 20, 130, 0]);
  assert.deepStrictEqual([sum.reserved, sum.total, sum.free], [350 + 20 * 40, without.total, without.total - 1150]);
  assert.deepStrictEqual(L.walletSeries(d, '', {}), L.walletSeries(clean(base), '', {}), 'the chart does not change');
  assert.ok(L.accountUsed(clean(withAccounts({ goals: [goal('g', { accountId: 'card' })] })), 'card'), 'an account with a goal is not deleted');
});

// ---------- demo data (developer panel) ----------
const demoNames = { card: 'Card', savings: 'Savings', old: 'Old card', laptop: 'Laptop', gift: 'Gift', bike: 'Bike', phones: 'Phones', interest: 'interest', receipt: 'receipt', coffee: 'Coffee', shift: 'Shift', groceries: 'Groceries', bags: 'Bags', bulbs: 'Bulbs', filter: 'Filter', rent: 'Rent', internet: 'Internet', insurance: 'Insurance', debtorA: 'Sam', debtorB: 'Max', lender: 'Olga', light: 'Light', water: 'Water', kwh: 'kWh', m3: 'm3', garbage: 'Garbage', mug: 'Mug', headset: 'Headset' };
const demoSetup = (today, months) => {
  let k = 0;
  const categories = [['salary', 'income'], ['tips', 'income'], ['extras', 'income'], ['freelance', 'income'], ['sick', 'income'], ['vacPaid', 'income'], ['debtReturn', 'income'], ['otherIncome', 'income'],
    ['car', 'expense'], ['food', 'expense'], ['home', 'expense'], ['transport', 'expense'], ['health', 'expense'], ['fun', 'expense'], ['debtGiven', 'expense'], ['otherExpense', 'expense']].map(([key, type]) => ({ id: 'c-' + key, type, key }));
  const pick = (key) => 'c-' + key;
  const extra = L.demoExtra({ today, base: 'UAH', foreign: 'USD', fxRate: 41.5, uid: () => 'demo-' + ++k, pick, now: 1000, names: demoNames, months });
  const posts = L.demoPosts({ today, pick, base: 'UAH', foreign: 'USD', fxRate: 41.5, months }).concat(extra.posts);
  const txs = [];
  posts.forEach((p, i) => p.lines.forEach((ln, j) => {
    const { photos, ...rest } = ln;
    txs.push({ ...rest, id: `t${i}-${j}`, postId: 'post' + i, type: p.type, date: p.date, currency: p.currency, rate: p.rate, createdAt: i, ...(p.accountId && p.accountId !== 'main' ? { accountId: p.accountId } : {}) });
  }));
  const data = { version: 1, settings: { base: 'UAH', openingBalance: 5000, limit: { enabled: true, amount: 100 }, lastRates: {}, lastType: 'expense' }, categories, transactions: txs, limitNotes: [{ month: today.slice(0, 7), text: 'demo', ts: 7 }], accounts: extra.accounts, transfers: extra.transfers, goals: extra.goals, templates: extra.templates, shopping: extra.shopping, regular: extra.regular, debts: extra.debts, meters: extra.meters, gifts: extra.gifts };
  data.settings.sections = { shopping: true, payments: true, debts: true, meters: true };
  const marks = { posts: posts.map((_, i) => 'post' + i), accounts: extra.accounts.map((a) => a.id), transfers: extra.transfers.map((t) => t.id), goals: extra.goals.map((g) => g.id), templates: extra.templates.map((t) => t.id), shopping: extra.shopping.map((i) => i.id), regular: extra.regular.map((i) => i.id), debts: extra.debts.map((i) => i.id), meters: extra.meters.map((i) => i.id), gifts: extra.gifts.map((i) => i.id), sections: ['shopping', 'payments', 'debts', 'meters'], notes: [7], opening: { was: 0, set: 5000 }, limit: { was: { enabled: false, amount: 0 }, set: { enabled: true, amount: 100 } } };
  return { data, marks, extra };
};

test('demo: valid data on any date, every part of the app has something, no money goes negative or into the future', () => {
  for (const today of ['2026-01-01', '2026-03-01', '2026-07-31', '2026-12-16']) {
    const { data } = demoSetup(today);
    const v = L.validateData(JSON.parse(JSON.stringify(data)));
    const dates = [...v.transactions, ...v.transfers, ...v.goals.flatMap((g) => g.contributions)].map((x) => x.date);
    assert.ok(dates.every((d) => d <= today), today + ': nothing from the future');
    const sum = L.walletSummary(v);
    assert.deepStrictEqual(sum.missing, []);
    for (const r of sum.rows) assert.ok(r.balance >= 0 && r.free >= 0, today + ' ' + r.account.name + ' ' + r.balance + ' / free ' + r.free);
    assert.strictEqual(sum.rows.find((r) => r.account.name === 'Old card').balance, 0, 'the archived account is empty');
    assert.ok(sum.regular > 0 && sum.savings > 0 && sum.reserved > 0);
  }
  const { data, extra } = demoSetup('2026-12-16');
  assert.deepStrictEqual(extra.accounts.map((a) => [a.type, a.currency, a.archived]), [['regular', 'UAH', false], ['savings', 'USD', false], ['regular', 'UAH', true]]);
  assert.ok(data.transfers.some((t) => t.amount !== t.received), 'a transfer between currencies');
  assert.ok(data.goals.some((g) => g.deadline) && data.goals.some((g) => g.archived) && data.goals.some((g) => L.goalStats(g, '2026-12-16').done && !g.archived));
  assert.ok(data.transactions.some((t) => t.accountId) && new Set(data.transactions.map((t) => t.categoryId)).size >= 14);
});

test('demoRemove: takes out the demo and nothing of the user\'s', () => {
  const { data, marks } = demoSetup('2026-12-16');
  const all = L.demoRemove(data, marks);
  assert.deepStrictEqual([all.data.transactions.length, all.data.accounts.length, all.data.transfers.length, all.data.goals.length, all.data.limitNotes.length, all.kept.length], [0, 0, 0, 0, 0, 0]);
  assert.deepStrictEqual([all.data.settings.openingBalance, all.data.settings.limit], [0, { enabled: false, amount: 0 }]);
  assert.deepStrictEqual([data.templates.length, all.data.templates.length, clean(data).templates.length], [3, 0, 3]);
  assert.deepStrictEqual([data.shopping.length, all.data.shopping.length, clean(data).shopping.length, all.data.settings.sections.shopping], [4, 0, 4, false]);
  const own = { ...data, shopping: [...data.shopping, { id: 'mine', name: 'Milk' }] };
  assert.strictEqual(L.demoRemove(own, marks).data.settings.sections.shopping, true, 'my own item keeps the section on');
  assert.deepStrictEqual([data.regular.length, all.data.regular.length, clean(data).regular.length, all.data.settings.sections.payments], [3, 0, 3, false]);
  assert.deepStrictEqual([data.debts.length, all.data.debts.length, clean(data).debts.length, all.data.settings.sections.debts], [3, 0, 3, false]);
  assert.deepStrictEqual([data.meters.length, all.data.meters.length, clean(data).meters.map((x) => x.readings.length), all.data.settings.sections.meters], [3, 0, [3, 3, 2], false]);
  assert.deepStrictEqual([data.gifts.length, all.data.gifts.length, clean(data).gifts.length], [2, 0, 2]);
  assert.ok(data.transactions.length > 0 && data.accounts.length === 3, 'the input is not changed');

  // the user's own: an entry on the demo card, a transfer into the demo savings, a goal on the demo archive
  const [card, save, old] = data.accounts.map((a) => a.id);
  const mine = JSON.parse(JSON.stringify(data));
  mine.transactions.push({ id: 'me', postId: 'me', type: 'expense', date: '2026-12-10', categoryId: 'c-food', kind: 'sum', amount: 9, currency: 'UAH', rate: 1, note: 'mine', createdAt: 9, accountId: card });
  mine.transfers.push(move('my-t', '2026-12-10', 'main', save, 415, 10));
  mine.goals.push(goal('my-g', { accountId: old }));
  mine.limitNotes.push({ month: '2026-12', text: 'mine', ts: 8 });
  mine.settings.openingBalance = 77; // changed by hand after the fill
  mine.settings.lastAccountId = card;
  const r = L.demoRemove(mine, marks);
  assert.deepStrictEqual([r.data.transactions.map((t) => t.id), r.data.transfers.map((t) => t.id), r.data.goals.map((g) => g.id), r.data.limitNotes.map((x) => x.text)], [['me'], ['my-t'], ['my-g'], ['mine']]);
  assert.deepStrictEqual(r.data.accounts.map((a) => a.id), [card, save, old], 'accounts the user refers to stay');
  assert.deepStrictEqual([r.left.accounts.length, r.data.settings.openingBalance, r.data.settings.lastAccountId], [3, 77, card]);
  L.validateData(JSON.parse(JSON.stringify(r.data)));
});

test('dailyTotals: every day of the month, base currency, other months left out', () => {
  const txs = [atx('a', '2026-02-01', 'expense', 10), atx('b', '2026-02-01', 'expense', 5, { currency: 'USD', rate: 40 }), atx('c', '2026-02-28', 'income', 7), atx('d', '2026-03-01', 'expense', 99)];
  const d = L.dailyTotals(txs, '2026-02');
  assert.strictEqual(d.length, 28);
  assert.deepStrictEqual(d[0], { date: '2026-02-01', income: 0, expense: 210, count: 2 });
  assert.deepStrictEqual(d[27], { date: '2026-02-28', income: 7, expense: 0, count: 1 });
  assert.strictEqual(L.dailyTotals(txs, '2028-02').length, 29);
});

test('compareMonths: totals, categories by how much they changed, the same days only', () => {
  const txs = [
    atx('a', '2026-01-05', 'expense', 100), atx('b', '2026-01-25', 'expense', 500), atx('c', '2026-02-03', 'expense', 150),
    atx('d', '2026-02-10', 'income', 80), atx('e', '2026-01-02', 'expense', 40, { categoryId: 'x' }),
  ];
  const full = L.compareMonths(txs, '2026-02', '2026-01');
  assert.deepStrictEqual(full.expense, { now: 150, was: 640, diff: -490, pct: -77 });
  assert.deepStrictEqual(full.income, { now: 80, was: 0, diff: 80, pct: null });
  assert.deepStrictEqual([full.balance.diff, full.balance.pct], [-70 - -640, null], 'no percentage of a negative balance');
  assert.deepStrictEqual(full.expenseBy.map((r) => [r.id, r.now, r.was, r.diff]), [['e', 150, 600, -450], ['x', 0, 40, -40]]);
  const same = L.compareMonths(txs, '2026-02', '2026-01', 15);
  assert.deepStrictEqual([same.expense.was, same.expense.diff, same.expense.pct], [140, 10, 7]);
});

test('demo, 12 months: every month is filled, valid, and no account ever dips below zero', () => {
  for (const today of ['2026-01-01', '2026-03-31', '2026-07-05', '2026-12-16']) {
    const v = L.validateData(JSON.parse(JSON.stringify(demoSetup(today, 12).data)));
    const months = new Set(v.transactions.map((t) => t.date.slice(0, 7)));
    assert.strictEqual(months.size, 12, today + ': ' + [...months].sort().join());
    assert.ok([...v.transactions, ...v.transfers].every((x) => x.date <= today));
    assert.ok(v.transfers.length >= 24, 'money moves every month');
    for (const a of L.allAccounts(v)) {
      const low = Math.min(0, ...L.walletSeries(v, a.id, { maxPoints: 100000 }).map((p) => p.balance));
      assert.ok(low >= 0, today + ' ' + (a.name || 'main') + ' went down to ' + low);
    }
    assert.ok(L.walletSummary(v).rows.every((r) => r.free >= 0));
  }
});

test('lastMonths / periodTotals: a fixed number of months, empty ones filled in', () => {
  const all = L.monthlyTotals([atx('a', '2026-01-05', 'income', 100), atx('b', '2026-03-05', 'expense', 40)], '2026-03-20');
  assert.deepStrictEqual(L.lastMonths(all, '2026-03-20', 4).map((m) => [m.month, m.income, m.expense]), [['2025-12', 0, 0], ['2026-01', 100, 0], ['2026-02', 0, 0], ['2026-03', 0, 40]]);
  assert.deepStrictEqual(L.lastMonths([], '2026-03-20', 2).map((m) => m.month), ['2026-02', '2026-03']);
  assert.deepStrictEqual(L.periodTotals(all), { income: 100, expense: 40, balance: 60 });
  assert.deepStrictEqual(L.periodTotals([]), { income: 0, expense: 0, balance: 0 });
});

test('transfer photos: validated, counted as needed by the clean-up and the backup, dropped only when missing', () => {
  const ids = ['photo-aaaa', 'photo-bbbb'];
  const v = clean(withAccounts({ transactions: [atx('a', '2026-01-02', 'expense', 1, { photos: [ids[0]] })], transfers: [{ ...move('t', '2026-01-03', 'main', 'card', 5), photos: [ids[1], ids[1], 'bad id!'] }, move('u', '2026-01-03', 'main', 'card', 5)] }));
  assert.deepStrictEqual(v.transfers[0].photos, [ids[1]]);
  assert.ok(!('photos' in v.transfers[1]));
  assert.deepStrictEqual(L.photoIds(L.photoOwners(v)), ids);
  const plan = L.orphanPlan([{ id: ids[0] }, { id: ids[1], orphanSince: 1 }], L.photoOwners(v), 1e12, 1);
  assert.deepStrictEqual([plan.remove, plan.mark, plan.clear], [[], [], [ids[1]]], 'a transfer\'s photo is never treated as orphaned');
  const r = L.dropMissingPhotos(v, new Set([ids[0]]));
  assert.deepStrictEqual([r.dropped, r.data.transfers[0].photos, r.data.transfers.length], [1, undefined, 2]);
});

test('time of day: optional, checked, orders the day, goes into search and CSV', () => {
  assert.deepStrictEqual(['00:00', '09:05', '23:59'].map(L.isValidTime), [true, true, true]);
  assert.deepStrictEqual(['24:00', '9:05', '12:60', '12:00:00', '', null, 1200].map(L.isValidTime), [false, false, false, false, false, false, false]);
  assert.strictEqual(L.nowTime(new Date(2026, 0, 1, 7, 3)), '07:03');
  const d = clean(withAccounts({
    transactions: [
      atx('old', '2026-01-02', 'expense', 1, { createdAt: 100 }), atx('early', '2026-01-02', 'expense', 2, { time: '08:00', createdAt: 300 }),
      atx('late', '2026-01-02', 'expense', 3, { time: '21:30', createdAt: 200 }), atx('bad', '2026-01-02', 'expense', 4, { time: '99:99', createdAt: 50 }),
    ],
    transfers: [{ ...move('t', '2026-01-02', 'main', 'card', 5), time: '12:00' }, { ...move('u', '2026-01-02', 'main', 'card', 6), time: 'noon' }],
  }));
  assert.deepStrictEqual(d.transactions.map((t) => t.time), [undefined, '08:00', '21:30', undefined], 'junk is dropped, nothing is invented');
  assert.deepStrictEqual([d.transfers[0].time, 'time' in d.transfers[1]], ['12:00', false]);
  const day = L.groupMonth(d.transactions, '2026-01', d.transfers)[0];
  assert.deepStrictEqual(day.posts.map((p) => [p.postId, p.time]), [['late', '21:30'], ['early', '08:00'], ['old', ''], ['bad', '']]);
  assert.deepStrictEqual(L.categoryEntries(d.transactions, '2026-01', 'expense', 'e').days[0].items.map((t) => t.id), ['late', 'early', 'old', 'bad']);
  assert.strictEqual(L.searchPosts(d.transactions, { q: '21:30', type: 'all', categoryId: '' }, () => '').count, 1);
  const rows = L.toCSV(d.transactions, () => 'Cat').slice(1).trim().split('\r\n').map((l) => l.split(';'));
  assert.deepStrictEqual(rows.map((r) => r[1]), ['time', '', '', '08:00', '21:30']);
  assert.ok(rows.every((r) => r.length === 12));
  assert.ok(!L.toCSV(clean(withAccounts({ transactions: [atx('a', '2026-01-02', 'expense', 1)] })).transactions, () => 'Cat').includes(';time;'), 'no column while nothing has a time');
  assert.ok(L.demoPosts({ today: '2026-05-20', pick: (k) => k, base: 'UAH', foreign: 'USD', fxRate: 41 }).every((p) => L.isValidTime(p.time)));
});

test('parseExpr: little sums in an amount field', () => {
  const ok = { '120+45,5*2': 211, '120 + 45.5': 165.5, '1 200+5': 1205, '100-30-5': 65, '2×3+4÷2': 8, '2+3×4': 14, '100/3': 33.33, '0,1+0,2': 0.3, '10×0': 0, '7': 7, '1,5': 1.5, '.5+.5': 1, '5−2': 3 };
  for (const [s, v] of Object.entries(ok)) assert.strictEqual(L.parseExpr(s), v, s);
  for (const bad of ['', '12+', '+12', '12++3', '10-20', '5/0', '1.2.3+1', '2(3)', 'alert(1)', '1e3+1', '2**3', '-5', 'abc', '999999999999+1', null, undefined]) assert.ok(Number.isNaN(L.parseExpr(bad)), 'should be NaN: ' + bad);
  assert.deepStrictEqual(['12+', '12', '3×4', ''].map(L.isExpression), [true, false, true, false]);
  assert.strictEqual(L.lineAmount({ kind: 'sum', amount: '120+45,5' }), 165.5);
  assert.strictEqual(L.lineAmount({ kind: 'hourly', qty: '7+0,5', rate: '100+50' }), 1125);
  assert.ok(Number.isNaN(L.lineAmount({ kind: 'sum', amount: '120+' })));
});

test('templates: optional, lenient (a broken one never refuses the file), gone categories and accounts forgotten', () => {
  assert.deepStrictEqual(L.validateData(good()).templates, []);
  const tpl = (id, more) => ({ id, name: 'Coffee', type: 'expense', currency: 'UAH', lines: [{ categoryId: 'e', kind: 'sum', amount: 60, note: 'n' }], ...more });
  const v = clean(withAccounts({ templates: [
    tpl('a', { accountId: 'card' }), tpl('b', { accountId: 'gone', currency: 'nope', lines: [{ categoryId: 'gone', kind: 'hourly', amount: -5, note: 7, photos: ['photo-aaaa'] }] }),
    tpl('c', { type: 'income', lines: [{ categoryId: 'i', kind: 'hourly', qty: 8, rate_in: 150, amount: 1200 }] }),
    tpl('a'), tpl('d', { name: '' }), tpl('e', { type: 'loan' }), tpl('f', { lines: [] }), tpl('g', { lines: 'x' }), null, 5,
  ] }));
  assert.deepStrictEqual(v.templates.map((t) => t.id), ['a', 'b', 'c']);
  assert.deepStrictEqual(v.templates[0], { id: 'a', name: 'Coffee', type: 'expense', currency: 'UAH', accountId: 'card', lines: [{ categoryId: 'e', kind: 'sum', note: 'n', amount: 60 }] });
  assert.deepStrictEqual(v.templates[1], { id: 'b', name: 'Coffee', type: 'expense', currency: 'UAH', lines: [{ categoryId: '', kind: 'sum', note: '' }] });
  assert.deepStrictEqual(v.templates[2].lines[0], { categoryId: 'i', kind: 'hourly', note: '', qty: 8, rate_in: 150 });
  assert.deepStrictEqual(clean(v), v);
  assert.strictEqual(clean(withAccounts({ templates: Array.from({ length: 60 }, (_, i) => tpl('t' + i)) })).templates.length, L.MAX_TEMPLATES);
  assert.deepStrictEqual(clean(withAccounts({ templates: 'junk' })).templates, []);
});

test('plans: sections off by default, only booleans switch them on', () => {
  const run = (v) => { const o = good(); if (v !== undefined) o.settings.sections = v; return L.validateData(JSON.parse(JSON.stringify(o))).settings.sections; };
  const off = { shopping: false, payments: false, debts: false, meters: false };
  assert.deepStrictEqual([run(), run('yes'), run({ shopping: 1, payments: 'true' })], [off, off, off]);
  assert.deepStrictEqual(run({ shopping: true, evil: true }), { ...off, shopping: true });
});

test('shopping: broken items dropped, total of what is left, one line per item, permanent ones stay', () => {
  assert.deepStrictEqual(L.validateData(good()).shopping, []);
  const item = (id, more) => ({ id, name: 'Coffee', categoryId: 'e', price: 60, ...more });
  const v = clean(withAccounts({ shopping: [item('a', { keep: true }), item('b', { categoryId: 'i', price: -1, done: 'x' }), item('a'), item('c', { name: '' }), null, 'x', item('d', { name: 'x'.repeat(81) }), item('e', { done: '2026-01-05' })] }));
  assert.deepStrictEqual(v.shopping.map((i) => i.id), ['a', 'b', 'e']);
  assert.deepStrictEqual([v.shopping[1].categoryId, 'price' in v.shopping[1], v.shopping[1].done], ['', false, '']);
  assert.deepStrictEqual(clean(v), v);
  assert.strictEqual(L.shoppingTotal(v.shopping), 60, 'bought and unpriced ones are not counted');
  assert.deepStrictEqual(L.shoppingLines([v.shopping[0], v.shopping[1]]), [{ categoryId: 'e', note: 'Coffee', amount: 60 }, { categoryId: '', note: 'Coffee' }]);
  const after = L.boughtItems(v.shopping, ['a', 'b'], '2026-02-01');
  assert.deepStrictEqual(after.map((i) => [i.id, i.done, i.last]), [['a', '', '2026-02-01'], ['b', '2026-02-01', undefined], ['e', '2026-01-05', undefined]]);
  assert.strictEqual(v.shopping[0].last, undefined, 'the input list is not changed');
});

test('regular payments: validated leniently, the next date keeps the day through short months and leap years', () => {
  assert.deepStrictEqual(L.validateData(good()).regular, []);
  const r = (id, more) => ({ id, name: 'Net', categoryId: 'e', currency: 'UAH', amount: 200, unit: 'month', every: 1, next: '2026-01-31', day: 31, ...more });
  const v = clean(withAccounts({ regular: [r('a', { accountId: 'card' }), r('b', { categoryId: 'i', accountId: 'gone', every: 99, amount: 0, day: 40 }), r('a'), r('c', { unit: 'day' }), r('d', { next: 'x' }), r('e', { name: '' }), null] }));
  assert.deepStrictEqual(v.regular.map((x) => x.id), ['a', 'b']);
  assert.deepStrictEqual([v.regular[1].categoryId, v.regular[1].accountId, v.regular[1].every, v.regular[1].day, 'amount' in v.regular[1]], ['', undefined, 1, 31, false]);
  assert.deepStrictEqual(clean(v), v);
  const rent = v.regular[0];
  assert.deepStrictEqual([L.nextDue(rent, '2026-01-31'), L.nextDue(rent, '2026-02-28'), L.nextDue(rent, '2028-01-31')], ['2026-02-28', '2026-03-31', '2028-02-29']);
  assert.strictEqual(L.nextDue({ unit: 'week', every: 2 }, '2026-12-25'), '2027-01-08');
  assert.strictEqual(L.nextDue({ unit: 'month', every: 3, day: 15 }, '2026-11-15'), '2027-02-15');
  assert.strictEqual(L.nextDue({ unit: 'year', every: 1, day: 29 }, '2028-02-29'), '2029-02-28');
  assert.deepStrictEqual([L.endOfMonth('2026-02-05'), L.endOfMonth('2028-02-29'), L.endOfMonth('2026-12-01')], ['2026-02-28', '2028-02-29', '2026-12-31']);
});

test('upcoming: every due time until the month ends, overdue included, incomplete says so', () => {
  const r = (id, more) => ({ id, name: id, categoryId: 'e', currency: 'UAH', amount: 100, unit: 'month', every: 1, next: '2026-03-10', day: 10, ...more });
  const data = withAccounts({ regular: [r('rent'), r('old', { next: '2026-02-10' }), r('week', { unit: 'week', amount: 10, next: '2026-03-20' }), r('later', { next: '2026-04-01' }), r('noamount', { amount: undefined }), r('eur', { currency: 'EUR' })] });
  data.settings.walletRates = {};
  const u = L.upcoming(clean(data), '2026-03-15');
  assert.deepStrictEqual(u, { total: 100 + 100 * 2 + 10 * 2, unknown: 2 });
  data.settings.walletRates = { EUR: { rate: 50, date: '2026-03-01', ts: 1 } };
  assert.deepStrictEqual(L.upcoming(clean(data), '2026-03-15'), { total: 320 + 5000, unknown: 1 });
});

test('paymentIcs: repeats like the payment; days 29-31 fall back to the last day', () => {
  const ics = (item) => L.paymentIcs({ item: { id: 'x', next: '2026-01-31', unit: 'month', every: 1, day: 31, ...item }, summary: 'Rent, pay', description: 'd', nowIso: '2026-01-01T00:00:00.000Z' });
  assert.ok(ics({}).includes('RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1\r\n'));
  assert.ok(ics({ day: 5, every: 3 }).includes('RRULE:FREQ=MONTHLY;INTERVAL=3;BYMONTHDAY=5\r\n'));
  assert.ok(ics({ unit: 'week', every: 2 }).includes('RRULE:FREQ=WEEKLY;INTERVAL=2\r\n'));
  assert.ok(ics({ unit: 'year' }).includes('RRULE:FREQ=YEARLY;INTERVAL=1\r\n'));
  assert.ok(ics({}).includes('DTSTART:20260131T100000') && ics({}).includes('SUMMARY:Rent\\, pay') && ics({}).includes('BEGIN:VALARM'));
});

// ---------- debts (TZ 44) ----------
const pay = (id, date, amount, accountId, rate) => ({ id, date, amount, accountId: accountId === undefined ? 'main' : accountId, rate: rate || 1, createdAt: 5 });
const debt = (id, more) => ({ id, who: 'Sam', dir: 'lent', amount: 500, currency: 'UAH', accountId: 'main', rate: 1, date: '2026-01-05', due: '', note: '', forgiven: 0, createdAt: 3, payments: [], ...more });

test('debts: validated strictly (balances depend on them), old data has none', () => {
  assert.deepStrictEqual(L.validateData(good()).debts, []);
  const v = clean(withAccounts({ debts: [debt('a', { payments: [pay('p1', '2026-01-10', 100), pay('p2', '2026-01-11', 50, '')] }), debt('b', { dir: 'borrowed', currency: 'USD', accountId: 'usd' }), debt('c', { accountId: '', due: 'x', time: '10:00' })] }));
  assert.deepStrictEqual([v.debts.length, v.debts[0].payments[1].accountId, v.debts[2].accountId, v.debts[2].due, v.debts[2].time], [3, '', '', '', '10:00']);
  assert.deepStrictEqual(clean(v), v);
  const bad = [
    debt('x', { who: '' }), debt('x', { dir: 'gift' }), debt('x', { amount: 0 }), debt('x', { amount: '5' }), debt('x', { currency: 'uah' }), debt('x', { date: '2026-13-01' }),
    debt('x', { accountId: 'nope' }), debt('x', { accountId: 'usd' }), debt('x', { rate: -1 }), debt('x', { payments: null }),
    debt('x', { payments: [pay('p', '2026-01-10', -5)] }), debt('x', { payments: [pay('p', 'x', 5)] }), debt('x', { payments: [pay('p', '2026-01-10', 5, 'usd')] }), debt('x', { payments: [pay('p', '2026-01-10', 5), pay('p', '2026-01-10', 5)] }),
  ];
  bad.forEach((d, i) => assert.throws(() => clean(withAccounts({ debts: [d] })), /Invalid data/, 'case ' + i));
  assert.throws(() => clean(withAccounts({ debts: [debt('a'), debt('a')] })), /Invalid data/);
});

test('debts: a repayment keeps its own words; the journal and CSV show them, else the debt\'s note', () => {
  const pay = (id, more) => ({ id, date: '2026-02-01', amount: 10, accountId: 'main', rate: 1, createdAt: 1, ...more });
  const d = clean(withAccounts({ debts: [debt('a', { note: 'cigarettes', payments: [pay('p1', { note: 'for pies' }), pay('p2', {}), pay('p3', { note: 'x'.repeat(501) }), pay('p4', { note: 5 })] })] }));
  assert.deepStrictEqual(d.debts[0].payments.map((p) => p.note), ['for pies', undefined, undefined, undefined]);
  assert.ok(!('note' in d.debts[0].payments[1]));
  assert.deepStrictEqual(L.debtMoves(d).filter((m) => m.step === 'back').map((m) => m.note), ['for pies', 'cigarettes', 'cigarettes', 'cigarettes']);
  assert.deepStrictEqual(clean(d), d);
});

test('debts: they move account balances and the line, never income or expense', () => {
  const txs = [atx('t', '2026-01-02', 'income', 1000)];
  const none = clean(withAccounts({ transactions: txs }));
  const d = clean(withAccounts({ transactions: txs, debts: [
    debt('a', { amount: 500, payments: [pay('p', '2026-01-10', 200, 'card')] }),
    debt('b', { dir: 'borrowed', amount: 300, date: '2026-01-07' }),
    debt('c', { amount: 40, currency: 'USD', rate: 40, payments: [] }), // foreign cash out of the main account
    debt('e', { amount: 999, accountId: '' }), // was there before: moves nothing
  ] }));
  const bal = (data) => Object.fromEntries(L.walletSummary(data).rows.map((r) => [r.account.id, r.balance]));
  assert.deepStrictEqual(bal(d), { main: bal(none).main - 500 + 300 - 1600, card: 200 + 200, usd: 100 });
  assert.deepStrictEqual(L.summarize(d.transactions, '2026-01'), L.summarize(none.transactions, '2026-01'));
  assert.strictEqual(L.walletSeries(d, 'main', { today: '2026-01-20' }).pop().balance, bal(d).main);
  assert.strictEqual(L.walletSeries(d, 'card', {}).pop().balance, bal(d).card);
  assert.ok(L.accountUsed(d, 'card') && !L.accountUsed(d, 'usd'));
  assert.deepStrictEqual(L.debtMoves(d).map((m) => [m.debtId, m.step, m.sign, m.accountId]), [['a', 'loan', -1, 'main'], ['a', 'back', 1, 'card'], ['b', 'loan', 1, 'main'], ['c', 'loan', -1, 'main']]);
});

test('debtStats / debtTotals: repaid in parts, forgiven, unknown rate said', () => {
  assert.deepStrictEqual(L.debtStats(debt('a', { payments: [pay('p', '2026-01-10', 100), pay('q', '2026-01-11', 150)] })), { paid: 250, left: 250, closed: false });
  assert.deepStrictEqual(L.debtStats(debt('a', { forgiven: 500 })), { paid: 0, left: 0, closed: true });
  assert.deepStrictEqual(L.debtStats(debt('a', { payments: [pay('p', '2026-01-10', 600)] })), { paid: 600, left: 0, closed: true });
  const data = withAccounts({ debts: [debt('a', { amount: 500 }), debt('b', { dir: 'borrowed', amount: 300 }), debt('c', { currency: 'EUR', amount: 10, accountId: '' })] });
  assert.deepStrictEqual(L.debtTotals(clean(data)), { toMe: 500, byMe: 300, unknown: 1 });
});

test('toCSV: debt moves are rows of their own, without an amount in the base currency', () => {
  const data = clean(withAccounts({ debts: [debt('a', { note: '=x', payments: [pay('p', '2026-01-10', 100)] })] }));
  const lines = L.toCSV([], () => '', { accounts: L.allAccounts(data), accountName: (a) => a.name || 'Main', transfers: [], debtMoves: L.debtMoves(data) }).slice(1).trim().split('\r\n').map((l) => l.split(';'));
  assert.deepStrictEqual(lines.slice(1).map((l) => [l[1], l[6], l[9], l[10], l[11]]), [['lent', '500', '', "Sam: =x", 'Main'], ['repaid-to-me', '100', '', 'Sam: =x', 'Main']]);
  assert.ok(lines.every((l) => l.length === 15));
});

test('meters: validated leniently; the bill is used since last x tariff; the past keeps its tariff', () => {
  assert.deepStrictEqual(L.validateData(good()).meters, []);
  const m = (more) => ({ id: 'l', name: 'Light', unit: 'kWh', tariff: 4.32, categoryId: 'e', start: 100, readings: [], ...more });
  const v = clean(withAccounts({ meters: [m({ readings: [{ date: '2026-01-05', value: 150, used: 50, tariff: 2, amount: 100 }, { date: 'x', value: 1, used: 1, tariff: 1, amount: 1 }, null] }), m(), m({ id: 'n', name: '' }), m({ id: 'o', start: -1 }), m({ id: 'w', tariff: -5, categoryId: 'i', readings: 'x', meter: false, mode: 'sum', kind: 'util-garbage' })] }));
  assert.deepStrictEqual(v.meters.map((x) => [x.id, x.tariff, x.categoryId, x.readings.length]), [['l', 4.32, 'e', 1], ['w', 0, '', 0]]);
  assert.deepStrictEqual([v.meters[0].meter, v.meters[0].mode, v.meters[0].icon, v.meters[1].meter, v.meters[1].mode], [true, 'reading', '🔧', false, 'sum'], 'older items are meters');
  assert.deepStrictEqual(clean(v), v);
  const bySum = { ...v.meters[0], readings: v.meters[0].readings.concat({ date: '2026-02-05', amount: 300 }) };
  assert.strictEqual(L.meterLast(bySum), 150, 'a payment by the sum notes no reading');
  assert.strictEqual(clean(withAccounts({ meters: [bySum] })).meters[0].readings.length, 2);
  assert.strictEqual(L.meterBill(v.meters[0], 160, false, 10).amount, 100, 'the tariff can be given at the moment of paying');
  const light = v.meters[0];
  assert.strictEqual(L.meterLast(light), 150);
  assert.deepStrictEqual(L.meterBill(light, 185.5), { value: 185.5, used: 35.5, tariff: 4.32, amount: 153.36 });
  assert.strictEqual(light.readings[0].amount, 100, 'the old bill is as it was');
  assert.strictEqual(L.meterBill(light, 149), null, 'smaller than the last: a mistake');
  assert.deepStrictEqual(L.meterBill(light, 12, true), { value: 12, used: 12, tariff: 4.32, amount: 51.84 }, 'a replaced meter counts from zero');
  assert.deepStrictEqual([L.meterBill(light, 150).amount, L.meterBill(light, NaN), L.meterLast(v.meters[1])], [0, null, 100]);
  assert.strictEqual(L.meterBill({ tariff: 3, start: 0.1, readings: [] }, 0.3).used, 0.2);
});

test('forgiven debt: counted in statistics, never in a balance', () => {
  const txs = [atx('t', '2026-01-02', 'expense', 100)];
  const plain = withAccounts({ transactions: txs, debts: [debt('a', { amount: 500 }), debt('b', { dir: 'borrowed', amount: 300 })] });
  const forgiven = withAccounts({ transactions: txs, debts: [
    debt('a', { amount: 500, forgiven: 500, forgivenDate: '2026-02-10' }),
    debt('b', { dir: 'borrowed', amount: 300, forgiven: 300 }),
    debt('c', { amount: 10, currency: 'USD', accountId: '', forgiven: 10, forgivenRate: 41, forgivenDate: '2026-02-11' }),
  ] });
  const d = clean(forgiven);
  assert.deepStrictEqual(clean(d), d);
  assert.deepStrictEqual(L.walletSummary(d).total, L.walletSummary(clean(plain)).total, 'no money moved');
  assert.deepStrictEqual(L.walletSeries(d, 'main', {}).pop().balance, L.walletSeries(clean(plain), 'main', {}).pop().balance);
  assert.strictEqual(d.transactions.length, 1, 'nothing is added to the entries');
  const feb = L.summarize(L.statTxs(d), '2026-02');
  assert.deepStrictEqual([feb.expense, feb.expenseBy[L.FORGIVEN.lent]], [910, 910]);
  const jan = L.summarize(L.statTxs(d), '2026-01');
  assert.deepStrictEqual([jan.income, jan.incomeBy[L.FORGIVEN.borrowed], jan.expense], [300, 300, 100], 'without a date of forgiving: the date of the debt');
  assert.deepStrictEqual(L.forgivenEntries(d).map((e) => [e.debtId, e.type, e.rate, e.virtual]), [['a', 'expense', 1, true], ['b', 'income', 1, true], ['c', 'expense', 41, true]]);
  const rows = L.toCSV(L.statTxs(d), (id) => id, { accounts: L.allAccounts(d), accountName: () => 'Main', transfers: [], debtMoves: L.debtMoves(d) }).split('\r\n');
  assert.ok(rows.some((r) => r.includes('2026-02-10;expense;forgiven-lent;') && r.endsWith(';Sam;;;;')), rows.join('\n'));
});

test('utility kinds: the standard list for older data, the user\'s own kept, an empty list stays empty', () => {
  const std = L.validateData(good()).utilityKinds;
  assert.deepStrictEqual(std, L.defaultKinds());
  assert.ok(std.length === 8 && std.find((k) => k.key === 'electricity').meter && !std.find((k) => k.key === 'garbage').meter);
  const run = (utilityKinds) => clean(withAccounts({ utilityKinds })).utilityKinds;
  assert.deepStrictEqual(run([]), []);
  assert.deepStrictEqual(run([{ id: 'a', name: 'Lift', unit: 'x', meter: 0 }, { id: 'a', name: 'twice' }, { id: 'b', name: '' }, { id: 'c', key: 'gas', meter: true }, { id: 'e', key: 'heating', meter: true, name: 'Boiler', unit: 'GJ' }, { id: 'd', key: 'nope' }, null]), [{ id: 'a', name: 'Lift', unit: 'x', meter: false }, { id: 'c', key: 'gas', meter: true }, { id: 'e', key: 'heating', meter: true, name: 'Boiler', unit: 'GJ' }], 'a renamed built-in keeps its own words');
  assert.deepStrictEqual(run([{ id: 'a', name: 'Lift', unit: '', meter: false, icon: '🛗' }, { id: 'c', key: 'gas', meter: true, icon: '🔔' }, { id: 'b', name: 'Bad', meter: false, icon: 'x'.repeat(9) }]),
    [{ id: 'a', name: 'Lift', unit: '', meter: false, icon: '🛗' }, { id: 'c', key: 'gas', meter: true, icon: '🔔' }, { id: 'b', name: 'Bad', unit: '', meter: false }], 'an own icon is kept, a broken one dropped');
});

test('lastMonth: no further than the current month unless something is dated later', () => {
  const d = clean(withAccounts({ transactions: [atx('a', '2026-01-02', 'expense', 1)] }));
  assert.strictEqual(L.lastMonth(d, '2026-05-10'), '2026-05');
  assert.strictEqual(L.lastMonth(clean(withAccounts({ transactions: [atx('a', '2026-09-02', 'expense', 1)] })), '2026-05-10'), '2026-09');
  assert.strictEqual(L.lastMonth(clean(withAccounts({ transfers: [move('t', '2026-07-05', 'main', 'card', 1)] })), '2026-05-10'), '2026-07');
  assert.strictEqual(L.lastMonth(clean(withAccounts({ debts: [debt('a', { date: '2027-01-05' })] })), '2026-05-10'), '2027-01');
});

test('gifts: kept for the record, never money; broken ones dropped, photos counted as needed', () => {
  assert.deepStrictEqual(L.validateData(good()).gifts, []);
  const g = (id, more) => ({ id, date: '2026-01-05', name: 'Mug', from: 'Olga', categoryId: 'e', value: 250, createdAt: 1, ...more });
  const data = withAccounts({ transactions: [atx('a', '2026-01-02', 'expense', 100)], gifts: [g('g1', { photos: ['photo-aaaa'], time: '10:00' }), g('g2', { date: '2026-02-01', value: -1, from: 5 }), g('g1'), g('x', { name: '' }), g('y', { date: 'x' }), null] });
  const v = clean(data);
  assert.deepStrictEqual(v.gifts.map((x) => [x.id, x.value, x.from]), [['g1', 250, 'Olga'], ['g2', undefined, '']]);
  assert.deepStrictEqual(clean(v), v);
  assert.deepStrictEqual(L.walletSummary(v).total, L.walletSummary(clean(withAccounts({ transactions: data.transactions }))).total);
  assert.strictEqual(L.summarize(L.statTxs(v), '2026-01').expense, 100, 'a gift is not an expense');
  assert.deepStrictEqual(L.photoIds(L.photoOwners(v)), ['photo-aaaa']);
  assert.deepStrictEqual(L.dropMissingPhotos(v, new Set()).data.gifts[0].photos, undefined);
  assert.deepStrictEqual([L.giftsOf(v, '2026-01').list.length, L.giftsOf(v, '').value, L.giftsOf(v, '').list[0].id], [1, 250, 'g2']);
  const rows = L.toCSV(v.transactions, () => 'Food', { accounts: L.allAccounts(v), accountName: () => 'Main', transfers: [], gifts: v.gifts }).split('\r\n');
  assert.ok(rows.some((r) => r.startsWith('2026-01-05;10:00;gift;Food;;;;250;;;;Mug (Olga)')), rows.join('\n'));
  const items = [{ id: 'a', keep: false, done: '' }, { id: 'b', keep: true, done: '' }];
  assert.deepStrictEqual(L.boughtItems(items, ['a', 'b'], '2026-03-01', true), [{ id: 'a', keep: false, done: '2026-03-01', gift: true }, { id: 'b', keep: true, done: '', last: '2026-03-01' }]);
});

// ---------- the app's own files ----------
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('shell: every script is in index.html and in the offline cache, and nothing listed is missing', () => {
  const scripts = [...fs.readdirSync(path.join(ROOT, 'js')), ...fs.readdirSync(path.join(ROOT, 'js', 'ui')).map((f) => 'ui/' + f)].filter((f) => f.endsWith('.js')).map((f) => 'js/' + f).sort();
  const inPage = [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
  const shell = [...read('sw.js').match(/const SHELL = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  assert.deepStrictEqual([...inPage].sort(), scripts);
  for (const f of scripts) assert.ok(shell.includes(f), f + ' is not cached for offline use');
  for (const f of shell) if (f !== './') assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' is listed but does not exist');
  assert.strictEqual(inPage.indexOf('js/ui/core.js') < inPage.indexOf('js/ui/sheets.js') && inPage.indexOf('js/ui/main.js') === inPage.indexOf('js/devtools.js') - 1, true, 'core first, main last');
});

test('styles: no two rules set the same property of the same class (that once broke the progress bars)', () => {
  // media queries and animations are other contexts: only the top level counts
  const top = read('css/style.css').replace(/\/\*[\s\S]*?\*\//g, '').replace(/@[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  const seen = new Map(); // selector -> Map(property -> value of the first rule that set it)
  const clashes = [];
  let rules = 0;
  for (const m of top.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    rules++;
    const props = new Set(m[2].split(';').map((d) => d.split(':')[0].trim()).filter(Boolean)); // a fallback twice in ONE rule is fine
    for (const sel of m[1].split(',').map((x) => x.trim()).filter((x) => x.includes('.'))) {
      if (!seen.has(sel)) seen.set(sel, new Set());
      for (const p of props) {
        if (seen.get(sel).has(p)) clashes.push(`${sel} { ${p} }`);
        seen.get(sel).add(p);
      }
    }
  }
  assert.ok(rules > 200, 'the style sheet was read');
  assert.deepStrictEqual(clashes, []);
});

// ---------- wages paid later (TZ 68) ----------
const wg = (id, date, amount, pay, more) => mk({ id, postId: id, categoryId: 'w', date, amount, createdAt: 1, ...(pay ? { pay } : {}), ...more });
const stat = (txs) => Object.fromEntries(L.payrollStat(txs).map((x) => [x.id, x.amount]));
const sumStat = (txs) => L.totals(L.payrollStat(txs)).income;

test('wage: the payment counts only what was not counted when it was earned', () => {
  const txs = [wg('a', '2026-11-02', 600, 'accrued'), wg('b', '2026-11-03', 600, 'accrued'), wg('s', '2026-11-30', 1500)];
  assert.deepStrictEqual(stat(txs), { a: 600, b: 600, s: 300 });
  assert.strictEqual(L.payrollStat(txs)[2].full, 1500);
  assert.strictEqual(txs[2].amount, 1500); // the entries themselves are never changed
  assert.deepStrictEqual(L.waitingPay(txs), []);
});

test('wage: paid less than earned: the oldest days first, the rest waits', () => {
  const txs = [wg('b', '2026-11-03', 600, 'accrued'), wg('a', '2026-11-02', 600, 'accrued'), wg('s', '2026-11-30', 900)];
  assert.deepStrictEqual(stat(txs), { a: 600, b: 600, s: 0 });
  const [g] = L.waitingPay(txs, '2026-11-30');
  assert.strictEqual(g.total, 300);
  assert.strictEqual(g.due, 300);
  assert.deepStrictEqual(g.items.map((i) => [i.tx.id, i.left]), [['b', 300]]);
  assert.strictEqual(L.waitingPay(txs, '2026-11-02')[0].due, 0);
});

test('wage: an advance pays days earned before and after it, never counted twice', () => {
  const txs = [wg('v', '2026-11-01', 1000, 'advance'), wg('a', '2026-11-02', 600, 'accrued'), wg('b', '2026-11-03', 600, 'accrued'), wg('s', '2026-11-30', 500)];
  assert.deepStrictEqual(stat(txs), { v: 0, a: 600, b: 600, s: 300 });
  assert.strictEqual(sumStat(txs), 1500); // = 1000 + 500 received
  assert.deepStrictEqual(L.waitingPay(txs), []);
});

test('wage: with nothing earned an advance is plain income, and a wage payment closes it', () => {
  assert.strictEqual(sumStat([wg('v', '2026-11-10', 1000, 'advance'), wg('s', '2026-11-30', 5000)]), 6000);
  const later = [wg('v', '2026-11-10', 1000, 'advance'), wg('s', '2026-11-30', 5000), wg('a', '2026-12-01', 600, 'accrued')];
  assert.strictEqual(sumStat(later), 6600);
  assert.strictEqual(L.waitingPay(later)[0].total, 600);
});

test('wage: a payment does not reach days after its date; same day counts', () => {
  const txs = [wg('s', '2026-11-30', 700), wg('a', '2026-11-30', 600, 'accrued'), wg('b', '2026-12-01', 600, 'accrued')];
  assert.deepStrictEqual(stat(txs), { s: 100, a: 600, b: 600 });
  assert.strictEqual(L.waitingPay(txs)[0].total, 600);
});

test('wage: written off money leaves statistics and stops waiting', () => {
  const txs = [wg('a', '2026-11-02', 600, 'accrued'), wg('b', '2026-11-03', 600, 'accrued'), wg('o', '2026-12-01', 900, 'writeoff')];
  assert.deepStrictEqual(stat(txs), { a: 0, b: 300, o: 0 });
  assert.strictEqual(L.waitingPay(txs)[0].total, 300);
  assert.deepStrictEqual(stat([wg('o', '2026-12-01', 900, 'writeoff')]), { o: 0 }); // left alone: counts nothing
});

test('wage: categories and currencies do not mix; without marks nothing changes', () => {
  const txs = [wg('a', '2026-11-02', 600, 'accrued'), wg('t', '2026-11-03', 100, '', { categoryId: 'tips' }), wg('u', '2026-11-04', 50, '', { currency: 'USD', rate: 40 })];
  assert.deepStrictEqual(stat(txs), { a: 600, t: 100, u: 50 });
  const plain = [wg('s', '2026-11-30', 100)];
  assert.strictEqual(L.payrollStat(plain), plain);
});

test('wage: earned and written-off lines never touch a balance, an advance does', () => {
  const data = { settings: { base: 'UAH', openingBalance: 1000, walletRates: {} }, accounts: [], transfers: [], goals: [], debts: [],
    transactions: [wg('a', '2026-11-02', 600, 'accrued'), wg('v', '2026-11-03', 200, 'advance'), wg('o', '2026-11-04', 100, 'writeoff'), wg('s', '2026-11-30', 300)] };
  assert.strictEqual(L.walletSummary(data).total, 1500);
  assert.strictEqual(L.statTxs(data).reduce((n, x) => n + x.amount, 0), 500); // 600 earned - 100 written off; the 500 received paid off exactly the rest
  assert.deepStrictEqual(L.waitingTotal(data), { count: 0, total: 0 });
});

test('wage: the total waiting is in the base currency, at the wallet rate or else the entry\'s own', () => {
  const data = { settings: { base: 'UAH', walletRates: { USD: { rate: 40, date: '2026-11-01', ts: 0 } } }, accounts: [], transfers: [], debts: [],
    transactions: [wg('a', '2026-11-02', 600, 'accrued'), wg('u', '2026-11-02', 10, 'accrued', { currency: 'USD', rate: 39 }), wg('e', '2026-11-02', 5, 'accrued', { currency: 'EUR', rate: 44 })] };
  assert.deepStrictEqual(L.waitingTotal(data), { count: 3, total: 1220 }); // 600 + 10 at 40 + 5 at 44
});

test('wage: which categories offer it', () => {
  assert.ok(L.isPayroll({ type: 'income', key: 'salary' }));
  assert.ok(!L.isPayroll({ type: 'income', key: 'salary', payroll: false }));
  assert.ok(L.isPayroll({ type: 'income', key: 'tips', payroll: true }));
  assert.ok(!L.isPayroll({ type: 'income', key: 'tips' }));
  assert.ok(!L.isPayroll({ type: 'expense', payroll: true }));
  assert.ok(!L.isPayroll(null));
});

test('wage: the marks survive a backup, a wrong one refuses the file', () => {
  const file = (over, cat) => ({ version: 1, settings: { base: 'UAH' }, categories: [{ id: 'w', type: 'income', ...cat }], transactions: [{ ...wg('a', '2026-11-02', 600), ...over }] });
  const ok = L.validateData(file({ pay: 'accrued' }, { payroll: false, lastPay: 'accrued' }));
  assert.strictEqual(ok.transactions[0].pay, 'accrued');
  assert.strictEqual(ok.categories[0].payroll, false);
  assert.strictEqual(ok.categories[0].lastPay, 'accrued');
  assert.strictEqual(L.validateData(file({ pay: '' }, {})).transactions[0].pay, undefined);
  assert.strictEqual(L.validateData(file({}, { lastPay: 'junk' })).categories[0].lastPay, undefined);
  assert.throws(() => L.validateData(file({ pay: 'soon' }, {})));
  assert.throws(() => L.validateData(file({ pay: 'accrued', type: 'expense' }, {})));
});

test('wage: adding from a backup, templates and CSV know the mark', () => {
  const base = L.validateData({ version: 1, settings: { base: 'UAH' }, categories: [{ id: 'w', type: 'income', key: 'salary' }], transactions: [wg('a', '2026-11-02', 600)] });
  const other = L.validateData({ version: 1, settings: { base: 'UAH' }, categories: [{ id: 'w', type: 'income', key: 'salary' }], transactions: [wg('b', '2026-11-02', 600, 'accrued')] });
  assert.strictEqual(L.mergeData(base, other).added.entries, 1); // the same sum received is another thing than the same sum earned
  assert.strictEqual(L.templateLine({ categoryId: 'w', kind: 'sum', amount: 600, pay: 'accrued' }, 'income').pay, 'accrued');
  assert.strictEqual(L.templateLine({ categoryId: 'w', kind: 'sum', amount: 600, pay: 'writeoff' }, 'income').pay, undefined);
  assert.strictEqual(L.templateLine({ categoryId: 'w', kind: 'sum', amount: 600, pay: 'accrued' }, 'expense').pay, undefined);
  const txs = [wg('a', '2026-11-02', 600, 'accrued'), wg('s', '2026-11-30', 1000)];
  const csv = L.toCSV(L.payrollStat(txs), () => 'Wage').trim().split('\r\n');
  assert.ok(csv[0].endsWith(';note;pay'));
  assert.ok(csv[1].endsWith(';600;UAH;1;600;;accrued'));
  assert.ok(csv[2].endsWith(';1000;UAH;1;400;;')); // the real amount, and what statistics count
});

console.log('\n' + n + ' test groups passed');
