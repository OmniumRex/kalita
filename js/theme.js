/* Калита (Kalita): applies the chosen colour theme before the page is painted (no flash of the wrong theme).
   The app keeps a copy of the setting under its own small key, so this file does not have to read all the data. */
(function () {
  try {
    var t = localStorage.getItem('moneylog.theme');
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  } catch (e) {
    /* storage blocked: the system theme is used */
  }
})();
