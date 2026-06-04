# Маркетинг РНП — Полная документация проекта

> Инструмент для маркетолога: воронки продаж, каналы трафика, план/факт по дням и неделям, дашборды, графики.  
> Telegram-канал: [t.me/Russian_Anonymous_Marketing](https://t.me/Russian_Anonymous_Marketing)  
> Поддержать автора: [donatty.com/evgeniybakardi](https://donatty.com/evgeniybakardi)

---

## Стек технологий

| Слой | Технология |
|------|-----------|
| Фронтенд | Vanilla JS ES2022, без фреймворков, без сборщика, без npm-зависимостей |
| Стили | CSS custom properties, Google Fonts (Inter, Cinzel, JetBrains Mono, Caveat) |
| Хранилище | `localStorage` — все данные и пароли живут в браузере пользователя |
| Сервер (dev) | Node.js встроенный `http` (server.js) — только для локального запуска |
| Деплой | Любой статический хостинг: Netlify, Vercel, GitHub Pages, Cloudflare Pages |

> **Нет бэкенда, нет БД, нет API.** Данные хранятся только в localStorage конкретного браузера.

---

## Структура файлов

```
marketing-rnp-app/
├── index.html           # Точка входа — подключает шрифты, styles.css, app.js
├── app.js               # Вся логика (~1390 строк), один файл, без модулей
├── styles.css           # Все стили (~940 строк), CSS custom properties
├── server.js            # Dev-сервер (Node http, PORT=3030 по умолчанию)
├── package.json         # scripts: start (node server.js), check (синтакс-чек)
├── app.js.bak           # Резервная копия app.js (вручную)
├── styles.css.bak       # Резервная копия styles.css (вручную)
└── assets/
    ├── login-banner.png     # Баннер экрана входа/регистрации (1448×1086px, aspect 1.334:1)
    ├── menu-banner.png      # Баннер главного меню (1448×1086px, фэнтезийный стиль)
    ├── dashboard-bg.png     # Фон страницы воронок (фэнтезийная карта)
    ├── basilisk.gif         # Гифка базилиска — пасхальное яйцо (100px высота)
    ├── cat.png              # Фолбэк если basilisk.gif не загрузился
    ├── q1.png               # Полоска с иконками конверта (верх) и замка (низ) для форм входа
    ├── q2.png               # Не используется в коде (зарезервировано)
    ├── q3.png               # Не используется в коде (зарезервировано)
    ├── q4.png               # Не используется в коде (зарезервировано)
    ├── q5.png               # Не используется в коде (зарезервировано)
    ├── q6.png               # Кнопка "Создать аккаунт" — поверх нарисованного текста на баннере
    ├── q7.png               # Зарезервировано
    ├── meme-1.png           # Мем для базилиска (клик по нему)
    ├── meme-2.png           # ...
    ├── meme-3.png
    ├── meme-4.png
    ├── meme-5.png
    ├── meme-6.png
    ├── meme-7.png           # Всего 7 мемов, рандом 1–7 при клике
    ├── icon1.jpg            # Фэнтезийная иконка для метрики budget
    ├── icon2png.png         # Фэнтезийная иконка для leads
    ├── icon3.png            # Фэнтезийная иконка для impressions
    ├── icon4.png            # Фэнтезийная иконка для clicks
    ├── icon5.png            # Фэнтезийная иконка для sales_sum
    ├── icon6.png            # Фэнтезийная иконка для sales_count
    ├── icon7.png            # Фэнтезийная иконка для avg_check
    ├── icon8.png            # Фэнтезийная иконка для romi
    ├── fondinam.png         # Фон секции с динамическим графиком (фэнтезийный)
    ├── bg-castle-bottom.jpg # Фоновые изображения (не используются активно в коде)
    ├── bg-castle-top.jpg
    ├── character.png
    ├── dog.png
    └── (другие арт-ресурсы)
```

---

## Запуск локально

```bash
cd marketing-rnp-app
node server.js
# → http://localhost:3030
```

Другой порт:
```bash
PORT=8080 node server.js
```

Синтакс-чек JS без запуска:
```bash
npm run check
```

---

## Деплой

Приложение — чистый статик. `server.js` нужен только для dev.

### Netlify (самый простой)
1. [netlify.com](https://netlify.com) → "Add new site" → "Deploy manually"
2. Перетащи папку `marketing-rnp-app/` в браузер
3. Готово — получишь URL вида `https://random-name.netlify.app`

### GitHub Pages
```bash
git init && git add . && git commit -m "init"
git remote add origin https://github.com/ВАШ_ЛОГИН/marketing-rnp-app.git
git push -u origin main
# Settings → Pages → Source → main / root
```

### Vercel
```bash
npm install -g vercel && vercel --prod
# Фреймворк: Other, root dir: .
```

### VPS + nginx
```bash
pm2 start server.js --name mrp && pm2 save
# nginx proxy_pass http://localhost:3030
```

### Docker
```dockerfile
FROM node:22-alpine
WORKDIR /app
COPY . .
EXPOSE 3030
CMD ["node", "server.js"]
```

---

## Архитектура: index.html

Минимальный файл. Подключает:
- Google Fonts: `Caveat` (рукописный), `Cinzel` (заголовки, фэнтезийный), `Inter` (интерфейс), `JetBrains Mono` (числа)
- `styles.css`
- `app.js`
- Единственный DOM-элемент: `<div id="app"></div>` — в него app.js пишет весь HTML

---

## Архитектура: app.js

Один файл, без модулей, без импортов. Секции разделены комментариями `// ─── Название ───`.

### Раздел: Constants (строки 50–87)

```js
USER_KEY    = 'mrp:user'       // ключ текущего пользователя в localStorage
STORAGE_VER = 'mrp:v4'         // версия хранилища данных
```

**Массив METRICS** — все 13 метрик, каждая объект:
```js
{ key, emoji, label, fmt, manual, lowerBetter }
```

| key | emoji | fmt | manual | lowerBetter |
|-----|-------|-----|--------|-------------|
| budget | 💰 | money | true | 'window' (±20%) |
| leads | 🎯 | int | true | false |
| impressions | 👁 | int | true | false |
| clicks | 👆 | int | true | false |
| ctr | 📊 | pct | false | false |
| cpm | 💸 | money2 | false | true |
| cpc | 🖱 | money2 | false | true |
| cr | 🔄 | pct | false | false |
| cpl | 🏷 | money2 | false | true |
| sales_count | 🛒 | int | true | false |
| sales_sum | 💵 | money | true | false |
| avg_check | 🧾 | money2 | false | false |
| romi | 📈 | pct | false | false |

**MANUAL** — фильтр METRICS где `manual: true` (вводятся пользователем вручную).

**METRIC_ICONS** — маппинг key → путь к файлу иконки (для фэнтезийного режима).

**Цветовые палитры:**
- `CH_COLORS` — 8 цветов для каналов трафика (оранжевый, бирюзовый, фиолетовый...)
- `FN_COLORS` — 8 цветов для воронок (красный, синий, зелёный, фиолетовый...)

---

### Раздел: User management (строки 90–107)

```js
currentUser()          // возвращает имя из localStorage[USER_KEY] или null
setUser(name)          // сохраняет имя в localStorage[USER_KEY]
logoutUser()           // удаляет USER_KEY из localStorage
dataKey()              // возвращает 'mrp:v4:ИМЯ' — ключ данных текущего юзера
savePwd(name, pwd)     // localStorage['mrp:pwd:ИМЯ'] = пароль
checkPwd(name, pwd)    // сравнивает пароль с сохранённым
hasPwd(name)           // есть ли пароль для данного имени
listUsers()            // все пользователи у которых есть данные mrp:v4:*
```

**Система паролей:** пароли хранятся в открытом виде в localStorage. Это не безопасно для production — нужно добавить хеширование (bcrypt или хотя бы SHA-256 через crypto.subtle).

**Ключи в localStorage:**
- `mrp:user` — имя текущего залогиненного пользователя
- `mrp:v4:ИМЯ` — данные воронок пользователя (JSON)
- `mrp:pwd:ИМЯ` — пароль пользователя (plain text)

---

### Раздел: State (строки 111–128)

Единственный объект состояния. Мутируется напрямую, render() перечитывает его:

```js
const state = {
  view:           'menu',       // 'menu' | 'dashboard' | 'funnel' — текущий экран
  activeFunnelId: null,         // id открытой воронки
  modal:          null,         // null | 'add-funnel' | 'edit-funnel' | 'add-channel' | 'edit-channel' | 'add-facts'
  editingId:      null,         // id редактируемой воронки или канала
  selectedColor:  null,         // выбранный цвет в color picker
  entryDate:      todayISO(),   // дата для модала "Внести данные"
  entryChannelId: null,         // id канала для фокусного ввода данных
  selectedMonth:  'YYYY-MM',    // текущий месяц для воронки
  activeWeekIdx:  0,            // индекс развёрнутой недели в таблице
  chartMetric:    'cpl',        // метрика для линейного графика
  annualMetric:   'leads',      // метрика для годового графика
  toast:          null,         // текст тоста или null
  toastTimer:     null,         // ID таймера тоста
  yearPickerOpen: false,        // открыт ли выпадающий список выбора года
  iconMode:       true,         // true = фэнтезийные иконки в KPI-карточках (по умолчанию включено)
  loginTab:       'register',   // 'login' | 'register' — начальный таб (по умолчанию регистрация)
}
```

**Важно:** при logout `state.view` остаётся 'dashboard' и `state.loginTab` сбрасывается в 'login'.
При загрузке: если `currentUser()` вернул имя — `state.view = 'menu'`, иначе `'dashboard'` (но render показывает login если нет юзера).

---

### Раздел: Data (строки 132–166)

```js
loadData()           // читает localStorage[dataKey()], мигрирует из mrp:v3/mrp:v4
saveData(d)          // JSON.stringify и сохраняет
getData()            // = loadData()
getFunnel(id)        // getData().funnels.find(f => f.id === id)
getChannel(fid,cid)  // getFunnel(fid)?.channels?.find(c => c.id === cid)
```

**Миграция:** при первом входе ищет старые ключи `mrp:v4` (без имени) и `mrp:v3`, переносит данные в `mrp:v4:ИМЯ`.

**Структура хранилища** (ключ `mrp:v4:ИМЯ_ПОЛЬЗОВАТЕЛЯ`):
```json
{
  "funnels": [
    {
      "id": "uuid-v4",
      "name": "Январь · Instagram",
      "color": "#c0392b",
      "createdAt": "ISO-дата",
      "channels": [
        {
          "id": "uuid-v4",
          "name": "Instagram Reels",
          "color": "#ff6b35",
          "plan": {
            "budget": 50000,
            "leads": 100,
            "impressions": 500000,
            "clicks": 5000,
            "sales_count": 20,
            "sales_sum": 200000
          },
          "facts": {
            "2026-01-15": {
              "budget": 2000,
              "leads": 5,
              "impressions": 20000,
              "clicks": 200,
              "sales_count": 1,
              "sales_sum": 10000
            }
          },
          "createdAt": "ISO-дата"
        }
      ]
    }
  ]
}
```

---

### Раздел: Metric helpers (строки 170–229)

```js
computeMetrics(raw)           // принимает объект MANUAL-полей, возвращает все 13 метрик
sumRaw(channel, from, to)     // суммирует факты канала за диапазон дат
sumAllChannels(chs, from, to) // суммирует факты всех каналов
sumAllPlans(chs)              // суммирует планы всех каналов
achievePct(fact, plan)        // fact/plan*100 или null если план=0
pctClass(pct, lb)             // возвращает 'good'|'ok'|'bad'|'neutral' по порогам
badgeClass(c)                 // CSS класс для бейджа: badge-good, badge-ok...
```

**Пороги pctClass:**
- `lowerBetter=false`: good ≥ 100%, ok ≥ 75%, bad < 75%
- `lowerBetter=true`: good ≤ 90%, ok ≤ 115%, bad > 115%
- `lowerBetter='window'` (бюджет): good 90–110%, ok 80–120%, bad остальное

---

### Раздел: Render functions

#### renderLoginPage() — Экран входа/регистрации

Баннерный экран. `lb-box` сохраняет пропорции 1448:1086 через CSS `min()`.  
Все элементы формы — абсолютно позиционированные overlays поверх баннера.

**Элементы поверх login-banner.png:**

| CSS класс | Позиция | Что делает |
|-----------|---------|------------|
| `.lb-tab-login` | top:1.5%, left:68%, w:12%, h:5.5% | Прозрачная кнопка → `tab-login` |
| `.lb-tab-reg` | top:1.5%, left:80.5%, w:15%, h:5.5% | Прозрачная кнопка → `tab-register` |
| `.lb-q1-envelope` | top:9.5%, left:68%, w:27%, h:8% | q1.png обрезан сверху (конверт-иконка) |
| `.lb-q1-lock` | top:18%, left:68%, w:27%, h:8% | q1.png обрезан снизу (замок-иконка) |
| `.lb-name-input` | top:12.5%, left:74%, w:17%, h:4% | Прозрачный input имени |
| `.lb-password-input` | top:19.5%, left:74%, w:17%, h:4% | Прозрачный input пароля |
| `.lb-btn-login` | top:31%, left:68%, w:27%, h:7% | Прозрачная кнопка "Войти" → `do-login` (в login-режиме) или `tab-login` (в reg-режиме) |
| `.lb-btn-create` | top:41%, left:68%, w:27%, h:4% | q6.png "Создать аккаунт" → `tab-register` (в login-режиме) или `do-register` (в reg-режиме) |
| `.lb-tg` | top:81%, left:29%, w:41%, h:9.5% | Ссылка на Telegram-канал |

**Режимы** (`state.loginTab`):
- `'login'`: placeholder "Твоё имя...", кнопка Войти = `do-login`, кнопка Создать = `tab-register`
- `'register'`: placeholder "Придумай имя...", кнопка Войти = `tab-login` (назад), кнопка Создать = `do-register`

**По умолчанию** при загрузке показывается режим `'register'`.

#### renderMenuPage() — Главное меню

Баннер menu-banner.png с 5 прозрачными кнопками `.mn-btn` поверх нарисованных элементов:

| CSS класс | Позиция | Действие |
|-----------|---------|---------|
| `.mn-btn-1` | top:1%, h:17% | `menu-new-funnel` — создать воронку и перейти на dashboard |
| `.mn-btn-2` | top:20%, h:17% | `menu-dashboards` — перейти на список воронок |
| `.mn-btn-3` | top:39%, h:17% | `<a>` → donatty.com (внешняя ссылка, поддержать автора) |
| `.mn-btn-4` | top:57.5%, h:18% | `<a>` → t.me/Russian_Anonymous_Marketing |
| `.mn-btn-5` | top:77%, h:16% | `logout` — выйти из аккаунта |

Все кнопки `left:47%, width:52%` — правая половина баннера.

#### renderDashboard() — Список воронок

Показывает сетку карточек воронок (`funnels-grid`). Если воронок нет — `empty-state`.  
Карточка `renderFunnelCard(f)` — показывает название, месяц, KPI по бюджету и лидам (план vs факт).  
Фон: `dashboard-bg.png` (CSS класс `body.app-light.view-dashboard`).

#### renderFunnelView() — Детали воронки

Основной рабочий экран. Состоит из:
1. Заголовок с кнопками (все зелёные `btn-entry`): "✏️ Настройки", "+ Канал", "📥 Внести данные"
2. `renderMonthNav(mk)` — навигация по месяцам (◀ месяц год ▶) + dropdown выбора года
3. `renderKpiRow(chs, mk)` — 8 KPI-карточек (бюджет, лиды, показы, клики, продажи сумма/кол-во, средний чек, ROMI) + кнопка переключения иконок
4. `renderPaceSection(chs, mk)` — прогресс-бары темпа выполнения плана с маркером "где должны быть"
5. `renderWeekCards(weeks, chs, mk)` — карточки недель с dot-индикаторами дней
6. Таблица план/факт `renderFunnelTable()` — sticky-заголовки, группы по каналам, синхронный горизонтальный скролл
7. `renderChartSection()` — линейный SVG-график по дням
8. `renderAnnualSection()` — столбчатый SVG-график по месяцам года

**Переключение иконок** (`state.iconMode`):
- `false` — стандартные emoji в KPI-карточках
- `true` — фэнтезийные картинки из assets/icon*.png (по умолчанию `true`)

#### renderPaceSection() — Темп выполнения

Показывает 6 метрик: бюджет, лиды, сумма продаж, кол-во продаж, средний чек, ROMI.

**Логика маркера:**
- `linear: true` — ожидаемый темп пропорционален прошедшим дням месяца
- `linear: false` — для avg_check и romi ожидается 100% выполнения в любой день
- `window: true` — для бюджета: допустимо отклонение ±20% от ожидаемого

**Статусы:** `ahead` (зелёный), `ok` (жёлтый), `behind` (красный), `neutral` (серый)

#### renderFunnelTable() — Таблица план/факт

Структура таблицы:
```
[Метрика] | [Месяц: план | факт | %] | [Нед.1 план/факт/%] | ... | [Дн.1 план/факт/%] | ...
```

- Итоговая строка сводная (все каналы суммарно)
- Затем блок каждого канала с кнопками ✏️ План (зелёный), 📥 Данные (зелёный), 🗑 (красный)
- Синхронный горизонтальный скролл всех блоков через `syncScrollGroups()`
- Клик по ячейке дня → открывает модал "Внести данные" для этой даты

#### Графики (SVG, чистый JavaScript)

**Линейный график** (`renderLineChart`):
- SVG viewBox 900×260
- Линии по дням, несколько каналов с разными цветами
- Клик по точке → тост с данными
- Переключение метрики через `state.chartMetric` (8 вариантов)

**Годовой график** (`renderAnnualChart`):
- SVG viewBox 900×220
- Столбчатый по месяцам, текущий месяц выделен оранжевым
- Пунктирная линия плана
- Переключение метрики через `state.annualMetric` (8 вариантов)

---

### Раздел: Modals

Все модалы рендерятся через `modalShell(title, body, footer)` внутри `<div class="modal-overlay">`.  
Закрытие: `data-action="close-modal"`, клик на overlay, или submit.

| Модал | state.modal | Кнопка сохранения |
|-------|------------|-------------------|
| Новая воронка | `'add-funnel'` | `submit-funnel` → зелёная |
| Настройки воронки | `'edit-funnel'` | `submit-edit-funnel` → зелёная |
| Добавить канал | `'add-channel'` | `submit-channel` → зелёная |
| Редактировать канал | `'edit-channel'` | `submit-edit-channel` → зелёная |
| Внести данные | `'add-facts'` | `submit-facts` → зелёная |

**Модал "Внести данные"** поддерживает фокус на конкретном канале (`state.entryChannelId`) — остальные каналы скрыты.  
Смена даты в поле input[type=date] → `state.entryDate` меняется через `change` listener.

---

### Раздел: dispatch() — все data-action

Единственный обработчик кликов через делегирование: `document.addEventListener('click', ...)`.

| action | Что делает |
|--------|-----------|
| `tab-login` | `state.loginTab='login'; render()` |
| `tab-register` | `state.loginTab='register'; render()` |
| `do-login` | Проверяет пароль, setUser, navigate('menu') |
| `do-register` | Проверяет уникальность имени, savePwd, setUser, navigate('menu') |
| `logout` | logoutUser, loginTab='login', render() |
| `go-dashboard` | navigate('dashboard') |
| `go-menu` | navigate('menu') |
| `back` | navigate('dashboard') |
| `open-funnel` | navigate('funnel', id) |
| `menu-new-funnel` | Проверяет лимит 12 воронок, открывает add-funnel modal |
| `menu-dashboards` | navigate('dashboard') |
| `open-add-funnel` | openModal('add-funnel') |
| `open-edit-funnel` | state.editingId=id, openModal('edit-funnel') |
| `open-add-channel` | openModal('add-channel') |
| `open-edit-channel` | state.editingId=id, openModal('edit-channel') |
| `open-add-facts` | state.entryDate=today, state.entryChannelId=?, openModal('add-facts') |
| `facts-show-all` | state.entryChannelId=null, render() |
| `close-modal` | closeModal() |
| `overlay-close` | closeModal() если клик точно на overlay |
| `click-day` | state.entryDate=date, openModal('add-facts') |
| `prev-month` | prevMonthKey, activeWeekIdx=0, render() |
| `next-month` | nextMonthKey, activeWeekIdx=0, render() |
| `toggle-year-picker` | state.yearPickerOpen=!, render(), scroll to active |
| `pick-year` | state.selectedMonth=year-MM, render() |
| `toggle-icon-mode` | state.iconMode=!, render() |
| `set-week` | state.activeWeekIdx=idx, render() |
| `set-chart-metric` | state.chartMetric=metric, render() |
| `set-annual-metric` | state.annualMetric=metric, render() |
| `chart-bar-click` | showToast(месяц: значение) |
| `chart-dot-click` | showToast(дата · канал: значение) |
| `basilisk-click` | showMeme() |
| `pick-color` | state.selectedColor=c, обновляет hidden input и swatches |
| `submit-funnel` | submitAddFunnel() |
| `submit-edit-funnel` | submitEditFunnel() |
| `submit-channel` | submitAddChannel() |
| `submit-edit-channel` | submitEditChannel() |
| `submit-facts` | submitFacts() |
| `confirm-delete-funnel` | confirm() → deleteFunnel(id) |
| `confirm-delete-channel` | confirm() → deleteChannel(fid, id) |

**Enter на login-name-input** → `doLogin()` (через keydown listener).

---

### Раздел: Базилиск — пасхальное яйцо

`setupBasilisk()` — вызывается один раз при загрузке. Создаёт `<div id="basilisk">` и добавляет в `document.body`.

**Поведение:**
- Виден ТОЛЬКО на экране воронки (`body.view-funnel`)
- Первый запуск через 4 секунды, затем каждые 60 секунд
- Анимация через `requestAnimationFrame` (не CSS) — бежит от края до края экрана за 5.5 секунды
- Чередует направление: сначала левое→правое, потом правое→левое
- Зеркально отражается при изменении направления (`scaleX(-1)`)
- При клике → `showMeme()` — показывает случайный мем

**showMeme():**
- Выбирает случайный номер от 1 до 7: `Math.floor(Math.random() * 7) + 1`
- Загружает `assets/meme-N.png`
- При ошибке загрузки — показывает placeholder с текстом
- Клик на overlay — закрывает мем

---

## Архитектура: styles.css

### CSS переменные (`:root`)

Тёмная тема (по умолчанию):
- `--bg: #07101e` — фон страницы
- `--surface: #0d1528` — поверхность карточек
- `--s2: #111e32`, `--s3: #18263e` — вложенные поверхности
- `--border: rgba(139,105,20,.28)` — обводка (золотистая)
- `--ink: #e8d5a3` — основной текст (пергаментный)
- `--ink2: #b09a6a` — вторичный текст
- `--gold: #c9a227`, `--gold-d: #8b6914` — золотой акцент
- `--burg: #7a1515`, `--burg-d: #5c0f0f` — бордовый (кнопки)

Светлая тема (`body.app-light` — активна на экранах dashboard и funnel):
- Переопределяет все переменные на светлые значения

### Ключевые компоненты CSS

**Кнопки:**
- `.btn` — базовый стиль: 38px высота, Cinzel шрифт
- `.btn-primary` — бордовый (burg) градиент, используется редко
- `.btn-entry` — зелёный (#1a6b3a → #145228), зелёная обводка #22c55e — ОСНОВНАЯ кнопка действий
- `.btn-ghost` — прозрачный, светлая обводка
- `.btn-danger` — красный, для удаления
- `.btn-sm` — высота 30px, `.btn-xs` — высота 24px

**Экран входа (lb-*):**
- `.lb-wrap` — 100vw × 100vh, flex center, тёмный фон
- `.lb-box` — пропорциональный контейнер: `width: min(100vw, calc(100vh * 1448/1086)); height: min(100vh, calc(100vw * 1086/1448))`
- `.lb-img` — `object-fit: fill` (заполняет lb-box целиком)
- `.lb-q1` — полоска с иконкой, `object-fit: cover`
- `.lb-q1-envelope` — `object-position: 0% 13%` (верхняя часть q1.png)
- `.lb-q1-lock` — `object-position: 0% 87%` (нижняя часть q1.png)
- `.lb-name-input`, `.lb-password-input` — прозрачные, без border, цвет #2d1606
- `.lb-tab` — прозрачные кнопки без стилей
- `.lb-action-btn` — базовый стиль для кнопок действий
- `.lb-btn-login` — прозрачная зона над нарисованной кнопкой "Войти"
- `.lb-btn-create` — q6.png поверх нарисованного "Создать аккаунт"
- `.lb-action-img` — `object-fit: fill; width:100%; height:100%`
- `.lb-tg` — кликабельная зона над нарисованным ТГ-каналом, с hover-эффектом

**Меню (mn-*):**
- `.mn-wrap` — 100vw × 100vh, с размытым фоном (pseudo-element `::before`)
- `.mn-box` — те же пропорции что lb-box
- `.mn-btn` — `left:47%; width:52%`, прозрачный, с hover золотым свечением

**Базилиск:**
- `.basilisk` — `position: fixed; bottom: 48px; left: -200px` (парковка)
- `.basilisk-img` — 100px высота, pointer-events none

**Мем-оверлей:**
- `.meme-overlay` — `position: fixed; inset: 0; z-index: 9999`
- `.meme-img` — `max-width: 88vw; max-height: 82vh`

**Кнопки в строках каналов:**
- `.ch-btn` — зелёный стиль (как btn-entry, 11px)
- `.ch-btn.ch-btn-del` — красный стиль для кнопки удаления 🗑

**Анимации:**
- `@keyframes shake` — для валидации (трясёт input при ошибке)
- `@keyframes fadeIn` — появление modal overlay
- `@keyframes slideUp` — появление modal
- `@keyframes toastIn` — появление тоста
- `@keyframes meme-fade` — появление мем-оверлея
- `@keyframes meme-pop` — поп-анимация мема (scale + rotate)

---

## Экраны — подробно

### Экран 1: Вход / Регистрация

**URL:** `/` (без параметров)  
**Условие:** `currentUser() === null`  
**По умолчанию:** открывается в режиме регистрации (`state.loginTab = 'register'`)

Два режима переключаются табами:
- **Регистрация:** проверяет что имя свободно (`hasPwd`), сохраняет пароль, заходит в систему
- **Вход:** проверяет пароль если он был задан при регистрации, заходит в систему

После успешного входа/регистрации → `navigate('menu')`.

### Экран 2: Главное меню

**Условие:** `currentUser() !== null && state.view === 'menu'`  
Баннер с 5 нарисованными кнопками, поверх каждой прозрачный overlay.  
Тёмная тема (`body` без классов app-light/view-*).

### Экран 3: Список воронок

**Условие:** `state.view === 'dashboard'`  
Светлая тема (`body.app-light.view-dashboard`) + фон dashboard-bg.png.  
Топбар с навигацией (ТГ канал, Поддержать, 🏠 Меню, имя пользователя, Выйти).

### Экран 4: Детали воронки

**Условие:** `state.view === 'funnel' && state.activeFunnelId !== null`  
Светлая тема (`body.app-light.view-funnel`).  
Полноценный дашборд с таблицей, графиками, темпом выполнения.

---

## Лимиты и ограничения

- **12 воронок** на пользователя (проверяется в dispatch и submitAddFunnel)
- **Неограниченные каналы** в воронке
- **Нет синхронизации** — данные только в localStorage текущего браузера
- **При очистке браузера** все данные, аккаунты и пароли пропадают
- **Пароли в plain text** — не подходит для серьёзного production без хеширования

---

## TODO / Что допиливать

### Высокий приоритет
- [ ] **Позиция q6 (Создать аккаунт)** — `top:41%` — может потребоваться подстройка под конкретный размер экрана. Изменить в `.lb-btn-create` в styles.css
- [ ] **Позиция q6 (Войти)** — `top:31%` — текущее положение, проверить на разных viewport
- [ ] **Пароли** — заменить plain text хранение на `crypto.subtle.digest('SHA-256', ...)` хотя бы

### Средний приоритет
- [ ] **Базилиск** — сейчас работает только на экране воронки (`view-funnel`). Добавить на dashboard?
- [ ] **Мобильная адаптация топбара** — кнопки переполняют строку на узких экранах
- [ ] **Экспорт данных** — скачать CSV/Excel из таблицы план/факт
- [ ] **Импорт данных** — загрузить CSV с фактическими данными
- [ ] **Фильтрация каналов** в таблице — скрывать/показывать отдельные каналы

### Низкий приоритет
- [ ] **Бэкенд + БД** — заменить localStorage на Supabase / PocketBase / PostgreSQL
- [ ] **Telegram-уведомления** — бот отправляет алерт при отставании от плана
- [ ] **Мультивалюта** — настройка символа валюты
- [ ] **Тёмная тема в рабочей области** — сейчас dashboard/funnel всегда светлые
- [ ] **Несколько пользователей** — показывать switcher аккаунтов на странице входа

---

## Как добавлять новые экраны

1. Создать функцию `renderNewScreen()` возвращающую HTML-строку
2. Добавить значение во `state.view` и условие в `render()`
3. Добавить action в `dispatch()` для навигации к этому экрану
4. Добавить CSS если нужно

Пример:
```js
// В render():
if (state.view === 'settings') {
  document.getElementById('app').innerHTML = renderSettingsPage();
  return;
}

// Новая функция:
function renderSettingsPage() {
  return `<div class="shell">...</div>`;
}

// В dispatch():
case 'go-settings': navigate('settings'); break;
```

## Как добавить новую метрику

1. Добавить объект в массив `METRICS` (строка ~54)
2. Если `manual: true` — она появится в полях плана и ввода фактов автоматически
3. Если `manual: false` — добавить расчёт в `computeMetrics()` (строка ~170)
4. Добавить в `CHART_METRICS` и/или `ANNUAL_METRICS` если нужен на графике
5. Добавить в `renderPaceSection` → `pItems` если нужен темп

## Как добавить новый мем

Положить файл `assets/meme-N.png` и изменить в `showMeme()`:
```js
const n = Math.floor(Math.random() * НОВОЕ_КОЛИЧЕСТВО) + 1;
```

---

## Ссылки

- Telegram-канал: [t.me/Russian_Anonymous_Marketing](https://t.me/Russian_Anonymous_Marketing)
- Поддержать автора: [donatty.com/evgeniybakardi](https://donatty.com/evgeniybakardi)
- Localhost dev: http://localhost:3030
