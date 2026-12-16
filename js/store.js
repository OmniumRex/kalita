/* Калита (Kalita) — storage. All data lives in localStorage on the device. */
(function (g) {
  'use strict';
  const L = g.Logic;
  const KEY = 'moneylog.v1';
  const CORRUPT_KEY = 'moneylog.v1.corrupt';
  const PREV_KEY = 'moneylog.v1.prev'; // the data as it was before the last restore from a file (one step back)

  const uid = () =>
    g.crypto && g.crypto.randomUUID
      ? g.crypto.randomUUID()
      : Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

  function defaultCategories() {
    const mk = (type, key, icon, color) => ({ id: uid(), type, key, icon, color, archived: false, rates: {} });
    return [
      mk('income', 'salary', '💼', '#0f766e'),
      mk('income', 'tips', '🪙', '#d97706'),
      mk('income', 'extras', '➕', '#2563eb'),
      mk('income', 'freelance', '💻', '#7c3aed'),
      mk('income', 'sick', '🤒', '#db2777'),
      mk('income', 'vacPaid', '🏖️', '#0891b2'),
      mk('income', 'vacUnpaid', '🌴', '#64748b'),
      mk('income', 'debtReturn', '🤝', '#65a30d'),
      mk('income', 'otherIncome', '📦', '#78716c'),
      mk('expense', 'car', '🚗', '#dc2626'),
      mk('expense', 'food', '🛒', '#ea580c'),
      mk('expense', 'home', '🏠', '#2563eb'),
      mk('expense', 'transport', '🚌', '#0891b2'),
      mk('expense', 'health', '💊', '#db2777'),
      mk('expense', 'fun', '🎮', '#7c3aed'),
      mk('expense', 'debtGiven', '🤝', '#65a30d'),
      mk('expense', 'otherExpense', '📦', '#78716c'),
    ];
  }

  function guessLang() {
    const n = String((g.navigator && g.navigator.language) || '').slice(0, 2).toLowerCase();
    return L.LANG_CODES.includes(n) ? n : 'en';
  }

  function guessBase() {
    let zone = '';
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* the language alone will do */ }
    return L.guessBase(g.navigator && g.navigator.language, zone);
  }

  function defaults() {
    return {
      version: 1,
      settings: { lang: guessLang(), base: guessBase(), limit: { enabled: false, amount: 0 }, lastRates: {}, lastType: 'expense', lastBackup: '', backupAskedOn: '', backupRemind: true, enterMode: g.matchMedia && g.matchMedia('(pointer: coarse)').matches ? 'ctrl' : 'save', customCurrencies: [], chartType: 'donut', theme: 'auto', openingBalance: 0, walletIntroSeen: false, walletHidden: false, mainName: '', lastAccountId: '', walletRates: {}, rateSource: 'auto', sections: { shopping: false, payments: false, debts: false, meters: false } },
      categories: defaultCategories(),
      transactions: [],
      limitNotes: [],
      accounts: [],
      transfers: [],
      goals: [],
      templates: [],
      shopping: [],
      regular: [],
      debts: [],
      meters: [],
      utilityKinds: L.defaultKinds(),
      gifts: [],
    };
  }

  let data;
  let onError = () => {};

  function load() {
    let raw = null;
    try {
      raw = g.localStorage.getItem(KEY);
    } catch (e) {
      return defaults();
    }
    if (!raw) return defaults();
    try {
      return L.validateData(JSON.parse(raw));
    } catch (e) {
      // keep the unreadable copy so nothing is lost, then start fresh
      try {
        g.localStorage.setItem(CORRUPT_KEY, raw);
      } catch (e2) {
        /* ignore */
      }
      return defaults();
    }
  }

  function save() {
    L.seedWalletRates(data, L.todayStr()); // the wallet gets its own rate once; later records do not move it
    try {
      g.localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      onError(e);
      return false;
    }
  }

  function init(opts) {
    if (opts && opts.onError) onError = opts.onError;
    data = load();
    if (L.seedWalletRates(data, L.todayStr())) save(); // data from before the wallet had its own rates
    if (g.navigator && g.navigator.storage && g.navigator.storage.persist) g.navigator.storage.persist().catch(() => {});
    return data;
  }

  const get = () => data;
  const cat = (id) => data.categories.find((c) => c.id === id);

  /** Replace (or create) one post: all its lines are rewritten. */
  function savePost(post) {
    const old = data.transactions.filter((t) => t.postId === post.postId);
    const createdAt = old.length ? Math.min(...old.map((t) => t.createdAt)) : Date.now();
    data.transactions = data.transactions.filter((t) => t.postId !== post.postId);
    post.lines.forEach((ln, i) => {
      const tx = {
        id: uid(),
        postId: post.postId,
        type: post.type,
        date: post.date,
        categoryId: ln.categoryId,
        kind: ln.kind,
        amount: ln.amount,
        currency: post.currency,
        rate: post.rate,
        note: ln.note || '',
        createdAt: createdAt + i, // keeps line order inside a post
      };
      if (ln.kind !== 'sum') {
        tx.qty = ln.qty;
        tx.rate_in = ln.rate_in;
      }
      if (post.type === 'income' && ln.kind !== 'hourly' && L.isHours(ln.hours)) tx.hours = ln.hours;
      if (post.type === 'income' && L.PAY_KINDS.includes(ln.pay)) tx.pay = ln.pay;
      if (ln.photos && ln.photos.length) tx.photos = ln.photos.slice();
      if (post.accountId && post.accountId !== L.MAIN) tx.accountId = post.accountId;
      if (L.isValidTime(post.time)) tx.time = post.time;
      data.transactions.push(tx);
    });
    return save();
  }

  function deletePost(postId) {
    data.transactions = data.transactions.filter((t) => t.postId !== postId);
    return save();
  }

  /** Adds or rewrites one account (not the main one: its name and opening balance are settings). */
  function saveAccount(acc) {
    const i = data.accounts.findIndex((a) => a.id === acc.id);
    if (i < 0) data.accounts.push(acc);
    else data.accounts[i] = acc;
    return save();
  }

  /** Only an account nothing refers to can be removed; the rest are archived. */
  function deleteAccount(id) {
    if (L.accountUsed(data, id)) return false;
    data.accounts = data.accounts.filter((a) => a.id !== id);
    if (data.settings.lastAccountId === id) data.settings.lastAccountId = '';
    return save();
  }

  function saveTransfer(tr) {
    const i = data.transfers.findIndex((t) => t.id === tr.id);
    if (i < 0) data.transfers.push(tr);
    else data.transfers[i] = tr;
    return save();
  }

  function deleteTransfer(id) {
    data.transfers = data.transfers.filter((t) => t.id !== id);
    return save();
  }

  /** Goals only mark money, so deleting one never changes a balance. */
  function saveGoal(goal) {
    const i = data.goals.findIndex((g) => g.id === goal.id);
    if (i < 0) data.goals.push(goal);
    else data.goals[i] = goal;
    return save();
  }

  function deleteGoal(id) {
    data.goals = data.goals.filter((g) => g.id !== id);
    return save();
  }

  function saveTemplate(tpl) {
    const i = data.templates.findIndex((t) => t.id === tpl.id);
    if (i < 0) data.templates.push(tpl);
    else data.templates[i] = tpl;
    return save();
  }

  function deleteTemplate(id) {
    data.templates = data.templates.filter((t) => t.id !== id);
    return save();
  }

  function saveDebt(debt) {
    const i = data.debts.findIndex((x) => x.id === debt.id);
    if (i < 0) data.debts.push(debt);
    else data.debts[i] = debt;
    return save();
  }

  function deleteDebt(id) {
    data.debts = data.debts.filter((x) => x.id !== id);
    return save();
  }

  /** Replaces everything. If the new data cannot be written, the old data stays exactly as it was (and false is returned). */
  function replaceAll(obj) {
    const next = L.validateData(obj);
    const before = data;
    data = next;
    if (save()) return true;
    data = before;
    return false;
  }

  /** Keeps the current data as "before the restore" (one step back). */
  function savePrev() {
    try {
      g.localStorage.setItem(PREV_KEY, JSON.stringify(data));
      return true;
    } catch (e) {
      return false;
    }
  }
  const hasPrev = () => {
    try {
      return !!g.localStorage.getItem(PREV_KEY);
    } catch (e) {
      return false;
    }
  };
  /** Goes back to the data from before the last restore; what is there now becomes the new "one step back". */
  function swapPrev() {
    try {
      const raw = g.localStorage.getItem(PREV_KEY);
      if (!raw) return false;
      const target = L.validateData(JSON.parse(raw));
      const now = JSON.stringify(data);
      if (!replaceAll(target)) return false;
      g.localStorage.setItem(PREV_KEY, now);
      return true;
    } catch (e) {
      return false;
    }
  }

  function wipe() {
    data = defaults();
    try {
      g.localStorage.removeItem(PREV_KEY); // "delete all data" must really delete everything
    } catch (e) {
      /* ignore */
    }
    return save();
  }

  const isCategoryUsed = (id) => data.transactions.some((t) => t.categoryId === id);

  g.Store = { init, get, save, cat, uid, savePost, deletePost, saveAccount, deleteAccount, saveTransfer, deleteTransfer, saveGoal, deleteGoal, saveTemplate, deleteTemplate, saveDebt, deleteDebt, replaceAll, savePrev, hasPrev, swapPrev, wipe, isCategoryUsed, KEY };
})(typeof window !== 'undefined' ? window : globalThis);
