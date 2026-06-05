'use strict';

/*
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║              МАРКЕТИНГ РНП — app.js                             ║
 * ╚══════════════════════════════════════════════════════════════════╝
 *
 * АРХИТЕКТУРА: Vanilla JS SPA. Никакого фреймворка, никакого сборщика.
 *
 * РЕНДЕР: render() полностью перезаписывает innerHTML при каждом действии.
 *   Поток: клик → dispatch(action) → меняем state/data → render()
 *   Все кнопки используют data-action="..." — один глобальный listener.
 *
 * ХРАНИЛИЩЕ: localStorage
 *   Ключ данных: `mrp:v4:<username>`
 *   Ключ сессии: `mrp:user`
 *   Данные мигрируют из старых ключей (mrp:v3, mrp:v4) при первом входе.
 *
 * ЭКРАНЫ (state.view):
 *   'menu'      → главное меню (средневековый баннер с 5 кнопками)
 *   'dashboard' → список воронок (Маркетинг РНП)
 *   'funnel'    → детали воронки (KPI, темп, таблица, графики)
 *   Вход/выход управляется наличием USER_KEY в localStorage.
 *
 * МЕТРИКИ:
 *   MANUAL (вводятся вручную): budget, leads, impressions, clicks, sales_count, sales_sum
 *   Вычисляемые через computeMetrics(): ctr, cpm, cpc, cr, cpl, avg_check, romi
 *   lowerBetter: false=больше лучше, true=меньше лучше, 'window'=окно ±20% (бюджет)
 *
 * ПЛАН НЕДЕЛИ/ДНЯ:
 *   Декомпозируется пропорционально: планМетрика × (дней_в_отрезке / дней_в_месяце).
 *   Сначала масштабируем все MANUAL-метрики, потом пускаем через computeMetrics() —
 *   это даёт правильные производные (avg_check, romi не ломаются при делении).
 *
 * ТЕМП ВЫПОЛНЕНИЯ (pace):
 *   linear=true  → ожидаемо proportional дням; маркер на шкале показывает "где должны быть"
 *   linear=false → для avg_check и romi целевой темп = 100% в любой день
 *   window=true  → для бюджета: 90–110% = хорошо, 80–120% = ok, остальное = плохо
 *
 * ТЕМЫ:
 *   Тёмная (default): login-экран и menu-экран
 *   Светлая (body.app-light): рабочая область (dashboard + funnel)
 *   body.view-dashboard: дополнительно добавляет фоновое изображение карты
 *
 * ЛИМИТ: 12 воронок на пользователя (проверяется в dispatch и submitAddFunnel)
 */

// ─── Constants ────────────────────────────────────────────────────────────────

const USER_KEY    = 'mrp:user';
const STORAGE_VER = 'mrp:v4';
const APP_CONFIG  = window.RNP_CONFIG || {};
const SUPABASE_URL = APP_CONFIG.SUPABASE_URL || '';
const SUPABASE_ANON_KEY = APP_CONFIG.SUPABASE_ANON_KEY || '';
const SITE_URL = (APP_CONFIG.SITE_URL || window.location.origin).replace(/\/$/, '');
const STORED_AUTH_SEARCH = sessionStorage.getItem('rnp:auth-search') || '';
const STORED_AUTH_HASH = sessionStorage.getItem('rnp:auth-hash') || '';
const INITIAL_AUTH_SEARCH = STORED_AUTH_SEARCH || window.location.search;
const INITIAL_AUTH_HASH = STORED_AUTH_HASH || window.location.hash;
const INITIAL_AUTH_PATH = window.location.pathname;
const INITIAL_AUTH_URL_PARTS = `${INITIAL_AUTH_SEARCH}${INITIAL_AUTH_HASH ? `#${INITIAL_AUTH_HASH.slice(1)}` : ''}`;
const HAS_AUTH_URL_PARAMS = /(?:^|[?#&])(access_token|refresh_token|code|type|error|error_code|error_description)=/.test(INITIAL_AUTH_URL_PARTS);
if (HAS_AUTH_URL_PARAMS) {
  sessionStorage.removeItem('rnp:auth-search');
  sessionStorage.removeItem('rnp:auth-hash');
  window.history.replaceState({}, document.title, INITIAL_AUTH_PATH);
}
const supabaseClient = (
  SUPABASE_URL &&
  SUPABASE_ANON_KEY &&
  window.supabase?.createClient
) ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    flowType: 'implicit',
    detectSessionInUrl: false,
    persistSession: true,
    autoRefreshToken: true,
  },
}) : null;

const METRICS = [
  { key: 'budget',      emoji: '💰', label: 'Бюджет на маркетинг', fmt: 'money',  manual: true,  lowerBetter: 'window' },
  { key: 'leads',       emoji: '🎯', label: 'Число лидов',          fmt: 'int',    manual: true,  lowerBetter: false    },
  { key: 'impressions', emoji: '👁',  label: 'Показы',               fmt: 'int',    manual: true,  lowerBetter: false    },
  { key: 'clicks',      emoji: '👆', label: 'Клики',                 fmt: 'int',    manual: true,  lowerBetter: false    },
  { key: 'ctr',         emoji: '📊', label: 'CTR',                   fmt: 'pct',    manual: false, lowerBetter: false    },
  { key: 'cpm',         emoji: '💸', label: 'CPM',                   fmt: 'money2', manual: false, lowerBetter: true     },
  { key: 'cpc',         emoji: '🖱',  label: 'Цена клика',            fmt: 'money2', manual: false, lowerBetter: true     },
  { key: 'cr',          emoji: '🔄', label: 'CR',                    fmt: 'pct',    manual: false, lowerBetter: false    },
  { key: 'cpl',         emoji: '🏷',  label: 'Цена лида',             fmt: 'money2', manual: false, lowerBetter: true     },
  { key: 'sales_count', emoji: '🛒',  label: 'Количество продаж',     fmt: 'int',    manual: true,  lowerBetter: false    },
  { key: 'sales_sum',   emoji: '💵',  label: 'Сумма продаж',          fmt: 'money',  manual: true,  lowerBetter: false    },
  { key: 'avg_check',   emoji: '🧾',  label: 'Средний чек',           fmt: 'money2', manual: false, lowerBetter: false    },
  { key: 'romi',        emoji: '📈',  label: 'ROMI',                  fmt: 'pct',    manual: false, lowerBetter: false    },
];

const MANUAL = METRICS.filter(m => m.manual);

const AW_METRICS = [
  { key:'budget',          emoji:'💰', label:'Бюджет',               fmt:'money',  manual:true,  lowerBetter:'window' },
  { key:'registrations',   emoji:'📋', label:'Регистраций в воронку', fmt:'int',    manual:true,  lowerBetter:false },
  { key:'cpl',             emoji:'🏷',  label:'Цена лида',             fmt:'money2', manual:false, lowerBetter:true  },
  { key:'attended',        emoji:'👥', label:'Дошло до автовеба',     fmt:'int',    manual:true,  lowerBetter:false },
  { key:'attendance_rate', emoji:'📊', label:'% доходимость',         fmt:'pct',    manual:false, lowerBetter:false },
  { key:'requests',        emoji:'✉️',  label:'Заявок с автовеба',     fmt:'int',    manual:true,  lowerBetter:false },
  { key:'request_rate',    emoji:'🎯', label:'% в заявку',            fmt:'pct',    manual:false, lowerBetter:false },
  { key:'sales_count',     emoji:'🛒',  label:'Кол-во оплат',          fmt:'int',    manual:true,  lowerBetter:false },
  { key:'sales_sum',       emoji:'💵', label:'Сумма оплат',            fmt:'money',  manual:true,  lowerBetter:false },
  { key:'avg_check',       emoji:'🧾', label:'Средний чек',            fmt:'money2', manual:false, lowerBetter:false },
  { key:'romi',            emoji:'📈', label:'ROMI',                   fmt:'pct',    manual:false, lowerBetter:false },
];
const AW_MANUAL = AW_METRICS.filter(m => m.manual);

// ─── Tripwire metrics ─────────────────────────────────────────────────────────
const TW_METRICS = [
  { key:'budget',          emoji:'💰', label:'Бюджет',                  fmt:'money',  manual:true,  lowerBetter:'window' },
  { key:'leads',           emoji:'🎯', label:'Лидов',                   fmt:'int',    manual:true,  lowerBetter:false },
  { key:'purchases_1',     emoji:'',   label:'Покупок Тариф 1',         fmt:'int',    manual:true,  lowerBetter:false },
  { key:'purchases_2',     emoji:'',   label:'Покупок Тариф 2',         fmt:'int',    manual:true,  lowerBetter:false },
  { key:'purchases_3',     emoji:'',   label:'Покупок Тариф 3',         fmt:'int',    manual:true,  lowerBetter:false },
  { key:'flagship_count',  emoji:'👑', label:'Переход во флагман',       fmt:'int',    manual:true,  lowerBetter:false },
  { key:'flagship_sum',    emoji:'💎', label:'Сумма продаж Флагман',     fmt:'money',  manual:true,  lowerBetter:false },
  { key:'cpl',             emoji:'🏷',  label:'Цена лида',               fmt:'money2', manual:false, lowerBetter:true  },
  { key:'cr_purchase',     emoji:'📊', label:'CR в оплату',              fmt:'pct',    manual:false, lowerBetter:false },
  { key:'total_purchases', emoji:'🛒',  label:'Покупок трипваера',        fmt:'int',    manual:false, lowerBetter:false },
  { key:'tripwire_sum',    emoji:'💵', label:'Сумма оплат трипваеров',   fmt:'money',  manual:false, lowerBetter:false },
  { key:'cr_flagship',     emoji:'🔄', label:'CR во флагман',            fmt:'pct',    manual:false, lowerBetter:false },
  { key:'avg_check',       emoji:'🧾', label:'Средний чек флагмана',     fmt:'money',  manual:false, lowerBetter:false },
  { key:'total_sales',     emoji:'📈', label:'Сумма продаж воронки',     fmt:'money',  manual:false, lowerBetter:false },
  { key:'romi',            emoji:'🔥', label:'ROMI',                     fmt:'pct',    manual:false, lowerBetter:false },
];
const TW_MANUAL = TW_METRICS.filter(m => m.manual);
const TW_PRICES = [
  { key:'price_1', emoji:'🏷', label:'Стоимость Тариф 1', fmt:'money2' },
  { key:'price_2', emoji:'🏷', label:'Стоимость Тариф 2', fmt:'money2' },
  { key:'price_3', emoji:'🏷', label:'Стоимость Тариф 3', fmt:'money2' },
];
const TW_KPI_KEYS = ['budget','leads','total_purchases','flagship_count','total_sales','romi','avg_check'];
const TW_SV_GROUPS = [
  { id:'budget',    label:'💰 Бюджет',    keys:['budget','cpl'] },
  { id:'leads',     label:'🎯 Лиды',      keys:['leads','cr_purchase'] },
  { id:'purchases', label:'🛒 Покупки',   keys:['purchases_1','purchases_2','purchases_3','total_purchases'] },
  { id:'revenue',   label:'💵 Выручка',   keys:['tripwire_sum','flagship_count','flagship_sum','cr_flagship','avg_check','total_sales','romi'] },
];
const TW_KPI_ICONS = { budget:'💰', leads:'🎯', total_purchases:'🛒', flagship_count:'👑', total_sales:'📈', romi:'🔥', avg_check:'🧾' };

const ALL_METRICS = [...METRICS,
  ...AW_METRICS.filter(m=>!METRICS.some(x=>x.key===m.key)),
  ...TW_METRICS.filter(m=>!METRICS.some(x=>x.key===m.key)&&!AW_METRICS.some(x=>x.key===m.key))];
const ALL_MANUAL_KEYS = [...new Set([...MANUAL.map(m=>m.key), ...AW_MANUAL.map(m=>m.key), ...TW_MANUAL.map(m=>m.key), ...TW_PRICES.map(p=>p.key)])];
const AW_SV_GROUPS = [
  { id:'budget', label:'⚔️ Бюджет',      keys:['budget'] },
  { id:'regs',   label:'📋 Регистрации', keys:['registrations','cpl'] },
  { id:'attend', label:'👥 Доходимость', keys:['attended','attendance_rate'] },
  { id:'leads',  label:'🏹 Заявки',      keys:['requests','request_rate'] },
  { id:'sales',  label:'👑 Оплаты',      keys:['sales_count','sales_sum','avg_check','romi'] },
];
const AW_KPI_ICONS = { budget:'⚔️', registrations:'📋', attended:'👥', requests:'✉️', sales_count:'🏆', sales_sum:'👑', avg_check:'🧾', romi:'🔥' };

function isAw(funnel) { return funnel?.type === 'autowebinar'; }
function isTw(funnel) { return funnel?.type === 'tripwire'; }
function funnelMetrics(funnel) { return isAw(funnel) ? AW_METRICS : isTw(funnel) ? TW_METRICS : METRICS; }
function funnelManual(funnel) { return isAw(funnel) ? AW_MANUAL : isTw(funnel) ? TW_MANUAL : MANUAL; }
function funnelManualKeys(funnel) { return funnelManual(funnel).map(m=>m.key); }

const MOBILE_QUERY = window.matchMedia('(max-width: 900px), (pointer: coarse)');
function isMobileLayout() {
  return MOBILE_QUERY.matches;
}

const AUTH_TIMEOUT_MS = 8000;
const DATA_TIMEOUT_MS = 10000;
const RESET_EMAIL_TIMEOUT_MS = 9000;

function getCachedSupabaseSession() {
  if (!SUPABASE_URL) return null;
  try {
    const ref = new URL(SUPABASE_URL).hostname.split('.')[0];
    if (!ref) return null;
    const raw = localStorage.getItem(`sb-${ref}-auth-token`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.user?.id || !parsed?.access_token) return null;
    if (parsed.expires_at && parsed.expires_at < Date.now() / 1000 + 60) return null;
    return parsed;
  } catch { return null; }
}

function withTimeout(promise, ms, message) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    Promise.resolve(promise).then(
      (value) => { clearTimeout(timer); resolve(value); },
      (err)   => { clearTimeout(timer); reject(err); }
    );
  });
}

const CH_COLORS = ['#ff6b35','#2ec4b6','#6c63ff','#f59e0b','#10b981','#ec4899','#0ea5e9','#8b5cf6'];
const FN_COLORS = ['#c0392b','#1a5276','#1e8449','#7d3c98','#d35400','#117a65','#2c3e50','#922b21'];
const SV_GROUPS = [
  { id:'budget',  label:'⚔️ Бюджет',  keys:['budget'] },
  { id:'traffic', label:'🗺️ Трафик',  keys:['impressions','clicks','ctr','cpm','cpc'] },
  { id:'leads',   label:'🏹 Лиды',    keys:['leads','cr','cpl'] },
  { id:'sales',   label:'👑 Продажи', keys:['sales_count','sales_sum','avg_check','romi'] },
];
const SV_KPI_ICONS = { budget:'⚔️', leads:'🏹', sales_count:'🏆', sales_sum:'👑', cpl:'⚡', romi:'🔥' };

const METRIC_ICONS = {
  budget:      './assets/icon1.jpg',
  leads:       './assets/icon2png.png',
  impressions: './assets/icon3.png',
  clicks:      './assets/icon4.png',
  sales_sum:   './assets/icon5.png',
  sales_count: './assets/icon6.png',
  avg_check:   './assets/icon7.png',
  romi:        './assets/icon8.png',
};
const AW_METRIC_ICONS = {
  budget:          './assets/icon1.jpg',
  registrations:   './assets/icon2png.png',
  attended:        './assets/icon3.png',
  requests:        './assets/icon4.png',
  sales_sum:       './assets/icon5.png',
  sales_count:     './assets/icon6.png',
  avg_check:       './assets/icon7.png',
  romi:            './assets/icon8.png',
  cpl:             './assets/icon8.png',
};
const TW_METRIC_ICONS = {
  budget:          './assets/icon1.jpg',
  leads:           './assets/icon2png.png',
  total_purchases: './assets/icon3.png',
  flagship_count:  './assets/icon4.png',
  total_sales:     './assets/icon5.png',
  romi:            './assets/icon8.png',
  avg_check:       './assets/icon7.png',
};

const MONTHS_FULL  = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const MONTHS_SHORT = ['янв','фев','мар','апр','май','июн','июл','авг','сен','окт','ноя','дек'];
const DAYS_RU      = ['вс','пн','вт','ср','чт','пт','сб'];

// ─── User management ─────────────────────────────────────────────────────────

const PWD_KEY = 'mrp:pwd';
function currentUser()       { return state.authUser?.email || null; }
function currentUserId()     { return state.authUser?.id || null; }
function setUser(email)      { localStorage.setItem(USER_KEY, email.trim()); state.authUser={ id: email.trim(), email: email.trim() }; }
async function logoutUser()  {
  flushPendingCloudSave();
  localStorage.removeItem(USER_KEY);
  state.authUser = null;
  state.appData = { funnels: [] };
  state.dataLoaded = false;
  state.dataSyncStatus = 'idle';
  state.dataSyncMessage = '';
  state.remoteUpdatedAt = null;
  state.view = 'dashboard';
  clearTimeout(cloudSaveTimer);
  clearTimeout(cloudRetryTimer);
  stopCloudPulling();
  stopRealtimeSync();
  if (supabaseClient) {
    void withTimeout(
      supabaseClient.auth.signOut({ scope: 'local' }),
      3000,
      'logout timeout'
    ).catch(() => {});
  }
}
function dataKey(email=currentUser()) { return email ? `${STORAGE_VER}:${email}` : null; }
function savePwd(name, pwd)  { localStorage.setItem(`${PWD_KEY}:${name}`, pwd); }
function checkPwd(name, pwd) { return localStorage.getItem(`${PWD_KEY}:${name}`) === pwd; }
function hasPwd(name)        { return localStorage.getItem(`${PWD_KEY}:${name}`) !== null; }

function listUsers() {
  const users = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.startsWith(STORAGE_VER + ':')) users.push(k.slice(STORAGE_VER.length + 1));
  }
  return users;
}

// ─── State ────────────────────────────────────────────────────────────────────

const state = {
  view:           'dashboard',
  activeFunnelId: null,
  modal:          null,
  editingId:      null,
  selectedColor:  null,
  entryDate:      todayISO(),
  entryChannelId: null,
  selectedMonth:  currentMonthKey(),
  activeWeekIdx:  0,
  chartMetric:    'cpl',
  annualMetric:   'leads',
  awChartMetric:  'registrations',
  awAnnualMetric: 'registrations',
  toast:          null,
  toastTimer:     null,
  yearPickerOpen: false,
  iconMode:       true,
  loginTab:       'login',
  authReady:      false,
  authLoading:    false,
  authMessage:    '',
  authMessageType:'error',
  authUser:       null,
  resetSessionChecking: false,
  resetSessionReady:    false,
  appData:        { funnels: [] },
  dataLoaded:     false,
  dataSaving:     false,
  dataSyncStatus: 'idle',
  dataSyncMessage:'',
  remoteUpdatedAt:null,
  lastCloudSavedAt:null,
  lastLocalChangeAt:null,
  funnelViewMode: 'detailed',
  svPeriod: 'week',
  svOnlyProblems: false,
  svExpandedGroups: {},
  svBarTip: null,
  twChartMetric: null,
  twAnnualMetric: null,
  twPriceEdit: null,
  svWeekIdx: null,
  svDayDate: null,
};

// ─── Data ─────────────────────────────────────────────────────────────────────

function normalizeFacts(facts, keys) {
  const mKeys = keys || MANUAL.map(m=>m.key);
  if (!facts || typeof facts !== 'object' || Array.isArray(facts)) return {};
  const out = {};
  Object.entries(facts).forEach(([date, values]) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) return;
    if (!values || typeof values !== 'object' || Array.isArray(values)) return;
    const day = {};
    mKeys.forEach(k => {
      const n = Number(values[k]);
      if (Number.isFinite(n)) day[k] = n;
    });
    if (Object.keys(day).length) out[date] = day;
  });
  return out;
}

function normalizePlan(plan, keys) {
  const mKeys = keys || MANUAL.map(m=>m.key);
  const out = {};
  mKeys.forEach(k => {
    const n = Number(plan?.[k]);
    out[k] = Number.isFinite(n) ? n : 0;
  });
  return out;
}

function normalizePlans(plans, keys) {
  if (!plans || typeof plans !== 'object' || Array.isArray(plans)) return {};
  const out = {};
  Object.entries(plans).forEach(([mk, plan]) => {
    if (/^\d{4}-\d{2}$/.test(mk)) out[mk] = normalizePlan(plan, keys);
  });
  return out;
}

function getChPlan(ch, mk, mKeys) {
  const keys = mKeys || MANUAL.map(m=>m.key);
  const monthKey = mk || state.selectedMonth;
  const raw = (ch.plans && ch.plans[monthKey]) ? ch.plans[monthKey] : (ch.plan || {});
  return normalizePlan(raw, keys);
}

function normalizeData(d) {
  if (!d || !Array.isArray(d.funnels)) return { funnels: [] };
  return {
    funnels: d.funnels
      .filter(Boolean)
      .map((f, idx) => {
        const fType = f.type === 'autowebinar' ? 'autowebinar' : f.type === 'tripwire' ? 'tripwire' : 'classic';
        const mKeys = fType === 'autowebinar' ? AW_MANUAL.map(m=>m.key) : fType === 'tripwire' ? [...TW_MANUAL.map(m=>m.key), ...TW_PRICES.map(p=>p.key)] : MANUAL.map(m=>m.key);
        const channels = Array.isArray(f.channels) ? f.channels : [];
        const base = {
          id: String(f.id || uuid()),
          name: String(f.name || `Дашборд ${idx + 1}`),
          color: safeColor(f.color, FN_COLORS[idx % FN_COLORS.length]),
          createdAt: String(f.createdAt || new Date().toISOString()),
          type: fType,
          channels: channels.filter(Boolean).map((ch, chIdx) => ({
            id: String(ch.id || uuid()),
            name: String(ch.name || `Канал ${chIdx + 1}`),
            color: safeColor(ch.color, CH_COLORS[chIdx % CH_COLORS.length]),
            plan: normalizePlan(ch.plan, mKeys),
            plans: normalizePlans(ch.plans, mKeys),
            facts: normalizeFacts(ch.facts, mKeys),
            createdAt: String(ch.createdAt || new Date().toISOString()),
            enabledMetrics: Array.isArray(ch.enabledMetrics) ? ch.enabledMetrics.filter(k=>ALL_MANUAL_KEYS.includes(k)) : null,
          })),
        };
        return base;
      }),
  };
}
function loadLegacyData(email=currentUser()) {
  const k = dataKey(email); if (!k) return { funnels: [] };
  const raw = localStorage.getItem(k);
  if (raw) { try { return normalizeData(JSON.parse(raw)); } catch { return { funnels: [] }; } }
  // Migrate data from older keys (mrp:v4 without user, mrp:v3)
  for (const oldKey of [STORAGE_VER, 'mrp:v3']) {
    const old = localStorage.getItem(oldKey);
    if (old) { try { const d = normalizeData(JSON.parse(old)); localStorage.setItem(k, JSON.stringify(d)); localStorage.removeItem(oldKey); return d; } catch {} }
  }
  return { funnels: [] };
}
function saveLegacyData(d, email=currentUser()) {
  const k = dataKey(email);
  if (k) localStorage.setItem(k, JSON.stringify(normalizeData(d)));
}
let cloudSaveTimer = null;
let cloudRetryTimer = null;
let cloudSaveInFlight = false;
let cloudSavePending = false;
let lastCloudSaveErrorToastAt = 0;
let syncStatusRenderTimer = null;
let cloudPullTimer = null;
let cloudPullInFlight = false;
let lastCloudPullAt = 0;
let realtimeChannel = null;
const CLOUD_PULL_INTERVAL_MS = 30000;
const CLOUD_PULL_MIN_GAP_MS = 2500;

function setSyncStatus(status, message='', shouldRender=false) {
  state.dataSyncStatus = status;
  state.dataSyncMessage = message;
  if (status === 'saved') state.lastCloudSavedAt = new Date();
  if (!shouldRender || !state.authReady || !currentUser() || !state.dataLoaded) return;
  if (state.modal) return;
  clearTimeout(syncStatusRenderTimer);
  syncStatusRenderTimer = setTimeout(() => render(), 0);
}

function saveData(d) {
  state.appData = normalizeData(d);
  state.lastLocalChangeAt = Date.now();
  saveLegacyData(state.appData);
  setSyncStatus('pending', 'Сохраняем в облако');
  queueCloudSave();
}
function getData()   { return state.appData || { funnels: [] }; }
function getFunnel(id) { return getData().funnels.find(f => f.id === id) || null; }
function getChannel(fid, cid) { return getFunnel(fid)?.channels?.find(c => c.id === cid) || null; }

function queueCloudSave() {
  if (!supabaseClient || !currentUserId()) return;
  cloudSavePending = true;
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer = setTimeout(() => { saveAppDataToSupabase(); }, 450);
}

async function saveAppDataToSupabase() {
  if (!supabaseClient || !currentUserId()) return;
  if (cloudSaveInFlight) {
    cloudSavePending = true;
    return;
  }
  cloudSaveInFlight = true;
  cloudSavePending = false;
  const userId = currentUserId();
  const snapshot = normalizeData(state.appData);
  state.dataSaving = true;
  setSyncStatus('saving', 'Сохраняем в облако', true);
  let error = null;
  let saved = null;
  try {
    const nextUpdatedAt = new Date().toISOString();
    const payload = { user_id: userId, data: snapshot, updated_at: nextUpdatedAt };
    const request = supabaseClient
      .from('app_states')
      .upsert(payload, { onConflict: 'user_id' })
      .select('updated_at')
      .maybeSingle();

    const result = await withTimeout(request, DATA_TIMEOUT_MS, 'data timeout');
    saved = result.data;
    error = result.error;
  } catch (err) {
    error = err;
  }
  cloudSaveInFlight = false;
  state.dataSaving = false;
  if (error) {
    cloudSavePending = true;
    setSyncStatus('pending', 'Синхронизация повторится автоматически', true);
    scheduleCloudRetry();
    console.error('[RNP sync] SAVE FAILED:', error?.message || error, '| code:', error?.code, '| userId:', currentUserId()?.slice(0,8));
    return;
  }
  state.remoteUpdatedAt = saved?.updated_at || state.remoteUpdatedAt || new Date().toISOString();
  lastCloudPullAt = Date.now();
  console.log('[RNP sync] saveAppData OK — funnels:', state.appData?.funnels?.length ?? 0, '| userId:', currentUserId()?.slice(0,8));
  setSyncStatus('saved', 'Сохранено в облаке', true);
  clearTimeout(cloudRetryTimer);
  if (cloudSavePending) {
    setSyncStatus('pending', 'Сохраняем последние изменения', true);
    queueCloudSave();
  }
}

function flushPendingCloudSave() {
  if (!cloudSavePending && !cloudSaveTimer) return;
  clearTimeout(cloudSaveTimer);
  void saveAppDataToSupabase();
}

function scheduleCloudRetry() {
  clearTimeout(cloudRetryTimer);
  cloudRetryTimer = setTimeout(() => {
    if (cloudSavePending) saveAppDataToSupabase();
  }, navigator.onLine === false ? 15000 : 5000);
}

function hasPendingLocalSave() {
  return Boolean(state.lastLocalChangeAt) ||
    cloudSavePending ||
    cloudSaveInFlight ||
    state.dataSyncStatus === 'pending' ||
    state.dataSyncStatus === 'saving';
}

function hydrateLocalDataForCurrentUser(status='idle') {
  if (!currentUser()) return;
  state.appData = refreshDemoFunnels(loadLegacyData(currentUser()));
  state.dataLoaded = true;
  state.lastLocalChangeAt = null;
  setSyncStatus(status, status === 'checking' ? 'Проверяем облако' : '');
  startCloudPulling();
  startRealtimeSync();
}

window.addEventListener('online', () => {
  if (cloudSavePending) {
    saveAppDataToSupabase();
  } else {
    void pullLatestAppDataFromSupabase({ force: true });
  }
});

window.addEventListener('pagehide', flushPendingCloudSave);
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    flushPendingCloudSave();
  } else {
    void pullLatestAppDataFromSupabase({ force: true });
  }
});
window.addEventListener('focus', () => {
  void pullLatestAppDataFromSupabase({ force: true });
});

function buildDemoAppData() {
  const y=new Date().getFullYear();
  function pad(n){return String(n).padStart(2,'0');}
  function vary(base,d,amp,phase){return Math.max(0,Math.round(base*(1+amp*Math.sin(d*0.9+phase))));}
  // Сезонность: янв=тихо, сен/окт=пик
  const SF=[0,0.75,0.85,1.0,1.05,1.1,0.85,0.80,0.92,1.15,1.15,1.1,1.05];
  const iso1=`${y}-01-01T00:00:00.000Z`;
  const vkB={budget:1000000,impressions:2000000,clicks:40000,leads:800,sales_count:120,sales_sum:3600000};
  const ydB={budget:1200000,impressions:500000, clicks:30000,leads:600,sales_count:90, sales_sum:3150000};
  const tgB={budget:800000, impressions:3000000,clicks:45000,leads:450,sales_count:60, sales_sum:1800000};
  function makeChData(base,phase){
    const plans={},facts={};
    for(let m=1;m<=12;m++){
      const f=SF[m];
      const mp={};
      Object.keys(base).forEach(k=>{mp[k]=Math.round(base[k]*f);});
      plans[`${y}-${pad(m)}`]=mp;
      const dim=new Date(y,m,0).getDate();
      for(let d=1;d<=dim;d++){
        facts[`${y}-${pad(m)}-${pad(d)}`]={
          budget:      vary(mp.budget/dim,      d,0.10,phase+m*0.4),
          impressions: vary(mp.impressions/dim, d,0.18,phase+m*0.4+1.1),
          clicks:      vary(mp.clicks/dim,      d,0.18,phase+m*0.4+1.1),
          leads:       vary(mp.leads/dim,       d,0.25,phase+m*0.4+2.2),
          sales_count: vary(mp.sales_count/dim, d,0.30,phase+m*0.4+3.3),
          sales_sum:   vary(mp.sales_sum/dim,   d,0.20,phase+m*0.4+3.3),
        };
      }
    }
    return {plans,facts};
  }
  const vk=makeChData(vkB,0),yd=makeChData(ydB,2.1),tg=makeChData(tgB,4.2);
  return { funnels: [{
    id:'demo-rnp-001', name:'Пример дашборда', color:'#c0392b', createdAt:iso1,
    channels:[
      {id:'demo-ch-vk',name:'ВКонтакте',    color:'#6c63ff',plan:{},plans:vk.plans,facts:vk.facts,createdAt:iso1},
      {id:'demo-ch-yd',name:'Яндекс.Директ',color:'#ff6b35',plan:{},plans:yd.plans,facts:yd.facts,createdAt:iso1},
      {id:'demo-ch-tg',name:'Telegram Ads', color:'#2ec4b6',plan:{},plans:tg.plans,facts:tg.facts,createdAt:iso1},
    ],
  }]};
}

function buildDemoAutowebinarData() {
  const y=new Date().getFullYear();
  function pad(n){return String(n).padStart(2,'0');}
  function vary(base,d,amp,phase){return Math.max(0,Math.round(base*(1+amp*Math.sin(d*0.9+phase))));}
  const SF=[0,0.75,0.85,1.0,1.05,1.1,0.85,0.80,0.92,1.15,1.15,1.1,1.05];
  const iso1=`${y}-01-01T00:00:00.000Z`;
  // Яндекс 60%: 600к, 4800 рег, ROMI ~80%
  // ВК 40%: 400к, 3200 рег
  const ydB={budget:600000,registrations:4800,attended:1920,requests:192,sales_count:58,sales_sum:1080000};
  const vkB={budget:400000,registrations:3200,attended:1280,requests:128,sales_count:38,sales_sum:720000};
  function makeChData(base,phase){
    const plans={},facts={};
    for(let m=1;m<=12;m++){
      const f=SF[m];
      const mp={};
      Object.keys(base).forEach(k=>{mp[k]=Math.round(base[k]*f);});
      plans[`${y}-${pad(m)}`]=mp;
      const dim=new Date(y,m,0).getDate();
      for(let d=1;d<=dim;d++){
        facts[`${y}-${pad(m)}-${pad(d)}`]={
          budget:        vary(mp.budget/dim,        d,0.15,phase+m*0.4),
          registrations: vary(mp.registrations/dim, d,0.20,phase+m*0.4+1.1),
          attended:      vary(mp.attended/dim,      d,0.18,phase+m*0.4+0.7),
          requests:      vary(mp.requests/dim,      d,0.22,phase+m*0.4+1.5),
          sales_count:   vary(mp.sales_count/dim,   d,0.28,phase+m*0.4+2.2),
          sales_sum:     vary(mp.sales_sum/dim,     d,0.22,phase+m*0.4+2.2),
        };
      }
    }
    return {plans,facts};
  }
  const yd=makeChData(ydB,0), vk=makeChData(vkB,1.8);
  return { funnels: [{
    id:'demo-aw-001', name:'Пример автовеба', color:'#7d3c98', type:'autowebinar', createdAt:iso1,
    channels:[
      {id:'demo-aw-ch-yd',name:'Яндекс.Директ',color:'#ff6b35',plan:{},plans:yd.plans,facts:yd.facts,createdAt:iso1},
      {id:'demo-aw-ch-vk',name:'ВКонтакте',    color:'#6c63ff',plan:{},plans:vk.plans,facts:vk.facts,createdAt:iso1},
    ],
  }]};
}

function buildDemoTripwireData() {
  const y=new Date().getFullYear();
  function pad(n){return String(n).padStart(2,'0');}
  function vary(base,d,amp,phase){return Math.max(0,Math.round(base*(1+amp*Math.sin(d*0.9+phase))));}
  const SF=[0,0.75,0.85,1.0,1.05,1.1,0.85,0.80,0.92,1.15,1.15,1.1,1.05];
  const iso1=`${y}-01-01T00:00:00.000Z`;
  const prices={price_1:9990,price_2:2990,price_3:1990};
  // Яндекс 60%: 600к, 3000 лидов, тариф1=30, тариф2=19, тариф3=10, флагман=35
  // VK  40%: 400к, 2000 лидов, тариф1=20, тариф2=13, тариф3=6,  флагман=22
  const ydB={budget:600000,leads:3000,purchases_1:30,purchases_2:19,purchases_3:10,flagship_count:35,flagship_sum:2350000};
  const vkB={budget:400000,leads:2000,purchases_1:20,purchases_2:13,purchases_3:6, flagship_count:22,flagship_sum:1478000};
  function makeChData(base,phase){
    const plans={},facts={};
    for(let m=1;m<=12;m++){
      const f=SF[m];
      const mp={};
      Object.keys(base).forEach(k=>{mp[k]=Math.round(base[k]*f);});
      plans[`${y}-${pad(m)}`]={...mp,...prices};
      const dim=new Date(y,m,0).getDate();
      for(let d=1;d<=dim;d++){
        facts[`${y}-${pad(m)}-${pad(d)}`]={
          budget:         vary(mp.budget/dim,         d,0.15,phase+m*0.4),
          leads:          vary(mp.leads/dim,          d,0.20,phase+m*0.4+1.1),
          purchases_1:    vary(mp.purchases_1/dim,    d,0.25,phase+m*0.4+0.5),
          purchases_2:    vary(mp.purchases_2/dim,    d,0.25,phase+m*0.4+1.3),
          purchases_3:    vary(mp.purchases_3/dim,    d,0.25,phase+m*0.4+2.1),
          flagship_count: vary(mp.flagship_count/dim, d,0.30,phase+m*0.4+1.7),
          flagship_sum:   vary(mp.flagship_sum/dim,   d,0.22,phase+m*0.4+1.7),
        };
      }
    }
    return {plans,facts};
  }
  const yd=makeChData(ydB,0), vk=makeChData(vkB,1.8);
  return { funnels: [{
    id:'demo-tw-001', name:'Пример трипваера', color:'#e67e22', type:'tripwire', createdAt:iso1,
    channels:[
      {id:'demo-tw-ch-yd',name:'Яндекс.Директ',color:'#ff6b35',plan:{},plans:yd.plans,facts:yd.facts,createdAt:iso1},
      {id:'demo-tw-ch-vk',name:'ВКонтакте',    color:'#6c63ff',plan:{},plans:vk.plans,facts:vk.facts,createdAt:iso1},
    ],
  }]};
}

async function loadAppDataFromSupabase(options={}) {
  const keepCurrent = options.keepCurrent === true;
  const quiet = options.quiet === true;
  if (!currentUser()) return;
  if (!keepCurrent) state.dataLoaded = false;
  if (!supabaseClient) {
    if (!keepCurrent) hydrateLocalDataForCurrentUser('idle');
    return;
  }
  let data = null;
  let error = null;
  try {
    const result = await withTimeout(
      supabaseClient
        .from('app_states')
        .select('data, updated_at')
        .eq('user_id', currentUserId())
        .maybeSingle(),
      DATA_TIMEOUT_MS,
      'data timeout'
    );
    data = result.data;
    error = result.error;
  } catch (err) {
    error = err;
  }
  if (error) {
    console.warn('[RNP sync] loadAppData ERROR:', error?.message || error);
    if (!keepCurrent || !state.dataLoaded) {
      state.appData = loadLegacyData(currentUser());
      state.dataLoaded = true;
    }
    state.lastLocalChangeAt = null;
    setSyncStatus(hasPendingLocalSave() ? 'pending' : 'idle', hasPendingLocalSave() ? 'Синхронизация повторится автоматически' : '');
    startCloudPulling();
    startRealtimeSync();
    return;
  }
  const remoteData = refreshDemoFunnels(normalizeData(data?.data));
  const legacyData = refreshDemoFunnels(loadLegacyData(currentUser()));
  state.appData = data?.data ? remoteData : legacyData;
  console.log('[RNP sync] loadAppData OK — funnels:', state.appData?.funnels?.length ?? 0, '| source:', data?.data ? 'cloud' : 'local', '| userId:', currentUserId()?.slice(0,8));
  state.remoteUpdatedAt = data?.updated_at || null;
  state.lastLocalChangeAt = null;
  lastCloudPullAt = Date.now();
  saveLegacyData(state.appData, currentUser());
  state.dataLoaded = true;
  setSyncStatus(data?.data ? 'saved' : 'pending', data?.data ? 'Сохранено в облаке' : 'Сохраняем в облако');
  startCloudPulling();
  startRealtimeSync();
  if (!data?.data) {
    if (legacyData.funnels.length === 0) {
      const demo = normalizeData(buildDemoAppData());
      const demoAw = normalizeData(buildDemoAutowebinarData());
      state.appData = { funnels: [...demo.funnels, ...demoAw.funnels] };
      saveLegacyData(state.appData);
    }
    await saveAppDataToSupabase();
  }
}

// Всегда пересоздаём демо-воронки свежими данными, чтобы все 12 месяцев были заполнены
function refreshDemoFunnels(data) {
  if (!data || !Array.isArray(data.funnels)) return data;
  const map = {
    'demo-rnp-001': () => normalizeData(buildDemoAppData()).funnels[0],
    'demo-aw-001':  () => normalizeData(buildDemoAutowebinarData()).funnels[0],
    'demo-tw-001':  () => normalizeData(buildDemoTripwireData()).funnels[0],
  };
  const funnels = data.funnels.map(f => map[f.id] ? map[f.id]() : f);
  return { ...data, funnels };
}

function sameRemoteTimestamp(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const at = new Date(a).getTime();
  const bt = new Date(b).getTime();
  return Number.isFinite(at) && Number.isFinite(bt) && at === bt;
}

function hasUnsyncedLocalData() {
  return cloudSavePending ||
    cloudSaveInFlight ||
    state.dataSyncStatus === 'pending' ||
    state.dataSyncStatus === 'saving';
}

function isEditingFormField() {
  const el = document.activeElement;
  if (!el) return false;
  return el.matches?.('input, textarea, select, [contenteditable="true"]') || false;
}

function startCloudPulling() {
  if (!supabaseClient || !currentUserId()) return;
  clearInterval(cloudPullTimer);
  cloudPullTimer = setInterval(() => {
    void pullLatestAppDataFromSupabase();
  }, CLOUD_PULL_INTERVAL_MS);
}

function stopCloudPulling() {
  clearInterval(cloudPullTimer);
  cloudPullTimer = null;
  cloudPullInFlight = false;
}

function startRealtimeSync() {
  if (!supabaseClient || !currentUserId()) return;
  stopRealtimeSync();
  const userId = currentUserId();
  try {
    realtimeChannel = supabaseClient
      .channel(`rnp_app_states_${userId}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'app_states',
        filter: `user_id=eq.${userId}`,
      }, () => {
        void pullLatestAppDataFromSupabase({ force: true });
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') console.log('[RNP sync] Realtime connected');
        if (status === 'CHANNEL_ERROR') console.warn('[RNP sync] Realtime error — falling back to polling');
      });
  } catch (e) {
    console.warn('[RNP sync] Realtime unavailable:', e?.message);
  }
}

function stopRealtimeSync() {
  if (realtimeChannel && supabaseClient) {
    void supabaseClient.removeChannel(realtimeChannel).catch(() => {});
    realtimeChannel = null;
  }
}

async function pullLatestAppDataFromSupabase({ force=false, notify=false } = {}) {
  if (!supabaseClient || !currentUserId() || !state.authReady || !state.dataLoaded) return false;
  if (state.modal || isEditingFormField()) return false;
  if (cloudPullInFlight) return false;
  const now = Date.now();
  if (!force && now - lastCloudPullAt < CLOUD_PULL_MIN_GAP_MS) return false;
  lastCloudPullAt = now;
  cloudPullInFlight = true;
  let row = null;
  let error = null;
  try {
    const result = await withTimeout(
      supabaseClient
        .from('app_states')
        .select('data, updated_at')
        .eq('user_id', currentUserId())
        .maybeSingle(),
      DATA_TIMEOUT_MS,
      'data timeout'
    );
    row = result.data;
    error = result.error;
  } catch (err) {
    error = err;
  }
  cloudPullInFlight = false;
  if (error || !row?.data || !row.updated_at) return false;
  if (sameRemoteTimestamp(row.updated_at, state.remoteUpdatedAt)) return false;
  if (hasUnsyncedLocalData()) {
    setSyncStatus('conflict', 'В облаке есть более новая версия', true);
    return false;
  }
  state.appData = refreshDemoFunnels(normalizeData(row.data));
  state.remoteUpdatedAt = row.updated_at;
  state.lastLocalChangeAt = null;
  saveLegacyData(state.appData, currentUser());
  if (state.activeFunnelId && !getFunnel(state.activeFunnelId)) {
    state.activeFunnelId = null;
    state.view = 'dashboard';
  }
  setSyncStatus('saved', 'Синхронизировано с облаком', true);
  if (notify) showToast('Данные обновлены из облака');
  if (!state.modal) render();
  return true;
}

function todayISO() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }
function toISO(d)   { return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; }

function currentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function monthBounds(mk) {
  const [y, m] = mk.split('-').map(Number);
  return { start: `${y}-${String(m).padStart(2,'0')}-01`, end: toISO(new Date(y, m, 0)) };
}
function daysInMonthKey(mk) { const [y, m] = mk.split('-').map(Number); return new Date(y, m, 0).getDate(); }
function prevMonthKey(mk)   { const [y, m] = mk.split('-').map(Number); const d = new Date(y, m-2, 1); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
function nextMonthKey(mk)   { const [y, m] = mk.split('-').map(Number); const d = new Date(y, m, 1);   return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`; }
function fmtMonthFull(mk)   { const [y,m] = mk.split('-').map(Number); return `${MONTHS_FULL[m-1]} ${y}`; }

function nextColor(existing, palette) {
  return palette.find(c => !existing.includes(c)) || palette[existing.length % palette.length];
}

// ─── Metric helpers ───────────────────────────────────────────────────────────

function chHasMetric(ch, key) { return !ch.enabledMetrics || !ALL_MANUAL_KEYS.includes(key) || ch.enabledMetrics.includes(key); }
function funnelMetricEnabled(chs, key) { return !chs.length || chs.some(ch => chHasMetric(ch, key)); }

function metricSelector(enabledArr) {
  return `<div class="field">
    <label>📊 Отслеживаемые метрики <span style="font-size:11px;color:#aaa;font-weight:400">— снимите чтобы скрыть из таблиц</span></label>
    <div class="metrics-toggle-grid">
      ${MANUAL.map(m=>{
        const on = !enabledArr || enabledArr.includes(m.key);
        return `<label class="metric-chip"><input type="checkbox" name="em_${m.key}" data-action="toggle-metric-field" data-metric="${m.key}"${on?' checked':''}>${m.emoji} ${m.label}</label>`;
      }).join('')}
    </div>
  </div>`;
}

function awMetricSelector(enabledArr) {
  return `<div class="field">
    <label>📊 Отслеживаемые метрики <span style="font-size:11px;color:#aaa;font-weight:400">— снимите чтобы скрыть</span></label>
    <div class="metrics-toggle-grid">
      ${AW_MANUAL.map(m=>{
        const on = !enabledArr || enabledArr.includes(m.key);
        return `<label class="metric-chip"><input type="checkbox" name="em_${m.key}" data-action="toggle-metric-field" data-metric="${m.key}"${on?' checked':''}>${m.emoji} ${m.label}</label>`;
      }).join('')}
    </div>
  </div>`;
}

function readAwEnabledMetrics() {
  const keys = AW_MANUAL.filter(m=>document.querySelector(`.modal input[name="em_${m.key}"]`)?.checked).map(m=>m.key);
  return keys.length===AW_MANUAL.length ? null : keys;
}

function twMetricSelector(enabledArr) {
  const allTw = [...TW_MANUAL, ...TW_PRICES];
  return `<div class="field">
    <label>📊 Отслеживаемые метрики <span style="font-size:11px;color:#aaa;font-weight:400">— снимите чтобы скрыть</span></label>
    <div class="metrics-toggle-grid">
      ${allTw.map(m=>{
        const on = !enabledArr || enabledArr.includes(m.key);
        return `<label class="metric-chip"><input type="checkbox" name="em_${m.key}" data-action="toggle-metric-field" data-metric="${m.key}"${on?' checked':''}>${m.emoji} ${m.label}</label>`;
      }).join('')}
    </div>
  </div>`;
}

function readTwEnabledMetrics() {
  const allTw = [...TW_MANUAL, ...TW_PRICES];
  const keys = allTw.filter(m=>document.querySelector(`.modal input[name="em_${m.key}"]`)?.checked).map(m=>m.key);
  return keys.length===allTw.length ? null : keys;
}

function computeMetrics(raw) {
  const { budget=0, leads=0, impressions=0, clicks=0, sales_count=0, sales_sum=0 } = raw || {};
  return {
    budget, leads, impressions, clicks, sales_count, sales_sum,
    ctr:       impressions > 0  ? clicks/impressions*100        : 0,
    cpm:       impressions > 0  ? budget/impressions*1000       : 0,
    cpc:       clicks > 0       ? budget/clicks                 : 0,
    cr:        clicks > 0       ? leads/clicks*100              : 0,
    cpl:       leads > 0        ? budget/leads                  : 0,
    avg_check: sales_count > 0  ? sales_sum/sales_count         : 0,
    romi:      budget > 0       ? (sales_sum-budget)/budget*100 : 0,
  };
}

function computeAwMetrics(raw) {
  const { budget=0, registrations=0, attended=0, requests=0, sales_count=0, sales_sum=0 } = raw || {};
  return {
    budget, registrations, attended, requests, sales_count, sales_sum,
    cpl:             registrations > 0 ? budget/registrations       : 0,
    attendance_rate: registrations > 0 ? attended/registrations*100 : 0,
    request_rate:    attended > 0      ? requests/attended*100      : 0,
    avg_check:       sales_count > 0   ? sales_sum/sales_count      : 0,
    romi:            budget > 0        ? (sales_sum-budget)/budget*100 : 0,
  };
}

function computeTwMetrics(raw) {
  const { budget=0, leads=0, purchases_1=0, purchases_2=0, purchases_3=0, flagship_count=0, flagship_sum=0, tripwire_sum=0 } = raw || {};
  const total_purchases = purchases_1 + purchases_2 + purchases_3;
  const total_sales = tripwire_sum + flagship_sum;
  return {
    budget, leads, purchases_1, purchases_2, purchases_3, flagship_count, flagship_sum, tripwire_sum,
    cpl:             leads > 0            ? budget / leads                         : 0,
    cr_purchase:     leads > 0            ? total_purchases / leads * 100          : 0,
    total_purchases,
    cr_flagship:     total_purchases > 0  ? flagship_count / total_purchases * 100 : 0,
    avg_check:       flagship_count > 0   ? flagship_sum / flagship_count          : 0,
    total_sales,
    romi:            budget > 0           ? (total_sales - budget) / budget * 100  : 0,
  };
}

function computeFunnelMetrics(raw, funnel) {
  if (isAw(funnel)) return computeAwMetrics(raw);
  if (isTw(funnel)) return computeTwMetrics(raw);
  return computeMetrics(raw);
}

function sumTwChannels(chs, from, to, mk) {
  const mKeys = TW_MANUAL.map(m=>m.key);
  const t = { budget:0, leads:0, purchases_1:0, purchases_2:0, purchases_3:0, flagship_count:0, flagship_sum:0, tripwire_sum:0 };
  for (const ch of chs) {
    const raw = sumRaw(ch, from, to, mKeys);
    const prices = getChPlan(ch, mk, TW_PRICES.map(p=>p.key));
    t.budget       += raw.budget       || 0;
    t.leads        += raw.leads        || 0;
    t.purchases_1  += raw.purchases_1  || 0;
    t.purchases_2  += raw.purchases_2  || 0;
    t.purchases_3  += raw.purchases_3  || 0;
    t.flagship_count += raw.flagship_count || 0;
    t.flagship_sum += raw.flagship_sum || 0;
    t.tripwire_sum += (raw.purchases_1||0)*(prices.price_1||0) + (raw.purchases_2||0)*(prices.price_2||0) + (raw.purchases_3||0)*(prices.price_3||0);
  }
  return t;
}

function sumAllTwPlans(chs, mk) {
  const mKeys = [...TW_MANUAL.map(m=>m.key), ...TW_PRICES.map(p=>p.key)];
  const t = { budget:0, leads:0, purchases_1:0, purchases_2:0, purchases_3:0, flagship_count:0, flagship_sum:0, tripwire_sum:0 };
  for (const ch of chs) {
    const plan = getChPlan(ch, mk, mKeys);
    TW_MANUAL.forEach(m => { t[m.key] += plan[m.key] || 0; });
    t.tripwire_sum += (plan.purchases_1||0)*(plan.price_1||0) + (plan.purchases_2||0)*(plan.price_2||0) + (plan.purchases_3||0)*(plan.price_3||0);
  }
  return t;
}

function sumRaw(channel, from, to, keys) {
  const mKeys = keys || MANUAL.map(m=>m.key);
  const t = {};
  mKeys.forEach(k => { t[k] = 0; });
  for (const [date, d] of Object.entries(channel.facts || {})) {
    if (from && date < from) continue;
    if (to   && date > to)   continue;
    mKeys.forEach(k => { t[k] += d[k]||0; });
  }
  return t;
}

function sumAllChannels(chs, from, to, keys) {
  const mKeys = keys || MANUAL.map(m=>m.key);
  const t = {};
  mKeys.forEach(k => { t[k] = 0; });
  for (const ch of chs) {
    const r = sumRaw(ch, from, to, mKeys);
    mKeys.forEach(k => { t[k] += r[k]||0; });
  }
  return t;
}

function sumAllPlans(chs, keys, mk) {
  const mKeys = keys || MANUAL.map(m=>m.key);
  const monthKey = mk || state.selectedMonth;
  const t = {};
  mKeys.forEach(k => { t[k] = 0; });
  for (const ch of chs) {
    const plan = getChPlan(ch, monthKey, mKeys);
    mKeys.forEach(k => { t[k] += plan[k] || 0; });
  }
  return t;
}

function achievePct(fact, plan) { return plan ? fact/plan*100 : null; }
function pctClass(pct, lb) {
  if (pct===null || !isFinite(pct)) return 'neutral';
  if (lb===null) return 'neutral';
  if (lb === 'window') {
    // бюджет: плохо если <80% или >120%, хорошо если 90–110%, иначе ok
    if (pct < 80 || pct > 120) return 'bad';
    if (pct >= 90 && pct <= 110) return 'good';
    return 'ok';
  }
  if (lb) return pct<=90?'good':pct<=115?'ok':'bad';
  return pct>=100?'good':pct>=75?'ok':'bad';
}
function badgeClass(c) { return {good:'badge-good',ok:'badge-ok',bad:'badge-bad',neutral:''}[c]||''; }

// ─── Week helpers ─────────────────────────────────────────────────────────────

function getWeeks(startDate, endDate) {
  const start = new Date(startDate+'T00:00:00'), end = new Date(endDate+'T00:00:00');
  const weeks = []; let num = 1;
  const cur = new Date(start);
  const dow = cur.getDay();
  cur.setDate(cur.getDate() + (dow===0 ? -6 : 1-dow));
  while (cur <= end) {
    const wEnd = new Date(cur); wEnd.setDate(cur.getDate()+6);
    weeks.push({ num, start:toISO(cur), end:toISO(wEnd),
      label:`${cur.getDate()} ${MONTHS_SHORT[cur.getMonth()]}–${wEnd.getDate()} ${MONTHS_SHORT[wEnd.getMonth()]}` });
    cur.setDate(cur.getDate()+7); num++;
  }
  return weeks;
}

// Weeks stay within the month: first week starts on day 1, each week Mon–Sun, clipped to month
function getWeeksInMonth(mk) {
  const { start, end } = monthBounds(mk);
  const weeks = []; let num = 1;
  let cur = new Date(start + 'T00:00:00');
  const endDate = new Date(end + 'T00:00:00');
  while (cur <= endDate) {
    const dow = cur.getDay(); // 0=Sun … 6=Sat
    const daysToSun = dow === 0 ? 0 : 7 - dow;
    let wEnd = new Date(cur); wEnd.setDate(cur.getDate() + daysToSun);
    if (wEnd > endDate) wEnd = new Date(endDate);
    weeks.push({
      num,
      start: toISO(new Date(cur)),
      end:   toISO(wEnd),
      label: `${cur.getDate()} ${MONTHS_SHORT[cur.getMonth()]}–${wEnd.getDate()} ${MONTHS_SHORT[wEnd.getMonth()]}`,
    });
    num++;
    cur = new Date(wEnd); cur.setDate(cur.getDate() + 1);
  }
  return weeks;
}
function daysInWeekInMonth(w,mk) {
  const {start:ms,end:me}=monthBounds(mk);
  const os=new Date(Math.max(new Date(w.start+'T00:00:00'),new Date(ms+'T00:00:00')));
  const oe=new Date(Math.min(new Date(w.end+'T00:00:00'),  new Date(me+'T00:00:00')));
  return os>oe ? 0 : Math.round((oe-os)/86400000)+1;
}
function weekPlanFraction(w,mk)  { const t=daysInMonthKey(mk); return t>0?daysInWeekInMonth(w,mk)/t:0; }
function weekInMonthRange(w,mk)  {
  const {start:ms,end:me}=monthBounds(mk);
  return { start:w.start>ms?w.start:ms, end:w.end<me?w.end:me };
}
function getDatesInWeek(w,mk) {
  const {start:ms,end:me}=monthBounds(mk);
  const dates=[];
  const s=new Date(Math.max(new Date(w.start+'T00:00:00'),new Date(ms+'T00:00:00')));
  const e=new Date(Math.min(new Date(w.end+'T00:00:00'),  new Date(me+'T00:00:00')));
  while(s<=e){ dates.push(toISO(new Date(s))); s.setDate(s.getDate()+1); }
  return dates;
}

// ─── Format helpers ───────────────────────────────────────────────────────────

function fmt(v, key) {
  if (!isFinite(v)||isNaN(v)) return '—';
  const m = ALL_METRICS.find(x=>x.key===key);
  if (!m) return String(v);
  switch(m.fmt) {
    case 'money':  return Math.round(v).toLocaleString('ru-RU')+' ₽';
    case 'money2': return v.toFixed(2).replace('.',',')+' ₽';
    case 'int':    return Math.round(v).toLocaleString('ru-RU');
    case 'pct':    return v.toFixed(2).replace('.',',')+' %';
    default: return String(v);
  }
}
function fmtShort(v, key) {
  if (!isFinite(v)||isNaN(v)) return '—';
  const m = ALL_METRICS.find(x=>x.key===key);
  if (!m) return String(Math.round(v));
  if (m.fmt==='money'||m.fmt==='money2') {
    if (v>=1000000) return (v/1000000).toFixed(1)+'М';
    if (v>=1000)    return (v/1000).toFixed(0)+'к';
    return Math.round(v)+'';
  }
  if (m.fmt==='pct') return v.toFixed(1)+'%';
  if (Math.abs(v)>=1000) return (v/1000).toFixed(0)+'к';
  return Math.round(v)+'';
}
function fmtAxisNum(v, key) {
  if (!isFinite(v) || isNaN(v)) return '0';
  const m = ALL_METRICS.find(x=>x.key===key);
  if (m?.fmt==='pct') return v.toFixed(1)+'%';
  const n = Math.round(v);
  if (n===0) return '0';
  if (n>=1000000) return (n/1000000).toFixed(1).replace(/\.0$/,'')+'М';
  return n.toLocaleString('ru-RU');
}
function fmtDateShort(iso) { if(!iso)return''; const[,m,d]=iso.split('-'); return `${+d} ${MONTHS_SHORT[+m-1]}`; }
function fmtDayLabel(iso) { const d=new Date(iso+'T00:00:00'); return `${DAYS_RU[d.getDay()]}<br>${d.getDate()}`; }

// ─── Render: Login ────────────────────────────────────────────────────────────

function renderLoginPageLegacy() {
  const isReg = state.loginTab === 'register';
  document.getElementById('app').innerHTML = `
  <div class="lb-wrap">
    <div class="lb-box">
      <picture class="lb-picture">
        <source srcset="./assets/login-banner-optimized.jpg" type="image/jpeg" />
        <img src="./assets/login-banner.png" class="lb-img" alt="" fetchpriority="high" decoding="async" />
      </picture>

      <!-- прозрачные зоны поверх нарисованных табов -->
      <button class="lb-tab lb-tab-login" data-action="tab-login"></button>
      <button class="lb-tab lb-tab-reg"   data-action="tab-register"></button>

      <img src="./assets/q1.png" class="lb-q1 lb-q1-envelope" alt="" />
      <img src="./assets/q1.png" class="lb-q1 lb-q1-lock"     alt="" />

      <input type="text" id="login-name-input" class="lb-name-input"
        autocomplete="off" spellcheck="false"
        placeholder="${isReg ? 'Придумай имя...' : 'Твоё имя...'}" />
      <input type="password" id="login-password-input" class="lb-password-input"
        autocomplete="off" placeholder="Пароль" />

      <!-- Войти / назад к логину — прозрачная зона -->
      <button class="lb-action-btn lb-btn-login" data-action="${isReg ? 'tab-login' : 'do-login'}"></button>

      <!-- Создать аккаунт — q6, всегда поверх нарисованного текста -->
      <button class="lb-action-btn lb-btn-create" data-action="${isReg ? 'do-register' : 'tab-register'}">
        <img src="./assets/q6.png" class="lb-action-img" alt="" />
      </button>

      <a href="https://t.me/Russian_Anonymous_Marketing" target="_blank" rel="noopener" class="lb-tg"></a>
    </div>
  </div>`;
}

// ─── Render: Main Menu ────────────────────────────────────────────────────────

function renderLoginPage() {
  const isReg = state.loginTab === 'register';
  const isReset = state.loginTab === 'reset';
  const isBusy = state.authLoading;
  const feedback = state.authMessage
    ? `<div class="auth-error lb-panel-error ${state.authMessageType === 'success' ? 'is-success' : ''}" role="alert">${esc(state.authMessage)}</div>`
    : `<div class="auth-error lb-panel-error" role="alert" hidden></div>`;
  if (isMobileLayout() || isReset) {
    document.getElementById('app').innerHTML = `
    <div class="mobile-auth-screen">
      <section class="mobile-auth-card" aria-label="Вход в Маркетинг РНП">
        <div class="mobile-auth-mark">РНП</div>
        <h1>${isReset ? 'Восстановить пароль' : (isReg ? 'Новый аккаунт' : 'Войти')}</h1>
        <p>${isReset ? 'Введи email, мы отправим ссылку для смены пароля.' : (isReg ? 'Email, пароль и подтверждение по почте.' : 'Email и пароль для входа в кабинет.')}</p>
        ${isReset ? '' : `<div class="mobile-auth-tabs" role="tablist" aria-label="Режим входа">
          <button type="button" class="mobile-auth-tab ${(!isReg && !isReset) ? 'is-active' : ''}" data-action="tab-login" ${isBusy ? 'disabled' : ''}>Вход</button>
          <button type="button" class="mobile-auth-tab ${isReg ? 'is-active' : ''}" data-action="tab-register" ${isBusy ? 'disabled' : ''}>Регистрация</button>
        </div>`}
        <label class="mobile-field" for="login-name-input">
          <span>Email</span>
          <input type="text" id="login-name-input" autocomplete="email" inputmode="email" spellcheck="false" placeholder="name@example.com" />
        </label>
        <label class="mobile-field ${isReset ? 'is-hidden' : ''}" for="login-password-input">
          <span>Пароль</span>
          <input type="password" id="login-password-input" autocomplete="${isReg ? 'new-password' : 'current-password'}" placeholder="${isReg ? 'Минимум 8 символов' : 'Пароль'}" />
        </label>
        ${feedback}
        <button type="button" class="mobile-primary ${isBusy ? 'is-loading' : ''}" data-action="${isReset ? 'send-password-reset' : (isReg ? 'do-register' : 'do-login')}" ${isBusy ? 'disabled' : ''}>
          <span>${isBusy ? (isReset ? 'Отправляем...' : (isReg ? 'Создаём...' : 'Входим...')) : (isReset ? 'Отправить ссылку' : (isReg ? 'Создать аккаунт' : 'Войти'))}</span>
        </button>
        <div class="mobile-auth-actions">
          <button type="button" data-action="${isReg ? 'tab-login' : 'tab-register'}" ${isBusy ? 'disabled' : ''}>
            ${isReset ? 'Вернуться ко входу' : (isReg ? 'Уже есть аккаунт' : 'Нужен новый аккаунт')}
          </button>
          ${(!isReg && !isReset) ? `<button type="button" data-action="tab-reset" ${isBusy ? 'disabled' : ''}>Забыли пароль?</button>` : ''}
        </div>
      </section>
    </div>`;
    requestAnimationFrame(() => document.getElementById('login-name-input')?.focus({ preventScroll: true }));
    return;
  }
  document.getElementById('app').innerHTML = `
  <div class="lb-wrap">
    <div class="lb-box">
      <picture class="lb-picture">
        <source srcset="./assets/login-banner-optimized.jpg" type="image/jpeg" />
        <img src="./assets/login-banner.png" class="lb-img" alt="" fetchpriority="high" decoding="async" />
      </picture>

      <section class="lb-panel" aria-label="Вход в Маркетинг РНП">
        <div class="lb-panel-tabs" role="tablist" aria-label="Режим входа">
          <button type="button" class="lb-panel-tab ${(!isReg && !isReset) ? 'is-active' : ''}" role="tab" aria-selected="${!isReg && !isReset}" data-action="tab-login" ${isBusy ? 'disabled' : ''}>Вход</button>
          <button type="button" class="lb-panel-tab ${isReg ? 'is-active' : ''}" role="tab" aria-selected="${isReg}" data-action="tab-register" ${isBusy ? 'disabled' : ''}>Регистрация</button>
        </div>

        <div class="lb-panel-head">
          <h2>${isReset ? 'Восстановить пароль' : (isReg ? 'Новый аккаунт' : 'Войти')}</h2>
          <p>${isReset ? 'Введи email. Мы отправим ссылку для смены пароля.' : (isReg ? 'Введи email и пароль. Подтверждение придёт на почту.' : 'Войди по email и паролю.')}</p>
        </div>

        <div class="lb-panel-field">
          <label for="login-name-input">Email</label>
          <input type="text" id="login-name-input" class="lb-panel-input"
            autocomplete="email" inputmode="email" spellcheck="false"
            placeholder="name@example.com" />
        </div>

        <div class="lb-panel-field ${isReset ? 'is-hidden' : ''}">
          <label for="login-password-input">Пароль</label>
          <input type="password" id="login-password-input" class="lb-panel-input"
            autocomplete="${isReg ? 'new-password' : 'current-password'}"
            placeholder="${isReg ? 'Минимум 8 символов' : 'Пароль'}" />
        </div>

        ${feedback}

        <button type="button" class="lb-panel-primary ${isBusy ? 'is-loading' : ''}" data-action="${isReset ? 'send-password-reset' : (isReg ? 'do-register' : 'do-login')}" ${isBusy ? 'disabled' : ''}>
          <span>${isBusy ? (isReset ? 'Отправляем...' : (isReg ? 'Создаём...' : 'Входим...')) : (isReset ? 'Отправить ссылку' : (isReg ? 'Создать аккаунт' : 'Войти'))}</span>
        </button>

        <div class="lb-panel-minor-actions">
        <button type="button" class="lb-panel-link" data-action="${isReg ? 'tab-login' : 'tab-register'}" ${isBusy ? 'disabled' : ''}>
          ${isReset ? 'Вернуться ко входу' : (isReg ? 'Уже есть аккаунт' : 'Нужен новый аккаунт')}
        </button>
        ${(!isReg && !isReset) ? `<button type="button" class="lb-panel-link" data-action="tab-reset" ${isBusy ? 'disabled' : ''}>Забыли пароль?</button>` : ''}
        </div>
      </section>

      <a href="https://t.me/Russian_Anonymous_Marketing" target="_blank" rel="noopener" class="lb-tg"></a>
    </div>
  </div>`;
  requestAnimationFrame(() => document.getElementById('login-name-input')?.focus({ preventScroll: true }));
}

// Main menu screen.
function renderMenuPage() {
  document.getElementById('app').innerHTML = `
  <div class="mn-wrap">
    <div class="mn-box">
      <img src="./assets/menu-banner-optimized.jpg" class="mn-img" alt="" loading="eager" decoding="async" onerror="this.onerror=null;this.src='./assets/menu-banner.png'" />
      <button type="button" class="mn-btn mn-btn-1" data-action="menu-new-funnel" aria-label="Новый дашборд" title="Новый дашборд"></button>
      <button type="button" class="mn-btn mn-btn-2" data-action="menu-dashboards" aria-label="Ваши дашборды" title="Ваши дашборды"></button>
      <a href="https://donatty.com/evgeniybakardi" target="_blank" rel="noopener" class="mn-btn mn-btn-3" aria-label="Поддержать" title="Поддержать"></a>
      <a href="https://t.me/Russian_Anonymous_Marketing" target="_blank" rel="noopener" class="mn-btn mn-btn-4" aria-label="Автор дашборда" title="Автор дашборда"></a>
      <button type="button" class="mn-btn mn-btn-5" data-action="logout" aria-label="Выйти" title="Выйти"></button>
    </div>
  </div>`;
}

// ─── Render: Dashboard ────────────────────────────────────────────────────────

function renderDashboard() {
  const { funnels } = getData();
  return `
  <div class="shell">
    <div class="page-header">
      <div>
        <h1 class="page-title">Маркетинг РНП 🚀</h1>
        <p class="page-sub">Воронки · Каналы трафика · План vs Факт по неделям и дням</p>
      </div>
      <div class="ml-auto" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button class="btn btn-ghost" data-action="load-demo">📊 Пример РНП</button>
        <button class="btn btn-ghost" data-action="load-demo-aw">🎬 Пример автовеба</button>
        <button class="btn btn-ghost" data-action="load-demo-tw">💰 Пример трипваера</button>
        <button class="btn btn-entry" data-action="open-add-funnel">+ Новая воронка</button>
      </div>
    </div>
    ${funnels.length===0
      ? `<div class="empty-state">
          <div class="empty-mascot">📊</div>
          <h2>Воронок пока нет!</h2>
          <p>Создай первую воронку — добавь каналы трафика, выставь план и начни вносить ежедневные данные.</p>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
            <button class="btn btn-entry" data-action="open-add-funnel">+ Создать воронку</button>
            <button class="btn btn-ghost" data-action="load-demo">📊 Пример РНП</button>
          </div>
         </div>`
      : `<div class="funnels-grid">${funnels.map(renderFunnelCard).join('')}</div>`}
  </div>`;
}

function renderFunnelCard(f) {
  const chs=f.channels||[], mk=currentMonthKey(), {start,end}=monthBounds(mk);
  const aw=isAw(f), tw=isTw(f);
  const color=safeColor(f.color);
  let kpi1, kpi2, badge='';
  if (tw) {
    const fact=computeTwMetrics(sumTwChannels(chs,start,end,mk));
    const plan=computeTwMetrics(sumAllTwPlans(chs,mk));
    kpi1=kpiMini('Продаж воронки',fmt(fact.total_sales,'total_sales'),plan.total_sales?fmt(plan.total_sales,'total_sales'):null,achievePct(fact.total_sales,plan.total_sales),false);
    kpi2=kpiMini('ROMI',fmt(fact.romi,'romi'),null,null,false);
    badge=' <span style="font-size:11px;background:#fef3e2;color:#e67e22;padding:1px 6px;border-radius:10px;font-weight:600">🪤 Трипваер</span>';
  } else {
    const mKeys=funnelManualKeys(f);
    const plan=computeFunnelMetrics(sumAllPlans(chs,mKeys),f);
    const fact=computeFunnelMetrics(sumAllChannels(chs,start,end,mKeys),f);
    const bPct=achievePct(fact.budget,plan.budget);
    kpi1=kpiMini('Бюджет',fmt(fact.budget,'budget'),plan.budget?fmt(plan.budget,'budget'):null,bPct,null);
    kpi2=aw
      ? kpiMini('Регистрации',fmt(fact.registrations,'registrations'),plan.registrations?fmt(plan.registrations,'registrations'):null,achievePct(fact.registrations,plan.registrations),false)
      : kpiMini('Лиды',fmt(fact.leads,'leads'),plan.leads?fmt(plan.leads,'leads'):null,achievePct(fact.leads,plan.leads),false);
    if (aw) badge=' <span style="font-size:11px;background:#f3e8ff;color:#7d3c98;padding:1px 6px;border-radius:10px;font-weight:600">🎬 Автовеб</span>';
    else badge=' <span style="font-size:11px;background:#e8f4e8;color:#2e7d32;padding:1px 6px;border-radius:10px;font-weight:600">📊 РНП</span>';
  }
  return `
  <div class="funnel-card" data-action="open-funnel" data-id="${f.id}">
    <div class="fc-stripe" style="background:${color}"></div>
    <button type="button" class="fc-delete-btn" data-action="confirm-delete-funnel" data-id="${f.id}" data-name="${esc(f.name)}" title="Удалить воронку">🗑</button>
    <div class="fc-body">
      <p class="fc-name">${esc(f.name)}${badge}</p>
      <p class="fc-period">📅 ${fmtMonthFull(mk)}</p>
      <div class="fc-kpis">${kpi1}${kpi2}</div>
    </div>
    <div class="fc-footer">
      <span class="fc-ch-count">${chs.length} ${plural(chs.length,'канал','канала','каналов')}</span>
      <span class="btn btn-ghost btn-sm">Открыть →</span>
    </div>
  </div>`;
}

function kpiMini(label, factStr, planStr, pct, lb) {
  const cls=pct!==null?pctClass(pct,lb):'neutral';
  return `<div class="kpi-mini">
    <div class="kpi-mini-label">${label}</div>
    <div class="kpi-mini-fact">${factStr}</div>
    ${planStr?`<div class="kpi-mini-plan">план: ${planStr}</div>`:''}
    ${pct!==null?`<span class="kpi-mini-pct ${badgeClass(cls)}">${Math.round(pct)}%</span>`:''}
  </div>`;
}

// ─── Render: Simplified Funnel View ──────────────────────────────────────────

function svStatus(pct, lb) {
  if (pct===null||!isFinite(pct)) return 'neutral';
  if (lb==='window') {
    if (pct>=95&&pct<=105) return 'green';
    if (pct>=85&&pct<=115) return 'yellow';
    return 'red';
  }
  if (lb===true) { if (pct<=105) return 'green'; if (pct<=115) return 'yellow'; return 'red'; }
  if (pct>=95) return 'green';
  if (pct>=85) return 'yellow';
  return 'red';
}

function svComment(pct, lb) {
  if (pct===null||!isFinite(pct)) return '';
  const r=Math.round(pct);
  if (lb===true) {
    if (pct<=100) return `В норме (${r}%)`;
    if (pct<=110) return `Немного выше плана (+${r-100}%)`;
    return `Превышение: +${r-100}%`;
  }
  if (lb==='window') {
    if (pct>=95&&pct<=105) return `В норме (${r}%)`;
    if (pct<85) return `Ниже плана на ${100-r}%`;
    if (pct>115) return `Выше плана на ${r-100}%`;
    if (pct<95) return 'Немного ниже плана';
    return 'Немного выше плана';
  }
  if (pct>=100) return `Выполнено: ${r}%`;
  if (pct>=95) return `Почти в плане (${r}%)`;
  return `Ниже плана на ${100-r}%`;
}

function svPeriodBounds(mk) {
  const period=state.svPeriod||'week';
  const {start,end}=monthBounds(mk);
  const today=todayISO();
  const totalDays=daysInMonthKey(mk);
  if (period==='month') {
    const to=today<start?end:(today>end?end:today);
    return {from:start,to,planFrac:1};
  }
  if (period==='day') {
    let d=state.svDayDate||(today>=start&&today<=end?today:(today>end?end:start));
    if(d<start)d=start; if(d>end)d=end;
    return {from:d,to:d,planFrac:1/totalDays};
  }
  const weeks=getWeeksInMonth(mk);
  let cur;
  if(state.svWeekIdx!==null&&state.svWeekIdx<weeks.length){
    cur=weeks[state.svWeekIdx];
  } else {
    cur=weeks.find(w=>today>=w.start&&today<=w.end)||weeks[weeks.length-1];
  }
  const {start:ws,end:we}=weekInMonthRange(cur,mk);
  const to=today<ws?we:(today>we?we:today);
  return {from:ws,to,planFrac:weekPlanFraction(cur,mk)};
}

function renderSvSubSelector(mk) {
  const period=state.svPeriod||'week';
  if(period==='month') return '';
  const today=todayISO();
  const {start:mStart,end:mEnd}=monthBounds(mk);
  const css=`<style>
  .sv-sub-sel{display:flex;flex-wrap:wrap;gap:6px;margin:-8px 0 16px}
  .sv-sub-btn{padding:5px 12px;border:1px solid #e5e5e5;border-radius:8px;background:#fff;cursor:pointer;font-size:12px;font-weight:600;color:#666;display:inline-flex;flex-direction:column;align-items:center;gap:1px;transition:all .15s;line-height:1.3}
  .sv-sub-btn:hover:not(:disabled){background:#f5f5f5}
  .sv-sub-btn-active{background:#f0ca70!important;border-color:#c9a227!important;color:#7a5800!important}
  .sv-sub-lbl{font-size:9.5px;font-weight:400;color:inherit;opacity:.7}
  .sv-day-grid{display:flex;flex-wrap:wrap;gap:4px;margin:-8px 0 16px}
  .sv-day-btn{width:30px;height:30px;border:1px solid #e5e5e5;border-radius:6px;background:#fff;cursor:pointer;font-size:12px;font-weight:500;color:#555;transition:all .15s;display:inline-flex;align-items:center;justify-content:center}
  .sv-day-btn:hover:not([disabled]){background:#f5f5f5}
  .sv-day-btn-active{background:#f0ca70!important;border-color:#c9a227!important;color:#7a5800!important;font-weight:700}
  .sv-day-btn-today{border-color:#c9a227;color:#c9a227;font-weight:700}
  .sv-day-btn[disabled]{color:#ccc;cursor:default}
  </style>`;
  if(period==='week'){
    const weeks=getWeeksInMonth(mk);
    let activeIdx=state.svWeekIdx;
    if(activeIdx===null){
      const ci=weeks.findIndex(w=>today>=w.start&&today<=w.end);
      activeIdx=ci>=0?ci:weeks.length-1;
    }
    return css+`<div class="sv-sub-sel">
      ${weeks.map((w,i)=>`<button class="sv-sub-btn${i===activeIdx?' sv-sub-btn-active':''}" data-action="sv-pick-week" data-idx="${i}">Нед ${w.num}<span class="sv-sub-lbl">${w.label}</span></button>`).join('')}
    </div>`;
  }
  if(period==='day'){
    const selectedDate=state.svDayDate||(today>=mStart&&today<=mEnd?today:(today>mEnd?mEnd:mStart));
    const days=[];
    const cur=new Date(mStart+'T00:00:00');
    const endD=new Date(mEnd+'T00:00:00');
    while(cur<=endD){
      const iso=toISO(new Date(cur));
      const d=cur.getDate();
      const isSel=iso===selectedDate,isTod=iso===today,isFut=iso>today;
      days.push(`<button class="sv-day-btn${isSel?' sv-day-btn-active':''}${!isSel&&isTod?' sv-day-btn-today':''}" data-action="sv-pick-day" data-date="${iso}"${isFut?' disabled':''}>${d}</button>`);
      cur.setDate(cur.getDate()+1);
    }
    return css+`<div class="sv-day-grid">${days.join('')}</div>`;
  }
  return '';
}

function svInsights(factM, planM) {
  const checks=[
    {key:'budget',label:'Бюджет',lb:'window'},
    {key:'leads',label:'Лиды',lb:false},
    {key:'sales_count',label:'Продажи',lb:false},
    {key:'sales_sum',label:'Выручка',lb:false},
    {key:'romi',label:'ROMI',lb:false},
    {key:'cpl',label:'Цена лида',lb:true},
  ];
  const out=[], probs=[];
  for (const c of checks) {
    const fact=factM[c.key], plan=planM[c.key];
    if (!plan||!isFinite(fact)) continue;
    const pct=fact/plan*100, r=Math.round(pct);
    const st=svStatus(pct,c.lb);
    if (st==='red') { out.push({st,text:c.lb===true?`${c.label}: превышение плана на ${r-100}%`:`${c.label}: ${r}% от плана`}); probs.push(c.label); }
    else if (st==='yellow') { out.push({st,text:c.lb===true?`${c.label}: немного выше плана (${r}%)`:`${c.label}: ${r}% — внимание`}); }
    else { out.push({st,text:`${c.label}: ${r}% — норма`}); }
  }
  if (probs.length) out.unshift({st:'red',text:`Главная зона внимания: ${probs.slice(0,3).join(', ')}`});
  else if (out.every(x=>x.st==='green')) out.unshift({st:'green',text:'Все ключевые метрики в норме 🎉'});
  return out.slice(0,5);
}

function svTrendChart(chs, from, to, mk) {
  const days = [];
  const cur = new Date(from + 'T00:00:00');
  const endD = new Date(to + 'T00:00:00');
  while (cur <= endD) {
    const iso = toISO(new Date(cur));
    const raw = sumAllChannels(chs, iso, iso);
    days.push({ iso, d: new Date(cur).getDate(), budget: raw.budget||0, leads: raw.leads||0, sales_count: raw.sales_count||0, sales_sum: raw.sales_sum||0 });
    cur.setDate(cur.getDate() + 1);
  }
  if (days.length < 2) return '';
  const totalDays = daysInMonthKey(mk);
  const plans = sumAllPlans(chs);
  const dailyPlan = { budget: plans.budget/totalDays, leads: plans.leads/totalDays, sales_count: plans.sales_count/totalDays, sales_sum: plans.sales_sum/totalDays };
  const tip = state.svBarTip;
  const mo = MONTHS_SHORT[Number(from.split('-')[1]) - 1] || '';
  const th = chartTheme();

  function makeChart(chartKey, vals, planDay, color) {
    const W=400, H=200, PAD={top:22,right:50,bottom:30,left:62};
    const cW=W-PAD.left-PAD.right, cH=H-PAD.top-PAD.bottom;
    const n=vals.length;
    const maxV=Math.max(...vals, planDay*1.1, 1);
    const bStep=cW/n;
    const bw=Math.max(2, bStep*0.65);
    const tipIdx=(tip?.chart===chartKey)?tip.idx:-1;
    let grid='';
    for (let i=0;i<=4;i++) {
      const frac=i/4, y=PAD.top+cH*(1-frac), val=maxV*frac;
      grid+=`<line x1="${PAD.left}" y1="${y.toFixed(1)}" x2="${W-PAD.right}" y2="${y.toFixed(1)}" stroke="${th.grid}" stroke-width="1"/>`;
      grid+=`<text x="${(PAD.left-4).toFixed(1)}" y="${(y+3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="${th.text}">${fmtAxisNum(val,chartKey)}</text>`;
    }
    if (planDay>0) {
      const py=PAD.top+cH-(planDay/maxV)*cH;
      grid+=`<line x1="${PAD.left}" y1="${py.toFixed(1)}" x2="${W-PAD.right}" y2="${py.toFixed(1)}" stroke="#ff6b35" stroke-width="1.2" stroke-dasharray="4,3" opacity=".65"/>`;
      grid+=`<text x="${(W-PAD.right+3).toFixed(1)}" y="${(py+3.5).toFixed(1)}" font-size="8.5" fill="#ff6b35" opacity=".8">план</text>`;
    }
    const dStep=Math.max(1,Math.ceil(n/8));
    let bars='';
    vals.forEach((v, i) => {
      const bh=Math.max(1,(v/maxV)*cH);
      const x=PAD.left+i*bStep+bStep/2-bw/2;
      const y=PAD.top+cH-bh;
      const isHit=i===tipIdx;
      const opacity=isHit?'1':'0.82';
      const extra=isHit?` stroke="#fff" stroke-width="1"`:'';
      bars+=`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${color}" rx="2" opacity="${opacity}"${extra} data-action="sv-bar-tip" data-chart="${chartKey}" data-idx="${i}" data-v="${fmt(v,chartKey)}" data-date="${days[i].d} ${mo}" style="cursor:pointer"/>`;
      if (i%dStep===0) bars+=`<text x="${(x+bw/2).toFixed(1)}" y="${(PAD.top+cH+16).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#bbb">${days[i].d}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
      ${grid}${bars}
      <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
      <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
    </svg>`;
  }

  const CHARTS = [
    { key:'budget',      label:'⚔️ Бюджет',  color:'#6c63ff' },
    { key:'leads',       label:'🏹 Лиды',     color:'#f59e0b' },
    { key:'sales_count', label:'🏆 Продажи',  color:'#10b981' },
    { key:'sales_sum',   label:'👑 Выручка',  color:'#ec4899' },
  ];

  return `<div class="sv-trend">
    <div class="sv-trend-title">📈 Динамика по дням
      ${tip ? `<span class="sv-tip-badge">${tip.date}: <strong>${tip.v}</strong></span>` : '<span class="sv-tip-hint">нажмите на столбик</span>'}
    </div>
    <div class="sv-trend-grid">
      ${CHARTS.map(c => {
        const vals = days.map(d => d[c.key]);
        const total = vals.reduce((s, v) => s + v, 0);
        const isTipThis = tip?.chart === c.key;
        return `<div class="sv-trend-item">
          <div class="sv-trend-label">${c.label} <span class="sv-trend-total">${fmt(total, c.key)}</span>${isTipThis ? ` <span class="sv-tip-val">${tip.v}</span>` : ''}</div>
          <div class="sv-trend-svg">${makeChart(c.key, vals, dailyPlan[c.key]||0, c.color)}</div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

function svInsightsAw(factM, planM) {
  const checks=[
    {key:'budget',       label:'Бюджет',      lb:'window'},
    {key:'registrations',label:'Регистрации', lb:false},
    {key:'sales_sum',    label:'Выручка',      lb:false},
    {key:'romi',         label:'ROMI',         lb:false},
  ];
  const out=[], probs=[];
  for (const c of checks) {
    const fact=factM[c.key], plan=planM[c.key];
    if (!plan||!isFinite(fact)) continue;
    const pct=fact/plan*100, r=Math.round(pct);
    const st=svStatus(pct,c.lb);
    if (st==='red')      { out.push({st,text:`${c.label}: ${r}% от плана`}); probs.push(c.label); }
    else if(st==='yellow'){ out.push({st,text:`${c.label}: ${r}% — внимание`}); }
    else                  { out.push({st,text:`${c.label}: ${r}% — норма`}); }
  }
  if (factM.attendance_rate>0&&factM.attendance_rate<30)
    out.push({st:'yellow',text:`Доходимость ${factM.attendance_rate.toFixed(1)}% — улучши прогрев аудитории`});
  else if (factM.attendance_rate>=40)
    out.push({st:'green',text:`Доходимость ${factM.attendance_rate.toFixed(1)}% — отличный прогрев 👥`});
  if (factM.request_rate>0&&factM.request_rate<8)
    out.push({st:'red',text:`Конверсия в заявку ${factM.request_rate.toFixed(1)}% — контент слабо конвертирует`});
  else if (factM.request_rate>=10)
    out.push({st:'green',text:`Конверсия в заявку ${factM.request_rate.toFixed(1)}% — хорошо ✉️`});
  if (probs.length) out.unshift({st:'red',text:`Зона внимания: ${probs.slice(0,3).join(', ')}`});
  else if (out.length&&out.every(x=>x.st==='green')) out.unshift({st:'green',text:'Все ключевые метрики в норме 🎉'});
  else if (!out.length) out.push({st:'green',text:'Внесите данные для анализа'});
  return out.slice(0,5);
}

function svTrendChartAw(chs, from, to, mk) {
  const mKeys=AW_MANUAL.map(m=>m.key);
  const days=[];
  const cur=new Date(from+'T00:00:00');
  const endD=new Date(to+'T00:00:00');
  while(cur<=endD){
    const iso=toISO(new Date(cur));
    const raw=sumAllChannels(chs,iso,iso,mKeys);
    days.push({iso,d:new Date(cur).getDate(),
      budget:raw.budget||0,registrations:raw.registrations||0,
      attended:raw.attended||0,requests:raw.requests||0,sales_sum:raw.sales_sum||0});
    cur.setDate(cur.getDate()+1);
  }
  if(days.length<2) return '';
  const totalDays=daysInMonthKey(mk);
  const plans=sumAllPlans(chs,mKeys);
  const dailyPlan={
    budget:plans.budget/totalDays,registrations:plans.registrations/totalDays,
    attended:plans.attended/totalDays,requests:plans.requests/totalDays,sales_sum:plans.sales_sum/totalDays,
  };
  const tip=state.svBarTip;
  const mo=MONTHS_SHORT[Number(from.split('-')[1])-1]||'';
  const th=chartTheme();

  function makeChart(chartKey,vals,planDay,color){
    const W=400,H=200,PAD={top:22,right:50,bottom:30,left:62};
    const cW=W-PAD.left-PAD.right,cH=H-PAD.top-PAD.bottom;
    const n=vals.length;
    const maxV=Math.max(...vals,planDay*1.1,1);
    const bStep=cW/n;
    const bw=Math.max(2,bStep*0.65);
    const tipIdx=(tip?.chart===chartKey)?tip.idx:-1;
    let grid='';
    for(let i=0;i<=4;i++){
      const frac=i/4,y=PAD.top+cH*(1-frac),val=maxV*frac;
      grid+=`<line x1="${PAD.left}" y1="${y.toFixed(1)}" x2="${W-PAD.right}" y2="${y.toFixed(1)}" stroke="${th.grid}" stroke-width="1"/>`;
      grid+=`<text x="${(PAD.left-4).toFixed(1)}" y="${(y+3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="${th.text}">${fmtAxisNum(val,chartKey)}</text>`;
    }
    if(planDay>0){
      const py=PAD.top+cH-(planDay/maxV)*cH;
      grid+=`<line x1="${PAD.left}" y1="${py.toFixed(1)}" x2="${W-PAD.right}" y2="${py.toFixed(1)}" stroke="#ff6b35" stroke-width="1.2" stroke-dasharray="4,3" opacity=".65"/>`;
      grid+=`<text x="${(W-PAD.right+3).toFixed(1)}" y="${(py+3.5).toFixed(1)}" font-size="8.5" fill="#ff6b35" opacity=".8">план</text>`;
    }
    const dStep=Math.max(1,Math.ceil(n/8));
    let bars='';
    vals.forEach((v,i)=>{
      const bh=Math.max(1,(v/maxV)*cH);
      const x=PAD.left+i*bStep+bStep/2-bw/2;
      const y=PAD.top+cH-bh;
      const isHit=i===tipIdx;
      const opacity=isHit?'1':'0.82';
      const extra=isHit?` stroke="#fff" stroke-width="1"`:'';
      bars+=`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${color}" rx="2" opacity="${opacity}"${extra} data-action="sv-bar-tip" data-chart="${chartKey}" data-idx="${i}" data-v="${fmt(v,chartKey)}" data-date="${days[i].d} ${mo}" style="cursor:pointer"/>`;
      if(i%dStep===0) bars+=`<text x="${(x+bw/2).toFixed(1)}" y="${(PAD.top+cH+16).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#bbb">${days[i].d}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
      ${grid}${bars}
      <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
      <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
    </svg>`;
  }

  const CHARTS=[
    {key:'budget',        label:'⚔️ Бюджет',       color:'#6c63ff'},
    {key:'registrations', label:'📋 Регистрации',   color:'#7d3c98'},
    {key:'attended',      label:'👥 Дошли до веба',  color:'#10b981'},
    {key:'requests',      label:'✉️ Заявки',          color:'#f59e0b'},
    {key:'sales_sum',     label:'👑 Выручка',         color:'#ec4899'},
  ].filter(c=>funnelMetricEnabled(chs,c.key));
  if(!CHARTS.length) return '';
  return `<div class="sv-trend">
    <div class="sv-trend-title">📈 Динамика по дням
      ${tip?`<span class="sv-tip-badge">${tip.date}: <strong>${tip.v}</strong></span>`:'<span class="sv-tip-hint">нажмите на столбик</span>'}
    </div>
    <div class="sv-trend-grid-aw">
      ${CHARTS.map(c=>{
        const vals=days.map(d=>d[c.key]);
        const total=vals.reduce((s,v)=>s+v,0);
        const isTipThis=tip?.chart===c.key;
        return `<div class="sv-trend-item">
          <div class="sv-trend-label">${c.label} <span class="sv-trend-total">${fmt(total,c.key)}</span>${isTipThis?` <span class="sv-tip-val">${tip.v}</span>`:''}</div>
          <div class="sv-trend-svg">${makeChart(c.key,vals,dailyPlan[c.key]||0,c.color)}</div>
        </div>`;
      }).join('')}
    </div>
  </div>`;
}

function renderSimplifiedFunnelView() {
  const funnel=getFunnel(state.activeFunnelId);
  if (!funnel) return renderDashboard();
  const chs=funnel.channels||[], mk=state.selectedMonth;
  const funnelColor=safeColor(funnel.color);
  const period=state.svPeriod||'week';
  const onlyProblems=!!state.svOnlyProblems;
  const expG=state.svExpandedGroups||{};

  const {from,to,planFrac}=svPeriodBounds(mk);
  const plansRaw=sumAllPlans(chs);
  const scaledRaw={};
  MANUAL.forEach(m=>{scaledRaw[m.key]=(plansRaw[m.key]||0)*planFrac;});
  const planM=computeMetrics(scaledRaw);
  const factM=computeMetrics(sumAllChannels(chs,from,to));

  const KPI=['budget','leads','sales_count','sales_sum','cpl','romi'];
  const pTabs=[{k:'month',l:'Месяц'},{k:'week',l:'Неделя'},{k:'day',l:'День'}];
  const pLabel={month:'за месяц',week:'за неделю',day:'за сегодня'}[period]||'';
  const insights=svInsights(factM,planM);
  const dot=s=>`<span class="sv-dot sv-dot-${s}"></span>`;

  const groups=SV_GROUPS.map(g=>{
    const rows=g.keys.map(key=>{
      const m=METRICS.find(x=>x.key===key);
      const fact=factM[key],plan=planM[key];
      const pct=achievePct(fact,plan);
      const st=svStatus(pct,m?.lowerBetter??false);
      const dev=(plan&&isFinite(fact))?fact-plan:null;
      return {key,m,fact,plan,pct,st,dev};
    }).filter(r=>!onlyProblems||(r.pct!==null&&isFinite(r.pct)&&Math.abs(r.pct-100)>10));
    return {...g,rows,expanded:expG[g.id]!==false};
  });

  return `
  <style>.sv-period-tabs{display:flex;gap:4px;margin:12px 0 20px;background:#f1f1f1;border-radius:10px;padding:4px;max-width:320px}
  .sv-period-tab{flex:1;padding:7px 0;border:none;background:transparent;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;color:#888;transition:all .15s}
  .sv-period-tab-active{background:#fff;color:#c9a227;box-shadow:0 1px 4px rgba(0,0,0,.12)}
  .sv-insights{background:#fafafa;border:1px solid #e8e8e8;border-radius:12px;padding:16px 20px;margin-bottom:20px}
  .sv-insights-title{font-weight:700;font-size:14px;margin-bottom:10px}
  .sv-insights-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
  .sv-insight{font-size:13px;padding:6px 12px;border-radius:7px;border-left:3px solid}
  .sv-insight-red{background:#fff3f3;border-color:#e53935;color:#b71c1c}
  .sv-insight-yellow{background:#fffbf0;border-color:#f9a825;color:#7a5800}
  .sv-insight-green{background:#f1faf1;border-color:#43a047;color:#1b5e20}
  .sv-kpi-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:12px;margin-bottom:20px}
  .sv-kpi-card{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:14px 16px;border-left-width:4px}
  .sv-kpi-card-red{border-left-color:#e53935}.sv-kpi-card-yellow{border-left-color:#f9a825}.sv-kpi-card-green{border-left-color:#43a047}.sv-kpi-card-neutral{border-left-color:#ccc}
  .sv-kpi-emoji{font-size:18px;margin-bottom:4px}.sv-kpi-label{font-size:10px;color:#999;font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px}
  .sv-kpi-fact{font-size:19px;font-weight:800;color:#111;margin-bottom:2px}.sv-kpi-plan{font-size:11px;color:#aaa;margin-bottom:6px}
  .sv-kpi-pct{font-size:13px;font-weight:700;margin-bottom:2px}
  .sv-kpi-pct-green{color:#2e7d32}.sv-kpi-pct-yellow{color:#e65100}.sv-kpi-pct-red{color:#c62828}.sv-kpi-pct-neutral{color:#888}
  .sv-kpi-comment{font-size:11px;color:#aaa}
  .sv-kpi-icon-img{width:36px;height:36px;margin-bottom:6px}.sv-kpi-icon-img img{width:100%;height:100%;object-fit:contain;border-radius:6px}
  .sv-kpi-bar{height:4px;border-radius:999px;background:#f0f0f0;margin:6px 0 4px;overflow:hidden}
  .sv-kpi-bar-fill{height:100%;border-radius:999px;transition:width .3s ease}
  .sv-kpi-bar-green{background:#43a047}.sv-kpi-bar-yellow{background:#f9a825}.sv-kpi-bar-red{background:#e53935}.sv-kpi-bar-neutral{background:#ccc}
  .sv-filter-bar{margin-bottom:16px}
  .sv-trend{background:#fafafa;border:1px solid #e8e8e8;border-radius:12px;padding:16px 20px;margin-top:20px;margin-bottom:8px}
  .sv-trend-title{font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .sv-tip-badge{font-size:12px;font-weight:600;background:#333;color:#fff;padding:3px 9px;border-radius:20px}
  .sv-tip-hint{font-size:11px;font-weight:400;color:#bbb}
  .sv-tip-val{font-size:11px;font-weight:700;background:#f0f0f0;color:#333;padding:1px 7px;border-radius:10px;margin-left:4px}
  .sv-trend-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}
  .sv-trend-total{font-size:11px;font-weight:700;background:#efefef;color:#444;padding:2px 8px;border-radius:10px;margin-left:6px}
  .sv-trend-item{display:flex;flex-direction:column;gap:4px}
  .sv-trend-label{font-size:12px;font-weight:600;color:#555;margin-bottom:2px;display:flex;align-items:center;flex-wrap:wrap}
  .sv-trend-svg{border-radius:6px;background:#fff;border:1px solid #eee}
  @media(max-width:600px){.sv-trend-grid{grid-template-columns:1fr}}
  .sv-groups{display:flex;flex-direction:column;gap:8px;margin-bottom:32px}
  .sv-group{border:1px solid #e5e5e5;border-radius:12px;overflow:hidden}
  .sv-group-header{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;font-weight:700;font-size:14px;cursor:pointer;background:#f8f8f8;user-select:none}
  .sv-group-header:hover{background:#f0f0f0}
  .sv-table-header{display:grid;grid-template-columns:2fr 1.2fr 1.2fr 1fr 1.2fr 0.5fr;gap:8px;padding:9px 16px;font-size:11px;font-weight:600;color:#999;text-transform:uppercase;border-bottom:1px solid #f0f0f0;background:#fcfcfc}
  .sv-table-row{display:grid;grid-template-columns:2fr 1.2fr 1.2fr 1fr 1.2fr 0.5fr;gap:8px;padding:11px 16px;font-size:13px;border-bottom:1px solid #f7f7f7;align-items:center}
  .sv-table-row:last-child{border-bottom:none}.sv-table-row:hover{background:#fafafa}
  .sv-metric-label{font-weight:500}.sv-cell-muted{color:#bbb}.sv-cell-fact{font-weight:600}
  .sv-cell-pct{font-weight:700}.sv-cell-pct-green{color:#2e7d32}.sv-cell-pct-yellow{color:#e65100}.sv-cell-pct-red{color:#c62828}.sv-cell-pct-neutral{color:#888}
  .sv-dev-neg{color:#c62828}.sv-dev-pos{color:#2e7d32}
  .sv-empty-group{padding:12px 16px;font-size:13px;color:#bbb}
  .sv-dot{display:inline-block;width:10px;height:10px;border-radius:50%;flex-shrink:0}
  .sv-dot-green{background:#43a047}.sv-dot-yellow{background:#f9a825}.sv-dot-red{background:#e53935}.sv-dot-neutral{background:#ccc}
  @media(max-width:640px){.sv-table-header,.sv-table-row{grid-template-columns:1.5fr 1fr 1fr;}.sv-table-header span:nth-child(n+4),.sv-table-row span:nth-child(n+4){display:none}.sv-kpi-grid{grid-template-columns:repeat(2,1fr)}}</style>
  <div class="shell">
    <div class="funnel-view-header">
      <button class="btn btn-ghost btn-sm" data-action="back">← Назад</button>
      <span class="funnel-color-dot" style="background:${funnelColor}"></span>
      <h1 class="funnel-view-title">${esc(funnel.name)} <span style="font-size:13px;background:#e8f4e8;color:#2e7d32;padding:2px 8px;border-radius:20px;font-weight:600">📊 РНП</span></h1>
      <div class="ml-auto flex gap-8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-sv-mode">📋 Детальный вид</button>
        <button type="button" class="btn btn-entry btn-sm" data-action="open-edit-funnel" data-id="${funnel.id}">✏️ Настройки</button>
        <button type="button" class="btn btn-entry btn-sm" data-action="open-add-channel">+ Канал</button>
        ${chs.length?`<button type="button" class="btn btn-entry btn-sm" data-action="open-add-facts">📥 Внести данные</button>`:''}
      </div>
    </div>
    ${renderMonthNav(mk)}
    <div class="sv-period-tabs">
      ${pTabs.map(t=>`<button type="button" class="sv-period-tab${period===t.k?' sv-period-tab-active':''}" data-action="sv-period" data-p="${t.k}">${t.l}</button>`).join('')}
    </div>
    ${renderSvSubSelector(mk)}
    ${chs.length===0?`<div class="empty-channels"><p>Каналов ещё нет 🙈</p><button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Добавить канал</button></div>`:`
    <div class="sv-insights">
      <div class="sv-insights-title">💡 Что важно ${pLabel}</div>
      <ul class="sv-insights-list">${insights.map(i=>`<li class="sv-insight sv-insight-${i.st}">${i.text}</li>`).join('')}</ul>
    </div>
    <div class="sv-kpi-grid">
      ${KPI.map(key=>{
        const m=METRICS.find(x=>x.key===key);
        const fact=factM[key],plan=planM[key];
        const pct=achievePct(fact,plan);
        const st=svStatus(pct,m?.lowerBetter??false);
        const cmt=svComment(pct,m?.lowerBetter??false);
        const imgSrc=METRIC_ICONS[key];
        const iconHtml=state.iconMode&&imgSrc
          ?`<div class="sv-kpi-icon-img"><img src="${imgSrc}" alt="${m?.emoji||''}" /></div>`
          :`<div class="sv-kpi-emoji">${SV_KPI_ICONS[key]||m?.emoji||''}</div>`;
        const barW=Math.min(100,Math.max(0,pct||0));
        return `<div class="sv-kpi-card sv-kpi-card-${st}">
          ${iconHtml}
          <div class="sv-kpi-label">${m?.label||key}</div>
          <div class="sv-kpi-fact">${fmt(fact,key)}</div>
          <div class="sv-kpi-plan">план: ${fmt(plan,key)}</div>
          <div class="sv-kpi-pct sv-kpi-pct-${st}">${pct!==null&&isFinite(pct)?Math.round(pct)+'%':'—'}</div>
          <div class="sv-kpi-bar"><div class="sv-kpi-bar-fill sv-kpi-bar-${st}" style="width:${barW}%"></div></div>
          <div class="sv-kpi-comment">${cmt}</div>
        </div>`;
      }).join('')}
    </div>
    <div class="sv-filter-bar">
      <button type="button" class="btn btn-sm ${onlyProblems?'btn-entry':'btn-ghost'}" data-action="sv-toggle-problems">
        ${onlyProblems?'✕ Все метрики':'⚠️ Только отклонения'}
      </button>
    </div>
    <div class="sv-groups">
      ${groups.map(g=>(g.rows.length===0&&onlyProblems)?'':`
        <div class="sv-group">
          <div class="sv-group-header" data-action="sv-toggle-group" data-group="${g.id}">
            <span>${g.label}</span><span class="sv-group-toggle">${g.expanded?'▼':'▶'}</span>
          </div>
          ${g.expanded?`<div class="sv-group-body">
            <div class="sv-table-header"><span>Метрика</span><span>План</span><span>Факт</span><span>Выполнение</span><span>Отклонение</span><span></span></div>
            ${g.rows.length===0?`<div class="sv-empty-group">Нет отклонений ✓</div>`:
              g.rows.map(({key,m,fact,plan,pct,st,dev})=>`
                <div class="sv-table-row">
                  <span class="sv-metric-label">${m?.emoji||''} ${m?.label||key}</span>
                  <span class="sv-cell-muted">${fmt(plan,key)}</span>
                  <span class="sv-cell-fact">${fmt(fact,key)}</span>
                  <span class="sv-cell-pct sv-cell-pct-${st}">${pct!==null&&isFinite(pct)?Math.round(pct)+'%':'—'}</span>
                  <span class="${dev!==null&&dev<0?'sv-dev-neg':dev>0?'sv-dev-pos':''}">${dev!==null&&isFinite(dev)?(dev>0?'+':'')+fmt(Math.abs(dev),key):'—'}</span>
                  <span>${dot(st)}</span>
                </div>`).join('')}
          </div>`:''}
        </div>`).join('')}
    </div>
    ${svTrendChart(chs, from, to, mk)}`}
  </div>`;
}

// ─── Render: AW Pace + Charts ────────────────────────────────────────────────

function renderAwPaceSection(chs, mk) {
  const mKeys = AW_MANUAL.map(m=>m.key);
  const today = todayISO();
  const { start, end } = monthBounds(mk);
  const totalDays    = daysInMonthKey(mk);
  const todayInMonth = today >= start && today <= end;
  const pastMonth    = today > end;
  const daysPassed   = todayInMonth
    ? Math.round((new Date(today)-new Date(start))/86400000)+1
    : (pastMonth ? totalDays : 0);
  const expectedFrac = totalDays > 0 ? daysPassed / totalDays : 0;
  const factTo       = todayInMonth ? today : end;
  const factRaw      = sumAllChannels(chs, start, factTo, mKeys);
  const plans        = sumAllPlans(chs, mKeys);
  const factM        = computeAwMetrics(factRaw);
  const planM        = computeAwMetrics(plans);

  const pItems = [
    { key:'budget',        emoji:'💰', label:'Бюджет',           linear:true,  window:true  },
    { key:'registrations', emoji:'📋', label:'Регистрации',       linear:true,  window:false },
    { key:'attended',      emoji:'👥', label:'Дошло до автовеба', linear:true,  window:false },
    { key:'requests',      emoji:'✉️',  label:'Заявки',            linear:true,  window:false },
    { key:'sales_count',   emoji:'🛒',  label:'Кол-во оплат',      linear:true,  window:false },
    { key:'sales_sum',     emoji:'💵', label:'Сумма оплат',        linear:true,  window:false },
    { key:'avg_check',     emoji:'🧾', label:'Средний чек',        linear:false, window:false },
    { key:'romi',          emoji:'📈', label:'ROMI',               linear:false, window:false },
  ];

  const rows = pItems.filter(pm=>funnelMetricEnabled(chs,pm.key)).map(pm => {
    const planVal = planM[pm.key], factVal = factM[pm.key];
    const expPct  = pm.linear ? Math.min(expectedFrac*100, 100) : 100;
    const expVal  = pm.linear ? planVal * expectedFrac : planVal;
    const rawPct  = planVal > 0 ? factVal/planVal*100 : 0;
    const barPct  = planVal > 0 ? Math.min(rawPct, 100) : 0;
    let cls;
    if (!planVal) { cls = 'neutral'; }
    else if (pm.window) { const r=expPct>0?rawPct/expPct:1; cls=(r>=0.9&&r<=1.1)?'ahead':(r>=0.8&&r<=1.2)?'ok':'behind'; }
    else { cls = rawPct>=expPct?'ahead':rawPct>=expPct*0.8?'ok':'behind'; }
    const statusTx = pm.window
      ? {ahead:'✅ в норме', ok:'⚡ лёгкое отклонение', behind:'⚠️ отклонение', neutral:''}[cls]
      : {ahead:'✅ в графике', ok:'⚡ чуть отстаёт', behind:'⚠️ отстаёт', neutral:''}[cls];
    return `<div class="pace-row">
      <div class="pace-label">${pm.emoji} ${pm.label}</div>
      <div class="pace-bar-wrap"><div class="pace-bar">
        <div class="pace-fill ${cls}" style="width:${barPct}%"></div>
        ${todayInMonth&&planVal>0&&pm.linear?`<div class="pace-today-marker" style="left:${expPct}%"></div>`:''}
      </div></div>
      <div class="pace-vals">
        <span class="pace-fact">${fmt(factVal,pm.key)}</span>
        ${planVal>0&&pm.linear?`<span class="pace-sep">/</span><span class="pace-exp">${fmt(expVal,pm.key)} ожид.</span>`:''}
        ${planVal>0?`<span class="pace-plan">план: ${fmt(planVal,pm.key)}</span>`:''}
        ${statusTx?`<span class="pace-status ${cls}">${statusTx}</span>`:''}
      </div>
    </div>`;
  }).join('');

  const dayInfo = todayInMonth ? `день ${daysPassed} из ${totalDays}` : (pastMonth ? 'месяц завершён' : 'месяц ещё не начался');
  return `<div class="pace-section">
    <div class="pace-header">
      <span class="pace-title">📅 Темп выполнения плана</span>
      <span class="pace-hint">${fmtMonthFull(mk)} · ${dayInfo}</span>
    </div>
    ${rows}
  </div>`;
}

function renderLineChartAw(chs, metricKey, mk) {
  const {start,end}=monthBounds(mk);
  const allDates=new Set();
  chs.forEach(ch=>Object.keys(ch.facts||{}).forEach(d=>{ if(d>=start&&d<=end) allDates.add(d); }));
  const dates=[...allDates].sort();
  if(!dates.length) return `<div class="chart-empty">Нет данных за ${fmtMonthFull(mk)} 📭<br><span style="font-size:12px">Вноси ежедневные данные — здесь появится график!</span></div>`;

  const series=chs.map(ch=>({
    name:escAttr(ch.name), color:safeColor(ch.color),
    values:dates.map(date=>{
      if(!ch.facts?.[date]||!Object.keys(ch.facts[date]).length) return null;
      const v=computeAwMetrics(ch.facts[date])[metricKey];
      return(isFinite(v)&&v>0)?v:null;
    }),
  }));
  const allVals=series.flatMap(s=>s.values.filter(v=>v!==null));
  if(!allVals.length) return `<div class="chart-empty">Недостаточно данных для выбранной метрики</div>`;

  const W=900,H=260,PAD={top:20,right:24,bottom:46,left:64};
  const cW=W-PAD.left-PAD.right,cH=H-PAD.top-PAD.bottom;
  const maxV=Math.max(...allVals)*1.12;
  const xs=i=>PAD.left+(dates.length>1?(i/(dates.length-1))*cW:cW/2);
  const ys=v=>PAD.top+cH-(v/maxV)*cH;
  const th=chartTheme();
  let grid='';
  for(let i=0;i<=4;i++){
    const frac=i/4,y=PAD.top+cH*(1-frac),val=maxV*frac;
    grid+=`<line x1="${PAD.left}" y1="${y}" x2="${W-PAD.right}" y2="${y}" stroke="${th.grid}" stroke-width="1"/>`;
    grid+=`<text x="${PAD.left-6}" y="${y+4}" text-anchor="end" font-size="10" fill="${th.text}">${fmt(val,metricKey)}</text>`;
  }
  const step=Math.max(1,Math.ceil(dates.length/10));
  let xLabels='';
  dates.forEach((d,i)=>{ if(i%step!==0&&i!==dates.length-1)return; const[,mo,dy]=d.split('-'); xLabels+=`<text x="${xs(i)}" y="${H-PAD.bottom+16}" text-anchor="middle" font-size="10" fill="${th.text}">${+dy}.${mo}</text>`; });
  let paths='';
  series.forEach(s=>{
    const pts=s.values.map((v,i)=>v!==null?{x:xs(i),y:ys(v)}:null);
    let segs=[],cur=[];
    pts.forEach(p=>{if(p)cur.push(p);else if(cur.length){segs.push(cur);cur=[];}});
    if(cur.length) segs.push(cur);
    segs.forEach(seg=>{
      if(seg.length<2)return;
      const lineD=`M ${seg.map(p=>`${p.x},${p.y}`).join(' L ')}`;
      const areaD=`M ${seg[0].x},${PAD.top+cH} L ${seg.map(p=>`${p.x},${p.y}`).join(' L ')} L ${seg[seg.length-1].x},${PAD.top+cH} Z`;
      paths+=`<path d="${areaD}" fill="${s.color}" opacity=".07"/>`;
      paths+=`<path d="${lineD}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    });
    pts.forEach((p,pi)=>{
      if(!p)return;
      const dv2=s.values[pi],d2=dates[pi];
      paths+=`<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="1.5" data-action="chart-dot-click" data-label="${d2} · ${s.name}" data-val="${dv2!==null?fmt(dv2,metricKey):'—'}" style="cursor:pointer"/>`;
    });
  });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
    ${grid}${xLabels}${paths}
    <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
    <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
  </svg>`;
}

function renderAnnualChartAw(chs, metricKey, year) {
  const mKeys=AW_MANUAL.map(m=>m.key);
  const monthData=Array.from({length:12},(_,i)=>{
    const mk=`${year}-${String(i+1).padStart(2,'0')}`;
    const {start,end}=monthBounds(mk);
    return{i,label:MONTHS_SHORT[i],mk,fact:computeAwMetrics(sumAllChannels(chs,start,end,mKeys))};
  });
  const allVals=monthData.map(m=>m.fact[metricKey]).filter(v=>v>0);
  if(!allVals.length) return `<div class="chart-empty">Нет данных за ${year} 📭<br><span style="font-size:12px">Данные будут появляться по мере внесения ежедневных фактов</span></div>`;
  const W=900,H=220,PAD={top:20,right:24,bottom:36,left:64};
  const cW=W-PAD.left-PAD.right,cH=H-PAD.top-PAD.bottom;
  const planVal=computeAwMetrics(sumAllPlans(chs,mKeys))[metricKey];
  const maxV=Math.max(...allVals,planVal||0)*1.12||1;
  const barW=(cW/12)*0.6,barGap=cW/12;
  const barX=i=>PAD.left+i*barGap+barGap*0.2;
  const barH=v=>v>0?(v/maxV)*cH:0;
  const curM=new Date().getMonth();
  const th2=chartTheme();
  let grid='';
  for(let i=0;i<=4;i++){
    const frac=i/4,y=PAD.top+cH*(1-frac),val=maxV*frac;
    grid+=`<line x1="${PAD.left}" y1="${y}" x2="${W-PAD.right}" y2="${y}" stroke="${th2.grid}" stroke-width="1"/>`;
    grid+=`<text x="${PAD.left-6}" y="${y+4}" text-anchor="end" font-size="10" fill="${th2.text}">${fmtShort(val,metricKey)}</text>`;
  }
  if(planVal>0){
    const py=PAD.top+cH-(planVal/maxV)*cH;
    grid+=`<line x1="${PAD.left}" y1="${py}" x2="${W-PAD.right}" y2="${py}" stroke="#ff6b35" stroke-width="1.5" stroke-dasharray="6,3" opacity=".65"/>`;
    grid+=`<text x="${W-PAD.right+4}" y="${py+4}" font-size="9" fill="#ff6b35" opacity=".8">план</text>`;
  }
  let bars='';
  monthData.forEach(({i,label,fact})=>{
    const v=fact[metricKey],h=barH(v),x=barX(i),y=PAD.top+cH-h;
    const isCur=i===curM,isPast=i<curM;
    const clr=v>0?(isCur?'#ff6b35':isPast?'#2ec4b6':'#d1d5db'):'#f3f4f6';
    const clickAttrs=v>0?` data-action="chart-bar-click" data-month="${label}" data-val="${fmt(v,metricKey)}" style="cursor:pointer"`:'';
    bars+=`<rect x="${x}" y="${Math.max(y,PAD.top)}" width="${barW}" height="${Math.max(h,1)}" fill="${clr}" rx="3"${clickAttrs}/>`;
    bars+=`<text x="${x+barW/2}" y="${H-PAD.bottom+14}" text-anchor="middle" font-size="10" fill="${isCur?'#ff6b35':'#9ca3af'}" font-weight="${isCur?'700':'400'}">${label}</text>`;
    if(v>0&&h>16) bars+=`<text x="${x+barW/2}" y="${y-3}" text-anchor="middle" font-size="9" fill="${clr}">${fmtShort(v,metricKey)}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
    ${grid}${bars}
    <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th2.axis}" stroke-width="1.5"/>
    <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th2.axis}" stroke-width="1.5"/>
  </svg>`;
}

function renderAwChartSection(funnel, chs, mk) {
  const availMetrics=AW_CHART_METRICS.filter(m=>funnelMetricEnabled(chs,m.key));
  if(!availMetrics.length) return '';
  if(!availMetrics.find(m=>m.key===state.awChartMetric)) state.awChartMetric=availMetrics[0].key;
  const tabs=availMetrics.map(m=>`<button class="chart-tab${m.key===state.awChartMetric?' active':''}" data-action="set-aw-chart-metric" data-metric="${m.key}">${m.label}</button>`).join('');
  const legend=chs.map(ch=>`<div class="legend-item"><div class="legend-dot" style="background:${safeColor(ch.color)}"></div>${esc(ch.name)}</div>`).join('');
  return `<div class="chart-section">
    <div class="chart-header">
      <h3 class="chart-title">Динамика по дням — ${fmtMonthFull(mk)}</h3>
      <div class="chart-tabs">${tabs}</div>
    </div>
    <div class="chart-legend" style="padding:8px 20px;border-bottom:1px solid var(--line)">${legend}</div>
    <div class="chart-body">${renderLineChartAw(chs,state.awChartMetric,mk)}</div>
  </div>`;
}

function renderAwAnnualSection(funnel, chs) {
  const year=new Date().getFullYear();
  const availAnnual=AW_ANNUAL_METRICS.filter(m=>funnelMetricEnabled(chs,m.key));
  if(!availAnnual.length) return '';
  if(!availAnnual.find(m=>m.key===state.awAnnualMetric)) state.awAnnualMetric=availAnnual[0].key;
  const tabs=availAnnual.map(m=>`<button class="chart-tab${m.key===state.awAnnualMetric?' active':''}" data-action="set-aw-annual-metric" data-metric="${m.key}">${m.label}</button>`).join('');
  return `<div class="chart-section">
    <div class="chart-header">
      <h3 class="chart-title">Динамика по месяцам — ${year}</h3>
      <div class="chart-tabs">${tabs}</div>
    </div>
    <div class="chart-body">${renderAnnualChartAw(chs,state.awAnnualMetric,year)}</div>
  </div>`;
}

// ─── Render: Autowebinar funnel view ─────────────────────────────────────────

function renderSimplifiedAwView(funnel) {
  const chs=funnel.channels||[], mk=state.selectedMonth;
  const funnelColor=safeColor(funnel.color);
  const period=state.svPeriod||'week';
  const onlyProblems=!!state.svOnlyProblems;
  const expG=state.svExpandedGroups||{};
  const {from,to,planFrac}=svPeriodBounds(mk);
  const mKeys=AW_MANUAL.map(m=>m.key);
  const plansRaw=sumAllPlans(chs,mKeys);
  const scaledRaw={};
  AW_MANUAL.forEach(m=>{scaledRaw[m.key]=(plansRaw[m.key]||0)*planFrac;});
  const planM=computeAwMetrics(scaledRaw);
  const factM=computeAwMetrics(sumAllChannels(chs,from,to,mKeys));
  const KPI=['budget','registrations','attended','requests','sales_count','sales_sum','avg_check','romi'].filter(key=>funnelMetricEnabled(chs,key));
  const pTabs=[{k:'month',l:'Месяц'},{k:'week',l:'Неделя'},{k:'day',l:'День'}];
  const pLabel={month:'за месяц',week:'за неделю',day:'за сегодня'}[period]||'';
  const insights=svInsightsAw(factM,planM);
  const dot=s=>`<span class="sv-dot sv-dot-${s}"></span>`;
  const groups=AW_SV_GROUPS.map(g=>{
    const rows=g.keys.map(key=>{
      const m=AW_METRICS.find(x=>x.key===key);
      const fact=factM[key],plan=planM[key];
      const pct=achievePct(fact,plan);
      const st=svStatus(pct,m?.lowerBetter??false);
      const dev=(plan&&isFinite(fact))?fact-plan:null;
      return {key,m,fact,plan,pct,st,dev};
    }).filter(r=>!onlyProblems||(r.pct!==null&&isFinite(r.pct)&&Math.abs(r.pct-100)>10));
    return {...g,rows,expanded:expG[g.id]!==false};
  });
  return `
  <style>.sv-period-tabs{display:flex;gap:4px;margin:12px 0 20px;background:#f1f1f1;border-radius:10px;padding:4px;max-width:320px}
  .sv-period-tab{flex:1;padding:7px 0;border:none;background:transparent;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;color:#888;transition:all .15s}
  .sv-period-tab-active{background:#fff;color:#c9a227;box-shadow:0 1px 4px rgba(0,0,0,.12)}
  .sv-insights{background:#fafafa;border:1px solid #e8e8e8;border-radius:12px;padding:16px 20px;margin-bottom:20px}
  .sv-insights-title{font-weight:700;font-size:14px;margin-bottom:10px}
  .sv-insights-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
  .sv-insight{font-size:13px;padding:6px 12px;border-radius:7px;border-left:3px solid}
  .sv-insight-red{background:#fff3f3;border-color:#e53935;color:#b71c1c}
  .sv-insight-yellow{background:#fffbf0;border-color:#f9a825;color:#7a5800}
  .sv-insight-green{background:#f1faf1;border-color:#43a047;color:#1b5e20}
  .sv-kpi-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:12px;margin-bottom:20px}
  .sv-kpi-card{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:14px 16px;border-left-width:4px}
  .sv-kpi-card-red{border-left-color:#e53935}.sv-kpi-card-yellow{border-left-color:#f9a825}.sv-kpi-card-green{border-left-color:#43a047}.sv-kpi-card-neutral{border-left-color:#ccc}
  .sv-kpi-emoji{font-size:18px;margin-bottom:4px}.sv-kpi-label{font-size:10px;color:#999;font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px}
  .sv-kpi-fact{font-size:19px;font-weight:800;color:#111;margin-bottom:2px}.sv-kpi-plan{font-size:11px;color:#aaa;margin-bottom:6px}
  .sv-kpi-pct{font-size:13px;font-weight:700;margin-bottom:2px}
  .sv-kpi-pct-green{color:#2e7d32}.sv-kpi-pct-yellow{color:#e65100}.sv-kpi-pct-red{color:#c62828}.sv-kpi-pct-neutral{color:#888}
  .sv-kpi-comment{font-size:11px;color:#aaa}
  .sv-kpi-bar{height:4px;border-radius:999px;background:#f0f0f0;margin:6px 0 4px;overflow:hidden}
  .sv-kpi-bar-fill{height:100%;border-radius:999px;transition:width .3s ease}
  .sv-kpi-bar-green{background:#43a047}.sv-kpi-bar-yellow{background:#f9a825}.sv-kpi-bar-red{background:#e53935}.sv-kpi-bar-neutral{background:#ccc}
  .sv-kpi-icon-img{width:36px;height:36px;margin-bottom:6px}.sv-kpi-icon-img img{width:100%;height:100%;object-fit:contain;border-radius:6px}
  .sv-filter-bar{margin-bottom:16px}
  .sv-trend{background:#fafafa;border:1px solid #e8e8e8;border-radius:12px;padding:16px 20px;margin-top:20px;margin-bottom:8px}
  .sv-trend-title{font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .sv-tip-badge{font-size:12px;font-weight:600;background:#333;color:#fff;padding:3px 9px;border-radius:20px}
  .sv-tip-hint{font-size:11px;font-weight:400;color:#bbb}
  .sv-tip-val{font-size:11px;font-weight:700;background:#f0f0f0;color:#333;padding:1px 7px;border-radius:10px;margin-left:4px}
  .sv-trend-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  .sv-trend-grid-aw{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
  .sv-trend-total{font-size:11px;font-weight:700;background:#efefef;color:#444;padding:2px 8px;border-radius:10px;margin-left:6px}
  .sv-trend-item{display:flex;flex-direction:column;gap:4px}
  .sv-trend-label{font-size:12px;font-weight:600;color:#555;margin-bottom:2px;display:flex;align-items:center;flex-wrap:wrap}
  .sv-trend-svg{border-radius:6px;background:#fff;border:1px solid #eee;overflow:hidden}
  .sv-trend-days{display:flex;padding:0 2px;font-size:9px;color:#bbb;overflow:hidden}
  .sv-trend-days span{flex:1;text-align:center}
  @media(max-width:500px){.sv-trend-grid{grid-template-columns:1fr}}
  .sv-groups{display:flex;flex-direction:column;gap:8px;margin-bottom:32px}
  .sv-group{border:1px solid #e5e5e5;border-radius:12px;overflow:hidden}
  .sv-group-header{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;font-weight:700;font-size:14px;cursor:pointer;background:#f8f8f8;user-select:none}
  .sv-group-header:hover{background:#f0f0f0}
  .sv-table-header{display:grid;grid-template-columns:2fr 1.2fr 1.2fr 1fr 1.2fr 0.5fr;gap:8px;padding:9px 16px;font-size:11px;font-weight:600;color:#999;text-transform:uppercase;border-bottom:1px solid #f0f0f0;background:#fcfcfc}
  .sv-table-row{display:grid;grid-template-columns:2fr 1.2fr 1.2fr 1fr 1.2fr 0.5fr;gap:8px;padding:11px 16px;font-size:13px;border-bottom:1px solid #f7f7f7;align-items:center}
  .sv-table-row:last-child{border-bottom:none}.sv-table-row:hover{background:#fafafa}
  .sv-metric-label{font-weight:500}.sv-cell-muted{color:#bbb}.sv-cell-fact{font-weight:600}
  .sv-cell-pct{font-weight:700}.sv-cell-pct-green{color:#2e7d32}.sv-cell-pct-yellow{color:#e65100}.sv-cell-pct-red{color:#c62828}.sv-cell-pct-neutral{color:#888}
  .sv-dev-neg{color:#c62828}.sv-dev-pos{color:#2e7d32}
  .sv-empty-group{padding:12px 16px;font-size:13px;color:#bbb}
  .sv-dot{display:inline-block;width:10px;height:10px;border-radius:50%;flex-shrink:0}
  .sv-dot-green{background:#43a047}.sv-dot-yellow{background:#f9a825}.sv-dot-red{background:#e53935}.sv-dot-neutral{background:#ccc}
  @media(max-width:900px){.sv-trend-grid-aw{grid-template-columns:repeat(2,1fr)}}
  @media(max-width:600px){.sv-trend-grid-aw{grid-template-columns:1fr}}
  @media(max-width:640px){.sv-table-header,.sv-table-row{grid-template-columns:1.5fr 1fr 1fr;}.sv-table-header span:nth-child(n+4),.sv-table-row span:nth-child(n+4){display:none}.sv-kpi-grid{grid-template-columns:repeat(2,1fr)}}</style>
  <div class="shell">
    <div class="funnel-view-header">
      <button class="btn btn-ghost btn-sm" data-action="back">← Назад</button>
      <span class="funnel-color-dot" style="background:${funnelColor}"></span>
      <h1 class="funnel-view-title">${esc(funnel.name)} <span style="font-size:13px;background:#f3e8ff;color:#7d3c98;padding:2px 8px;border-radius:20px;font-weight:600">🎬 Автовеб</span></h1>
      <div class="ml-auto flex gap-8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-sv-mode">📋 Детальный вид</button>
        <button type="button" class="btn btn-entry btn-sm" data-action="open-edit-funnel" data-id="${funnel.id}">✏️ Настройки</button>
        <button type="button" class="btn btn-entry btn-sm" data-action="open-add-channel">+ Канал</button>
        ${chs.length?`<button type="button" class="btn btn-entry btn-sm" data-action="open-add-facts">📥 Внести данные</button>`:''}
      </div>
    </div>
    ${renderMonthNav(mk)}
    <div class="sv-period-tabs">
      ${pTabs.map(t=>`<button type="button" class="sv-period-tab${period===t.k?' sv-period-tab-active':''}" data-action="sv-period" data-p="${t.k}">${t.l}</button>`).join('')}
    </div>
    ${renderSvSubSelector(mk)}
    ${chs.length===0?`<div class="empty-channels"><p>Каналов ещё нет 🙈</p><button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Добавить канал</button></div>`:`
    <div class="sv-insights">
      <div class="sv-insights-title">💡 Что важно ${pLabel}</div>
      <ul class="sv-insights-list">${insights.map(i=>`<li class="sv-insight sv-insight-${i.st}">${i.text}</li>`).join('')}</ul>
    </div>
    <div class="sv-kpi-grid">
      ${KPI.map(key=>{
        const m=AW_METRICS.find(x=>x.key===key);
        const fact=factM[key],plan=planM[key];
        const pct=achievePct(fact,plan);
        const st=svStatus(pct,m?.lowerBetter??false);
        const cmt=svComment(pct,m?.lowerBetter??false);
        const imgSrc=AW_METRIC_ICONS[key];
        const iconHtml=state.iconMode&&imgSrc
          ?`<div class="sv-kpi-icon-img"><img src="${imgSrc}" alt="${m?.emoji||''}" /></div>`
          :`<div class="sv-kpi-emoji">${AW_KPI_ICONS[key]||m?.emoji||''}</div>`;
        const barW=Math.min(100,Math.max(0,pct||0));
        return `<div class="sv-kpi-card sv-kpi-card-${st}">
          ${iconHtml}
          <div class="sv-kpi-label">${m?.label||key}</div>
          <div class="sv-kpi-fact">${fmt(fact,key)}</div>
          <div class="sv-kpi-plan">план: ${fmt(plan,key)}</div>
          <div class="sv-kpi-pct sv-kpi-pct-${st}">${pct!==null&&isFinite(pct)?Math.round(pct)+'%':'—'}</div>
          <div class="sv-kpi-bar"><div class="sv-kpi-bar-fill sv-kpi-bar-${st}" style="width:${barW}%"></div></div>
          <div class="sv-kpi-comment">${cmt}</div>
        </div>`;
      }).join('')}
    </div>
    <div class="sv-filter-bar">
      <button type="button" class="btn btn-sm ${onlyProblems?'btn-entry':'btn-ghost'}" data-action="sv-toggle-problems">
        ${onlyProblems?'✕ Все метрики':'⚠️ Только отклонения'}
      </button>
    </div>
    <div class="sv-groups">
      ${groups.map(g=>(g.rows.length===0&&onlyProblems)?'':`
        <div class="sv-group">
          <div class="sv-group-header" data-action="sv-toggle-group" data-group="${g.id}">
            <span>${g.label}</span><span class="sv-group-toggle">${g.expanded?'▼':'▶'}</span>
          </div>
          ${g.expanded?`<div class="sv-group-body">
            <div class="sv-table-header"><span>Метрика</span><span>План</span><span>Факт</span><span>Выполнение</span><span>Отклонение</span><span></span></div>
            ${g.rows.length===0?`<div class="sv-empty-group">Нет отклонений ✓</div>`:
              g.rows.map(({key,m,fact,plan,pct,st,dev})=>`
                <div class="sv-table-row">
                  <span class="sv-metric-label">${m?.emoji||''} ${m?.label||key}</span>
                  <span class="sv-cell-muted">${fmt(plan,key)}</span>
                  <span class="sv-cell-fact">${fmt(fact,key)}</span>
                  <span class="sv-cell-pct sv-cell-pct-${st}">${pct!==null&&isFinite(pct)?Math.round(pct)+'%':'—'}</span>
                  <span class="${dev!==null&&dev<0?'sv-dev-neg':dev>0?'sv-dev-pos':''}">${dev!==null&&isFinite(dev)?(dev>0?'+':'')+fmt(Math.abs(dev),key):'—'}</span>
                  <span>${dot(st)}</span>
                </div>`).join('')}
          </div>`:''}
        </div>`).join('')}
    </div>
    ${svTrendChartAw(chs,from,to,mk)}`}
  </div>`;
}

function renderAutowebinarFunnelView(funnel) {
  if (state.funnelViewMode==='simplified') return renderSimplifiedAwView(funnel);
  const chs=funnel.channels||[], mk=state.selectedMonth;
  const funnelColor=safeColor(funnel.color);
  const weeks=getWeeksInMonth(mk);
  if(weeks.length && state.activeWeekIdx>=weeks.length) state.activeWeekIdx=weeks.length-1;
  const activeWeek=weeks[state.activeWeekIdx]||null;
  const mKeys=AW_MANUAL.map(m=>m.key);
  const {start:mStart,end:mEnd}=monthBounds(mk);
  const today=todayISO();
  const activeDates=activeWeek?getDatesInWeek(activeWeek,mk):[];
  const opts={ computeFn:computeAwMetrics, manual:AW_MANUAL, metrics:AW_METRICS };

  const planFact=computeAwMetrics(sumAllPlans(chs,mKeys));
  const factFact=computeAwMetrics(sumAllChannels(chs,mStart,mEnd,mKeys));

  const colgroup=`<colgroup>
    <col style="min-width:200px;width:200px">
    <col style="min-width:115px"><col style="min-width:115px"><col style="min-width:60px;width:60px">
    ${weeks.map(()=>'<col style="min-width:130px">').join('')}
    ${activeDates.map(()=>'<col style="min-width:92px">').join('')}
  </colgroup>`;
  const weekCols=weeks.map((w,i)=>`<th class="col-week${i===0?' th-week-sep':''}" colspan="1">Нед ${w.num}<br><span style="font-weight:400;font-size:9.5px;opacity:.6">${w.label}</span></th>`).join('');
  const dayCols=activeDates.length?`<th class="th-day-sep" colspan="${activeDates.length}">📅 Дни: ${activeWeek.label}</th>`:'';
  const daySubCols=activeDates.map(d=>{
    return `<th class="th-day-sep" style="min-width:92px;text-align:right">${fmtDayLabel(d)}<br><span style="font-weight:400;font-size:9px;opacity:.6">П / Ф (%)</span></th>`;
  }).join('');
  const weekSubCols=weeks.map((w,i)=>`<th class="${i===0?'th-week-sep':''}" style="min-width:130px;text-align:right">План&nbsp;/&nbsp;Факт&nbsp;(%)</th>`).join('');
  const thead=`<thead>
    <tr class="row-group">
      <th class="th-metric sticky" rowspan="2">Метрика</th>
      <th colspan="3">${fmtMonthFull(mk)}</th>
      ${weekCols}${dayCols}
    </tr>
    <tr class="row-sub">
      <th>План</th><th>Факт</th><th>%</th>
      ${weekSubCols}${daySubCols}
    </tr>
  </thead>`;

  const summaryGroup=`<div class="table-scroll-group" data-scroll-sync>
    <table class="funnel-table">${colgroup}${thead}
      <tbody>${renderSummaryRows(planFact,factFact,chs,weeks,activeDates,today,mk,opts)}</tbody>
    </table>
  </div>`;
  const channelGroups=chs.map(ch=>`<div class="table-scroll-group" data-scroll-sync>
    <table class="funnel-table">${colgroup}
      <tbody>${renderChannelRows(ch,funnel,weeks,activeDates,today,mk,opts)}</tbody>
    </table>
  </div>`).join('');

  return `<div class="shell">
    <div class="funnel-view-header">
      <button class="btn btn-ghost btn-sm" data-action="back">← Назад</button>
      <span class="funnel-color-dot" style="background:${funnelColor}"></span>
      <h1 class="funnel-view-title">${esc(funnel.name)} <span style="font-size:13px;background:#f3e8ff;color:#7d3c98;padding:2px 8px;border-radius:20px;font-weight:600">🎬 Автовеб</span></h1>
      <div class="ml-auto flex gap-8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-sv-mode">📊 Упрощённый вид</button>
        <button class="btn btn-entry btn-sm" data-action="open-edit-funnel" data-id="${funnel.id}">✏️ Настройки</button>
        <button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Канал</button>
        ${chs.length?`<button class="btn btn-entry btn-sm" data-action="open-add-facts">📥 Внести данные</button>`:''}
      </div>
    </div>
    ${renderMonthNav(mk)}
    ${chs.length ? renderAwKpiRow(chs,mk) : ''}
    ${chs.length ? renderAwPaceSection(chs,mk) : ''}
    ${weeks.length ? renderAwWeekCards(weeks,chs,mk) : ''}
    <div class="table-section">
      <div class="table-section-title">📋 Автовебинарная воронка — план/факт
        ${activeWeek?`<span style="font-family:'Inter';font-size:12px;color:var(--muted);font-weight:500">— нед. ${activeWeek.num} (${activeWeek.label})</span>`:''}
      </div>
      ${chs.length===0
        ?`<div class="empty-channels"><p>Каналов ещё нет 🙈</p><button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Добавить канал</button></div>`
        :`<div class="table-wrap">${summaryGroup}${channelGroups}</div>`}
    </div>
    ${chs.length ? renderAwChartSection(funnel,chs,mk) : ''}
    ${chs.length ? renderAwAnnualSection(funnel,chs) : ''}
  </div>`;
}

// ─── Render: Tripwire helpers ─────────────────────────────────────────────────

function renderTwWeekCards(weeks, chs, mk) {
  const today=todayISO();
  const planRaw=sumAllTwPlans(chs,mk);
  return `<div class="week-cards">
    ${weeks.map((w,i) => {
      const frac=weekPlanFraction(w,mk);
      const {start:ws,end:we}=weekInMonthRange(w,mk);
      const wFact=computeTwMetrics(sumTwChannels(chs,ws,we,mk));
      const wPlanLeads=(planRaw.leads||0)*frac;
      const rPct=achievePct(wFact.leads,wPlanLeads);
      const fillPct=rPct!==null?Math.min(rPct,100):0;
      const cls=pctClass(rPct,false);
      const fillClr={good:'#10b981',ok:'#f59e0b',bad:'#ef4444',neutral:'#cbd5e1'}[cls];
      const active=i===state.activeWeekIdx;
      const allDates=getDatesInWeek(w,mk);
      const dots=allDates.map(d=>{
        const hasData=chs.some(ch=>Object.keys(ch.facts?.[d]||{}).length>0);
        const isTod=d===today, isFut=d>today;
        return `<div class="wk-day-dot${hasData?' has-data':''}${isTod?' is-today':''}${isFut?' future':''}" title="${fmtDateShort(d)}">${new Date(d+'T00:00:00').getDate()}</div>`;
      }).join('');
      return `<div class="week-card${active?' active':''}" data-action="set-week" data-idx="${i}">
        <div class="wk-top"><span class="wk-num">Нед ${w.num}</span>${rPct!==null?`<span class="pct-pill ${cls}" style="font-size:10px">${Math.round(rPct)}%</span>`:''}</div>
        <div class="wk-dates">${w.label}</div>
        <div class="wk-bar"><div class="wk-fill" style="width:${fillPct}%;background:${fillClr}"></div></div>
        <div class="wk-days">${dots}</div>
      </div>`;
    }).join('')}
  </div>`;
}

function renderLineChartTw(chs, metricKey, mk) {
  const {start,end}=monthBounds(mk);
  const allDates=new Set();
  chs.forEach(ch=>Object.keys(ch.facts||{}).forEach(d=>{ if(d>=start&&d<=end) allDates.add(d); }));
  const dates=[...allDates].sort();
  if(!dates.length) return `<div class="chart-empty">Нет данных за ${fmtMonthFull(mk)} 📭<br><span style="font-size:12px">Вноси ежедневные данные — здесь появится график!</span></div>`;
  const series=chs.map(ch=>{
    const prices=getChPlan(ch,mk,TW_PRICES.map(p=>p.key));
    return {
      name:escAttr(ch.name), color:safeColor(ch.color),
      values:dates.map(date=>{
        if(!ch.facts?.[date]||!Object.keys(ch.facts[date]).length) return null;
        const df=ch.facts[date];
        const tw_sum=(df.purchases_1||0)*(prices.price_1||0)+(df.purchases_2||0)*(prices.price_2||0)+(df.purchases_3||0)*(prices.price_3||0);
        const v=computeTwMetrics({...df,tripwire_sum:tw_sum})[metricKey];
        return(isFinite(v)&&v>0)?v:null;
      }),
    };
  });
  const allVals=series.flatMap(s=>s.values.filter(v=>v!==null));
  if(!allVals.length) return `<div class="chart-empty">Недостаточно данных для выбранной метрики</div>`;
  const W=900,H=260,PAD={top:20,right:24,bottom:46,left:64};
  const cW=W-PAD.left-PAD.right,cH=H-PAD.top-PAD.bottom;
  const maxV=Math.max(...allVals)*1.12;
  const xs=i=>PAD.left+(dates.length>1?(i/(dates.length-1))*cW:cW/2);
  const ys=v=>PAD.top+cH-(v/maxV)*cH;
  const th=chartTheme();
  let grid='';
  for(let i=0;i<=4;i++){
    const frac=i/4,y=PAD.top+cH*(1-frac),val=maxV*frac;
    grid+=`<line x1="${PAD.left}" y1="${y}" x2="${W-PAD.right}" y2="${y}" stroke="${th.grid}" stroke-width="1"/>`;
    grid+=`<text x="${PAD.left-6}" y="${y+4}" text-anchor="end" font-size="10" fill="${th.text}">${fmt(val,metricKey)}</text>`;
  }
  const step=Math.max(1,Math.ceil(dates.length/10));
  let xLabels='';
  dates.forEach((d,i)=>{ if(i%step!==0&&i!==dates.length-1)return; const[,mo,dy]=d.split('-'); xLabels+=`<text x="${xs(i)}" y="${H-PAD.bottom+16}" text-anchor="middle" font-size="10" fill="${th.text}">${+dy}.${mo}</text>`; });
  let paths='';
  series.forEach(s=>{
    const pts=s.values.map((v,i)=>v!==null?{x:xs(i),y:ys(v)}:null);
    let segs=[],cur=[];
    pts.forEach(p=>{if(p)cur.push(p);else if(cur.length){segs.push(cur);cur=[];}});
    if(cur.length) segs.push(cur);
    segs.forEach(seg=>{
      if(seg.length<2)return;
      const lineD=`M ${seg.map(p=>`${p.x},${p.y}`).join(' L ')}`;
      const areaD=`M ${seg[0].x},${PAD.top+cH} L ${seg.map(p=>`${p.x},${p.y}`).join(' L ')} L ${seg[seg.length-1].x},${PAD.top+cH} Z`;
      paths+=`<path d="${areaD}" fill="${s.color}" opacity=".07"/>`;
      paths+=`<path d="${lineD}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    });
    pts.forEach((p,pi)=>{
      if(!p)return;
      const dv2=s.values[pi],d2=dates[pi];
      paths+=`<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="1.5" data-action="chart-dot-click" data-label="${d2} · ${s.name}" data-val="${dv2!==null?fmt(dv2,metricKey):'—'}" style="cursor:pointer"/>`;
    });
  });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
    ${grid}${xLabels}${paths}
    <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
    <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
  </svg>`;
}

function renderAnnualChartTw(chs, metricKey, year) {
  const monthData=Array.from({length:12},(_,i)=>{
    const mk=`${year}-${String(i+1).padStart(2,'0')}`;
    const {start,end}=monthBounds(mk);
    return { i, label:MONTHS_SHORT[i], mk, fact:computeTwMetrics(sumTwChannels(chs,start,end,mk)) };
  });
  const allVals=monthData.map(m=>m.fact[metricKey]).filter(v=>v>0);
  if(!allVals.length) return `<div class="chart-empty">Нет данных за ${year} 📭<br><span style="font-size:12px">Данные будут появляться по мере внесения ежедневных фактов</span></div>`;
  const W=900,H=220,PAD={top:20,right:24,bottom:36,left:64};
  const cW=W-PAD.left-PAD.right,cH=H-PAD.top-PAD.bottom;
  const curMo=new Date().getMonth();
  const th=chartTheme();
  const curMk=`${year}-${String(new Date().getMonth()+1).padStart(2,'0')}`;
  const planVal=computeTwMetrics(sumAllTwPlans(chs,curMk))[metricKey];
  const maxV=Math.max(...allVals,planVal||0)*1.12||1;
  const barW=(cW/12)*0.6, barGap=cW/12;
  let grid='';
  for(let i=0;i<=4;i++){
    const frac=i/4,y=PAD.top+cH*(1-frac),val=maxV*frac;
    grid+=`<line x1="${PAD.left}" y1="${y.toFixed(1)}" x2="${W-PAD.right}" y2="${y.toFixed(1)}" stroke="${th.grid}" stroke-width="1"/>`;
    grid+=`<text x="${(PAD.left-4).toFixed(1)}" y="${(y+4).toFixed(1)}" text-anchor="end" font-size="9" fill="${th.text}">${fmtAxisNum(val,metricKey)}</text>`;
  }
  if(planVal>0){
    const py=PAD.top+cH*(1-planVal/maxV);
    grid+=`<line x1="${PAD.left}" y1="${py.toFixed(1)}" x2="${W-PAD.right}" y2="${py.toFixed(1)}" stroke="#ff6b35" stroke-width="1.2" stroke-dasharray="4,3" opacity=".65"/>`;
    grid+=`<text x="${(W-PAD.right+3).toFixed(1)}" y="${(py+4).toFixed(1)}" font-size="8.5" fill="#ff6b35" opacity=".8">план</text>`;
  }
  let bars='';
  monthData.forEach((m,i)=>{
    const v=m.fact[metricKey]||0;
    if(!v) return;
    const bh=(v/maxV)*cH, x=PAD.left+i*barGap+(barGap-barW)/2, y=PAD.top+cH-bh;
    const isCur=i===curMo;
    bars+=`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" fill="${isCur?'#e67e22':'#a0aec0'}" rx="3" data-action="chart-bar-click" data-month="${m.label}" data-val="${fmt(v,metricKey)}" style="cursor:pointer"/>`;
    bars+=`<text x="${(x+barW/2).toFixed(1)}" y="${(PAD.top+cH+14).toFixed(1)}" text-anchor="middle" font-size="9" fill="${th.text}">${m.label}</text>`;
  });
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
    ${grid}${bars}
    <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
    <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
  </svg>`;
}

function renderTwChartSection(funnel, chs, mk) {
  const availMetrics=TW_CHART_METRICS.filter(m=>funnelMetricEnabled(chs,m.key));
  if(!availMetrics.length) return '';
  if(!availMetrics.find(m=>m.key===state.twChartMetric)) state.twChartMetric=availMetrics[0].key;
  const tabs=availMetrics.map(m=>`<button class="chart-tab${m.key===state.twChartMetric?' active':''}" data-action="set-tw-chart-metric" data-metric="${m.key}">${m.label}</button>`).join('');
  const legend=chs.map(ch=>`<div class="legend-item"><div class="legend-dot" style="background:${safeColor(ch.color)}"></div>${esc(ch.name)}</div>`).join('');
  return `<div class="chart-section">
    <div class="chart-header">
      <h3 class="chart-title">Динамика по дням — ${fmtMonthFull(mk)}</h3>
      <div class="chart-tabs">${tabs}</div>
    </div>
    <div class="chart-legend" style="padding:8px 20px;border-bottom:1px solid var(--line)">${legend}</div>
    <div class="chart-body">${renderLineChartTw(chs,state.twChartMetric,mk)}</div>
  </div>`;
}

function renderTwAnnualSection(funnel, chs) {
  const year=new Date().getFullYear();
  const availAnnual=TW_ANNUAL_METRICS.filter(m=>funnelMetricEnabled(chs,m.key));
  if(!availAnnual.length) return '';
  if(!availAnnual.find(m=>m.key===state.twAnnualMetric)) state.twAnnualMetric=availAnnual[0].key;
  const tabs=availAnnual.map(m=>`<button class="chart-tab${m.key===state.twAnnualMetric?' active':''}" data-action="set-tw-annual-metric" data-metric="${m.key}">${m.label}</button>`).join('');
  return `<div class="chart-section">
    <div class="chart-header">
      <h3 class="chart-title">Динамика по месяцам — ${year}</h3>
      <div class="chart-tabs">${tabs}</div>
    </div>
    <div class="chart-body">${renderAnnualChartTw(chs,state.twAnnualMetric,year)}</div>
  </div>`;
}

function svInsightsTw(factM, planM) {
  const checks=[
    {key:'budget',      label:'Бюджет',    lb:'window'},
    {key:'leads',       label:'Лиды',       lb:false},
    {key:'total_sales', label:'Выручка',    lb:false},
    {key:'romi',        label:'ROMI',       lb:false},
    {key:'cpl',         label:'Цена лида',  lb:true},
  ];
  const out=[], probs=[];
  for (const c of checks) {
    const fact=factM[c.key], plan=planM[c.key];
    if (!plan||!isFinite(fact)) continue;
    const pct=fact/plan*100, r=Math.round(pct);
    const st=svStatus(pct,c.lb);
    if (st==='red')       { out.push({st,text:`${c.label}: ${r}% от плана`}); probs.push(c.label); }
    else if(st==='yellow'){ out.push({st,text:`${c.label}: ${r}% — внимание`}); }
    else                  { out.push({st,text:`${c.label}: ${r}% — норма`}); }
  }
  if (factM.cr_purchase>0&&factM.cr_purchase<3)
    out.push({st:'red',text:`CR в оплату ${factM.cr_purchase.toFixed(1)}% — низкая конверсия`});
  else if(factM.cr_purchase>=5)
    out.push({st:'green',text:`CR в оплату ${factM.cr_purchase.toFixed(1)}% — хорошо 🛒`});
  if (probs.length) out.unshift({st:'red',text:`Зона внимания: ${probs.slice(0,3).join(', ')}`});
  else if(out.length&&out.every(x=>x.st==='green')) out.unshift({st:'green',text:'Все ключевые метрики в норме 🎉'});
  else if(!out.length) out.push({st:'green',text:'Внесите данные для анализа'});
  return out.slice(0,5);
}

function svTrendChartTw(chs, from, to, mk) {
  const days=[];
  const cur=new Date(from+'T00:00:00');
  const endD=new Date(to+'T00:00:00');
  while(cur<=endD){
    const iso=toISO(new Date(cur));
    const raw=sumTwChannels(chs,iso,iso,mk);
    const d=computeTwMetrics(raw);
    days.push({iso,day:new Date(cur).getDate(),budget:d.budget||0,leads:d.leads||0,total_purchases:d.total_purchases||0,total_sales:d.total_sales||0});
    cur.setDate(cur.getDate()+1);
  }
  if(days.length<2) return '';
  const totalDays=daysInMonthKey(mk);
  const planRaw=sumAllTwPlans(chs,mk);
  const planM=computeTwMetrics(planRaw);
  const dailyPlan={
    budget:(planM.budget||0)/totalDays,
    leads:(planM.leads||0)/totalDays,
    total_purchases:(planM.total_purchases||0)/totalDays,
    total_sales:(planM.total_sales||0)/totalDays,
  };
  const tip=state.svBarTip;
  const mo=MONTHS_SHORT[Number(from.split('-')[1])-1]||'';
  const th=chartTheme();
  function makeChart(chartKey,vals,planDay,color){
    const W=400,H=200,PAD={top:22,right:50,bottom:30,left:62};
    const cW=W-PAD.left-PAD.right,cH=H-PAD.top-PAD.bottom;
    const n=vals.length;
    const maxV=Math.max(...vals,planDay*1.1,1);
    const bStep=cW/n;
    const bw=Math.max(2,bStep*0.65);
    const tipIdx=(tip?.chart===chartKey)?tip.idx:-1;
    let grid='';
    for(let i=0;i<=4;i++){
      const frac=i/4,y=PAD.top+cH*(1-frac),val=maxV*frac;
      grid+=`<line x1="${PAD.left}" y1="${y.toFixed(1)}" x2="${W-PAD.right}" y2="${y.toFixed(1)}" stroke="${th.grid}" stroke-width="1"/>`;
      grid+=`<text x="${(PAD.left-4).toFixed(1)}" y="${(y+3.5).toFixed(1)}" text-anchor="end" font-size="9" fill="${th.text}">${fmtAxisNum(val,chartKey)}</text>`;
    }
    if(planDay>0){
      const py=PAD.top+cH-(planDay/maxV)*cH;
      grid+=`<line x1="${PAD.left}" y1="${py.toFixed(1)}" x2="${W-PAD.right}" y2="${py.toFixed(1)}" stroke="#ff6b35" stroke-width="1.2" stroke-dasharray="4,3" opacity=".65"/>`;
      grid+=`<text x="${(W-PAD.right+3).toFixed(1)}" y="${(py+3.5).toFixed(1)}" font-size="8.5" fill="#ff6b35" opacity=".8">план</text>`;
    }
    const dStep=Math.max(1,Math.ceil(n/8));
    let bars='';
    vals.forEach((v,i)=>{
      const bh=Math.max(1,(v/maxV)*cH);
      const x=PAD.left+i*bStep+bStep/2-bw/2;
      const y=PAD.top+cH-bh;
      const isHit=i===tipIdx;
      const opacity=isHit?'1':'0.82';
      const extra=isHit?` stroke="#fff" stroke-width="1"`:'';
      bars+=`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${bh.toFixed(1)}" fill="${color}" rx="2" opacity="${opacity}"${extra} data-action="sv-bar-tip" data-chart="${chartKey}" data-idx="${i}" data-v="${fmt(v,chartKey)}" data-date="${days[i].day} ${mo}" style="cursor:pointer"/>`;
      if(i%dStep===0) bars+=`<text x="${(x+bw/2).toFixed(1)}" y="${(PAD.top+cH+16).toFixed(1)}" text-anchor="middle" font-size="8.5" fill="#bbb">${days[i].day}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
      ${grid}${bars}
      <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
      <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
    </svg>`;
  }
  const CHARTS=[
    {key:'budget',          label:'💰 Бюджет',     color:'#6c63ff'},
    {key:'leads',           label:'🎯 Лиды',        color:'#e67e22'},
    {key:'total_purchases', label:'🛒 Покупки',     color:'#10b981'},
    {key:'total_sales',     label:'💵 Выручка',     color:'#ec4899'},
  ].filter(c=>funnelMetricEnabled(chs,c.key));
  const trendItems=CHARTS.map(c=>{
    const vals=days.map(d=>d[c.key]||0);
    const totalTip=vals.reduce((a,b)=>a+b,0);
    return `<div class="sv-trend-item">
      <div class="sv-trend-label">${c.label}<span class="sv-trend-total">${fmt(totalTip,c.key)}</span></div>
      <div class="sv-trend-svg">${makeChart(c.key,vals,dailyPlan[c.key]||0,c.color)}</div>
    </div>`;
  }).join('');
  if(!trendItems) return '';
  return `<div class="sv-trend">
    <div class="sv-trend-title">📊 Динамика по дням <span class="sv-tip-hint">(нажми на столбик)</span>
      ${tip?`<span class="sv-tip-badge">${tip.date}: ${tip.v}</span>`:''}
    </div>
    <div class="sv-trend-grid">${trendItems}</div>
  </div>`;
}

function renderSimplifiedTwView(funnel) {
  const chs=funnel.channels||[], mk=state.selectedMonth;
  const funnelColor=safeColor(funnel.color);
  const period=state.svPeriod||'week';
  const onlyProblems=!!state.svOnlyProblems;
  const expG=state.svExpandedGroups||{};
  const {from,to,planFrac}=svPeriodBounds(mk);
  const planRaw=sumAllTwPlans(chs,mk);
  const scaledRaw={};
  [...TW_MANUAL.map(m=>m.key),'tripwire_sum'].forEach(k=>{scaledRaw[k]=(planRaw[k]||0)*planFrac;});
  const planM=computeTwMetrics(scaledRaw);
  const factM=computeTwMetrics(sumTwChannels(chs,from,to,mk));
  const KPI=TW_KPI_KEYS.filter(key=>funnelMetricEnabled(chs,key));
  const pTabs=[{k:'month',l:'Месяц'},{k:'week',l:'Неделя'},{k:'day',l:'День'}];
  const pLabel={month:'за месяц',week:'за неделю',day:'за сегодня'}[period]||'';
  const insights=svInsightsTw(factM,planM);
  const dot=s=>`<span class="sv-dot sv-dot-${s}"></span>`;
  const groups=TW_SV_GROUPS.map(g=>{
    const rows=g.keys
      .filter(key=>funnelMetricEnabled(chs,key))
      .map(key=>{
        const m=TW_METRICS.find(x=>x.key===key);
        const fact=factM[key],plan=planM[key];
        const pct=achievePct(fact,plan);
        const st=svStatus(pct,m?.lowerBetter??false);
        const dev=(plan&&isFinite(fact))?fact-plan:null;
        return {key,m,fact,plan,pct,st,dev};
      }).filter(r=>!onlyProblems||(r.pct!==null&&isFinite(r.pct)&&Math.abs(r.pct-100)>10));
    return {...g,rows,expanded:expG[g.id]!==false};
  });
  return `<style>
  .sv-period-tabs{display:flex;gap:4px;margin:12px 0 20px;background:#f1f1f1;border-radius:10px;padding:4px;max-width:320px}
  .sv-period-tab{flex:1;padding:7px 0;border:none;background:transparent;border-radius:7px;cursor:pointer;font-size:13px;font-weight:600;color:#888;transition:all .15s}
  .sv-period-tab-active{background:#fff;color:#c9a227;box-shadow:0 1px 4px rgba(0,0,0,.12)}
  .sv-insights{background:#fafafa;border:1px solid #e8e8e8;border-radius:12px;padding:16px 20px;margin-bottom:20px}
  .sv-insights-title{font-weight:700;font-size:14px;margin-bottom:10px}
  .sv-insights-list{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}
  .sv-insight{font-size:13px;padding:6px 12px;border-radius:7px;border-left:3px solid}
  .sv-insight-red{background:#fff3f3;border-color:#e53935;color:#b71c1c}
  .sv-insight-yellow{background:#fffbf0;border-color:#f9a825;color:#7a5800}
  .sv-insight-green{background:#f1faf1;border-color:#43a047;color:#1b5e20}
  .sv-kpi-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:12px;margin-bottom:20px}
  .sv-kpi-card{background:#fff;border:1px solid #e5e5e5;border-radius:12px;padding:14px 16px;border-left-width:4px}
  .sv-kpi-card-red{border-left-color:#e53935}.sv-kpi-card-yellow{border-left-color:#f9a825}.sv-kpi-card-green{border-left-color:#43a047}.sv-kpi-card-neutral{border-left-color:#ccc}
  .sv-kpi-emoji{font-size:18px;margin-bottom:4px}.sv-kpi-label{font-size:10px;color:#999;font-weight:600;text-transform:uppercase;letter-spacing:.4px;margin-bottom:6px}
  .sv-kpi-fact{font-size:19px;font-weight:800;color:#111;margin-bottom:2px}.sv-kpi-plan{font-size:11px;color:#aaa;margin-bottom:6px}
  .sv-kpi-pct{font-size:13px;font-weight:700;margin-bottom:2px}
  .sv-kpi-pct-green{color:#2e7d32}.sv-kpi-pct-yellow{color:#e65100}.sv-kpi-pct-red{color:#c62828}.sv-kpi-pct-neutral{color:#888}
  .sv-kpi-comment{font-size:11px;color:#aaa}
  .sv-kpi-bar{height:4px;border-radius:999px;background:#f0f0f0;margin:6px 0 4px;overflow:hidden}
  .sv-kpi-bar-fill{height:100%;border-radius:999px;transition:width .3s ease}
  .sv-kpi-bar-green{background:#43a047}.sv-kpi-bar-yellow{background:#f9a825}.sv-kpi-bar-red{background:#e53935}.sv-kpi-bar-neutral{background:#ccc}
  .sv-filter-bar{margin-bottom:16px}
  .sv-trend{background:#fafafa;border:1px solid #e8e8e8;border-radius:12px;padding:16px 20px;margin-top:20px;margin-bottom:8px}
  .sv-trend-title{font-weight:700;font-size:14px;margin-bottom:14px;display:flex;align-items:center;gap:10px;flex-wrap:wrap}
  .sv-tip-badge{font-size:12px;font-weight:600;background:#333;color:#fff;padding:3px 9px;border-radius:20px}
  .sv-tip-hint{font-size:11px;font-weight:400;color:#bbb}
  .sv-tip-val{font-size:11px;font-weight:700;background:#f0f0f0;color:#333;padding:1px 7px;border-radius:10px;margin-left:4px}
  .sv-trend-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
  .sv-trend-total{font-size:11px;font-weight:700;background:#efefef;color:#444;padding:2px 8px;border-radius:10px;margin-left:6px}
  .sv-trend-item{display:flex;flex-direction:column;gap:4px}
  .sv-trend-label{font-size:12px;font-weight:600;color:#555;margin-bottom:2px;display:flex;align-items:center;flex-wrap:wrap}
  .sv-trend-svg{border-radius:6px;background:#fff;border:1px solid #eee;overflow:hidden}
  .sv-groups{display:flex;flex-direction:column;gap:8px;margin-bottom:32px}
  .sv-group{border:1px solid #e5e5e5;border-radius:12px;overflow:hidden}
  .sv-group-header{display:flex;justify-content:space-between;align-items:center;padding:12px 16px;font-weight:700;font-size:14px;cursor:pointer;background:#f8f8f8;user-select:none}
  .sv-group-header:hover{background:#f0f0f0}
  .sv-table-header{display:grid;grid-template-columns:2fr 1.2fr 1.2fr 1fr 1.2fr 0.5fr;gap:8px;padding:9px 16px;font-size:11px;font-weight:600;color:#999;text-transform:uppercase;border-bottom:1px solid #f0f0f0;background:#fcfcfc}
  .sv-table-row{display:grid;grid-template-columns:2fr 1.2fr 1.2fr 1fr 1.2fr 0.5fr;gap:8px;padding:11px 16px;font-size:13px;border-bottom:1px solid #f7f7f7;align-items:center}
  .sv-table-row:last-child{border-bottom:none}.sv-table-row:hover{background:#fafafa}
  .sv-metric-label{font-weight:500}.sv-cell-muted{color:#bbb}.sv-cell-fact{font-weight:600}
  .sv-cell-pct{font-weight:700}.sv-cell-pct-green{color:#2e7d32}.sv-cell-pct-yellow{color:#e65100}.sv-cell-pct-red{color:#c62828}.sv-cell-pct-neutral{color:#888}
  .sv-dev-neg{color:#c62828}.sv-dev-pos{color:#2e7d32}
  .sv-empty-group{padding:12px 16px;font-size:13px;color:#bbb}
  .sv-dot{display:inline-block;width:10px;height:10px;border-radius:50%;flex-shrink:0}
  .sv-dot-green{background:#43a047}.sv-dot-yellow{background:#f9a825}.sv-dot-red{background:#e53935}.sv-dot-neutral{background:#ccc}
  @media(max-width:500px){.sv-trend-grid{grid-template-columns:1fr}}
  @media(max-width:640px){.sv-table-header,.sv-table-row{grid-template-columns:1.5fr 1fr 1fr;}.sv-table-header span:nth-child(n+4),.sv-table-row span:nth-child(n+4){display:none}.sv-kpi-grid{grid-template-columns:repeat(2,1fr)}}</style>
  <div class="shell">
    <div class="funnel-view-header">
      <button class="btn btn-ghost btn-sm" data-action="back">← Назад</button>
      <span class="funnel-color-dot" style="background:${funnelColor}"></span>
      <h1 class="funnel-view-title">${esc(funnel.name)} <span style="font-size:13px;background:#fef3e2;color:#e67e22;padding:2px 8px;border-radius:20px;font-weight:600">🪤 Трипваер</span></h1>
      <div class="ml-auto flex gap-8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-sv-mode">📋 Детальный вид</button>
        <button type="button" class="btn btn-entry btn-sm" data-action="open-edit-funnel" data-id="${funnel.id}">✏️ Настройки</button>
        <button type="button" class="btn btn-entry btn-sm" data-action="open-add-channel">+ Канал</button>
        ${chs.length?`<button type="button" class="btn btn-entry btn-sm" data-action="open-add-facts">📥 Внести данные</button>`:''}
      </div>
    </div>
    ${renderMonthNav(mk)}
    <div class="sv-period-tabs">
      ${pTabs.map(t=>`<button type="button" class="sv-period-tab${period===t.k?' sv-period-tab-active':''}" data-action="sv-period" data-p="${t.k}">${t.l}</button>`).join('')}
    </div>
    ${renderSvSubSelector(mk)}
    ${chs.length===0?`<div class="empty-channels"><p>Каналов ещё нет 🙈</p><button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Добавить канал</button></div>`:`
    <div class="sv-insights">
      <div class="sv-insights-title">💡 Что важно ${pLabel}</div>
      <ul class="sv-insights-list">${insights.map(i=>`<li class="sv-insight sv-insight-${i.st}">${i.text}</li>`).join('')}</ul>
    </div>
    <div class="kpi-mode-bar"><button class="btn btn-mode-toggle" data-action="toggle-icon-mode">${state.iconMode?'⚔️ Фэнтезийные иконки включены — вернуть стандартные':'🗡 Сменить режим — фэнтезийные иконки'}</button></div>
    <div class="sv-kpi-grid">
      ${KPI.map(key=>{
        const m=TW_METRICS.find(x=>x.key===key);
        const fact=factM[key],plan=planM[key];
        const pct=achievePct(fact,plan);
        const st=svStatus(pct,m?.lowerBetter??false);
        const cmt=svComment(pct,m?.lowerBetter??false);
        const barW=Math.min(100,Math.max(0,pct||0));
        const imgSrc=TW_METRIC_ICONS[key];
        const iconHtml=state.iconMode&&imgSrc
          ?`<div class="sv-kpi-icon-img"><img src="${imgSrc}" alt="${m?.emoji||''}" /></div>`
          :`<div class="sv-kpi-emoji">${TW_KPI_ICONS[key]||m?.emoji||''}</div>`;
        return `<div class="sv-kpi-card sv-kpi-card-${st}">
          ${iconHtml}
          <div class="sv-kpi-label">${m?.label||key}</div>
          <div class="sv-kpi-fact">${fmt(fact,key)}</div>
          <div class="sv-kpi-plan">план: ${fmt(plan,key)}</div>
          <div class="sv-kpi-pct sv-kpi-pct-${st}">${pct!==null&&isFinite(pct)?Math.round(pct)+'%':'—'}</div>
          <div class="sv-kpi-bar"><div class="sv-kpi-bar-fill sv-kpi-bar-${st}" style="width:${barW}%"></div></div>
          <div class="sv-kpi-comment">${cmt}</div>
        </div>`;
      }).join('')}
    </div>
    <div class="sv-filter-bar">
      <button type="button" class="btn btn-sm ${onlyProblems?'btn-entry':'btn-ghost'}" data-action="sv-toggle-problems">
        ${onlyProblems?'✕ Все метрики':'⚠️ Только отклонения'}
      </button>
    </div>
    <div class="sv-groups">
      ${groups.map(g=>(g.rows.length===0&&onlyProblems)?'':`
        <div class="sv-group">
          <div class="sv-group-header" data-action="sv-toggle-group" data-group="${g.id}">
            <span>${g.label}</span><span class="sv-group-toggle">${g.expanded?'▼':'▶'}</span>
          </div>
          ${g.expanded?`<div class="sv-group-body">
            <div class="sv-table-header"><span>Метрика</span><span>План</span><span>Факт</span><span>Выполнение</span><span>Отклонение</span><span></span></div>
            ${g.rows.length===0?`<div class="sv-empty-group">Нет отклонений ✓</div>`:
              g.rows.map(({key,m,fact,plan,pct,st,dev})=>`
                <div class="sv-table-row">
                  <span class="sv-metric-label">${m?.emoji||''} ${m?.label||key}</span>
                  <span class="sv-cell-muted">${fmt(plan,key)}</span>
                  <span class="sv-cell-fact">${fmt(fact,key)}</span>
                  <span class="sv-cell-pct sv-cell-pct-${st}">${pct!==null&&isFinite(pct)?Math.round(pct)+'%':'—'}</span>
                  <span class="${dev!==null&&dev<0?'sv-dev-neg':dev>0?'sv-dev-pos':''}">${dev!==null&&isFinite(dev)?(dev>0?'+':'')+fmt(Math.abs(dev),key):'—'}</span>
                  <span>${dot(st)}</span>
                </div>`).join('')}
          </div>`:''}
        </div>`).join('')}
    </div>
    ${svTrendChartTw(chs,from,to,mk)}`}
  </div>`;
}

function renderTwPriceBar(chs, mk) {
  if (!chs.length) return '';
  const prices = chs.length ? chs.map(ch => {
    const mKeys = TW_PRICES.map(p=>p.key);
    return getChPlan(ch, mk, mKeys);
  }) : [];
  const avgPrice = key => prices.length ? Math.round(prices.reduce((s,p)=>s+(p[key]||0),0)/prices.length) : 0;
  const chips = TW_PRICES.filter(p => {
    const purchKey = 'purchases_' + p.key.slice(-1);
    return funnelMetricEnabled(chs, purchKey);
  }).map(p => {
    const val = avgPrice(p.key);
    if (state.twPriceEdit === p.key) {
      return `<span class="tw-price-chip tw-price-chip-edit">
        <span class="tw-price-label">${p.label}:</span>
        <input type="number" class="tw-price-input" id="tw-pi-${p.key}" value="${val}" min="0" style="width:90px;padding:2px 6px;border:1px solid #c9a227;border-radius:4px;font-size:13px" />
        <button class="btn btn-entry btn-xs" data-action="save-tw-price" data-price-key="${p.key}" style="padding:2px 8px">✓</button>
        <button class="btn btn-ghost btn-xs" data-action="cancel-tw-price" style="padding:2px 8px">✕</button>
      </span>`;
    }
    return `<button class="tw-price-chip" data-action="edit-tw-price" data-price-key="${p.key}">
      ${p.label}: <b>${val>0?fmt(val,p.key):'—'}</b> <span style="font-size:10px;opacity:.6">✏️</span>
    </button>`;
  }).join('');
  if (!chips) return '';
  return `<style>
  .tw-price-bar{display:flex;flex-wrap:wrap;gap:8px;padding:8px 0 4px;align-items:center}
  .tw-price-chip{background:#f8f4e8;border:1px solid #e6b140;border-radius:20px;padding:5px 14px;font-size:13px;cursor:pointer;color:#7a5800;font-weight:500;transition:background .15s}
  .tw-price-chip:hover{background:#fef3c7}
  .tw-price-chip-edit{background:#fff;border:1.5px solid #c9a227;border-radius:20px;padding:4px 10px;font-size:13px;display:inline-flex;align-items:center;gap:6px}
  .tw-price-label{color:#7a5800;font-weight:600}
  </style>
  <div class="tw-price-bar">${chips}</div>`;
}

// ─── Render: Tripwire funnel view ─────────────────────────────────────────────

function renderTripwireFunnelView(funnel) {
  try { return _renderTripwireFunnelViewInner(funnel); }
  catch(err) {
    console.error('TW render failed:', err);
    const funnelColor=safeColor(funnel.color);
    const chs=funnel.channels||[];
    return `<div class="shell">
      <div class="funnel-view-header">
        <button class="btn btn-ghost btn-sm" data-action="back">← Назад</button>
        <span class="funnel-color-dot" style="background:${funnelColor}"></span>
        <h1 class="funnel-view-title">${esc(funnel.name)}</h1>
        <div class="ml-auto flex gap-8">
          <button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Канал</button>
          ${chs.length?`<button class="btn btn-entry btn-sm" data-action="open-add-facts">📥 Внести данные</button>`:''}
        </div>
      </div>
      <div style="margin:20px;padding:16px;background:#fff3f3;border:1px solid #e53935;border-radius:8px;color:#b71c1c;font-size:13px">
        <b>Ошибка рендера:</b> ${esc(err?.message||String(err))}
        <br><small>Открой консоль браузера (F12) для деталей</small>
      </div>
    </div>`;
  }
}
function _renderTripwireFunnelViewInner(funnel) {
  if (state.funnelViewMode==='simplified') return renderSimplifiedTwView(funnel);
  const chs=funnel.channels||[], mk=state.selectedMonth;
  const funnelColor=safeColor(funnel.color);
  const {start,end}=monthBounds(mk);
  const today=todayISO();
  const factRaw=sumTwChannels(chs,start,end,mk);
  const planRaw=sumAllTwPlans(chs,mk);
  const factM=computeTwMetrics(factRaw);
  const planM=computeTwMetrics(planRaw);
  const weeks=getWeeksInMonth(mk);
  if(weeks.length && state.activeWeekIdx>=weeks.length) state.activeWeekIdx=weeks.length-1;
  const activeWeek=weeks[state.activeWeekIdx]||null;

  function kpiCard(key) {
    const m=TW_METRICS.find(x=>x.key===key);
    if (!m || !funnelMetricEnabled(chs,key)) return '';
    const f=factM[key], p=planM[key];
    const pct=achievePct(f,p);
    const cls=pct!==null?pctClass(pct,m.lowerBetter):'neutral';
    const fill=pct!==null?Math.min(pct,150):0;
    const fillClr={good:'#10b981',ok:'#f59e0b',bad:'#ef4444',neutral:'#d1d5db'}[cls];
    const topHtml=state.iconMode&&TW_METRIC_ICONS[key]
      ?`<div class="kpi-card-icon"><img src="${TW_METRIC_ICONS[key]}" class="kpi-icon-img" alt="${m.emoji||key}" /></div>`
      :`<div class="kpi-card-emoji">${TW_KPI_ICONS[key]||m.emoji}</div>`;
    return `<div class="kpi-card">
      ${topHtml}
      <div class="kpi-card-label">${m.label}</div>
      <div class="kpi-card-fact">${fmt(f,key)}</div>
      <div class="kpi-card-plan">план: ${fmt(p,key)}</div>
      <div class="kpi-card-bar"><div class="kpi-card-fill" style="width:${fill}%;background:${fillClr}"></div></div>
      ${pct!==null?`<span class="pct-pill ${cls}">${Math.round(pct)}%</span>`:''}
    </div>`;
  }

  // Pace section
  const totalDays=daysInMonthKey(mk);
  const todayInMonth=today>=start&&today<=end;
  const pastMonth=today>end;
  const daysPassed=todayInMonth?Math.round((new Date(today)-new Date(start))/86400000)+1:(pastMonth?totalDays:0);
  const expFrac=totalDays>0?daysPassed/totalDays:0;
  const paceKeys=['budget','leads','purchases_1','purchases_2','purchases_3','flagship_count','flagship_sum','total_purchases','tripwire_sum','total_sales'];
  const paceRows=paceKeys.filter(key=>funnelMetricEnabled(chs,key)).map(key=>{
    const m=TW_METRICS.find(x=>x.key===key); if(!m) return '';
    const planVal=planM[key], factVal=factM[key];
    const isLinear=m.manual||key==='total_purchases'||key==='tripwire_sum'||key==='total_sales';
    const expPct=isLinear?Math.min(expFrac*100,100):100;
    const rawPct=planVal>0?factVal/planVal*100:0;
    const barPct=planVal>0?Math.min(rawPct,100):0;
    const isBudget=m.lowerBetter==='window';
    let cls;
    if(!planVal){cls='neutral';}
    else if(isBudget){const r=expPct>0?rawPct/expPct:1;cls=(r>=0.9&&r<=1.1)?'ahead':(r>=0.8&&r<=1.2)?'ok':'behind';}
    else{cls=rawPct>=expPct?'ahead':rawPct>=expPct*0.8?'ok':'behind';}
    const statusTx=isBudget?{ahead:'✅ в норме',ok:'⚡ лёгкое отклонение',behind:'⚠️ отклонение',neutral:''}[cls]:{ahead:'✅ в графике',ok:'⚡ чуть отстаёт',behind:'⚠️ отстаёт',neutral:''}[cls];
    const expVal=isLinear?planVal*expFrac:planVal;
    return `<div class="pace-row">
      <div class="pace-label">${m.emoji} ${m.label}</div>
      <div class="pace-bar-wrap"><div class="pace-bar">
        <div class="pace-fill ${cls}" style="width:${barPct}%"></div>
        ${todayInMonth&&planVal>0&&isLinear?`<div class="pace-today-marker" style="left:${expPct}%"></div>`:''}
      </div></div>
      <div class="pace-vals">
        <span class="pace-fact">${fmt(factVal,key)}</span>
        ${planVal>0&&isLinear?`<span class="pace-sep">/</span><span class="pace-exp">${fmt(expVal,key)} ожид.</span>`:''}
        ${planVal>0?`<span class="pace-plan">план: ${fmt(planVal,key)}</span>`:''}
        ${statusTx?`<span class="pace-status ${cls}">${statusTx}</span>`:''}
      </div>
    </div>`;
  }).join('');

  // Tier breakdown
  const tierRows=[1,2,3].map(i=>{
    const pk=`purchases_${i}`, enabled=funnelMetricEnabled(chs,pk);
    if(!enabled) return '';
    const fp=factM[pk], pp=planM[pk];
    const prices=chs.map(ch=>getChPlan(ch,mk,TW_PRICES.map(p=>p.key)));
    const price=prices.length?prices[0][`price_${i}`]||0:0;
    const rev=fp*price;
    return `<tr>
      <td>Тариф ${i}</td>
      <td style="text-align:right;color:#aaa">${price>0?fmt(price,`price_${i}`):'—'}</td>
      <td style="text-align:right;font-weight:700">${fmt(fp,pk)}</td>
      <td style="text-align:right">${pp>0?fmt(pp,pk):'—'}</td>
      <td style="text-align:right;color:#10b981">${price>0?fmt(rev,'tripwire_sum'):'—'}</td>
    </tr>`;
  }).join('');

  return `<style>
  .tw-tiers{width:100%;border-collapse:collapse;margin-bottom:20px;font-size:13px}
  .tw-tiers th{text-align:left;padding:8px 12px;background:var(--s2);color:var(--muted);font-size:11px;text-transform:uppercase;letter-spacing:.04em}
  .tw-tiers td{padding:9px 12px;border-bottom:1px solid var(--line)}
  .tw-tiers tr:last-child td{border-bottom:none}
  .tw-summary-row td{font-weight:800;background:var(--s3);font-size:14px}
  </style>
  <div class="shell">
    <div class="funnel-view-header">
      <button class="btn btn-ghost btn-sm" data-action="back">← Назад</button>
      <span class="funnel-color-dot" style="background:${funnelColor}"></span>
      <h1 class="funnel-view-title">${esc(funnel.name)} <span style="font-size:13px;background:#fef3e2;color:#e67e22;padding:2px 8px;border-radius:20px;font-weight:600">🪤 Трипваер</span></h1>
      <div class="ml-auto flex gap-8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-sv-mode">📊 Упрощённый вид</button>
        <button class="btn btn-entry btn-sm" data-action="open-edit-funnel" data-id="${funnel.id}">✏️ Настройки</button>
        <button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Канал</button>
        ${chs.length?`<button class="btn btn-entry btn-sm" data-action="open-add-facts">📥 Внести данные</button>`:''}
      </div>
    </div>
    ${renderMonthNav(mk)}
    ${chs.length===0?`<div class="empty-channels"><p>Каналов ещё нет 🙈</p><button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Добавить канал</button></div>`:`
    <div class="kpi-mode-bar"><button class="btn btn-mode-toggle" data-action="toggle-icon-mode">${state.iconMode?'⚔️ Фэнтезийные иконки включены — вернуть стандартные':'🗡 Сменить режим — фэнтезийные иконки'}</button></div>
    <div class="kpi-row">${TW_KPI_KEYS.filter(k=>funnelMetricEnabled(chs,k)).map(kpiCard).join('')}</div>
    ${renderTwPriceBar(chs,mk)}

    <div class="pace-section">
      <div class="pace-header">
        <span class="pace-title">📅 Темп выполнения плана</span>
        <span class="pace-hint">${fmtMonthFull(mk)} · ${todayInMonth?`день ${daysPassed} из ${totalDays}`:pastMonth?'месяц завершён':'месяц не начался'}</span>
      </div>
      ${paceRows}
    </div>


    <div class="table-section">
      <div class="table-section-title">📋 План / Факт
        ${activeWeek?`<span style="font-family:'Inter';font-size:12px;color:var(--muted);font-weight:500">— нед. ${activeWeek.num} (${activeWeek.label}) развёрнута по дням</span>`:''}
      </div>
      ${weeks.length ? renderTwWeekCards(weeks,chs,mk) : ''}
      ${renderTwFunnelTable(funnel,chs,weeks,activeWeek,mk)}
    </div>

    <div class="table-section" style="overflow-x:auto;margin-top:20px">
      <div class="table-section-title">🛒 Продажи по тарифам</div>
      <table class="tw-tiers">
        <thead><tr>
          <th>Тариф</th><th style="text-align:right">Стоимость</th>
          <th style="text-align:right">Факт продаж</th><th style="text-align:right">План продаж</th>
          <th style="text-align:right">Выручка</th>
        </tr></thead>
        <tbody>
          ${tierRows}
          <tr class="tw-summary-row">
            <td>🛒 Трипваеры итого</td><td></td>
            <td style="text-align:right">${fmt(factM.total_purchases,'total_purchases')}</td>
            <td style="text-align:right">${planM.total_purchases>0?fmt(planM.total_purchases,'total_purchases'):'—'}</td>
            <td style="text-align:right">${fmt(factM.tripwire_sum,'tripwire_sum')}</td>
          </tr>
          ${funnelMetricEnabled(chs,'flagship_count')?`<tr>
            <td>👑 Флагман</td><td style="text-align:right;color:#aaa">${factM.avg_check>0?fmt(factM.avg_check,'avg_check')+' ср. чек':'—'}</td>
            <td style="text-align:right;font-weight:700">${fmt(factM.flagship_count,'flagship_count')}</td>
            <td style="text-align:right">${planM.flagship_count>0?fmt(planM.flagship_count,'flagship_count'):'—'}</td>
            <td style="text-align:right">${fmt(factM.flagship_sum,'flagship_sum')}</td>
          </tr>`:''}
          <tr class="tw-summary-row">
            <td>📈 ИТОГО воронка</td><td></td><td></td><td></td>
            <td style="text-align:right">${fmt(factM.total_sales,'total_sales')}</td>
          </tr>
        </tbody>
      </table>
    </div>
    ${renderTwChartSection(funnel,chs,mk)}
    ${renderTwAnnualSection(funnel,chs)}`}
  </div>`;
}

// ─── Render: Funnel view ──────────────────────────────────────────────────────

function renderFunnelView() {
  const funnel=getFunnel(state.activeFunnelId);
  if (!funnel) return renderDashboard();
  if (isAw(funnel)) return renderAutowebinarFunnelView(funnel);
  if (isTw(funnel)) return renderTripwireFunnelView(funnel);
  if (state.funnelViewMode==='simplified') return renderSimplifiedFunnelView();
  const chs=funnel.channels||[], mk=state.selectedMonth;
  const funnelColor=safeColor(funnel.color);
  const weeks=getWeeksInMonth(mk);
  if(weeks.length && state.activeWeekIdx>=weeks.length) state.activeWeekIdx=weeks.length-1;
  const activeWeek=weeks[state.activeWeekIdx]||null;

  return `
  <div class="shell">
    <div class="funnel-view-header">
      <button class="btn btn-ghost btn-sm" data-action="back">← Назад</button>
      <span class="funnel-color-dot" style="background:${funnelColor}"></span>
      <h1 class="funnel-view-title">${esc(funnel.name)} <span style="font-size:13px;background:#e8f4e8;color:#2e7d32;padding:2px 8px;border-radius:20px;font-weight:600">📊 РНП</span></h1>
      <div class="ml-auto flex gap-8" style="flex-wrap:wrap">
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-sv-mode">📊 Упрощённый вид</button>
        <button class="btn btn-entry btn-sm" data-action="open-edit-funnel" data-id="${funnel.id}">✏️ Настройки</button>
        <button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Канал</button>
        ${chs.length?`<button class="btn btn-entry btn-sm" data-action="open-add-facts">📥 Внести данные</button>`:''}
      </div>
    </div>

    ${renderMonthNav(mk)}
    ${chs.length ? renderKpiRow(chs,mk) : ''}
    ${chs.length ? renderPaceSection(chs,mk) : ''}
    ${weeks.length ? renderWeekCards(weeks,chs,mk) : ''}

    <div class="table-section">
      <div class="table-section-title">
        📋 План / Факт
        ${activeWeek?`<span style="font-family:'Inter';font-size:12px;color:var(--muted);font-weight:500">— нед. ${activeWeek.num} (${activeWeek.label}) развёрнута по дням</span>`:''}
      </div>
      ${chs.length===0
        ?`<div class="empty-channels"><p>Каналов ещё нет 🙈</p><button class="btn btn-entry btn-sm" data-action="open-add-channel">+ Добавить канал</button></div>`
        :renderFunnelTable(funnel,chs,weeks,activeWeek,mk)}
    </div>

    ${chs.length ? renderChartSection(funnel,chs,mk) : ''}
    ${chs.length ? renderAnnualSection(funnel,chs) : ''}
  </div>`;
}

function renderMonthNav(mk) {
  const [y, m] = mk.split('-').map(Number);
  const curY = new Date().getFullYear();
  const years = Array.from({length: 16}, (_, i) => curY - 4 + i);
  const picker = state.yearPickerOpen
    ? `<div class="year-picker-drop">${years.map(yr =>
        `<button class="ypk-btn${yr===y?' ypk-active':''}" data-action="pick-year" data-year="${yr}">${yr}</button>`
      ).join('')}</div>`
    : '';
  return `<div class="month-nav">
    <button class="btn btn-ghost btn-sm month-nav-btn" data-action="prev-month">◀</button>
    <div class="month-nav-center">
      <span class="month-nav-label">${MONTHS_FULL[m-1]}</span>
      <div class="year-nav-wrap">
        <button class="btn btn-ghost btn-sm year-nav-btn" data-action="toggle-year-picker">${y} ▾</button>
        ${picker}
      </div>
    </div>
    <button class="btn btn-ghost btn-sm month-nav-btn" data-action="next-month">▶</button>
  </div>`;
}

// ─── Render: Pace section ─────────────────────────────────────────────────────

function renderPaceSection(chs, mk) {
  const today = todayISO();
  const { start, end } = monthBounds(mk);
  const totalDays    = daysInMonthKey(mk);
  const todayInMonth = today >= start && today <= end;
  const pastMonth    = today > end;
  const daysPassed   = todayInMonth
    ? Math.round((new Date(today)-new Date(start))/86400000)+1
    : (pastMonth ? totalDays : 0);

  const expectedFrac = totalDays > 0 ? daysPassed / totalDays : 0;
  const factTo       = todayInMonth ? today : end;
  const factRaw      = sumAllChannels(chs, start, factTo);
  const plans        = sumAllPlans(chs);
  const factM        = computeMetrics(factRaw);
  const planM        = computeMetrics(plans);

  // linear=true → ожидаемый темп proportional to дням; window=true → бюджетное окно ±20%
  const pItems = [
    { key:'budget',      emoji:'💰', label:'Бюджет',        linear:true,  window:true  },
    { key:'leads',       emoji:'🎯', label:'Лиды',          linear:true,  window:false },
    { key:'sales_sum',   emoji:'💵', label:'Сумма продаж',  linear:true,  window:false },
    { key:'sales_count', emoji:'🛒', label:'Кол-во продаж', linear:true,  window:false },
    { key:'avg_check',   emoji:'🧾', label:'Средний чек',   linear:false, window:false },
    { key:'romi',        emoji:'📈', label:'ROMI',          linear:false, window:false },
  ];

  const rows = pItems.map(pm => {
    const planVal = planM[pm.key];
    const factVal = factM[pm.key];
    const expPct  = pm.linear ? Math.min(expectedFrac*100, 100) : 100;
    const expVal  = pm.linear ? planVal * expectedFrac : planVal;
    const rawPct  = planVal > 0 ? factVal/planVal*100 : 0;
    const barPct  = planVal > 0 ? Math.min(rawPct, 100) : 0;

    let cls;
    if (!planVal) {
      cls = 'neutral';
    } else if (pm.window) {
      const ratio = expPct > 0 ? rawPct/expPct : 1;
      cls = (ratio>=0.9&&ratio<=1.1) ? 'ahead' : (ratio>=0.8&&ratio<=1.2) ? 'ok' : 'behind';
    } else {
      cls = rawPct >= expPct ? 'ahead' : rawPct >= expPct*0.8 ? 'ok' : 'behind';
    }

    const statusTx = pm.window
      ? {ahead:'✅ в норме', ok:'⚡ лёгкое отклонение', behind:'⚠️ отклонение', neutral:''}[cls]
      : {ahead:'✅ в графике', ok:'⚡ чуть отстаёт', behind:'⚠️ отстаёт', neutral:''}[cls];

    return `
    <div class="pace-row">
      <div class="pace-label">${pm.emoji} ${pm.label}</div>
      <div class="pace-bar-wrap">
        <div class="pace-bar">
          <div class="pace-fill ${cls}" style="width:${barPct}%"></div>
          ${todayInMonth && planVal>0 && pm.linear ? `<div class="pace-today-marker" style="left:${expPct}%"></div>` : ''}
        </div>
      </div>
      <div class="pace-vals">
        <span class="pace-fact">${fmt(factVal,pm.key)}</span>
        ${planVal>0&&pm.linear?`<span class="pace-sep">/</span><span class="pace-exp">${fmt(expVal,pm.key)} ожид.</span>`:''}
        ${planVal>0?`<span class="pace-plan">план: ${fmt(planVal,pm.key)}</span>`:''}
        ${statusTx?`<span class="pace-status ${cls}">${statusTx}</span>`:''}
      </div>
    </div>`;
  }).join('');

  const dayInfo = todayInMonth
    ? `день ${daysPassed} из ${totalDays}`
    : (pastMonth ? 'месяц завершён' : 'месяц ещё не начался');

  return `
  <div class="pace-section">
    <div class="pace-header">
      <span class="pace-title">📅 Темп выполнения плана</span>
      <span class="pace-hint">${fmtMonthFull(mk)} · ${dayInfo}</span>
    </div>
    ${rows}
  </div>`;
}

// ─── Render: Week cards ───────────────────────────────────────────────────────

function renderWeekCards(weeks, chs, mk) {
  const plans = sumAllPlans(chs);
  const today = todayISO();
  return `<div class="week-cards">
    ${weeks.map((w,i) => {
      const frac     = weekPlanFraction(w,mk);
      const {start:ws,end:we} = weekInMonthRange(w,mk);
      const wFact    = computeMetrics(sumAllChannels(chs,ws,we));
      const wPlanL   = plans.leads * frac;
      const lPct     = achievePct(wFact.leads, wPlanL);
      const fillPct  = lPct!==null ? Math.min(lPct,100) : 0;
      const cls      = pctClass(lPct, false);
      const fillClr  = {good:'#10b981',ok:'#f59e0b',bad:'#ef4444',neutral:'#cbd5e1'}[cls];
      const active   = i===state.activeWeekIdx;

      // Day dots
      const allDates = getDatesInWeek(w,mk);
      const dots = allDates.map(d => {
        const hasData = chs.some(ch => Object.keys(ch.facts?.[d]||{}).length>0);
        const isTod   = d===today;
        const isFut   = d > today;
        const dcls    = `wk-day-dot${hasData?' has-data':''}${isTod?' is-today':''}${isFut?' future':''}`;
        const dayNum  = new Date(d+'T00:00:00').getDate();
        return `<div class="${dcls}" title="${fmtDateShort(d)}">${dayNum}</div>`;
      }).join('');

      return `
      <div class="week-card${active?' active':''}" data-action="set-week" data-idx="${i}">
        <div class="wk-top">
          <span class="wk-num">Нед ${w.num}</span>
          ${lPct!==null?`<span class="pct-pill ${cls}" style="font-size:10px">${Math.round(lPct)}%</span>`:''}
        </div>
        <div class="wk-dates">${w.label}</div>
        <div class="wk-bar"><div class="wk-fill" style="width:${fillPct}%;background:${fillClr}"></div></div>
        <div class="wk-days">${dots}</div>
      </div>`;
    }).join('')}
  </div>`;
}

// ─── Render: KPI row ──────────────────────────────────────────────────────────

function renderKpiRow(chs, mk) {
  const {start,end}=monthBounds(mk);
  const fact=computeMetrics(sumAllChannels(chs,start,end));
  const plan=computeMetrics(sumAllPlans(chs));
  const cards=[
    {key:'budget',emoji:'💰'},{key:'leads',emoji:'🎯'},
    {key:'impressions',emoji:'👁'},{key:'clicks',emoji:'👆'},
    {key:'sales_sum',emoji:'💵'},{key:'sales_count',emoji:'🛒'},
    {key:'avg_check',emoji:'🧾'},{key:'romi',emoji:'📈'},
  ].map(({key,emoji})=>{
    const m=METRICS.find(x=>x.key===key);
    const pct=achievePct(fact[key],plan[key]);
    const cls=pct!==null?pctClass(pct,m.lowerBetter):'neutral';
    const fill=pct!==null?Math.min(pct,150):0;
    const fillClr={good:'#10b981',ok:'#f59e0b',bad:'#ef4444',neutral:'#d1d5db'}[cls];
    const topHtml = state.iconMode && METRIC_ICONS[key]
      ? `<div class="kpi-card-icon"><img src="${METRIC_ICONS[key]}" class="kpi-icon-img" alt="${emoji}" /></div>`
      : `<div class="kpi-card-emoji">${emoji}</div>`;
    return `<div class="kpi-card">
      ${topHtml}
      <div class="kpi-card-label">${m.label}</div>
      <div class="kpi-card-fact">${fmt(fact[key],key)}</div>
      <div class="kpi-card-plan">план: ${fmt(plan[key],key)}</div>
      <div class="kpi-card-bar"><div class="kpi-card-fill" style="width:${fill}%;background:${fillClr}"></div></div>
      ${pct!==null?`<span class="pct-pill ${cls}">${Math.round(pct)}%</span>`:''}
    </div>`;
  }).join('');
  const modeBtn=`<div class="kpi-mode-bar">
    <button class="btn btn-mode-toggle" data-action="toggle-icon-mode">
      ${state.iconMode
        ? '⚔️ Фэнтезийные иконки включены — вернуть стандартные'
        : '🗡 Сменить режим — фэнтезийные иконки'}
    </button>
  </div>`;
  return `${modeBtn}<div class="kpi-row">${cards}</div>`;
}

function renderAwKpiRow(chs, mk) {
  const mKeys=AW_MANUAL.map(m=>m.key);
  const {start,end}=monthBounds(mk);
  const fact=computeAwMetrics(sumAllChannels(chs,start,end,mKeys));
  const plan=computeAwMetrics(sumAllPlans(chs,mKeys));
  const cards=[
    {key:'budget'},{key:'registrations'},{key:'attended'},{key:'requests'},
    {key:'sales_count'},{key:'sales_sum'},{key:'avg_check'},{key:'romi'},
  ].filter(({key})=>funnelMetricEnabled(chs,key)).map(({key})=>{
    const m=AW_METRICS.find(x=>x.key===key);
    const pct=achievePct(fact[key],plan[key]);
    const cls=pct!==null?pctClass(pct,m?.lowerBetter):'neutral';
    const fill=pct!==null?Math.min(pct,150):0;
    const fillClr={good:'#10b981',ok:'#f59e0b',bad:'#ef4444',neutral:'#d1d5db'}[cls];
    const topHtml = state.iconMode && AW_METRIC_ICONS[key]
      ? `<div class="kpi-card-icon"><img src="${AW_METRIC_ICONS[key]}" class="kpi-icon-img" alt="${m?.emoji||key}" /></div>`
      : `<div class="kpi-card-emoji">${m?.emoji||key}</div>`;
    return `<div class="kpi-card">
      ${topHtml}
      <div class="kpi-card-label">${m?.label||key}</div>
      <div class="kpi-card-fact">${fmt(fact[key],key)}</div>
      <div class="kpi-card-plan">план: ${fmt(plan[key],key)}</div>
      <div class="kpi-card-bar"><div class="kpi-card-fill" style="width:${fill}%;background:${fillClr}"></div></div>
      ${pct!==null?`<span class="pct-pill ${cls}">${Math.round(pct)}%</span>`:''}
    </div>`;
  }).join('');
  const modeBtn=`<div class="kpi-mode-bar">
    <button class="btn btn-mode-toggle" data-action="toggle-icon-mode">
      ${state.iconMode
        ? '⚔️ Фэнтезийные иконки включены — вернуть стандартные'
        : '🗡 Сменить режим — фэнтезийные иконки'}
    </button>
  </div>`;
  return `${modeBtn}<div class="kpi-row">${cards}</div>`;
}

function renderAwWeekCards(weeks, chs, mk) {
  const mKeys=AW_MANUAL.map(m=>m.key);
  const plans=sumAllPlans(chs,mKeys);
  const today=todayISO();
  return `<div class="week-cards">
    ${weeks.map((w,i) => {
      const frac=weekPlanFraction(w,mk);
      const {start:ws,end:we}=weekInMonthRange(w,mk);
      const wFact=computeAwMetrics(sumAllChannels(chs,ws,we,mKeys));
      const wPlanReg=plans.registrations*frac;
      const rPct=achievePct(wFact.registrations,wPlanReg);
      const fillPct=rPct!==null?Math.min(rPct,100):0;
      const cls=pctClass(rPct,false);
      const fillClr={good:'#10b981',ok:'#f59e0b',bad:'#ef4444',neutral:'#cbd5e1'}[cls];
      const active=i===state.activeWeekIdx;
      const allDates=getDatesInWeek(w,mk);
      const dots=allDates.map(d=>{
        const hasData=chs.some(ch=>Object.keys(ch.facts?.[d]||{}).length>0);
        const isTod=d===today, isFut=d>today;
        return `<div class="wk-day-dot${hasData?' has-data':''}${isTod?' is-today':''}${isFut?' future':''}" title="${fmtDateShort(d)}">${new Date(d+'T00:00:00').getDate()}</div>`;
      }).join('');
      return `<div class="week-card${active?' active':''}" data-action="set-week" data-idx="${i}">
        <div class="wk-top"><span class="wk-num">Нед ${w.num}</span>${rPct!==null?`<span class="pct-pill ${cls}" style="font-size:10px">${Math.round(rPct)}%</span>`:''}</div>
        <div class="wk-dates">${w.label}</div>
        <div class="wk-bar"><div class="wk-fill" style="width:${fillPct}%;background:${fillClr}"></div></div>
        <div class="wk-days">${dots}</div>
      </div>`;
    }).join('')}
  </div>`;
}

// ─── Render: Table ────────────────────────────────────────────────────────────

function renderTwFunnelTable(funnel, chs, weeks, activeWeek, mk) {
  const activeDates = activeWeek ? getDatesInWeek(activeWeek,mk) : [];
  const today = todayISO();
  const {start:mStart,end:mEnd} = monthBounds(mk);
  const totalDays = daysInMonthKey(mk);

  const allMonthPlanRaw = sumAllTwPlans(chs, mk);
  const allMonthPlanM   = computeTwMetrics(allMonthPlanRaw);
  const allMonthFactM   = computeTwMetrics(sumTwChannels(chs, mStart, mEnd, mk));

  function scaleTwRaw(rawPlan, frac) {
    const s={};
    TW_MANUAL.forEach(mx=>{ s[mx.key]=(rawPlan[mx.key]||0)*frac; });
    s.tripwire_sum=(rawPlan.tripwire_sum||0)*frac;
    return s;
  }
  function getChPlanRaw(ch) {
    const mKeys=[...TW_MANUAL.map(m=>m.key),...TW_PRICES.map(p=>p.key)];
    const p=getChPlan(ch,mk,mKeys);
    const ts=(p.purchases_1||0)*(p.price_1||0)+(p.purchases_2||0)*(p.price_2||0)+(p.purchases_3||0)*(p.price_3||0);
    return {...p,tripwire_sum:ts};
  }

  const weekCols    = weeks.map((w,i)=>`<th class="col-week${i===0?' th-week-sep':''}" colspan="1">Нед ${w.num}<br><span style="font-weight:400;font-size:9.5px;opacity:.6">${w.label}</span></th>`).join('');
  const dayCols     = activeDates.length?`<th class="th-day-sep" colspan="${activeDates.length}">📅 Дни: ${activeWeek.label}</th>`:'';
  const daySubCols  = activeDates.map(d=>`<th class="th-day-sep" style="min-width:92px;text-align:right">${fmtDayLabel(d)}<br><span style="font-weight:400;font-size:9px;opacity:.6">П / Ф (%)</span></th>`).join('');
  const weekSubCols = weeks.map((w,i)=>`<th class="${i===0?'th-week-sep':''}" style="min-width:130px;text-align:right">План&nbsp;/&nbsp;Факт&nbsp;(%)</th>`).join('');
  const colgroup = `<colgroup>
    <col style="min-width:200px;width:200px">
    <col style="min-width:115px"><col style="min-width:115px"><col style="min-width:60px;width:60px">
    ${weeks.map(()=>'<col style="min-width:130px">').join('')}
    ${activeDates.map(()=>'<col style="min-width:92px">').join('')}
  </colgroup>`;
  const thead = `<thead>
    <tr class="row-group">
      <th class="th-metric sticky" rowspan="2">Метрика</th>
      <th colspan="3">${fmtMonthFull(mk)}</th>
      ${weekCols}${dayCols}
    </tr>
    <tr class="row-sub">
      <th>План</th><th>Факт</th><th>%</th>
      ${weekSubCols}${daySubCols}
    </tr>
  </thead>`;
  const totalCols = 4+weeks.length+activeDates.length;

  function twMetricRow(m, planVal, factVal, forCh, chPlanRaw) {
    const pct=achievePct(factVal,planVal), cls=pctClass(pct,m.lowerBetter);
    const weekCells=weeks.map((w,i)=>{
      const frac=weekPlanFraction(w,mk);
      const {start:ws,end:we}=weekInMonthRange(w,mk);
      const wf=computeTwMetrics(sumTwChannels(forCh?[forCh]:chs,ws,we,mk))[m.key]||0;
      const planRawSrc=chPlanRaw||allMonthPlanRaw;
      const wp=computeTwMetrics(scaleTwRaw(planRawSrc,frac))[m.key]||0;
      const wpct=achievePct(wf,wp),wcls=pctClass(wpct,m.lowerBetter);
      const barW=wp>0?Math.min(wf/wp*100,100):0;
      return `<td class="val-week${i===0?' week-sep':''}">
        ${wp>0?`<div class="wk-plan-lbl">план: ${fmt(wp,m.key)}</div>`:'<div class="wk-plan-lbl wk-no-plan">—</div>'}
        <div class="wk-fact-val">${fmt(wf,m.key)}</div>
        <div class="wk-bar"><div class="wk-bar-fill ${wcls}" style="width:${barW}%"></div></div>
        <div class="wk-pct-row"><span class="pct-pill ${wcls}">${wpct!==null?Math.round(wpct)+'%':'—'}</span></div>
      </td>`;
    }).join('');
    const planRawDay=chPlanRaw||allMonthPlanRaw;
    const dayPlanVal=computeTwMetrics(scaleTwRaw(planRawDay,1/totalDays))[m.key]||0;
    const dayCells=activeDates.map(date=>{
      const dv=computeTwMetrics(sumTwChannels(forCh?[forCh]:chs,date,date,mk))[m.key]||0;
      const hasData=forCh?Object.keys(forCh.facts?.[date]||{}).length>0:chs.some(c=>Object.keys(c.facts?.[date]||{}).length>0);
      const isToday=date===today,isPast=date<today;
      const dcls=`day-col${hasData?' has-data':' no-data'}${isToday?' is-today':''}${isPast&&!hasData?' past-empty':''}`;
      const dpct=achievePct(dv,dayPlanVal),dcls2=pctClass(dpct,m.lowerBetter);
      const dbarW=dayPlanVal>0?Math.min(dv/dayPlanVal*100,100):0;
      return `<td class="${dcls}" data-action="click-day" data-date="${date}" title="Внести данные за ${fmtDateShort(date)}">
        ${dayPlanVal>0?`<div class="wk-plan-lbl day-plan-lbl">п: ${fmt(dayPlanVal,m.key)}</div>`:'<div class="wk-plan-lbl wk-no-plan">—</div>'}
        <div class="wk-fact-val day-fact-val">${hasData?fmt(dv,m.key):'·'}</div>
        ${hasData?`<div class="wk-bar"><div class="wk-bar-fill ${dcls2}" style="width:${dbarW}%"></div></div>
        <div class="wk-pct-row"><span class="pct-pill ${dcls2}" style="font-size:9px">${dpct!==null?Math.round(dpct)+'%':'—'}</span></div>`:''}
      </td>`;
    }).join('');
    return `<tr class="metric-row">
      <td class="metric-name sticky"><span class="m-emoji">${m.emoji}</span>${m.label}</td>
      <td class="val-plan">${fmt(planVal,m.key)}</td>
      <td class="val-fact">${fmt(factVal,m.key)}</td>
      <td><span class="pct-pill ${cls}">${pct!==null?Math.round(pct)+'%':'—'}</span></td>
      ${weekCells}${dayCells}
    </tr>`;
  }

  const summaryRows=`<tr class="summary-header"><td class="sticky" colspan="${totalCols}">📈 Итого по всем каналам</td></tr>
    ${TW_METRICS.filter(m=>funnelMetricEnabled(chs,m.key)).map(m=>twMetricRow(m,allMonthPlanM[m.key]||0,allMonthFactM[m.key]||0,null,null)).join('')}`;
  const summaryGroup=`<div class="table-scroll-group" data-scroll-sync>
    <table class="funnel-table">${colgroup}${thead}<tbody>${summaryRows}</tbody></table>
  </div>`;

  const channelGroups=chs.map(ch=>{
    const chPlanRaw=getChPlanRaw(ch);
    const chPlanM=computeTwMetrics(chPlanRaw);
    const chFactM=computeTwMetrics(sumTwChannels([ch],mStart,mEnd,mk));
    const chColor=safeColor(ch.color);
    const chRows=TW_METRICS.filter(m=>chHasMetric(ch,m.key)).map(m=>twMetricRow(m,chPlanM[m.key]||0,chFactM[m.key]||0,ch,chPlanRaw)).join('');
    return `<div class="table-scroll-group" data-scroll-sync>
      <table class="funnel-table">${colgroup}
        <tbody>
          <tr class="ch-header">
            <td class="sticky" colspan="${totalCols}" style="--ch-clr:${chColor}">
              <span class="ch-dot" style="background:${chColor}"></span>${esc(ch.name)}
              <span class="ch-actions">
                <button class="ch-btn" data-action="open-edit-channel" data-id="${ch.id}" data-funnel-id="${funnel.id}">✏️ План</button>
                <button class="ch-btn" data-action="open-add-facts" data-channel-id="${ch.id}">📥 Данные</button>
                <button class="ch-btn ch-btn-del" data-action="confirm-delete-channel" data-id="${ch.id}" data-funnel-id="${funnel.id}">🗑</button>
              </span>
            </td>
          </tr>
          ${chRows}
        </tbody>
      </table>
    </div>`;
  }).join('');

  return `<div class="table-wrap">${summaryGroup}${channelGroups}</div>`;
}

function renderFunnelTable(funnel, chs, weeks, activeWeek, mk) {
  const activeDates = activeWeek ? getDatesInWeek(activeWeek,mk) : [];
  const today = todayISO();
  const {start:mStart,end:mEnd} = monthBounds(mk);

  const weekCols    = weeks.map((w,i)=>`<th class="col-week${i===0?' th-week-sep':''}" colspan="1">Нед ${w.num}<br><span style="font-weight:400;font-size:9.5px;opacity:.6">${w.label}</span></th>`).join('');
  const dayCols     = activeDates.length?`<th class="th-day-sep" colspan="${activeDates.length}">📅 Дни: ${activeWeek.label}</th>`:'';
  const daySubCols  = activeDates.map(d=>`<th class="th-day-sep" style="min-width:92px;text-align:right">${fmtDayLabel(d)}<br><span style="font-weight:400;font-size:9px;opacity:.6">П / Ф (%)</span></th>`).join('');
  const weekSubCols = weeks.map((w,i)=>`<th class="${i===0?'th-week-sep':''}" style="min-width:130px;text-align:right">План&nbsp;/&nbsp;Факт&nbsp;(%)</th>`).join('');

  const planFact = computeMetrics(sumAllPlans(chs));
  const factFact = computeMetrics(sumAllChannels(chs,mStart,mEnd));

  const colgroup = `<colgroup>
    <col style="min-width:200px;width:200px">
    <col style="min-width:115px"><col style="min-width:115px"><col style="min-width:60px;width:60px">
    ${weeks.map(()=>'<col style="min-width:130px">').join('')}
    ${activeDates.map(()=>'<col style="min-width:92px">').join('')}
  </colgroup>`;

  const thead = `<thead>
    <tr class="row-group">
      <th class="th-metric sticky" rowspan="2">Метрика</th>
      <th colspan="3">${fmtMonthFull(mk)}</th>
      ${weekCols}${dayCols}
    </tr>
    <tr class="row-sub">
      <th>План</th><th>Факт</th><th>%</th>
      ${weekSubCols}${daySubCols}
    </tr>
  </thead>`;

  const summaryGroup = `<div class="table-scroll-group" data-scroll-sync>
    <table class="funnel-table">${colgroup}${thead}
      <tbody>${renderSummaryRows(planFact,factFact,chs,weeks,activeDates,today,mk)}</tbody>
    </table>
  </div>`;

  const channelGroups = chs.map(ch=>`<div class="table-scroll-group" data-scroll-sync>
    <table class="funnel-table">${colgroup}
      <tbody>${renderChannelRows(ch,funnel,weeks,activeDates,today,mk)}</tbody>
    </table>
  </div>`).join('');

  return `<div class="table-wrap">${summaryGroup}${channelGroups}</div>`;
}

function tableMetricRow(m, planVal, factVal, chs, ch, weeks, activeDates, today, mk, opts) {
  const computeFn = opts?.computeFn || computeMetrics;
  const manualMets = opts?.manual || MANUAL;
  const pct=achievePct(factVal,planVal), cls=pctClass(pct,m.lowerBetter);

  const weekCells = weeks.map((w,i) => {
    const {start:ws,end:we}=weekInMonthRange(w,mk);
    const mKeys = manualMets.map(mx=>mx.key);
    const raw  = ch?sumRaw(ch,ws,we,mKeys):sumAllChannels(chs,ws,we,mKeys);
    const wf   = computeFn(raw)[m.key];
    const frac = weekPlanFraction(w,mk);
    const planSrc = ch ? (ch.plan||{}) : sumAllPlans(chs,mKeys);
    const rp = {};
    manualMets.forEach(mx => { rp[mx.key] = (planSrc[mx.key]||0) * frac; });
    const wp   = computeFn(rp)[m.key];
    const wpct = achievePct(wf,wp), wcls=pctClass(wpct,m.lowerBetter);
    const barW = wp>0 ? Math.min(wf/wp*100, 100) : 0;
    return `<td class="val-week${i===0?' week-sep':''}">
      ${wp>0?`<div class="wk-plan-lbl">план: ${fmt(wp,m.key)}</div>`:'<div class="wk-plan-lbl wk-no-plan">—</div>'}
      <div class="wk-fact-val">${fmt(wf,m.key)}</div>
      <div class="wk-bar"><div class="wk-bar-fill ${wcls}" style="width:${barW}%"></div></div>
      <div class="wk-pct-row"><span class="pct-pill ${wcls}">${wpct!==null?Math.round(wpct)+'%':'—'}</span></div>
    </td>`;
  }).join('');

  // Day plan: month plan proportionally divided by total calendar days
  const totalDays = daysInMonthKey(mk);
  const mKeys = manualMets.map(mx=>mx.key);
  const planSrcDay = ch ? (ch.plan||{}) : sumAllPlans(chs||[],mKeys);
  const dpRaw = {};
  manualMets.forEach(mx => { dpRaw[mx.key] = (planSrcDay[mx.key]||0) / totalDays; });
  const dayPlanVal = computeFn(dpRaw)[m.key];

  const dayCells = activeDates.map(date => {
    const dayRaw  = ch?(ch.facts?.[date]||{}):null;
    const dayComp = ch?computeFn(dayRaw):computeFn(sumAllChannels(chs,date,date,mKeys));
    const dv = dayComp[m.key];
    const hasData = ch?Object.keys(ch.facts?.[date]||{}).length>0:chs.some(c=>Object.keys(c.facts?.[date]||{}).length>0);
    const isToday = date===today;
    const isPast = date < today;
    const dcls = `day-col${hasData?' has-data':' no-data'}${isToday?' is-today':''}${isPast&&!hasData?' past-empty':''}`;
    const dpct = achievePct(dv, dayPlanVal);
    const dcls2 = pctClass(dpct, m.lowerBetter);
    const dbarW = dayPlanVal>0 ? Math.min(dv/dayPlanVal*100, 100) : 0;
    return `<td class="${dcls}" data-action="click-day" data-date="${date}" title="Внести данные за ${fmtDateShort(date)}">
      ${dayPlanVal>0?`<div class="wk-plan-lbl day-plan-lbl">п: ${fmt(dayPlanVal,m.key)}</div>`:'<div class="wk-plan-lbl wk-no-plan">—</div>'}
      <div class="wk-fact-val day-fact-val">${hasData?fmt(dv,m.key):'·'}</div>
      ${hasData?`<div class="wk-bar"><div class="wk-bar-fill ${dcls2}" style="width:${dbarW}%"></div></div>
      <div class="wk-pct-row"><span class="pct-pill ${dcls2}" style="font-size:9px">${dpct!==null?Math.round(dpct)+'%':'—'}</span></div>`:''}
    </td>`;
  }).join('');

  return `<tr class="metric-row">
    <td class="metric-name sticky"><span class="m-emoji">${m.emoji}</span>${m.label}</td>
    <td class="val-plan">${fmt(planVal,m.key)}</td>
    <td class="val-fact">${fmt(factVal,m.key)}</td>
    <td><span class="pct-pill ${cls}">${pct!==null?Math.round(pct)+'%':'—'}</span></td>
    ${weekCells}${dayCells}
  </tr>`;
}

function renderSummaryRows(planFact, factFact, chs, weeks, activeDates, today, mk, opts) {
  const metrics = opts?.metrics || METRICS;
  return `<tr class="summary-header"><td class="sticky" colspan="${4+weeks.length+activeDates.length}">📈 Итого по всем каналам</td></tr>
  ${metrics.filter(m=>funnelMetricEnabled(chs,m.key)).map(m=>tableMetricRow(m,planFact[m.key],factFact[m.key],chs,null,weeks,activeDates,today,mk,opts)).join('')}`;
}

function renderChannelRows(ch, funnel, weeks, activeDates, today, mk, opts) {
  const metrics = opts?.metrics || METRICS;
  const computeFn = opts?.computeFn || computeMetrics;
  const manualMets = opts?.manual || MANUAL;
  const mKeys = manualMets.map(m=>m.key);
  const {start,end}=monthBounds(mk);
  const factFull=computeFn(sumRaw(ch,start,end,mKeys));
  const planFull=computeFn(getChPlan(ch,mk,mKeys));
  const totalCols=4+weeks.length+activeDates.length;
  const chColor=safeColor(ch.color);
  return `
  <tr class="ch-header">
    <td class="sticky" colspan="${totalCols}" style="--ch-clr:${chColor}">
      <span class="ch-dot" style="background:${chColor}"></span>${esc(ch.name)}
      <span class="ch-actions">
        <button class="ch-btn" data-action="open-edit-channel" data-id="${ch.id}" data-funnel-id="${funnel.id}">✏️ План</button>
        <button class="ch-btn" data-action="open-add-facts" data-channel-id="${ch.id}">📥 Данные</button>
        <button class="ch-btn ch-btn-del" data-action="confirm-delete-channel" data-id="${ch.id}" data-funnel-id="${funnel.id}">🗑</button>
      </span>
    </td>
  </tr>
  ${metrics.filter(m=>chHasMetric(ch,m.key)).map(m=>tableMetricRow(m,planFull[m.key],factFull[m.key],null,ch,weeks,activeDates,today,mk,opts)).join('')}`;
}

// ─── Render: Daily chart ──────────────────────────────────────────────────────

const CHART_METRICS = [
  {key:'cpl',         label:'Цена лида 🏷'},
  {key:'romi',        label:'ROMI 📈'},
  {key:'budget',      label:'Бюджет 💰'},
  {key:'leads',       label:'Лиды 🎯'},
  {key:'sales_sum',   label:'Сумма продаж 💵'},
  {key:'sales_count', label:'Кол-во продаж 🛒'},
  {key:'avg_check',   label:'Средний чек 🧾'},
  {key:'ctr',         label:'CTR 📊'},
];

function renderChartSection(funnel, chs, mk) {
  const chartHtml = renderLineChart(chs, state.chartMetric, mk);
  const tabs = CHART_METRICS.map(m=>`<button class="chart-tab${m.key===state.chartMetric?' active':''}" data-action="set-chart-metric" data-metric="${m.key}">${m.label}</button>`).join('');
  const legend = chs.map(ch=>`<div class="legend-item"><div class="legend-dot" style="background:${safeColor(ch.color)}"></div>${esc(ch.name)}</div>`).join('');
  return `<div class="chart-section">
    <div class="chart-header">
      <h3 class="chart-title">Динамика по дням — ${fmtMonthFull(mk)}</h3>
      <div class="chart-tabs">${tabs}</div>
    </div>
    <div class="chart-legend" style="padding:8px 20px;border-bottom:1px solid var(--line)">${legend}</div>
    <div class="chart-body">${chartHtml}</div>
  </div>`;
}

function chartTheme() {
  const s=getComputedStyle(document.documentElement);
  return {
    grid: s.getPropertyValue('--chart-grid-clr').trim()||'#e5e7eb',
    text: s.getPropertyValue('--chart-text-clr').trim()||'#9ca3af',
    axis: s.getPropertyValue('--chart-axis-clr').trim()||'#374151',
  };
}

function renderLineChart(chs, metricKey, mk) {
  const {start,end}=monthBounds(mk);
  const allDates=new Set();
  chs.forEach(ch=>Object.keys(ch.facts||{}).forEach(d=>{ if(d>=start&&d<=end) allDates.add(d); }));
  const dates=[...allDates].sort();
  if(!dates.length) return `<div class="chart-empty">Нет данных за ${fmtMonthFull(mk)} 📭<br><span style="font-size:12px">Вноси ежедневные данные — здесь появится график!</span></div>`;

  const series=chs.map(ch=>({
    name:escAttr(ch.name), color:safeColor(ch.color),
    values:dates.map(date=>{
      if(!ch.facts?.[date]||!Object.keys(ch.facts[date]).length) return null;
      const v=computeMetrics(ch.facts[date])[metricKey];
      return(isFinite(v)&&v>0)?v:null;
    }),
  }));
  const allVals=series.flatMap(s=>s.values.filter(v=>v!==null));
  if(!allVals.length) return `<div class="chart-empty">Недостаточно данных для выбранной метрики</div>`;

  const W=900,H=260,PAD={top:20,right:24,bottom:46,left:64};
  const cW=W-PAD.left-PAD.right, cH=H-PAD.top-PAD.bottom;
  const maxV=Math.max(...allVals)*1.12;
  const xs=i=>PAD.left+(dates.length>1?(i/(dates.length-1))*cW:cW/2);
  const ys=v=>PAD.top+cH-(v/maxV)*cH;

  const th=chartTheme();
  let grid='';
  for(let i=0;i<=4;i++){
    const frac=i/4, y=PAD.top+cH*(1-frac), val=maxV*frac;
    grid+=`<line x1="${PAD.left}" y1="${y}" x2="${W-PAD.right}" y2="${y}" stroke="${th.grid}" stroke-width="1"/>`;
    grid+=`<text x="${PAD.left-6}" y="${y+4}" text-anchor="end" font-size="10" fill="${th.text}">${fmt(val,metricKey)}</text>`;
  }
  const step=Math.max(1,Math.ceil(dates.length/10));
  let xLabels='';
  dates.forEach((d,i)=>{ if(i%step!==0&&i!==dates.length-1)return; const[,mo,dy]=d.split('-'); xLabels+=`<text x="${xs(i)}" y="${H-PAD.bottom+16}" text-anchor="middle" font-size="10" fill="${th.text}">${+dy}.${mo}</text>`; });

  let paths='';
  series.forEach(s=>{
    const pts=s.values.map((v,i)=>v!==null?{x:xs(i),y:ys(v)}:null);
    let segs=[],cur=[];
    pts.forEach(p=>{if(p)cur.push(p);else if(cur.length){segs.push(cur);cur=[];}});
    if(cur.length) segs.push(cur);
    segs.forEach(seg=>{
      if(seg.length<2)return;
      const lineD=`M ${seg.map(p=>`${p.x},${p.y}`).join(' L ')}`;
      const areaD=`M ${seg[0].x},${PAD.top+cH} L ${seg.map(p=>`${p.x},${p.y}`).join(' L ')} L ${seg[seg.length-1].x},${PAD.top+cH} Z`;
      paths+=`<path d="${areaD}" fill="${s.color}" opacity=".07"/>`;
      paths+=`<path d="${lineD}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`;
    });
    pts.forEach((p,pi)=>{
      if(!p)return;
      const dv2=s.values[pi], d2=dates[pi];
      const lbl=`${d2} · ${s.name}`;
      paths+=`<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="1.5" data-action="chart-dot-click" data-label="${lbl}" data-val="${dv2!==null?fmt(dv2,metricKey):'—'}" style="cursor:pointer"/>`;
    });
  });

  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
    ${grid}${xLabels}${paths}
    <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
    <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th.axis}" stroke-width="1.5"/>
  </svg>`;
}

// ─── Render: Annual chart ─────────────────────────────────────────────────────

const ANNUAL_METRICS = [
  {key:'leads',       label:'Лиды 🎯'},
  {key:'budget',      label:'Бюджет 💰'},
  {key:'sales_sum',   label:'Сумма продаж 💵'},
  {key:'sales_count', label:'Кол-во продаж 🛒'},
  {key:'avg_check',   label:'Средний чек 🧾'},
  {key:'romi',        label:'ROMI 📈'},
  {key:'cpl',         label:'Цена лида 🏷'},
  {key:'clicks',      label:'Клики 👆'},
];

const AW_CHART_METRICS = [
  {key:'registrations',   label:'Регистрации 📋'},
  {key:'budget',          label:'Бюджет 💰'},
  {key:'attended',        label:'Дошли 👥'},
  {key:'requests',        label:'Заявки ✉️'},
  {key:'sales_sum',       label:'Сумма оплат 💵'},
  {key:'sales_count',     label:'Кол-во оплат 🛒'},
  {key:'avg_check',       label:'Средний чек 🧾'},
  {key:'romi',            label:'ROMI 📈'},
  {key:'attendance_rate', label:'% доходимость 📊'},
  {key:'request_rate',    label:'% в заявку 🎯'},
];

const AW_ANNUAL_METRICS = [
  {key:'registrations', label:'Регистрации 📋'},
  {key:'budget',        label:'Бюджет 💰'},
  {key:'sales_sum',     label:'Сумма оплат 💵'},
  {key:'sales_count',   label:'Кол-во оплат 🛒'},
  {key:'attended',      label:'Дошли 👥'},
  {key:'requests',      label:'Заявки ✉️'},
  {key:'avg_check',     label:'Средний чек 🧾'},
  {key:'romi',          label:'ROMI 📈'},
];
const TW_CHART_METRICS = [
  {key:'leads',           label:'Лиды 🎯'},
  {key:'budget',          label:'Бюджет 💰'},
  {key:'total_purchases', label:'Покупки 🛒'},
  {key:'tripwire_sum',    label:'Сумма трипваеров 💵'},
  {key:'flagship_sum',    label:'Флагман 💎'},
  {key:'total_sales',     label:'Выручка 📈'},
  {key:'romi',            label:'ROMI 🔥'},
  {key:'cpl',             label:'CPL 🏷'},
];
const TW_ANNUAL_METRICS = [
  {key:'leads',           label:'Лиды 🎯'},
  {key:'budget',          label:'Бюджет 💰'},
  {key:'total_sales',     label:'Выручка 📈'},
  {key:'total_purchases', label:'Покупки 🛒'},
  {key:'romi',            label:'ROMI 🔥'},
  {key:'avg_check',       label:'Средний чек 🧾'},
];

function renderAnnualSection(funnel, chs) {
  const year = new Date().getFullYear();
  const tabs = ANNUAL_METRICS.map(m=>`<button class="chart-tab${m.key===state.annualMetric?' active':''}" data-action="set-annual-metric" data-metric="${m.key}">${m.label}</button>`).join('');
  return `<div class="chart-section">
    <div class="chart-header">
      <h3 class="chart-title">Динамика по месяцам — ${year}</h3>
      <div class="chart-tabs">${tabs}</div>
    </div>
    <div class="chart-body">${renderAnnualChart(chs, state.annualMetric, year)}</div>
  </div>`;
}

function renderAnnualChart(chs, metricKey, year) {
  const monthData = Array.from({length:12},(_,i)=>{
    const mk=`${year}-${String(i+1).padStart(2,'0')}`;
    const {start,end}=monthBounds(mk);
    return { i, label:MONTHS_SHORT[i], mk, fact:computeMetrics(sumAllChannels(chs,start,end)) };
  });
  const allVals = monthData.map(m=>m.fact[metricKey]).filter(v=>v>0);
  if(!allVals.length) return `<div class="chart-empty">Нет данных за ${year} 📭<br><span style="font-size:12px">Данные будут появляться по мере внесения ежедневных фактов</span></div>`;

  const W=900,H=220,PAD={top:20,right:24,bottom:36,left:64};
  const cW=W-PAD.left-PAD.right, cH=H-PAD.top-PAD.bottom;
  const planVal=computeMetrics(sumAllPlans(chs))[metricKey];
  const maxV=Math.max(...allVals, planVal||0)*1.12 || 1;
  const barW=(cW/12)*0.6, barGap=cW/12;
  const barX=i=>PAD.left+i*barGap+barGap*0.2;
  const barH=v=>v>0?(v/maxV)*cH:0;
  const curM=new Date().getMonth();

  const th2=chartTheme();
  let grid='';
  for(let i=0;i<=4;i++){
    const frac=i/4, y=PAD.top+cH*(1-frac), val=maxV*frac;
    grid+=`<line x1="${PAD.left}" y1="${y}" x2="${W-PAD.right}" y2="${y}" stroke="${th2.grid}" stroke-width="1"/>`;
    grid+=`<text x="${PAD.left-6}" y="${y+4}" text-anchor="end" font-size="10" fill="${th2.text}">${fmtShort(val,metricKey)}</text>`;
  }
  if(planVal>0){
    const py=PAD.top+cH-(planVal/maxV)*cH;
    grid+=`<line x1="${PAD.left}" y1="${py}" x2="${W-PAD.right}" y2="${py}" stroke="#ff6b35" stroke-width="1.5" stroke-dasharray="6,3" opacity=".65"/>`;
    grid+=`<text x="${W-PAD.right+4}" y="${py+4}" font-size="9" fill="#ff6b35" opacity=".8">план</text>`;
  }

  let bars='';
  monthData.forEach(({i,label,fact})=>{
    const v=fact[metricKey], h=barH(v);
    const x=barX(i), y=PAD.top+cH-h;
    const isCur=i===curM, isPast=i<curM;
    const clr=v>0?(isCur?'#ff6b35':isPast?'#2ec4b6':'#d1d5db'):'#f3f4f6';
    const clickAttrs=v>0?` data-action="chart-bar-click" data-month="${label}" data-val="${fmt(v,metricKey)}" style="cursor:pointer"`:'';
    bars+=`<rect x="${x}" y="${Math.max(y,PAD.top)}" width="${barW}" height="${Math.max(h,1)}" fill="${clr}" rx="3"${clickAttrs}/>`;
    bars+=`<text x="${x+barW/2}" y="${H-PAD.bottom+14}" text-anchor="middle" font-size="10" fill="${isCur?'#ff6b35':'#9ca3af'}" font-weight="${isCur?'700':'400'}">${label}</text>`;
    if(v>0&&h>16) bars+=`<text x="${x+barW/2}" y="${y-3}" text-anchor="middle" font-size="9" fill="${clr}">${fmtShort(v,metricKey)}</text>`;
  });

  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:${H}px;display:block">
    ${grid}${bars}
    <line x1="${PAD.left}" y1="${PAD.top}" x2="${PAD.left}" y2="${PAD.top+cH}" stroke="${th2.axis}" stroke-width="1.5"/>
    <line x1="${PAD.left}" y1="${PAD.top+cH}" x2="${W-PAD.right}" y2="${PAD.top+cH}" stroke="${th2.axis}" stroke-width="1.5"/>
  </svg>`;
}

// ─── Render: Modals ───────────────────────────────────────────────────────────

function renderModal() {
  const map={'add-funnel':renderAddFunnelModal,'edit-funnel':renderEditFunnelModal,'add-channel':renderAddChannelModal,'edit-channel':renderEditChannelModal,'add-facts':renderAddFactsModal};
  return (map[state.modal]||(() => ''))();
}

function modalShell(title, body, footer) {
  return `<div class="modal-overlay" data-action="overlay-close">
    <div class="modal" data-stop-prop>
      <div class="modal-header"><h2 class="modal-title">${title}</h2><button type="button" class="modal-close" data-action="close-modal">×</button></div>
      <div class="modal-body">${body}</div>
      <div class="modal-footer">${footer}</div>
    </div>
  </div>`;
}

function colorPicker(palette, selected, name) {
  return `<div class="color-grid">
    ${palette.map(c=>`<div class="color-swatch${c===selected?' selected':''}" style="background:${c}" data-action="pick-color" data-color="${c}" data-name="${name}"></div>`).join('')}
  </div><input type="hidden" name="${name}" id="input-${name}" value="${selected||palette[0]}" />`;
}

function renderAddFunnelModal() {
  const color=state.selectedColor||nextColor(getData().funnels.map(f=>f.color),FN_COLORS);
  return modalShell('🚀 Новая воронка',
    `<div class="field"><label>Название воронки</label><input type="text" name="name" placeholder="Январь · Запуск продукта · Лиды..." autofocus /></div>
     <div class="field"><label>Тип воронки</label>
       <div class="ftype-grid">
         <label class="ftype-card"><input type="radio" name="funnelType" value="classic" checked />
           <div class="ftype-icon">📋</div>
           <div class="ftype-name">Классический дашборд</div>
           <div class="ftype-desc">Каналы трафика, бюджет, лиды, показы, клики, продажи</div>
         </label>
         <label class="ftype-card"><input type="radio" name="funnelType" value="autowebinar" />
           <div class="ftype-icon">🎬</div>
           <div class="ftype-name">Автовебинарная воронка</div>
           <div class="ftype-desc">Регистрации → доходимость → заявки → оплаты + дни вебинара</div>
         </label>
         <label class="ftype-card"><input type="radio" name="funnelType" value="tripwire" />
           <div class="ftype-icon">🪤</div>
           <div class="ftype-name">🪤 Трипваер</div>
           <div class="ftype-desc">Лиды → тарифы (1/2/3) → флагман. Бюджет, оплаты, ROMI</div>
         </label>
       </div>
     </div>
     <div class="field"><label>Цвет</label>${colorPicker(FN_COLORS,color,'funnelColor')}</div>`,
    `<button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="button" class="btn btn-entry" data-action="submit-funnel">+ Создать</button>`);
}

function renderEditFunnelModal() {
  const f=getFunnel(state.editingId); if(!f) return '';
  const color=state.selectedColor||f.color;
  return modalShell('✏️ Настройки воронки',
    `<div class="field"><label>Название</label><input type="text" name="name" value="${esc(f.name)}" /></div>
     <div class="field"><label>Цвет</label>${colorPicker(FN_COLORS,color,'funnelColor')}</div>
     <div class="delete-zone"><p>Удаление уберёт все каналы и данные внутри.</p><button type="button" class="btn btn-danger btn-sm" data-action="confirm-delete-funnel" data-id="${f.id}">🗑 Удалить воронку</button></div>`,
    `<button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="button" class="btn btn-entry" data-action="submit-edit-funnel">Сохранить</button>`);
}

function renderAddChannelModal() {
  const f=getFunnel(state.activeFunnelId); if(!f) return '';
  const aw=isAw(f), tw=isTw(f);
  const planMetrics = aw ? AW_MANUAL : tw ? TW_MANUAL : MANUAL;
  const allPlanMetrics = tw ? [...TW_MANUAL, ...TW_PRICES] : planMetrics;
  const color=state.selectedColor||nextColor((f.channels||[]).map(c=>c.color),CH_COLORS);
  return modalShell('+ Добавить канал трафика',
    `<div class="field"><label>Название канала</label><input type="text" name="chName" placeholder="${(aw||tw)?'Яндекс.Директ, ВКонтакте...':'Instagram Reels, Telegram Ads, Яндекс...'}" autofocus /></div>
     <div class="field"><label>Цвет</label>${colorPicker(CH_COLORS,color,'chColor')}</div>
     ${aw ? awMetricSelector(null) : tw ? twMetricSelector(null) : metricSelector(null)}
     <div class="plan-grid">
       <div class="plan-grid-title">📋 ${tw?'Тарифы и плановые показатели':'Плановые показатели'} — ${fmtMonthFull(state.selectedMonth)}</div>
       ${allPlanMetrics.map(m=>`<div class="plan-field" data-m="${m.key}"><label>${m.emoji} ${m.label}${m.fmt==='money'||m.fmt==='money2'?' (₽)':''}</label><input type="number" name="plan_${m.key}" placeholder="0" min="0" /></div>`).join('')}
     </div>`,
    `<button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="button" class="btn btn-entry" data-action="submit-channel">+ Добавить</button>`);
}

function renderEditChannelModal() {
  const f=getFunnel(state.activeFunnelId);
  const ch=getChannel(state.activeFunnelId,state.editingId); if(!ch) return '';
  const aw=isAw(f), tw=isTw(f);
  const planMetrics = aw ? AW_MANUAL : tw ? TW_MANUAL : MANUAL;
  const allPlanMetrics = tw ? [...TW_MANUAL, ...TW_PRICES] : planMetrics;
  const color=state.selectedColor||ch.color;
  return modalShell(`✏️ ${esc(ch.name)}`,
    `<div class="field"><label>Название канала</label><input type="text" name="chName" value="${esc(ch.name)}" /></div>
     <div class="field"><label>Цвет</label>${colorPicker(CH_COLORS,color,'chColor')}</div>
     ${aw ? awMetricSelector(ch.enabledMetrics) : tw ? twMetricSelector(ch.enabledMetrics) : metricSelector(ch.enabledMetrics)}
     <div class="plan-grid">
       <div class="plan-grid-title">📋 ${tw?'Тарифы и плановые показатели':'Плановые показатели'} — ${fmtMonthFull(state.selectedMonth)}</div>
       ${(()=>{const cp=getChPlan(ch,state.selectedMonth,allPlanMetrics.map(m=>m.key));return allPlanMetrics.map(m=>{const show=chHasMetric(ch,m.key);return`<div class="plan-field" data-m="${m.key}"${show?'':' style="display:none"'}><label>${m.emoji} ${m.label}${m.fmt==='money'||m.fmt==='money2'?' (₽)':''}</label><input type="number" name="plan_${m.key}" value="${cp[m.key]||0}" min="0" /></div>`;}).join('');})()}
     </div>`,
    `<button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="button" class="btn btn-entry" data-action="submit-edit-channel">Сохранить</button>`);
}

function renderAddFactsModal() {
  const f=getFunnel(state.activeFunnelId); if(!f) return '';
  const aw=isAw(f), tw=isTw(f);
  const planMetrics = aw ? AW_MANUAL : tw ? TW_MANUAL : MANUAL;
  const chs=f.channels||[], date=state.entryDate||todayISO(), focusCh=state.entryChannelId;
  const blocks=chs.map(ch=>{
    const ex=ch.facts?.[date]||{};
    const hide=focusCh&&focusCh!==ch.id?' style="display:none"':'';
    const chColor=safeColor(ch.color);
    return `<div class="facts-ch-block"${hide}>
      <div class="facts-ch-name"><span style="width:10px;height:10px;border-radius:50%;background:${chColor};display:inline-block"></span>${esc(ch.name)}</div>
      <div class="facts-inputs">
        ${planMetrics.filter(m=>chHasMetric(ch,m.key)).map(m=>`<div class="facts-field"><label>${m.emoji} ${m.label}${m.fmt==='money'?' (₽)':''}</label><input type="number" name="fact_${ch.id}_${m.key}" value="${ex[m.key]??''}" placeholder="0" min="0" /></div>`).join('')}
      </div>
    </div>`;
  }).join('');
  return modalShell('📥 Внести данные',
    `<div class="field"><label>📅 Дата</label><input type="date" name="factDate" value="${date}" id="fact-date-input" /></div>
     ${focusCh?`<p class="text-sm text-muted" style="margin:0 0 10px">Один канал. <button type="button" class="btn btn-ghost btn-xs" data-action="facts-show-all">Показать все</button></p>`:''}
     ${blocks}`,
    `<button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="button" class="btn btn-entry" data-action="submit-facts">💾 Сохранить</button>`);
}

// ─── Sync scroll ──────────────────────────────────────────────────────────────

function syncScrollGroups() {
  const groups = [...document.querySelectorAll('[data-scroll-sync]')];
  if (groups.length < 2) return;
  let syncing = false;
  groups.forEach(g => {
    g.addEventListener('scroll', () => {
      if (syncing) return;
      syncing = true;
      groups.forEach(o => { if (o !== g) o.scrollLeft = g.scrollLeft; });
      setTimeout(() => { syncing = false; }, 0);
    });
  });
}

// ─── Main render ──────────────────────────────────────────────────────────────

function renderLoadingPage(message='Загружаем кабинет...') {
  document.body.classList.remove('app-light','view-dashboard','view-funnel');
  document.getElementById('app').innerHTML = `
    <div class="boot-screen">
      <div class="boot-card">
        <div class="boot-mark">РНП</div>
        <div>${esc(message)}</div>
      </div>
    </div>`;
}

function renderPasswordResetPage() {
  document.body.classList.remove('app-light','view-dashboard','view-funnel');
  const isChecking = state.resetSessionChecking;
  const feedback = state.authMessage
    ? `<div class="auth-error lb-panel-error ${state.authMessageType === 'success' ? 'is-success' : ''}" role="alert">${esc(state.authMessage)}</div>`
    : '';
  document.getElementById('app').innerHTML = `
    <div class="mobile-auth-screen">
      <section class="mobile-auth-card" aria-label="Смена пароля">
        <div class="mobile-auth-mark">РНП</div>
        <h1>Новый пароль</h1>
        <p>Введите новый пароль для аккаунта. Минимум 8 символов.</p>
        <label class="mobile-field" for="new-password-input">
          <span>Новый пароль</span>
          <input type="password" id="new-password-input" autocomplete="new-password" placeholder="Минимум 8 символов" />
        </label>
        <label class="mobile-field" for="new-password-confirm-input">
          <span>Повторите пароль</span>
          <input type="password" id="new-password-confirm-input" autocomplete="new-password" placeholder="Ещё раз пароль" />
        </label>
        ${feedback}
        <button type="button" class="mobile-primary ${(state.authLoading || isChecking) ? 'is-loading' : ''}" data-action="update-password" ${(state.authLoading || isChecking) ? 'disabled' : ''}>
          <span>${isChecking ? 'Проверяем ссылку...' : (state.authLoading ? 'Сохраняем...' : 'Сохранить пароль')}</span>
        </button>
      </section>
    </div>`;
  requestAnimationFrame(() => document.getElementById('new-password-input')?.focus({ preventScroll: true }));
}

function renderSyncStatus() {
  const status = state.dataSyncStatus || 'idle';
  if (status === 'idle' || status === 'saved' || status === 'checking' || status === 'local') return '';
  const meta = {
    pending:  { text:'Сохраняем...', title:'Изменения отправляются в аккаунт' },
    saving:   { text:'Сохраняем...', title:'Отправляем изменения в аккаунт' },
    conflict: { text:'Обновить',     title:'В аккаунте есть более новая версия данных' },
  }[status] || { text:'Сохраняем...', title:'Синхронизация' };
  const action = status === 'pending'
    ? ' data-action="retry-cloud-save"'
    : (status === 'conflict' ? ' data-action="reload-cloud-data"' : '');
  return `<button type="button" class="sync-chip sync-${status}" title="${escAttr(meta.title)}"${action}>
    <span class="sync-dot"></span><span>${esc(meta.text)}</span>
  </button>`;
}

function renderSyncBanner() {
  if (state.dataSyncStatus === 'local') return '';
  if (state.dataSyncStatus === 'conflict') {
    return `<div class="sync-banner sync-banner-conflict">
      <span>В облаке есть более новая версия. Мы остановили перезапись, чтобы не потерять данные.</span>
      <button type="button" data-action="reload-cloud-data">Загрузить облако</button>
    </div>`;
  }
  return '';
}

function render() {
  if (!state.authReady) { renderLoadingPage('Проверяем сессию...'); return; }
  if (state.loginTab === 'new-password') { renderPasswordResetPage(); return; }
  const user = currentUser();
  if (!user) { document.body.classList.remove('app-light','view-dashboard','view-funnel'); renderLoginPage(); return; }
  if (!state.dataLoaded) { renderLoadingPage('Загружаем дашборды...'); return; }
  if (isMobileLayout() && state.view === 'menu') {
    state.view = 'dashboard';
  }
  if (state.view === 'menu') { document.body.classList.remove('app-light','view-dashboard','view-funnel'); renderMenuPage(); return; }
  document.body.classList.add('app-light');
  if (state.view === 'dashboard') {
    document.body.classList.add('view-dashboard'); document.body.classList.remove('view-funnel');
  } else {
    document.body.classList.add('view-funnel'); document.body.classList.remove('view-dashboard');
  }

  let view = '';
  try {
    state.appData = normalizeData(state.appData);
    view = state.view === 'funnel' ? renderFunnelView() : renderDashboard();
  } catch (err) {
    console.error('Render failed:', err);
    state.view = 'dashboard';
    try {
      state.appData = normalizeData(state.appData);
      view = renderDashboard();
    } catch (fallbackErr) {
      console.error('Dashboard fallback failed:', fallbackErr);
      state.appData = { funnels: [] };
      view = renderDashboard();
    }
    clearTimeout(state.toastTimer);
    state.toast = 'Экран восстановлен. Данные не потеряны.';
    state.toastTimer = setTimeout(() => { state.toast = null; render(); }, 2800);
  }
  const modal = state.modal?renderModal():'';
  const toast = state.toast?`<div class="toast">${esc(state.toast)}</div>`:'';
  const syncStatus = renderSyncStatus();
  const syncBanner = renderSyncBanner();
  const initials = user.slice(0,2).toUpperCase();

  document.getElementById('app').innerHTML = `
    <nav class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="#" data-action="go-dashboard">
          <div class="brand-mark">МРП</div>
          <div><div class="brand-name">Маркетинг РНП</div><div class="brand-sub">план · факт · конверсии</div></div>
        </a>
        <div class="topbar-space"></div>
        ${state.view==='funnel'?`<button class="btn btn-ghost btn-sm topbar-nav-btn" data-action="back">← Все воронки</button>`:''}
        <a class="btn btn-ghost btn-sm topbar-nav-btn desktop-only" href="https://t.me/Russian_Anonymous_Marketing" target="_blank" rel="noopener">📢 ТГ канал</a>
        <a class="btn btn-ghost btn-sm topbar-nav-btn desktop-only" href="https://donatty.com/evgeniybakardi" target="_blank" rel="noopener">❤️ Поддержать</a>
        <button class="btn btn-ghost btn-sm topbar-nav-btn desktop-only" data-action="go-menu">🏠 Меню</button>
        ${syncStatus}
        <div class="user-chip">
          <div class="user-avatar">${initials}</div>
          <span class="user-name-label">${esc(user)}</span>
          <button class="btn btn-ghost btn-xs" style="border-color:rgba(255,255,255,.2);color:rgba(255,255,255,.65);background:rgba(255,255,255,.06)" data-action="logout">Выйти</button>
        </div>
      </div>
    </nav>
    ${syncBanner}${view}${modal}${toast}`;
  try {
    syncScrollGroups();
  } catch (err) {
    console.warn('Scroll sync skipped:', err);
  }
}

// ─── Events ───────────────────────────────────────────────────────────────────

document.addEventListener('click', e => {
  if (e.target.closest('[data-stop-prop]')) { const el=e.target.closest('[data-action]'); if(el) dispatch(el,e); return; }
  const el=e.target.closest('[data-action]'); if(el) dispatch(el,e);
});

document.addEventListener('change', e => {
  if (e.target.id==='fact-date-input') { state.entryDate=e.target.value; render(); }
  if (e.target.dataset.action==='toggle-metric-field') {
    const key=e.target.dataset.metric;
    document.querySelectorAll(`.modal .plan-field[data-m="${key}"]`).forEach(pf=>{
      pf.style.display=e.target.checked?'':'none';
    });
  }
});

// Enter on login input
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && (e.target.id === 'login-name-input' || e.target.id === 'login-password-input')) {
    e.preventDefault();
    state.loginTab === 'reset' ? void sendPasswordReset() : (state.loginTab === 'register' ? void doRegister() : void doLogin());
  }
  if (e.key === 'Enter' && (e.target.id === 'new-password-input' || e.target.id === 'new-password-confirm-input')) {
    e.preventDefault();
    void updatePassword();
  }
});

async function dispatch(el, e) {
  const action=el.dataset.action, id=el.dataset.id, fid=el.dataset.funnelId;
  switch(action){
    case 'overlay-close':    if(e.target===el) closeModal(); break;
    case 'go-dashboard':     e.preventDefault(); navigate('dashboard'); break;
    case 'back':             navigate('dashboard'); break;
    case 'open-funnel':      navigate('funnel',id); break;

    case 'tab-login':    state.loginTab='login'; state.authMessage=''; render(); break;
    case 'tab-register': state.loginTab='register'; state.authMessage=''; render(); break;
    case 'tab-reset':    state.loginTab='reset'; state.authMessage=''; render(); break;
    case 'do-login':     await doLogin(); break;
    case 'do-register':  await doRegister(); break;
    case 'send-password-reset': await sendPasswordReset(); break;
    case 'update-password': await updatePassword(); break;
    case 'switch-user':  setUser(el.dataset.user); render(); break;
    case 'logout':       await logoutUser(); state.loginTab='login'; render(); break;
    case 'retry-cloud-save':
      flushPendingCloudSave();
      if (!cloudSavePending && !cloudSaveInFlight) await saveAppDataToSupabase();
      break;
    case 'reload-cloud-data':
      if (confirm('Загрузить свежую версию из облака? Несинхронизированные локальные правки на этом экране будут заменены облачной версией.')) {
        await loadAppDataFromSupabase();
        showToast('Загружена облачная версия');
        render();
      }
      break;

    case 'menu-new-funnel':
      if (getData().funnels.length >= 12) { navigate('dashboard'); showToast('Достигнут лимит 12 воронок для аккаунта 🚫 Удали неиспользуемые воронки'); break; }
      state.view='dashboard'; state.modal='add-funnel'; state.selectedColor=null; state.entryChannelId=null; state.activeWeekIdx=0; render(); break;
    case 'menu-dashboards':  navigate('dashboard'); break;
    case 'go-menu':          navigate('menu'); break;

    case 'load-demo': {
      const d = getData();
      const existIdx = d.funnels.findIndex(f => f.id === 'demo-rnp-001');
      if (existIdx !== -1) d.funnels.splice(existIdx, 1);
      else if (d.funnels.length >= 12) { showToast('Достигнут лимит 12 воронок 🚫'); break; }
      const demo = normalizeData(buildDemoAppData());
      d.funnels.unshift(demo.funnels[0]);
      saveData(d);
      showToast('Пример РНП обновлён! 📊');
      break;
    }
    case 'load-demo-aw': {
      const d = getData();
      const existIdx = d.funnels.findIndex(f => f.id === 'demo-aw-001');
      if (existIdx !== -1) d.funnels.splice(existIdx, 1);
      else if (d.funnels.length >= 12) { showToast('Достигнут лимит 12 воронок 🚫'); break; }
      const demoAw = normalizeData(buildDemoAutowebinarData());
      d.funnels.unshift(demoAw.funnels[0]);
      saveData(d);
      showToast('Пример автовеба обновлён! 🎬');
      break;
    }
    case 'load-demo-tw': {
      const d = getData();
      const existIdx = d.funnels.findIndex(f => f.id === 'demo-tw-001');
      if (existIdx !== -1) d.funnels.splice(existIdx, 1);
      else if (d.funnels.length >= 12) { showToast('Достигнут лимит 12 воронок 🚫'); break; }
      const demoTw = normalizeData(buildDemoTripwireData());
      d.funnels.unshift(demoTw.funnels[0]);
      saveData(d);
      showToast('Пример трипваера обновлён! 🪤');
      break;
    }
    case 'toggle-sv-mode':
      state.funnelViewMode = state.funnelViewMode==='simplified' ? 'detailed' : 'simplified';
      render(); break;
    case 'sv-period':
      state.svPeriod=el.dataset.p||'week'; state.svWeekIdx=null; state.svDayDate=null;
      render(); break;
    case 'sv-pick-week': state.svWeekIdx=parseInt(el.dataset.idx); render(); break;
    case 'sv-pick-day':  state.svDayDate=el.dataset.date; render(); break;
    case 'sv-toggle-problems':
      state.svOnlyProblems = !state.svOnlyProblems;
      render(); break;
    case 'sv-toggle-group': {
      const grp = el.dataset.group;
      if (grp) { state.svExpandedGroups = {...(state.svExpandedGroups||{}), [grp]: (state.svExpandedGroups||{})[grp]===false}; }
      render(); break;
    }
    case 'sv-bar-tip': {
      const chart = el.dataset.chart, idx = Number(el.dataset.idx);
      state.svBarTip = (state.svBarTip?.chart===chart && state.svBarTip?.idx===idx) ? null : { chart, idx, v: el.dataset.v, date: el.dataset.date };
      render(); break;
    }
    case 'open-add-funnel':
      if (getData().funnels.length >= 12) { showToast('Достигнут лимит 12 воронок для аккаунта 🚫 Удали неиспользуемые воронки, чтобы создать новую'); break; }
      state.selectedColor=null; openModal('add-funnel'); break;
    case 'open-edit-funnel':  state.editingId=id; state.selectedColor=null; openModal('edit-funnel'); break;
    case 'open-add-channel':  state.selectedColor=null; openModal('add-channel'); break;
    case 'open-edit-channel': state.editingId=id; state.activeFunnelId=fid||state.activeFunnelId; state.selectedColor=null; openModal('edit-channel'); break;
    case 'open-add-facts':    state.entryDate=todayISO(); state.entryChannelId=el.dataset.channelId||null; openModal('add-facts'); break;
    case 'facts-show-all':    state.entryChannelId=null; render(); break;
    case 'close-modal':       closeModal(); break;

    case 'click-day':         state.entryDate=el.dataset.date; state.entryChannelId=null; openModal('add-facts'); break;
    case 'prev-month':        state.selectedMonth=prevMonthKey(state.selectedMonth); state.activeWeekIdx=0; state.yearPickerOpen=false; render(); break;
    case 'next-month':        state.selectedMonth=nextMonthKey(state.selectedMonth); state.activeWeekIdx=0; state.yearPickerOpen=false; render(); break;
    case 'toggle-year-picker':
      state.yearPickerOpen=!state.yearPickerOpen; render();
      if (state.yearPickerOpen) { const active=document.querySelector('.ypk-active'); if(active) active.scrollIntoView({block:'center'}); }
      break;
    case 'pick-year': { const [,mm]=state.selectedMonth.split('-'); state.selectedMonth=`${el.dataset.year}-${mm}`; state.yearPickerOpen=false; state.activeWeekIdx=0; render(); break; }
    case 'toggle-icon-mode':  state.iconMode=!state.iconMode; render(); break;
    case 'set-week':          state.activeWeekIdx=+el.dataset.idx; render(); break;
    case 'set-chart-metric':      state.chartMetric=el.dataset.metric; render(); break;
    case 'set-annual-metric':     state.annualMetric=el.dataset.metric; render(); break;
    case 'set-aw-chart-metric':   state.awChartMetric=el.dataset.metric; render(); break;
    case 'set-aw-annual-metric':  state.awAnnualMetric=el.dataset.metric; render(); break;
    case 'set-tw-chart-metric':   state.twChartMetric=el.dataset.metric; render(); break;
    case 'set-tw-annual-metric':  state.twAnnualMetric=el.dataset.metric; render(); break;
    case 'edit-tw-price':   state.twPriceEdit=el.dataset.priceKey; render(); break;
    case 'cancel-tw-price': state.twPriceEdit=null; render(); break;
    case 'save-tw-price': {
      const priceKey=el.dataset.priceKey;
      const inp=document.getElementById(`tw-pi-${priceKey}`);
      const val=parseFloat(inp?.value)||0;
      const d=getData(), f=d.funnels.find(x=>x.id===state.activeFunnelId);
      if(f){ (f.channels||[]).forEach(ch=>{ if(!ch.plans)ch.plans={}; if(!ch.plans[state.selectedMonth])ch.plans[state.selectedMonth]={}; ch.plans[state.selectedMonth][priceKey]=val; }); saveData(d); }
      state.twPriceEdit=null; render(); break;
    }
    case 'chart-bar-click':   showToast(`${el.dataset.month}: ${el.dataset.val}`); break;
    case 'chart-dot-click':   showToast(`${el.dataset.label}: ${el.dataset.val}`); break;
    case 'basilisk-click':    showMeme(); break;

    case 'pick-color': {
      const c=el.dataset.color, n=el.dataset.name;
      state.selectedColor=c;
      const inp=document.getElementById(`input-${n}`);
      if(inp) inp.value=c;
      document.querySelectorAll(`.color-swatch[data-name="${n}"]`).forEach(s=>s.classList.toggle('selected',s.dataset.color===c));
      break;
    }
    case 'submit-funnel':        submitAddFunnel(); break;
    case 'submit-edit-funnel':   submitEditFunnel(); break;
    case 'submit-channel':       submitAddChannel(); break;
    case 'submit-edit-channel':  submitEditChannel(); break;
    case 'submit-facts':         submitFacts(); break;
    case 'confirm-delete-funnel': {
      const fname = el.dataset.name || getFunnel(id)?.name || 'воронку';
      if (confirm(`Вы точно уверены?\n\nУдалить «${fname}» вместе со всеми каналами и данными?\n\nЭто действие нельзя отменить.`)) deleteFunnel(id);
      break;
    }
    case 'confirm-delete-channel': if(confirm('Удалить канал?')) deleteChannel(fid||state.activeFunnelId,id); break;
  }
}

// ─── Navigation ───────────────────────────────────────────────────────────────

function navigate(view, funnelId) {
  state.view=view;
  if(funnelId){ state.activeFunnelId=funnelId; state.selectedMonth=currentMonthKey(); }
  state.modal=null; state.entryChannelId=null; state.activeWeekIdx=0;
  render();
}
function openModal(name) { state.modal=name; render(); }
function closeModal()    { state.modal=null; state.editingId=null; state.selectedColor=null; state.entryChannelId=null; render(); }
function readForm() {
  const m=document.querySelector('.modal'); if(!m) return {};
  const out={};
  m.querySelectorAll('input,select,textarea').forEach(i=>{ if(i.name) out[i.name]=i.value; });
  return out;
}

function doLoginLegacy() {
  const inp = document.getElementById('login-name-input');
  const pwdInp = document.getElementById('login-password-input');
  const name = inp?.value?.trim();
  if (!name) { inp?.classList.add('shake'); setTimeout(() => inp?.classList.remove('shake'), 400); return; }
  if (hasPwd(name) && !checkPwd(name, pwdInp?.value || '')) {
    pwdInp?.classList.add('shake'); setTimeout(() => pwdInp?.classList.remove('shake'), 400); return;
  }
  setUser(name); navigate('menu');
}

function doRegisterLegacy() {
  const inp = document.getElementById('login-name-input');
  const pwdInp = document.getElementById('login-password-input');
  const name = inp?.value?.trim();
  if (!name) { inp?.classList.add('shake'); setTimeout(() => inp?.classList.remove('shake'), 400); return; }
  if (hasPwd(name)) {
    inp?.classList.add('shake'); setTimeout(() => inp?.classList.remove('shake'), 400);
    alert('Такое имя уже занято'); return;
  }
  savePwd(name, pwdInp?.value || '');
  setUser(name); navigate('menu');
}

// ─── Submit ───────────────────────────────────────────────────────────────────

function setAuthMessage(message, type='error') {
  state.authMessage = message || '';
  state.authMessageType = type;
  const box = document.querySelector('.auth-error');
  if (!box) return;
  box.textContent = message || '';
  box.hidden = !message;
  box.classList.toggle('is-visible', Boolean(message));
  box.classList.toggle('is-success', type === 'success');
}
function setAuthError(message) {
  setAuthMessage(message, 'error');
}

function shakeAuthInput(input) {
  if (!input) return;
  input.classList.remove('shake');
  void input.offsetWidth;
  input.classList.add('shake');
  input.focus();
}

function isEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}
function authRedirectUrl() {
  return `${SITE_URL}/auth/callback`;
}
function resetRedirectUrl() {
  return `${SITE_URL}/auth/reset`;
}
async function checkEmailAlreadyRegistered(email) {
  if (!supabaseClient || !email) return null;
  try {
    const result = await withTimeout(
      supabaseClient.rpc('email_is_registered', { target_email: email }),
      6000,
      'email check timeout'
    );
    if (result.error) {
      console.warn('Email check unavailable:', result.error.message || result.error);
      return null;
    }
    return Boolean(result.data);
  } catch (err) {
    console.warn('Email check failed:', err.message || err);
    return null;
  }
}
function isPkceVerifierError(message='') {
  const m = message.toLowerCase();
  return m.includes('code verifier') || m.includes('pkce');
}
function humanAuthError(message='') {
  const m = message.toLowerCase();
  if (m.includes('reset email timeout')) return 'Почтовый сервер отвечает дольше обычного. Письмо могло уйти с задержкой. Проверь почту или повтори через минуту.';
  if (isPkceVerifierError(message)) return 'Ссылка открыта без кода безопасности. Запроси новое письмо и открой его на этом же устройстве.';
  if (m.includes('timeout')) return 'Сервер отвечает слишком долго. Проверь интернет и попробуй ещё раз.';
  if (m.includes('auth session missing')) return 'Сессия восстановления истекла. Запросите новое письмо.';
  if (m.includes('invalid login credentials')) return 'Неверный email или пароль.';
  if (m.includes('email not confirmed')) return 'Сначала подтверди почту по ссылке из письма.';
  if (m.includes('user already registered') || m.includes('already registered')) return 'Такой email уже зарегистрирован.';
  if (m.includes('same_password') || m.includes('same password') || m.includes('different from') || m.includes('should be different')) return 'Новый пароль совпадает со старым. Придумай другой пароль.';
  if (m.includes('password')) return 'Проверь пароль: минимум 8 символов.';
  if (m.includes('rate limit')) return 'Письмо не удалось отправить сейчас. Попробуй ещё раз через пару минут.';
  return message || 'Что-то пошло не так. Попробуй ещё раз.';
}

async function applyAuthSessionFromUrl() {
  const query = new URLSearchParams(INITIAL_AUTH_SEARCH);
  const hash = new URLSearchParams(INITIAL_AUTH_HASH.slice(1));
  const code = query.get('code');
  const accessToken = hash.get('access_token') || query.get('access_token');
  const refreshToken = hash.get('refresh_token') || query.get('refresh_token');
  const type = hash.get('type') || query.get('type');
  let handled = false;

  if (INITIAL_AUTH_PATH === '/auth/reset' && !code && !(accessToken && refreshToken)) {
    window.history.replaceState({}, document.title, '/auth/reset');
    return {
      type: 'reset-expired',
      notice: 'Ссылка восстановления устарела. Введите email, мы отправим новую.',
    };
  }

  if (code) {
    const { error } = await withTimeout(
      supabaseClient.auth.exchangeCodeForSession(code),
      AUTH_TIMEOUT_MS,
      'auth timeout'
    );
    if (error && isPkceVerifierError(error.message)) {
      window.history.replaceState({}, document.title, INITIAL_AUTH_PATH);
      if (INITIAL_AUTH_PATH === '/auth/reset') {
        return {
          type: 'reset-expired',
          notice: 'Ссылка восстановления устарела. Введите email, мы отправим новую.',
        };
      }
      return {
        type: 'confirmed',
        notice: 'Почта подтверждена. Теперь войди по email и паролю.',
      };
    }
    if (error) throw error;
    handled = true;
  } else if (accessToken && refreshToken) {
    const { error } = await withTimeout(
      supabaseClient.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      }),
      AUTH_TIMEOUT_MS,
      'auth timeout'
    );
    if (error) throw error;
    handled = true;
  }

  if (handled || window.location.hash || code) {
    window.history.replaceState({}, document.title, window.location.pathname);
  }

  return { type };
}

async function sendPasswordReset() {
  const inp = document.getElementById('login-name-input');
  const email = inp?.value?.trim().toLowerCase();
  if (!email || !isEmail(email)) {
    setAuthError('Введите email для восстановления.');
    shakeAuthInput(inp);
    return;
  }
  if (!supabaseClient) {
    setAuthError('Заполните SUPABASE_URL и SUPABASE_ANON_KEY в config.js.');
    return;
  }
  state.authLoading = true;
  setAuthMessage('Отправляем письмо. Обычно это занимает до 10 секунд.', 'success');
  render();
  let result;
  try {
    result = await withTimeout(
      supabaseClient.auth.resetPasswordForEmail(email, {
        redirectTo: resetRedirectUrl(),
      }),
      RESET_EMAIL_TIMEOUT_MS,
      'reset email timeout'
    );
  } catch (err) {
    result = { error: err };
  }
  const { error } = result;
  state.authLoading = false;
  if (error) {
    state.loginTab = 'reset';
    setAuthMessage(humanAuthError(error.message), 'error');
    render();
    return;
  }
  state.loginTab = 'login';
  setAuthMessage('Письмо для восстановления отправлено. Проверьте почту.', 'success');
  render();
}

async function updatePassword() {
  if (state.resetSessionChecking) {
    setAuthMessage('Проверяем ссылку восстановления. Подождите пару секунд.', 'success');
    render();
    return;
  }
  const inp = document.getElementById('new-password-input');
  const confirmInp = document.getElementById('new-password-confirm-input');
  const password = inp?.value || '';
  const confirm = confirmInp?.value || '';
  if (password.length < 8) {
    setAuthError('Пароль должен быть не короче 8 символов.');
    shakeAuthInput(inp);
    return;
  }
  if (password !== confirm) {
    setAuthError('Пароли не совпадают.');
    shakeAuthInput(confirmInp);
    return;
  }
  if (!supabaseClient) {
    setAuthError('Заполните SUPABASE_URL и SUPABASE_ANON_KEY в config.js.');
    return;
  }
  state.authLoading = true;
  setAuthMessage('', 'error');
  render();
  let result;
  try {
    result = await withTimeout(
      supabaseClient.auth.updateUser({ password }),
      AUTH_TIMEOUT_MS,
      'auth timeout'
    );
  } catch (err) {
    result = { data: {}, error: err };
  }
  const { data, error } = result;
  state.authLoading = false;
  if (error) {
    setAuthMessage(humanAuthError(error.message), 'error');
    render();
    return;
  }
  if (data.user) {
    state.authUser = data.user;
    state.resetSessionChecking = false;
    state.resetSessionReady = false;
    localStorage.setItem(USER_KEY, data.user.email || data.user.id);
    state.loginTab = 'login';
    state.view = isMobileLayout() ? 'dashboard' : 'menu';
    hydrateLocalDataForCurrentUser('checking');
    render();
    await loadAppDataFromSupabase({ keepCurrent: true, quiet: true });
    showToast('Пароль обновлён');
    render();
    return;
  }
  state.loginTab = 'login';
  state.resetSessionChecking = false;
  state.resetSessionReady = false;
  setAuthMessage('Пароль обновлён. Теперь войдите заново.', 'success');
  render();
}

async function doLogin() {
  const inp = document.getElementById('login-name-input');
  const pwdInp = document.getElementById('login-password-input');
  const email = inp?.value?.trim().toLowerCase();
  const pwd = pwdInp?.value || '';
  if (!email || !isEmail(email)) {
    setAuthError('Введите корректный email.');
    shakeAuthInput(inp);
    return;
  }
  if (!pwd) {
    setAuthError('Введите пароль.');
    shakeAuthInput(pwdInp);
    return;
  }
  if (!supabaseClient) {
    setAuthError('Заполните SUPABASE_URL и SUPABASE_ANON_KEY в config.js.');
    return;
  }
  state.authLoading = true;
  setAuthMessage('', 'error');
  render();
  let result;
  try {
    result = await withTimeout(
      supabaseClient.auth.signInWithPassword({ email, password: pwd }),
      AUTH_TIMEOUT_MS,
      'auth timeout'
    );
  } catch (err) {
    result = { data: {}, error: err };
  }
  const { data, error } = result;
  state.authLoading = false;
  if (error) {
    state.loginTab = 'login';
    setAuthMessage(humanAuthError(error.message), 'error');
    render();
    return;
  }
  state.authUser = data.user;
  localStorage.setItem(USER_KEY, email);
  state.view = isMobileLayout() ? 'dashboard' : 'menu';
  hydrateLocalDataForCurrentUser('checking');
  render();
  await loadAppDataFromSupabase({ keepCurrent: true, quiet: true });
  render();
}

async function doRegister() {
  const inp = document.getElementById('login-name-input');
  const pwdInp = document.getElementById('login-password-input');
  const email = inp?.value?.trim().toLowerCase();
  const pwd = pwdInp?.value || '';
  if (!email || !isEmail(email)) {
    setAuthError('Введите корректный email.');
    shakeAuthInput(inp);
    return;
  }
  if (pwd.length < 8) {
    setAuthError('Пароль должен быть не короче 8 символов.');
    shakeAuthInput(pwdInp);
    return;
  }
  if (!supabaseClient) {
    setAuthError('Заполните SUPABASE_URL и SUPABASE_ANON_KEY в config.js.');
    return;
  }
  state.authLoading = true;
  setAuthMessage('', 'error');
  render();
  const emailExists = await checkEmailAlreadyRegistered(email);
  if (emailExists === true) {
    state.authLoading = false;
    state.loginTab = 'login';
    setAuthMessage('Этот email уже зарегистрирован. Войди или нажми «Забыли пароль?».', 'error');
    render();
    return;
  }
  let result;
  try {
    result = await withTimeout(
      supabaseClient.auth.signUp({
        email,
        password: pwd,
        options: { emailRedirectTo: authRedirectUrl() },
      }),
      AUTH_TIMEOUT_MS,
      'auth timeout'
    );
  } catch (err) {
    result = { data: {}, error: err };
  }
  const { data, error } = result;
  state.authLoading = false;
  if (error) {
    state.loginTab = 'register';
    setAuthMessage(humanAuthError(error.message), 'error');
    render();
    return;
  }
  const looksLikeExistingEmail = Array.isArray(data.user?.identities) && data.user.identities.length === 0;
  if (looksLikeExistingEmail) {
    state.loginTab = 'login';
    setAuthMessage('Этот email уже используется. Войди или нажми «Забыли пароль?».', 'error');
    render();
    return;
  }
  if (data.session && data.user) {
    state.authUser = data.user;
    localStorage.setItem(USER_KEY, email);
    state.view = isMobileLayout() ? 'dashboard' : 'menu';
    hydrateLocalDataForCurrentUser('checking');
    render();
    await loadAppDataFromSupabase({ keepCurrent: true, quiet: true });
    render();
    return;
  }
  state.loginTab = 'login';
  setAuthMessage('Если email новый, письмо подтверждения отправлено. Если аккаунт уже есть, войди или восстанови пароль.', 'success');
  render();
}

function submitAddFunnel() {
  const v=readForm(), name=v.name?.trim();
  if(!name){ showToast('Введи название воронки 👆'); return; }
  const d=getData();
  if(d.funnels.length>=12){ showToast('Достигнут лимит 12 воронок для аккаунта 🚫'); return; }
  const color=v.funnelColor||nextColor(d.funnels.map(f=>f.color),FN_COLORS);
  const fType = v.funnelType==='autowebinar' ? 'autowebinar' : v.funnelType==='tripwire' ? 'tripwire' : 'classic';
  const f={id:uuid(),name,color,type:fType,createdAt:new Date().toISOString(),channels:[]};
  if (fType==='autowebinar') f.webinarDates=[];
  d.funnels.push(f); saveData(d);
  showToast('Воронка создана'); navigate('funnel',f.id);
}

function submitEditFunnel() {
  const v=readForm(), name=v.name?.trim();
  if(!name){ showToast('Введи название 👆'); return; }
  const d=getData(), f=d.funnels.find(x=>x.id===state.editingId); if(!f) return;
  f.name=name; f.color=v.funnelColor||f.color;
  saveData(d); showToast('Изменения приняты'); closeModal();
}

function readEnabledMetrics() {
  const keys = MANUAL.filter(m=>document.querySelector(`.modal input[name="em_${m.key}"]`)?.checked).map(m=>m.key);
  return keys.length===MANUAL.length ? null : keys;
}

function submitAddChannel() {
  const v=readForm(), name=v.chName?.trim();
  if(!name){ showToast('Введи название канала 👆'); return; }
  const d=getData(), f=d.funnels.find(x=>x.id===state.activeFunnelId); if(!f) return;
  f.channels=f.channels||[];
  const aw=isAw(f), tw=isTw(f);
  const planMetrics = aw ? AW_MANUAL : tw ? TW_MANUAL : MANUAL;
  const allPlanMetrics = tw ? [...TW_MANUAL, ...TW_PRICES] : planMetrics;
  const enabledMetrics = aw ? readAwEnabledMetrics() : tw ? readTwEnabledMetrics() : readEnabledMetrics();
  const plan={};
  allPlanMetrics.forEach(m=>{ if(!enabledMetrics||enabledMetrics.includes(m.key)) plan[m.key]=parseFloat(v[`plan_${m.key}`])||0; });
  const plans={};
  plans[state.selectedMonth]=plan;
  f.channels.push({id:uuid(),name,color:v.chColor||CH_COLORS[f.channels.length%CH_COLORS.length],plan:{},plans,facts:{},createdAt:new Date().toISOString(),enabledMetrics});
  saveData(d); showToast('Канал добавлен'); closeModal();
}

function submitEditChannel() {
  const v=readForm(), name=v.chName?.trim();
  if(!name){ showToast('Введи название 👆'); return; }
  const d=getData(), f=d.funnels.find(x=>x.id===state.activeFunnelId); if(!f) return;
  const ch=f.channels?.find(x=>x.id===state.editingId); if(!ch) return;
  ch.name=name; ch.color=v.chColor||ch.color;
  const aw=isAw(f), tw=isTw(f);
  const planMetrics = aw ? AW_MANUAL : tw ? TW_MANUAL : MANUAL;
  const allPlanMetrics = tw ? [...TW_MANUAL, ...TW_PRICES] : planMetrics;
  const enabledMetrics = aw ? readAwEnabledMetrics() : tw ? readTwEnabledMetrics() : readEnabledMetrics();
  ch.enabledMetrics=enabledMetrics;
  const plan={};
  allPlanMetrics.forEach(m=>{ if(!enabledMetrics||enabledMetrics.includes(m.key)) plan[m.key]=parseFloat(v[`plan_${m.key}`])||0; });
  if (!ch.plans) ch.plans={};
  ch.plans[state.selectedMonth]=plan;
  saveData(d); showToast('Изменения приняты'); closeModal();
}

function submitFacts() {
  const v=readForm(), date=v.factDate||todayISO();
  const d=getData(), f=d.funnels.find(x=>x.id===state.activeFunnelId); if(!f) return;
  const planMetrics = isAw(f) ? AW_MANUAL : isTw(f) ? TW_MANUAL : MANUAL;
  (f.channels||[]).forEach(ch=>{
    const day={...(ch.facts?.[date]||{})};
    let changed=false;
    planMetrics.forEach(m=>{
      const value = v[`fact_${ch.id}_${m.key}`];
      if (value === undefined) return;
      if (String(value).trim() === '') {
        if (Object.prototype.hasOwnProperty.call(day, m.key)) {
          delete day[m.key];
          changed=true;
        }
        return;
      }
      const raw=parseFloat(value);
      if(!isNaN(raw)) {
        day[m.key]=raw;
        changed=true;
      }
    });
    if(!changed) return;
    ch.facts=ch.facts||{};
    if(Object.keys(day).length) {
      ch.facts[date]=day;
    } else {
      delete ch.facts[date];
    }
  });
  saveData(d); showToast(`Данные за ${fmtDateShort(date)} приняты`); state.entryDate=date; closeModal();
}

function deleteFunnel(id) {
  const d=getData(); d.funnels=d.funnels.filter(f=>f.id!==id); saveData(d);
  showToast('Воронка удалена'); navigate('dashboard');
}

function deleteChannel(fid, cid) {
  const d=getData(), f=d.funnels.find(x=>x.id===fid); if(!f) return;
  f.channels=(f.channels||[]).filter(c=>c.id!==cid); saveData(d);
  showToast('Канал удалён'); render();
}

// ─── Utils ────────────────────────────────────────────────────────────────────

function showToast(msg) {
  clearTimeout(state.toastTimer); state.toast=msg; render();
  state.toastTimer=setTimeout(()=>{ state.toast=null; if(!state.modal) render(); },2800);
}
function esc(s) { return String(s??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function escAttr(s) { return esc(s).replace(/'/g,'&#39;'); }
function safeColor(value, fallback='#c9a227') {
  const color = String(value ?? '').trim();
  return /^#[0-9a-f]{3}([0-9a-f]{3})?([0-9a-f]{2})?$/i.test(color) ? color : fallback;
}
function uuid() { return crypto.randomUUID(); }
function plural(n,one,few,many) {
  const m=n%10,h=n%100;
  if(m===1&&h!==11) return one;
  if([2,3,4].includes(m)&&![12,13,14].includes(h)) return few;
  return many;
}

// ─── Basilisk easter egg ──────────────────────────────────────────────────────
// Появляется только на экране воронки (view-funnel), бегает туда-сюда раз в минуту.
// При клике — случайный мем из assets/meme-1 … meme-7.

const MEME_FILES = [
  'meme-1.png',
  'meme-2.jpg',
  'meme-3.png',
  'meme-4.jpg',
  'meme-5.png',
  'meme-6.png',
  'meme-7.jpg',
];

function showMeme() {
  const file = MEME_FILES[Math.floor(Math.random() * MEME_FILES.length)];
  const label = file.match(/\d+/)?.[0] || '';
  const overlay = document.createElement('div');
  overlay.className = 'meme-overlay';
  const inner = document.createElement('div');
  inner.className = 'meme-inner';
  const img = document.createElement('img');
  img.className = 'meme-img';
  img.alt = '';
  img.src = `/assets/${file}?v=2`;
  const ph = document.createElement('div');
  ph.className = 'meme-placeholder';
  ph.style.display = 'none';
  ph.innerHTML = `Мем ${label}<span>Не найден assets/${file}</span>`;
  img.addEventListener('error', () => { img.style.display = 'none'; ph.style.display = 'block'; });
  inner.appendChild(img);
  inner.appendChild(ph);
  overlay.appendChild(inner);
  overlay.addEventListener('click', () => overlay.remove());
  document.body.appendChild(overlay);
}

function setupBasilisk() {
  const el = document.createElement('div');
  el.id = 'basilisk';
  el.className = 'basilisk';
  el.innerHTML = `
    <div class="basilisk-flip" id="basilisk-flip">
      <div class="basilisk-hit" data-action="basilisk-click">
        <img src="./assets/basilisk.gif" class="basilisk-img" alt="🐍"
             onerror="this.src='./assets/cat.png'" />
      </div>
    </div>`;
  document.body.appendChild(el);

  const flip = el.querySelector('#basilisk-flip');
  let dir = 1;   // 1 = лево→право, -1 = право→лево
  let rafId = null;

  function run() {
    if (!document.body.classList.contains('view-funnel')) return;
    if (rafId) return; // уже бежит

    const vw    = window.innerWidth;
    const pad   = 160;                          // запас за краем экрана
    const dist  = vw + pad * 2;                 // полный путь
    const dur   = 5500;                         // мс на весь путь
    const speed = dist / dur;                   // px/мс

    let x    = dir === 1 ? -pad : vw + pad;
    const end = dir === 1 ? vw + pad : -pad;

    // ставим позицию и флип сразу — без display:none, без CSS-классов
    el.style.left = x + 'px';
    flip.style.transform = dir === -1 ? 'scaleX(-1)' : '';

    let prev = null;
    function frame(ts) {
      if (prev === null) prev = ts;
      const dt = ts - prev;
      prev = ts;
      x += dir * speed * dt;
      el.style.left = x + 'px';
      if ((dir === 1 && x < end) || (dir === -1 && x > end)) {
        rafId = requestAnimationFrame(frame);
      } else {
        el.style.left = '-200px';
        rafId = null;
        dir *= -1;
      }
    }
    rafId = requestAnimationFrame(frame);
  }

  setInterval(run, 60_000);
  setTimeout(run, 4_000);
}

// ─── Boot ─────────────────────────────────────────────────────────────────────

setupBasilisk();

// Лёгкий пинг Supabase при каждом открытии — предотвращает паузу на free tier
function keepaliveSupabase() {
  if (!supabaseClient) return;
  supabaseClient.from('app_states').select('user_id').limit(1).then(() => {}).catch(() => {});
}

async function initApp() {
  if (window.__rnpBootTimer) clearInterval(window.__rnpBootTimer);
  keepaliveSupabase();
  try {
    await _initAppCore();
  } catch (err) {
    console.error('[RNP] initApp crash:', err);
    state.authReady = true;
    state.authUser = null;
    state.dataLoaded = false;
    try { render(); } catch (e2) {
      document.getElementById('app').innerHTML =
        '<div class="boot-screen"><div class="boot-card"><div class="boot-mark">РНП</div>' +
        '<div style="margin-top:8px">Ошибка загрузки. <a href="" style="color:#f0ca70">Обновите страницу</a></div></div></div>';
    }
  }
}

async function _initAppCore() {
  if (INITIAL_AUTH_PATH === '/auth/reset') {
    state.loginTab = 'new-password';
    state.resetSessionChecking = true;
    state.resetSessionReady = false;
    state.authMessage = 'Проверяем ссылку восстановления...';
    state.authMessageType = 'success';
  }

  // Мгновенный старт: читаем кэш сессии из localStorage синхронно.
  // Если токен ещё валиден — сразу показываем дашборд с локальными данными,
  // не дожидаясь сетевого вызова getSession().
  if (!HAS_AUTH_URL_PARAMS && state.loginTab !== 'new-password') {
    const cached = getCachedSupabaseSession();
    if (cached?.user) {
      state.authUser = cached.user;
      localStorage.setItem(USER_KEY, cached.user.email || cached.user.id);
      state.view = isMobileLayout() ? 'dashboard' : 'menu';
      hydrateLocalDataForCurrentUser('checking');
    }
  }

  state.authReady = true;
  render();

  if (!supabaseClient) {
    state.authMessage = 'Заполните config.js: SUPABASE_URL и SUPABASE_ANON_KEY.';
    state.authMessageType = 'error';
    render();
    return;
  }

  try {
    const authResult = await applyAuthSessionFromUrl();
    const { type, notice } = authResult;
    if (notice) {
      state.authMessage = notice;
      state.authMessageType = 'success';
    }
    if (type === 'reset-expired') {
      state.loginTab = 'reset';
      state.resetSessionChecking = false;
      state.resetSessionReady = false;
    } else if (window.location.pathname === '/auth/reset' || type === 'recovery') {
      state.loginTab = 'new-password';
      state.resetSessionChecking = false;
      state.resetSessionReady = true;
      state.authMessage = '';
    }
  } catch (err) {
    if (window.location.pathname === '/auth/reset' && isPkceVerifierError(err.message || '')) {
      state.loginTab = 'reset';
      state.resetSessionChecking = false;
      state.resetSessionReady = false;
      state.authMessage = 'Ссылка восстановления устарела. Введите email, мы отправим новую.';
      state.authMessageType = 'error';
      window.history.replaceState({}, document.title, '/auth/reset');
    } else {
      if (window.location.pathname === '/auth/reset') {
        state.loginTab = 'reset';
        state.resetSessionChecking = false;
        state.resetSessionReady = false;
      }
      state.authMessage = humanAuthError(err.message);
      state.authMessageType = 'error';
    }
  }

  // Флаг: загрузка данных из облака уже запущена (из onAuthStateChange).
  // Защищает от двойного вызова loadAppDataFromSupabase.
  let cloudLoadInitiated = false;

  supabaseClient.auth.onAuthStateChange(async (event, session) => {
    if (event === 'SIGNED_OUT') {
      state.authUser = null;
      state.appData = { funnels: [] };
      state.dataLoaded = false;
      state.view = 'dashboard';
      cloudLoadInitiated = false;
      stopCloudPulling();
      stopRealtimeSync();
      render();
      return;
    }
    if (session?.user && session.user.id !== currentUserId()) {
      state.authUser = session.user;
      localStorage.setItem(USER_KEY, session.user.email || session.user.id);
      if (state.loginTab === 'new-password') {
        state.resetSessionChecking = false;
        state.resetSessionReady = true;
        render();
        return;
      }
      cloudLoadInitiated = true;
      state.view = isMobileLayout() ? state.view : (state.view === 'dashboard' ? 'menu' : state.view);
      if (!state.dataLoaded) hydrateLocalDataForCurrentUser('checking');
      render();
      await loadAppDataFromSupabase({ keepCurrent: true, quiet: true });
      render();
    }
  });

  let sessionResult = { data: { session: null } };
  try {
    sessionResult = await withTimeout(
      supabaseClient.auth.getSession(),
      AUTH_TIMEOUT_MS,
      'auth timeout'
    );
  } catch (err) {
    state.authMessage = humanAuthError(err.message);
    state.authMessageType = 'error';
  }
  const { data } = sessionResult;
  const freshUser = data.session?.user || null;

  // Обновляем authUser из getSession только если onAuthStateChange ещё не установил
  if (freshUser && freshUser.id !== currentUserId()) {
    state.authUser = freshUser;
    localStorage.setItem(USER_KEY, freshUser.email || freshUser.id);
  } else if (!freshUser && !cloudLoadInitiated) {
    // Нет сессии и onAuthStateChange не нашёл пользователя — сбрасываем
    state.authUser = null;
    state.appData = { funnels: [] };
    state.dataLoaded = false;
  }

  state.authReady = true;

  if (state.authUser && !cloudLoadInitiated) {
    // onAuthStateChange не запустил загрузку — делаем здесь
    if (state.loginTab === 'new-password') {
      state.resetSessionChecking = false;
      state.resetSessionReady = true;
    } else {
      state.view = isMobileLayout() ? 'dashboard' : 'menu';
      if (!state.dataLoaded) hydrateLocalDataForCurrentUser('checking');
      render();
      await loadAppDataFromSupabase({ keepCurrent: true, quiet: true });
    }
  }
  render();
}

initApp();
