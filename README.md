# Калита (Kalita)

**RU** · [EN below](#english)

Бесплатный трекер доходов и расходов для телефона. Работает без интернета, без аккаунтов и рекламы, все данные хранятся только на твоём устройстве. Это сайт-приложение (PWA): открываешь ссылку в Chrome на Android, жмёшь «Установить приложение» — и оно живёт на главном экране как обычное.

## Что умеет

- **Доход одним постом:** несколько строк в одной записи (ставка, чаевые, допы, фриланс, больничный, отпуск...). В статистике каждая строка идёт в свою категорию.
- **Три способа ввести доход:** просто сумма, часы × ставка, дни × ставка. Ставка запоминается для каждой категории. При желании рядом пишутся отработанные часы, а в статистике видно, сколько вышло за месяц.
- **Дата и время** записи: подставляется текущее, можно поменять.
- **Калькулятор** прямо в поле суммы (`120+45,5`), **шаблоны** частых записей и **«Повторить»** для прошлой записи.
- **Комментарий** к каждой строке (необязательный). Можно записать только чаевые, без рабочего дня.
- **Свои категории** дохода и расходов: название, иконка, цвет, порядок. Ненужную категорию можно скрыть, старые записи сохранятся.
- **Валюты:** основная (по умолчанию грн) + набор европейских валют и любые свои; выбор другой валюты прямо в форме (иконка в уголке). Для другой валюты вводишь курс (он запоминается) или берёшь официальный курс на дату записи кнопкой: в настройках выбирается страна (Украина, Польша, еврозона и Европа по ЕЦБ, Норвегия, Грузия, Беларусь) или «не брать из интернета».
- **Кошелёк и счета:** баланс, график по датам, несколько счетов (ходовые и накопительные, в разных валютах) и переводы между ними. Перевод не считается ни доходом, ни расходом.
- **Планы** (включаются в настройках): список покупок, регулярные платежи с напоминанием, долги (мне должны / я должен), коммуналка по счётчикам.
- **Подарки:** то, что досталось бесплатно, можно отметить и потом посмотреть, что и от кого. В расходы и баланс это не входит.
- **Цели накоплений:** отложи часть денег на счёте на покупку, смотри прогресс, «свободно» и сколько откладывать в месяц к сроку.
- **Статистика** по календарному месяцу: доход, расход, остаток, диаграммы по категориям, график по дням и сравнение с другим месяцем.
- **Лимит трат на месяц:** ничего не блокирует, только напоминает о превышении и даёт оставить пометку «почему».
- **Экспорт в CSV** (открывается в Excel), **резервная копия и восстановление** одним файлом (JSON; если к записям приложены фото, то ZIP-архив с фото). Копию можно добавить к своим записям, ничего не заменяя, а в Chrome на Android ещё и отправить в другое приложение. Раз в месяц приложение напоминает сделать копию (можно отключить или добавить повторяющееся событие в календарь телефона).
- Интерфейс: русский, украинский, английский, польский, немецкий, испанский, французский. Светлая и тёмная тема (по настройке телефона или вручную).

## Как выложить на GitHub Pages (бесплатно)

1. Создай репозиторий на GitHub и загрузи в него все файлы из этой папки (так, чтобы `index.html` лежал в корне репозитория).
2. В репозитории: **Settings → Pages → Build and deployment → Deploy from a branch → `main` / `(root)` → Save**.
3. Через минуту-две сайт будет по адресу `https://<твой-ник>.github.io/<репозиторий>/`.
4. Открой этот адрес на телефоне в Chrome → меню ⋮ → **«Установить приложение»** (или «Добавить на главный экран»).

Для проверки на компьютере: `python3 -m http.server 8000` в этой папке и открыть `http://localhost:8000`.

## Важно знать

- К строке записи можно приложить до 5 фото (чек, покупка). Фото (и к переводу тоже, например квитанция из обменника) уменьшаются, из них стираются метаданные (GPS, модель телефона), хранятся только на устройстве и никуда не отправляются. Файл резервной копии с фото содержит личные данные: не пересылай его посторонним.
- Данные лежат в браузере **на этом телефоне**. Если очистить данные сайта в Chrome или переехать на другой адрес, они пропадут. Делай резервную копию (Настройки → Резервная копия) время от времени.
- Если у приложения сменится адрес (например, переименуешь репозиторий), данные со старого адреса сами не перенесутся: сделай копию там и восстанови здесь.
- Новая версия приложения подхватывается со второго запуска после обновления файлов (так работает офлайн-кэш).
- Суммы в статистике считаются по курсу, который ты сам вводишь при записи.

## Разработка

Без сборки и зависимостей: обычные HTML/CSS/JS.

```
index.html          точка входа
css/style.css       стили
js/logic.js         чистая логика (суммы, месяцы, CSV, проверка импорта)
js/i18n.js          переводы (чтобы добавить язык, скопируй блок `en`)
js/store.js         хранилище (localStorage)
js/ui/              интерфейс: по файлу на экран (журнал, форма, статистика, кошелёк, счета, цели, настройки…)
js/devtools.js       панель разработчика: жёлтая кнопка ТЕСТ с демо-данными (только на localhost, file:// или с ?test=1)
sw.js               офлайн-кэш
tests/logic.test.js тесты логики: node tests/logic.test.js
tests/e2e_test.py   сквозной тест в браузере (Python + Playwright)
```

Сквозной тест: `pip install playwright && playwright install chromium`, затем в папке проекта `python3 -m http.server 8765` и в другом окне `python3 tests/e2e_test.py`.

## Лицензия

MIT, см. `LICENSE`.

---

## English

A free income and expense tracker for your phone. Works offline, no sign-up, no ads; all data stays on your device. It is a PWA: open the link in Chrome on Android and tap "Install app".

**Features:** several income lines in one entry (wage, tips, extras, freelance, sick leave, vacation...), each counted in its own category; amount, hours × rate or days × rate entry; date and time of day; a calculator in amount fields, templates and repeating an entry; optional notes; fully custom categories (name, icon, color, order); per-entry currency with your own exchange rate, or the official rate for the entry date at the press of a button, from the central bank of the country you choose (Ukraine, Poland, the ECB, Norway, Georgia, Belarus; the only network request the app makes: currency and date, nothing else), or nothing from the internet at all; search and filter over all months; monthly stats with charts and hours worked, a by-day chart and a comparison with another month; a wallet tab with your balance (with a hide-amounts eye), an opening balance, a tappable balance-over-time chart with a choice of period, income/expense bars per month and all-time statistics by category; several accounts (everyday and savings, each with its own currency) with transfers that count as neither income nor expense; savings goals that set aside part of an account, with progress and a monthly amount for a deadline; an optional Plans tab with a shopping list, regular payments, debts and utility meters; a record of gifts (things you got for free, kept out of your expenses); a keyboard guide; a soft monthly spending limit that reminds but never blocks; CSV export (Excel); optional photos on entry lines (shrunk, metadata removed, stored only on the device); backup and restore as JSON, or as a ZIP when there are photos (a backup can also be added to the existing records, or sent to another app where the browser allows it), with a monthly reminder (optionally a repeating calendar event); Russian, Ukrainian and English UI, light and dark theme (follows the phone or set by hand).

**Publish for free:** put all files in a GitHub repo (with `index.html` in the root), then *Settings → Pages → Deploy from a branch → main / root*. Open the resulting `https://<user>.github.io/<repo>/` on your phone in Chrome → menu → *Install app*.

**Good to know:** data lives in the browser on that device, so clear site data or change the URL and it is gone. Make backups (Settings → Backup). To add a language, copy the `en` block in `js/i18n.js`, translate it and add it to `LANGS`.

License: MIT.
