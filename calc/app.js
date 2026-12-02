/* Paper trade + TP/SL calculator. Paper only — no exchange orders. */
(function () {
  'use strict';

  const CALC_KEY = 'tpsl-calc';
  const PAPER_KEY = 'td-calc-paper-v1';
  const UI_KEY = 'td-calc-ui-v1';
  const HL_FAV_KEY = 'td-hl-favs-v1';
  const START_BAL = 30000;
  const OLD_START_BAL = 1000000;
  const BASE_MMR = 0.012;
  const TP_CHIPS = [10, 25, 50, 100];
  const SL_CHIPS = [-10, -25, -50, -75];
  const TFS = ['1m', '5m', '15m', '1h', '4h', '1d'];
  const TF_LABEL = { '1m': '1m', '5m': '5m', '15m': '15m', '1h': '1h', '4h': '4h', '1d': '1D' };
  const TF_MS = { '1m': 60e3, '5m': 5 * 60e3, '15m': 15 * 60e3, '1h': 3600e3, '4h': 4 * 3600e3, '1d': 86400e3 };
  /* Initial window per TF (legacy, used only as a fallback). First paint fetches TF_INIT_BARS and backfills on scroll. */
  const TF_INIT_MS = { '1m': 7 * 86400e3, '5m': 14 * 86400e3, '15m': 30 * 86400e3, '1h': 90 * 86400e3, '4h': 365 * 86400e3, '1d': 2000 * 86400e3 };
  const TF_INIT_BARS = 400;
  const BAR_CACHE_MAX = 80;
  const HL_CANDLE_CAP = 5000;
  const ASTER_KLINE_LIMIT = 1500;
  const ASTER_API = 'https://fapi.asterdex.com/fapi/v1';
  const ASTER_BRACKET_URL = 'https://www.asterdex.com/bapi/futures/v1/friendly/future/common/brackets';
  const HL_INFO = 'https://api.hyperliquid.xyz/info';
  const HL_WS = 'wss://api.hyperliquid.xyz/ws';
  /* www.binance.com/fapi is CORS-open and reachable from regions where fapi.binance.com returns 451. */
  const BINANCE_API = 'https://www.binance.com/fapi/v1';
  const BINANCE_BRACKET_URL = 'https://www.binance.com/bapi/futures/v1/friendly/future/common/brackets';
  const BINANCE_WS = 'wss://fstream.binance.com/stream';
  const MEXC_API = 'https://contract.mexc.com/api/v1';
  const MEXC_WS = 'wss://contract.mexc.com/edge';
  const FEE_DEFAULTS = { aster: 0.05, hyperliquid: 0.045, binance: 0.05, mexc: 0.02 };
  const PLATFORM_NAME = { aster: 'Aster', hyperliquid: 'Hyperliquid', binance: 'Binance', mexc: 'MEXC' };
  const PLATFORMS = ['aster', 'hyperliquid', 'binance', 'mexc'];
  const UP = '#00ff9c';
  const DN = '#ff4d6a';
  const ORANGE = '#fb923c';

  const NAMES = {
    BTC: 'Bitcoin', ETH: 'Ethereum', BNB: 'BNB', HYPE: 'HYPE', VVV: 'VVV', SOL: 'Solana', MRNA: 'Moderna', ANT: 'Anthropic',
    SOXL: 'Direxion SOXL', MU: 'Micron', AMD: 'AMD', AVGO: 'Broadcom', TSM: 'TSMC', SKHYNIX: 'SK Hynix', NVDA: 'NVIDIA',
    TSLA: 'Tesla', SPCX: 'SpaceX', ASML: 'ASML', AMAT: 'Applied Materials', LRCX: 'Lam Research',
    SAMSUNG: 'Samsung', SMCI: 'Super Micro', SMH: 'VanEck SMH', SP500: 'S&P 500', XYZ100: 'XYZ 100',
    QQQ: 'Invesco QQQ', BRENTOIL: 'Brent Crude'
  };
  const CRYPTO = { BTC: 1, ETH: 1, BNB: 1, HYPE: 1, VVV: 1, SOL: 1 };

  const COINS = [
    { id: 'BTC', name: 'BTC', aster: { symbol: 'BTCUSDT', max: 40, fallback: 61313 }, hl: { coin: 'BTC', max: 40, fallback: 61313 } },
    { id: 'ETH', name: 'ETH', aster: { symbol: 'ETHUSDT', max: 200, fallback: 1725 }, hl: { coin: 'ETH', max: 25, fallback: 1725 } },
    { id: 'BNB', name: 'BNB', aster: { symbol: 'BNBUSDT', max: 200, fallback: 563 }, hl: { coin: 'BNB', max: 10, fallback: 563 } },
    { id: 'HYPE', name: 'HYPE', aster: { symbol: 'HYPEUSDT', max: 300, fallback: 64.01 }, hl: { coin: 'HYPE', max: 10, fallback: 64.01 } },
    { id: 'SOL', name: 'SOL', aster: { symbol: 'SOLUSDT', max: 100, fallback: 72.20 }, hl: { coin: 'SOL', max: 20, fallback: 72.20 } },
    { id: 'VVV', name: 'VVV', aster: { symbol: 'VVVUSDT', max: 10, fallback: 26.06 }, hl: { coin: 'VVV', max: 3, fallback: 26.06 } },
    { id: 'NVDA', name: 'NVDA', aster: { symbol: 'NVDAUSDT', max: 20, fallback: 136.53 }, hl: { coin: 'xyz:NVDA', max: 10, fallback: 136.53, dex: 'xyz' } },
    { id: 'AMD', name: 'AMD', aster: { symbol: 'AMDUSDT', max: 50, fallback: 446.31 }, hl: { coin: 'xyz:AMD', max: 10, fallback: 446.31, dex: 'xyz' } },
    { id: 'MU', name: 'MU', aster: { symbol: 'MUUSD1', max: 20, fallback: 633.52 }, hl: { coin: 'xyz:MU', max: 10, fallback: 633.52, dex: 'xyz' } },
    { id: 'AVGO', name: 'AVGO', aster: { symbol: 'AVGOUSDT', max: 20, fallback: 321.54 }, hl: { coin: 'xyz:AVGO', max: 10, fallback: 321.54, dex: 'xyz' } },
    { id: 'TSM', name: 'TSM', aster: { symbol: 'TSMUSDT', max: 20, fallback: 342.13 }, hl: { coin: 'xyz:TSM', max: 10, fallback: 342.13, dex: 'xyz' } },
    { id: 'SKHYNIX', name: 'SKHYNIX', aster: { symbol: 'SKHYNIXUSD1', max: 20, fallback: 815.85 }, hl: { coin: 'xyz:SKHX', max: 10, fallback: 815.85, dex: 'xyz' } },
    { id: 'SOXL', name: 'SOXL', aster: { symbol: 'SOXLUSDT', max: 50, fallback: 36.39 }, hl: { coin: 'xyz:SOXL', max: 10, fallback: 36.39, dex: 'xyz' } },
    { id: 'MRNA', name: 'MRNA', aster: { symbol: 'MRNAUSDT', max: 20, fallback: 200.77 }, hl: { coin: 'xyz:MRNA', max: 10, fallback: 200.77, dex: 'xyz' } },
    { id: 'ANT', name: 'ANT', aster: { symbol: 'ANTUSDT', max: 20, fallback: 89.32 }, hl: { coin: 'xyz:ANT', max: 10, fallback: 89.19, dex: 'xyz' } },
    { id: 'TSLA', name: 'TSLA', aster: { symbol: 'TSLAUSDT', max: 50, fallback: 363.38 }, hl: { coin: 'xyz:TSLA', max: 20, fallback: 362.82, dex: 'xyz' } },
    { id: 'SPCX', name: 'SPCX', aster: { symbol: 'SPCXUSDT', max: 50, fallback: 131.98 }, hl: { coin: 'xyz:SPCX', max: 20, fallback: 131.83, dex: 'xyz' } },
    { id: 'ASML', name: 'ASML', aster: { symbol: 'ASMLUSDT', max: 20, fallback: 1347.37 }, hl: { coin: 'xyz:ASML', max: 10, fallback: 1345.7, dex: 'xyz' } },
    { id: 'AMAT', name: 'AMAT', aster: { symbol: 'AMATUSDT', max: 20, fallback: 322.86 }, hl: { coin: 'xyz:AMAT', max: 10, fallback: 322.17, dex: 'xyz' } },
    { id: 'LRCX', name: 'LRCX', hl: { coin: 'xyz:LRCX', max: 10, fallback: 196.59, dex: 'xyz' } },
    { id: 'SAMSUNG', name: 'SAMSUNG', aster: { symbol: 'SAMSUNGUSDT', max: 50, fallback: 133.06 }, hl: { coin: 'xyz:SMSN', max: 10, fallback: 133.04, dex: 'xyz' } },
    { id: 'SMCI', name: 'SMCI', hl: { coin: 'xyz:SMCI', max: 10, fallback: 24.37, dex: 'xyz' } },
    { id: 'SMH', name: 'SMH', hl: { coin: 'xyz:SMH', max: 20, fallback: 424.66, dex: 'xyz' } },
    { id: 'SP500', name: 'SP500', hl: { coin: 'xyz:SP500', max: 50, fallback: 7101.8, dex: 'xyz' } },
    { id: 'XYZ100', name: 'XYZ100', hl: { coin: 'xyz:XYZ100', max: 30, fallback: 25945, dex: 'xyz' } },
    { id: 'QQQ', name: 'QQQ', aster: { symbol: 'QQQUSDT', max: 20, fallback: 648.6 } },
    { id: 'BRENTOIL', name: 'BRENTOIL', hl: { coin: 'xyz:BRENTOIL', max: 20, fallback: 91.48, dex: 'xyz' } }
  ];
  const COIN_BY_ID = Object.fromEntries(COINS.map((c) => [c.id, c]));
  const DEFAULT_HL_FAVS = COINS.filter((c) => c.hl).map((c) => c.id);
  const TRADFI_DEX = { xyz: 1, flx: 1, vntl: 1, km: 1, mkts: 1, abcd: 1, cash: 1, io: 1 };

  const ASTER_BRACKETS_FALLBACK = {
    BTC: [{min:151,max:200,cap:400},{min:101,max:150,cap:300000},{min:76,max:100,cap:800000},{min:51,max:75,cap:3000000},{min:26,max:50,cap:12000000},{min:21,max:25,cap:70000000},{min:11,max:20,cap:100000000},{min:6,max:10,cap:230000000},{min:5,max:5,cap:480000000},{min:4,max:4,cap:600000000},{min:3,max:3,cap:800000000},{min:2,max:2,cap:1200000000},{min:1,max:1,cap:1800000000}],
    HYPE: [{min:151,max:300,cap:1000},{min:101,max:150,cap:2000},{min:76,max:100,cap:3000},{min:51,max:75,cap:200000},{min:21,max:50,cap:1000000},{min:11,max:20,cap:5000000},{min:6,max:10,cap:20000000},{min:5,max:5,cap:30000000},{min:4,max:4,cap:40000000},{min:3,max:3,cap:50000000},{min:2,max:2,cap:100000000},{min:1,max:1,cap:1000000000}],
    MRNA: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    ANT: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    VVV: [{min:6,max:10,cap:500000},{min:5,max:5,cap:1000000},{min:4,max:4,cap:2500000},{min:3,max:3,cap:5000000},{min:2,max:2,cap:10000000},{min:1,max:1,cap:1000000000}],
    SOXL: [{min:21,max:50,cap:1000000},{min:11,max:20,cap:5000000},{min:6,max:10,cap:10000000},{min:5,max:5,cap:20000000},{min:4,max:4,cap:30000000},{min:3,max:3,cap:40000000},{min:2,max:2,cap:100000000},{min:1,max:1,cap:1000000000}],
    MU: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    AMD: [{min:21,max:50,cap:1000000},{min:11,max:20,cap:5000000},{min:6,max:10,cap:10000000},{min:5,max:5,cap:20000000},{min:4,max:4,cap:30000000},{min:3,max:3,cap:40000000},{min:2,max:2,cap:100000000},{min:1,max:1,cap:1000000000}],
    AVGO: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    TSM: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    SKHYNIX: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    SOL: [{min:76,max:100,cap:50000},{min:51,max:75,cap:400000},{min:26,max:50,cap:1000000},{min:21,max:25,cap:4000000},{min:16,max:20,cap:8000000},{min:11,max:15,cap:20000000},{min:9,max:10,cap:40000000},{min:7,max:8,cap:50000000},{min:6,max:6,cap:60000000},{min:5,max:5,cap:80000000},{min:4,max:4,cap:100000000},{min:3,max:3,cap:150000000},{min:2,max:2,cap:200000000},{min:1,max:1,cap:400000000}],
    NVDA: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    TSLA: [{min:21,max:50,cap:1000000},{min:11,max:20,cap:5000000},{min:6,max:10,cap:10000000},{min:5,max:5,cap:20000000},{min:4,max:4,cap:30000000},{min:3,max:3,cap:40000000},{min:2,max:2,cap:100000000},{min:1,max:1,cap:1000000000}],
    SPCX: [{min:21,max:50,cap:1000000},{min:11,max:20,cap:5000000},{min:6,max:10,cap:10000000},{min:5,max:5,cap:20000000},{min:4,max:4,cap:30000000},{min:3,max:3,cap:40000000},{min:2,max:2,cap:100000000},{min:1,max:1,cap:1000000000}],
    ASML: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    AMAT: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}],
    SAMSUNG: [{min:21,max:50,cap:1000000},{min:11,max:20,cap:5000000},{min:6,max:10,cap:10000000},{min:5,max:5,cap:20000000},{min:4,max:4,cap:30000000},{min:3,max:3,cap:40000000},{min:2,max:2,cap:100000000},{min:1,max:1,cap:1000000000}],
    ETH: [{min:151,max:200,cap:400},{min:101,max:150,cap:300000},{min:76,max:100,cap:800000},{min:51,max:75,cap:3000000},{min:26,max:50,cap:12000000},{min:21,max:25,cap:50000000},{min:11,max:20,cap:65000000},{min:6,max:10,cap:150000000},{min:5,max:5,cap:320000000},{min:4,max:4,cap:400000000},{min:3,max:3,cap:530000000},{min:2,max:2,cap:800000000},{min:1,max:1,cap:1200000000}],
    BNB: [{min:101,max:200,cap:400},{min:76,max:100,cap:10000},{min:51,max:75,cap:50000},{min:21,max:50,cap:625000},{min:11,max:20,cap:2000000},{min:6,max:10,cap:2500000},{min:5,max:5,cap:7500000},{min:4,max:4,cap:12500000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:25000000},{min:1,max:1,cap:37500000}],
    QQQ: [{min:11,max:20,cap:1000000},{min:6,max:10,cap:2000000},{min:5,max:5,cap:5000000},{min:4,max:4,cap:10000000},{min:3,max:3,cap:20000000},{min:2,max:2,cap:40000000},{min:1,max:1,cap:1000000000}]
  };
  const HL_TIERS_FALLBACK = {
    BTC: [{lower:0,maxLev:40},{lower:150000000,maxLev:20}],
    HYPE: [{lower:0,maxLev:10},{lower:20000000,maxLev:5}],
    SOL: [{lower:0,maxLev:20},{lower:70000000,maxLev:10}],
    VVV: [{lower:0,maxLev:3}],
    MRNA: [{lower:0,maxLev:10}], ANT: [{lower:0,maxLev:10}], SOXL: [{lower:0,maxLev:10}],
    MU: [{lower:0,maxLev:10}], AMD: [{lower:0,maxLev:10}], AVGO: [{lower:0,maxLev:10}],
    TSM: [{lower:0,maxLev:10}], SKHYNIX: [{lower:0,maxLev:10}], NVDA: [{lower:0,maxLev:10}],
    TSLA: [{lower:0,maxLev:20}], SPCX: [{lower:0,maxLev:20}], ASML: [{lower:0,maxLev:10}],
    AMAT: [{lower:0,maxLev:10}], LRCX: [{lower:0,maxLev:10}], SAMSUNG: [{lower:0,maxLev:10}],
    SMCI: [{lower:0,maxLev:10}], SMH: [{lower:0,maxLev:20}], SP500: [{lower:0,maxLev:50}],
    XYZ100: [{lower:0,maxLev:30}],
    ETH: [{lower:0,maxLev:25}], BNB: [{lower:0,maxLev:10}], BRENTOIL: [{lower:0,maxLev:20}]
  };

  let asterBrackets = JSON.parse(JSON.stringify(ASTER_BRACKETS_FALLBACK));
  let hlTiers = JSON.parse(JSON.stringify(HL_TIERS_FALLBACK));
  let binanceBrackets = {};
  let mexcTiers = {};
  let venueLimitsLive = { binance: false, mexc: false };
  let venueLimitsAt = 0;
  let hlCache = { at: 0, map: null };
  let hlDexCache = { at: 0, list: null };
  let hlFavs = null;
  let mktPicker = { open: false, tab: 'fav', q: '', sort: 'volume', dir: -1, cursor: 0, rows: [], venue: 'aster' };
  let dayChange = {};
  let liveMeta = {};
  let fetchGen = 0;
  let marginFlashTimer = 0;
  let padFresh = true;
  let marginDraft = null;
  let chart = null, series = null, ws = null, wsCoin = '', wsTf = '', bars = [];
  let tradeMarks = [], tradeTipPinned = false, tradeTipGroup = null;
  let wsKind = '', wsKey = '', lastTickAt = 0, liveRaf = 0, pendingTick = null, wsRetry = 0;
  let drawTool = 'cursor', drawColor = '#3b8aff', drawings = {}, selectedDraw = null, drawUndo = {};
  let measure = null, crosshair = null, longPressTimer = 0, chartPanOff = false, pendingTrend = null, suppressChartMenu = 0;
  let histLoading = false, histEOF = false, histGen = 0;
  let barCache = new Map();
  let liveChartKey = '';
  let chartAbort = null, chartRangeBound = false, prefetchTimer = 0;
  let chartReady = { seq: 0, coin: '', tf: '', bars: 0, cached: false, loading: false };
  window.__tdChartReady = function () { return chartReady; };
  let obRaw = { bids: [], asks: [] }, tape = [], obGroup = 0, obTab = 'book', obRaf = 0, obSteps = [];
  const DRAW_KEY = 'td-calc-draw-v1';
  const DRAW_COLORS = ['#4ea2ff', '#00ff9c', '#ff4d6a', '#fbbf24', '#ffffff', '#b18cff'];
  const focused = new Set();

  const state = {
    view: 'markets',
    filter: 'all',
    platform: 'aster',
    coin: 'BTC',
    side: 'long',
    typ: 'market',
    marginMode: 'isolated',
    margin: 1000,
    lev: 10,
    entry: 0,
    livePrice: null,
    limitPx: 0,
    tp: null,
    sl: null,
    feePct: FEE_DEFAULTS.aster,
    fees: { aster: FEE_DEFAULTS.aster, hyperliquid: FEE_DEFAULTS.hyperliquid, binance: FEE_DEFAULTS.binance, mexc: FEE_DEFAULTS.mexc },
    priceStatus: 'idle',
    tf: '1m',
    showTpsl: false,
    amountOn: true,
    chartLines: { entry: true, tp: true, sl: true, liq: true },
    mktQuery: '',
    bookTab: 'positions',
    rightTab: 'trade',
    aboutOpen: false
  };

  let book = { balance: START_BAL, positions: [], pending: [], history: [], seq: 1 };

  const $ = (id) => document.getElementById(id);
  const DESK_MQ = window.matchMedia('(min-width: 1024px)');
  function isDesktop() { return DESK_MQ.matches; }

  function toast(text) {
    const el = $('toast'); if (!el) return;
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2800);
  }

  function isHl() { return state.platform === 'hyperliquid'; }
  function isBinance() { return state.platform === 'binance'; }
  function isMexc() { return state.platform === 'mexc'; }
  function platformName(id) { return PLATFORM_NAME[id || state.platform] || 'Aster'; }
  function currentCoin() { return COIN_BY_ID[state.coin] || COINS[0]; }
  function coinSpec(coin, plat) {
    const c = coin || currentCoin();
    const p = plat || state.platform;
    if (p === 'hyperliquid') return c.hl;
    if (p === 'binance') return c.binance;
    if (p === 'mexc') return c.mexc;
    return c.aster;
  }
  function coinAvailable(coin, plat) { return !!(coin && coinSpec(coin, plat)); }
  function kindOf(c) {
    if (CRYPTO[c.id]) return 'crypto';
    if (c.hl && !c.hl.dex) return 'crypto';
    const d = c.hl && c.hl.dex;
    if (d === 'para' || d === 'hyna') return 'crypto';
    if (c.id === 'BRENTOIL') return 'other';
    return 'stock';
  }
  function coinShortName(id) {
    const s = String(id || '');
    const i = s.indexOf(':');
    return i >= 0 ? s.slice(i + 1) : s;
  }
  function logoSrc(id) {
    const short = coinShortName(id).replace(/[^A-Za-z0-9._-]/g, '');
    return 'logos/' + (short || id) + '.png';
  }
  function logoCandidates(id) {
    const c = COIN_BY_ID[id];
    const short = coinShortName((c && c.name) || id);
    const hlCoin = (c && c.hl && c.hl.coin) || id;
    const out = [];
    const seen = {};
    function add(u) {
      if (!u || seen[u]) return;
      seen[u] = 1;
      out.push(u);
    }
    add(logoSrc(id));
    if (short && short !== coinShortName(id)) add('logos/' + short.replace(/[^A-Za-z0-9._-]/g, '') + '.png');
    add('https://app.hyperliquid.xyz/coins/' + hlCoin + '.svg');
    if (short && short !== hlCoin) add('https://app.hyperliquid.xyz/coins/' + short + '.svg');
    if (/^k[A-Z0-9]/.test(short)) add('https://app.hyperliquid.xyz/coins/' + short.slice(1) + '.svg');
    return out;
  }
  const logoFailed = Object.create(null);
  function logoHtml(id, name) {
    const short = coinShortName(name || id);
    const fb = (short || '•').slice(0, 2).toUpperCase();
    const srcs = logoCandidates(id).filter(function (u) { return !logoFailed[u]; });
    if (!srcs.length) {
      return '<span class="logo-wrap no-img"><span class="logo-fb">' + fb + '</span></span>';
    }
    const rest = JSON.stringify(srcs.slice(1)).replace(/"/g, '&quot;');
    return '<span class="logo-wrap"><img class="logo" src="' + srcs[0] + '" data-alts="' + rest + '" alt="" loading="lazy" decoding="async" onerror="window.__tdLogoErr&&window.__tdLogoErr(this)"><span class="logo-fb">' + fb + '</span></span>';
  }
  window.__tdLogoErr = function (img) {
    if (!img) return;
    try { if (img.src) logoFailed[img.src] = 1; } catch (e) { /* */ }
    let rest = [];
    try { rest = JSON.parse((img.getAttribute('data-alts') || '[]')); } catch (e) { rest = []; }
    rest = rest.filter(function (u) { return !logoFailed[u]; });
    if (rest.length) {
      img.setAttribute('data-alts', JSON.stringify(rest.slice(1)));
      img.src = rest[0];
      return;
    }
    if (img.parentNode) img.parentNode.classList.add('no-img');
    try { img.removeAttribute('src'); } catch (e) { /* */ }
  };
  function levMax() {
    const s = coinSpec();
    return (s && s.max) || 10;
  }
  function clampLev(v) {
    const n = Math.round(+v || 1);
    return Math.max(1, Math.min(levMax(), n));
  }
  function metaOf(id) {
    const c = COIN_BY_ID[id] || currentCoin();
    return liveMeta[c.id] || {};
  }
  function displayPx(id) {
    const c = COIN_BY_ID[id] || currentCoin();
    const meta = metaOf(c.id);
    if (c.id === state.coin && state.livePrice > 0) return state.livePrice;
    if (meta.trade > 0) return meta.trade;
    if (meta.mid > 0) return meta.mid;
    if (meta.px > 0) return meta.px;
    if (meta.mark > 0) return meta.mark;
    const spec = coinSpec(c);
    return (spec && spec.fallback) || 0;
  }
  function markOf(id) {
    const meta = metaOf(id);
    if (meta.mark > 0) return meta.mark;
    return displayPx(id);
  }
  function setMeta(id, extra) {
    liveMeta[id] = Object.assign({}, liveMeta[id], extra);
  }
  function posNotional(p) {
    const px = displayPx(p.coin) || markOf(p.coin);
    return (p.qty || 0) * (px || 0);
  }

  function parseNum(v) {
    if (typeof v === 'number') return v;
    if (v == null) return NaN;
    let s = String(v).trim();
    if (!s) return NaN;
    s = s.replace(/[\s$\u00a0]/g, '').replace(/[−–—]/g, '-');
    const neg = s.startsWith('-') || s.startsWith('+') ? s[0] : '';
    if (neg) s = s.slice(1);
    if (s.includes(',') && s.includes('.')) {
      if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
      else s = s.replace(/,/g, '');
    } else if (s.includes(',')) {
      const frac = s.split(',').pop();
      s = (frac.length === 3 && s.split(',').every((p, i) => i === 0 ? /^\d{1,3}$/.test(p) : p.length === 3))
        ? s.replace(/,/g, '')
        : s.replace(',', '.');
    }
    const n = parseFloat(s);
    return neg === '-' ? -n : n;
  }
  function priceDecimals(x) {
    const a = Math.abs(x);
    if (a >= 1000) return 2;
    if (a >= 100) return 3;
    if (a >= 1) return 4;
    if (a >= 0.01) return 6;
    if (a >= 0.0001) return 8;
    return 10;
  }
  function trimFixed(x, d) {
    if (!isFinite(x)) return '';
    let s = Math.abs(x).toFixed(d);
    if (s.includes('.')) s = s.replace(/\.?0+$/, '');
    return (x < 0 ? '-' : '') + s;
  }
  function resolveCoin(coin) {
    if (!coin) return currentCoin();
    if (typeof coin === 'string') return COIN_BY_ID[coin] || currentCoin();
    return coin;
  }
  function marketPriceDecimals(coin, px) {
    const c = resolveCoin(coin);
    const price = (px > 0 && isFinite(px)) ? px : (c ? displayPx(c.id) : px);
    const plat = state.platform;
    const useHl = plat === 'hyperliquid' || (c && c.hl && !coinSpec(c, plat) && c.hl.szDecimals != null);
    if ((plat === 'hyperliquid' || useHl) && c && c.hl && c.hl.szDecimals != null) {
      return Math.max(0, 6 - Number(c.hl.szDecimals));
    }
    const spec = c && coinSpec(c);
    if (spec && spec.tickSize > 0) {
      const tickDec = Math.round(-Math.log10(spec.tickSize));
      if (isFinite(tickDec)) return Math.max(0, Math.min(10, tickDec));
    }
    return priceDecimals(price);
  }
  function priceMinMove(coin, px) {
    const d = marketPriceDecimals(coin, px);
    const m = Number((10 ** -d).toFixed(d));
    return m > 0 ? m : 1;
  }
  function applySeriesPriceFormat() {
    if (!series) return;
    const c = currentCoin();
    const px = displayPx(c.id) || (bars && bars.length && bars[bars.length - 1].close) || 0;
    const d = marketPriceDecimals(c, px);
    const minMove = priceMinMove(c, px);
    try { series.applyOptions({ priceFormat: { type: 'price', precision: d, minMove: minMove } }); } catch (e) { /* */ }
  }
  function fmtPrice(x, withDollar, coin) {
    if (!isFinite(x) || (!(x > 0) && x !== 0)) return '—';
    const d = marketPriceDecimals(coin, x);
    const abs = Math.abs(x);
    const s = abs.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: d });
    return (x < 0 ? '−' : '') + (withDollar ? '$' + s : s);
  }
  function fmtUsdFull(x) {
    if (!isFinite(x)) return '—';
    const body = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (x < 0 ? '−' : '') + '$' + body;
  }
  function copyPrice(x, coin) {
    if (!isFinite(x)) return '';
    return trimFixed(x, marketPriceDecimals(coin, x));
  }
  function fmtUsd(x, signed) {
    if (!isFinite(x)) return '—';
    const body = Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const sign = x < 0 || Object.is(x, -0) ? '−' : (signed && x > 0 ? '+' : '');
    return sign + '$' + body;
  }
  function fmtPct(x, signed) {
    if (!isFinite(x)) return '—';
    const body = trimFixed(Math.abs(x), 2);
    const sign = x < 0 ? '−' : (signed && x > 0 ? '+' : '');
    return sign + body + '%';
  }
  function fmtCap(x) {
    if (!isFinite(x)) return '—';
    if (Math.abs(x) >= 1000) return '$' + Math.round(x).toLocaleString('en-US');
    return fmtUsd(x);
  }
  function fmtMaxMargin(x) {
    if (!isFinite(x)) return '—';
    if (Math.abs(x - Math.round(x)) < 0.001 && Math.abs(x) >= 1) return fmtCap(x);
    return fmtUsd(x);
  }
  function fmtChgPct(p) {
    if (!isFinite(p)) return '—';
    return (p > 0 ? '+' : '') + p.toFixed(2) + '%';
  }
  function chgClass(p) {
    if (!isFinite(p) || Math.abs(p) < 0.0000001) return 'chg flat';
    return p > 0 ? 'chg up' : 'chg dn';
  }

  const NY_TZ = 'America/New_York';
  const NYSE_HOLIDAYS = {
    '2025-01-01': 1, '2025-01-20': 1, '2025-02-17': 1, '2025-04-18': 1, '2025-05-26': 1,
    '2025-06-19': 1, '2025-07-04': 1, '2025-09-01': 1, '2025-11-27': 1, '2025-12-25': 1,
    '2026-01-01': 1, '2026-01-19': 1, '2026-02-16': 1, '2026-04-03': 1, '2026-05-25': 1,
    '2026-06-19': 1, '2026-07-03': 1, '2026-09-07': 1, '2026-11-26': 1, '2026-12-25': 1,
    '2027-01-01': 1, '2027-01-18': 1, '2027-02-15': 1, '2027-03-26': 1, '2027-05-31': 1,
    '2027-06-18': 1, '2027-07-05': 1, '2027-09-06': 1, '2027-11-25': 1, '2027-12-24': 1
  };
  const nyPartFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: NY_TZ, weekday: 'short',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23'
  });
  function nyParts(ms) {
    const o = {};
    nyPartFmt.formatToParts(new Date(ms)).forEach(function (p) {
      if (p.type !== 'literal') o[p.type] = p.value;
    });
    return {
      year: +o.year, month: +o.month, day: +o.day,
      hour: +o.hour, minute: +o.minute, second: +o.second,
      weekday: o.weekday,
      ymd: o.year + '-' + o.month + '-' + o.day
    };
  }
  function etToUtcMs(y, mo, d, h, mi) {
    const utc = Date.UTC(y, mo - 1, d, h, mi, 0);
    const p = nyParts(utc);
    const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    return utc - (asUtc - utc);
  }
  function isNyseTradingDay(ymd, weekday) {
    if (weekday === 'Sat' || weekday === 'Sun') return false;
    return !NYSE_HOLIDAYS[ymd];
  }
  function nextPreMarketAfter(now) {
    const p = nyParts(now);
    const noon0 = etToUtcMs(p.year, p.month, p.day, 12, 0);
    for (let i = 0; i < 16; i++) {
      const dp = nyParts(noon0 + i * 86400e3);
      if (!isNyseTradingDay(dp.ymd, dp.weekday)) continue;
      const pre = etToUtcMs(dp.year, dp.month, dp.day, 4, 0);
      if (pre > now) return pre;
    }
    return now + 86400e3;
  }
  function sessionInfo(now) {
    now = now || Date.now();
    const p = nyParts(now);
    const trading = isNyseTradingDay(p.ymd, p.weekday);
    const pre = etToUtcMs(p.year, p.month, p.day, 4, 0);
    const open = etToUtcMs(p.year, p.month, p.day, 9, 30);
    const close = etToUtcMs(p.year, p.month, p.day, 16, 0);
    const afterEnd = etToUtcMs(p.year, p.month, p.day, 20, 0);
    if (trading && now >= pre && now < open) return { id: 'pre', label: 'Pre-market', nextLabel: 'opens', nextAt: open };
    if (trading && now >= open && now < close) return { id: 'open', label: 'Market open', nextLabel: 'closes', nextAt: close };
    if (trading && now >= close && now < afterEnd) return { id: 'after', label: 'After-hours', nextLabel: 'closes', nextAt: afterEnd };
    const nextPre = nextPreMarketAfter(now);
    let weekend = (p.weekday === 'Sat' || p.weekday === 'Sun');
    if (trading && now >= afterEnd && (p.weekday === 'Fri')) weekend = true;
    if (p.weekday === 'Mon' && now < pre) weekend = true;
    return {
      id: weekend ? 'weekend' : 'closed',
      label: weekend ? 'Weekend' : 'Closed',
      nextLabel: 'pre-market',
      nextAt: nextPre
    };
  }
  function fmtCountdown(ms) {
    if (!(ms > 0)) return '0s';
    const s = Math.floor(ms / 1000);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (d > 0) return d + 'd ' + h + 'h';
    if (h > 0) return h + 'h ' + m + 'm';
    if (m > 0) return m + 'm';
    return sec + 's';
  }
  function fmtFundClock(ms) {
    if (!(ms > 0)) return '00:00:00';
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return pad(h) + ':' + pad(m) + ':' + pad(sec);
  }
  function fmtCompactUsd(x) {
    if (!isFinite(x)) return '—';
    const abs = Math.abs(x);
    const sign = x < 0 ? '−' : '';
    if (abs >= 1e12) return sign + '$' + (abs / 1e12).toFixed(abs >= 10e12 ? 1 : 2) + 'T';
    if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(abs >= 10e9 ? 1 : 2) + 'B';
    if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(abs >= 10e6 ? 1 : 2) + 'M';
    if (abs >= 1e4) return sign + '$' + (abs / 1e3).toFixed(1) + 'K';
    return sign + '$' + Math.round(abs).toLocaleString('en-US');
  }
  function fmtSignedUsdPx(x) {
    if (!isFinite(x)) return '';
    const sign = x > 0 ? '+' : (x < 0 ? '−' : '');
    return sign + fmtPrice(Math.abs(x), true);
  }
  function nextFundingAt(meta, now) {
    now = now || Date.now();
    if (isHl()) {
      const hour = 3600e3;
      return Math.floor(now / hour) * hour + hour;
    }
    const nft = meta && meta.nextFunding;
    if (nft > 0) {
      const ms = nft > 1e12 ? nft : nft * 1000;
      if (ms > now - 2000) return ms;
    }
    const period = 8 * 3600e3;
    return Math.floor(now / period) * period + period;
  }
  function showsNyseSession(c) {
    const k = kindOf(c || currentCoin());
    return k === 'stock' || k === 'other';
  }
  function renderSessionPill() {
    const el = $('sessPill');
    const lbl = $('sessLbl');
    if (!el || !lbl) return;
    if (!showsNyseSession()) {
      el.hidden = true;
      return;
    }
    el.hidden = false;
    const info = sessionInfo(Date.now());
    el.className = 'sess-pill ' + info.id;
    lbl.textContent = info.label + ' · ' + info.nextLabel + ' in ' + fmtCountdown(info.nextAt - Date.now());
  }
  function renderFundingTick() {
    const el = $('statFund');
    if (!el) return;
    const meta = liveMeta[state.coin] || {};
    const fund = meta.funding;
    const fundTxt = (fund == null || !isFinite(fund)) ? '—' : ((fund * 100).toFixed(4) + '%');
    el.textContent = fundTxt + '  ' + fmtFundClock(nextFundingAt(meta) - Date.now());
    el.className = 'v' + (isFinite(fund) && fund !== 0 ? (fund > 0 ? ' up' : ' dn') : '');
  }
  function tickSessionClocks() {
    if (document.hidden) return;
    renderSessionPill();
    renderFundingTick();
    updateTabTitle();
  }
  let tabTitleAt = 0, tabTitleLast = '', tabTitleKey = '';
  function tabVenueTag(c) {
    c = c || currentCoin();
    if (isHl()) return (c.hl && c.hl.dex === 'xyz') ? 'xyz' : 'HL';
    if (isBinance()) return 'Binance';
    if (isMexc()) return 'MEXC';
    return 'Aster';
  }
  function updateTabTitle() {
    const c = currentCoin();
    const key = state.platform + ':' + c.id;
    const px = displayPx(c.id);
    const price = (px > 0) ? fmtPrice(px, false, c) : '';
    const next = price
      ? (price + ' | ' + c.name + ' (' + tabVenueTag(c) + ') | Trading Desk')
      : (c.name + ' (' + tabVenueTag(c) + ') | Trading Desk');
    const now = Date.now();
    const switched = key !== tabTitleKey;
    if (!switched && next === tabTitleLast) return;
    tabTitleKey = key;
    tabTitleAt = now;
    tabTitleLast = next;
    document.title = next;
  }
  function sessMarksAllowed() {
    return state.tf === '1m' || state.tf === '5m' || state.tf === '15m' || state.tf === '1h';
  }
  function xAtTimeOrNear(tSec) {
    let x = xAtTime(tSec);
    if (x != null) return x;
    if (!bars || !bars.length) return null;
    let best = null, bestD = Infinity;
    for (let i = 0; i < bars.length; i++) {
      const d = Math.abs(bars[i].time - tSec);
      if (d < bestD) { bestD = d; best = bars[i].time; }
      if (bars[i].time > tSec && d > bestD) break;
    }
    if (best == null || bestD > tfSeconds(state.tf) * 2) return null;
    return xAtTime(best);
  }
  function renderSessionMarks() {
    const layer = (typeof mcLayer === 'function' ? mcLayer('sess') : $('sessMarks'));
    if (!layer) return;
    if (!chart || !sessMarksAllowed() || !showsNyseSession()) { layer.innerHTML = ''; return; }
    let from, to;
    try {
      const vr = chart.timeScale().getVisibleRange();
      if (!vr || vr.from == null || vr.to == null) { layer.innerHTML = ''; return; }
      from = Number(vr.from);
      to = Number(vr.to);
      if (from > 1e11) { from /= 1000; to /= 1000; }
    } catch (e) { layer.innerHTML = ''; return; }
    const host = $('chart') || layer;
    const w = host.clientWidth || 0, h = host.clientHeight || 0;
    if (!(w > 0 && h > 0) || !(to > from)) { layer.innerHTML = ''; return; }
    const days = (to - from) / 86400;
    if (days > 0 && (w / days) < 28) { layer.innerHTML = ''; return; }
    let plotW = w;
    try { plotW = chart.timeScale().width() || w; } catch (e) { /* */ }
    const events = [];
    const startMs = (from - 86400) * 1000;
    const endMs = (to + 86400) * 1000;
    let t = startMs;
    while (t <= endMs) {
      const p = nyParts(t);
      const noon = etToUtcMs(p.year, p.month, p.day, 12, 0);
      if (isNyseTradingDay(p.ymd, p.weekday)) {
        events.push({ t: Math.floor(etToUtcMs(p.year, p.month, p.day, 9, 30) / 1000), kind: 'open' });
        events.push({ t: Math.floor(etToUtcMs(p.year, p.month, p.day, 16, 0) / 1000), kind: 'close' });
      }
      t = noon + 86400e3;
    }
    let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">';
    const labels = [];
    events.forEach(function (ev) {
      if (ev.t < from - 120 || ev.t > to + 120) return;
      const x = xAtTimeOrNear(ev.t);
      if (x == null || x < 2 || x > plotW) return;
      const col = ev.kind === 'open' ? 'rgba(134,232,168,.5)' : 'rgba(246,70,93,.45)';
      svg += '<line x1="' + x.toFixed(1) + '" y1="0" x2="' + x.toFixed(1) + '" y2="' + h + '" stroke="' + col + '" stroke-width="1" stroke-dasharray="4 3"/>';
      labels.push({
        x: x,
        lab: ev.kind === 'open' ? 'Open' : 'Close',
        col: ev.kind === 'open' ? 'rgba(134,232,168,.82)' : 'rgba(246,70,93,.82)'
      });
    });
    labels.sort(function (a, b) { return a.x - b.x; });
    let lastX = -999;
    labels.forEach(function (lb) {
      if (lb.x < 44) return;
      if (lb.x - lastX < 36) return;
      lastX = lb.x;
      svg += '<text x="' + (lb.x + 4).toFixed(1) + '" y="14" fill="' + lb.col + '" font-size="9" font-weight="700">' + lb.lab + '</text>';
    });
    svg += '</svg>';
    layer.innerHTML = svg;
  }
  async function refreshAsterOi(symbol, id) {
    if (!symbol) return;
    try {
      const r = await fetch(ASTER_API + '/openInterest?symbol=' + encodeURIComponent(symbol), { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const oi = parseFloat(j.openInterest);
      if (oi > 0) {
        setMeta(id || state.coin, { oi: oi });
        if ((id || state.coin) === state.coin) renderAssetHead();
      }
    } catch (e) { /* keep last */ }
  }


  function maxMarginOf(cap, lev) {
    if (!(cap > 0) || !(lev > 0)) return NaN;
    return Math.floor((cap / lev) * 100) / 100;
  }
  function sizeLimit() {
    const lev = state.lev;
    if (!(lev >= 1)) return { available: false };
    if (isHl()) {
      const tiers = hlTiers[currentCoin().id];
      if (!Array.isArray(tiers) || !tiers.length) return { available: false };
      const next = tiers.find((t) => t.maxLev < lev);
      if (!next) return { available: true, uncapped: true };
      const cap = Number(next.lower);
      if (!(cap > 0)) return { available: true, uncapped: true };
      return { available: true, uncapped: false, cap: cap, maxMargin: maxMarginOf(cap, lev) };
    }
    if (isBinance()) {
      const rows = binanceBrackets[currentCoin().id];
      if (!Array.isArray(rows) || !rows.length) return { available: false };
      const br = rows.find((r) => lev >= r.min && lev <= r.max);
      if (!br || !(br.cap > 0)) return { available: false };
      return { available: true, uncapped: false, cap: br.cap, maxMargin: maxMarginOf(br.cap, lev), mmr: br.mmr, cum: br.cum };
    }
    if (isMexc()) {
      const spec = coinSpec();
      if (!spec) return { available: false };
      const px = plannedEntry() || displayPx(state.coin);
      const tiers = mexcTiers[currentCoin().id] || spec.tiers || [];
      const list = tiers.length ? tiers : (spec.maxVol > 0 ? [{ maxVol: spec.maxVol, mmr: spec.mmr, maxLeverage: spec.max }] : []);
      if (!list.length || !(px > 0) || !(spec.contractSize > 0)) return { available: false };
      const hit = list.filter((t) => lev <= (t.maxLeverage || spec.max)).sort((a, b) => (a.maxLeverage || 0) - (b.maxLeverage || 0))[0];
      if (!hit) return { available: false };
      const cap = hit.maxVol * spec.contractSize * px;
      if (!(cap > 0)) return { available: false };
      return { available: true, uncapped: false, cap: cap, maxMargin: maxMarginOf(cap, lev), mmr: hit.mmr };
    }
    const rows = asterBrackets[currentCoin().id];
    if (!Array.isArray(rows) || !rows.length) return { available: false };
    const br = rows.find((r) => lev >= r.min && lev <= r.max);
    if (!br || !(br.cap > 0)) return { available: false };
    return { available: true, uncapped: false, cap: br.cap, maxMargin: maxMarginOf(br.cap, lev) };
  }
  function marginCap() {
    const lim = sizeLimit();
    const free = freeMargin();
    const caps = [free];
    if (lim.available && !lim.uncapped && lim.maxMargin > 0) caps.push(lim.maxMargin);
    return Math.max(0, Math.min.apply(null, caps));
  }
  function clampMarginToLimit({ flash } = {}) {
    const lim = sizeLimit();
    if (!lim.available || lim.uncapped) return false;
    if (!(lim.maxMargin >= 0)) return false;
    if (state.margin > lim.maxMargin + 1e-9) {
      state.margin = lim.maxMargin;
      if (flash) flashMarginMax('Max ' + fmtMaxMargin(lim.maxMargin) + ' at ' + state.lev + 'x');
      return true;
    }
    return false;
  }
  function flashMarginMax(text) {
    const line = $('maxLine');
    const box = $('amtBox');
    if (line) { line.textContent = text; line.classList.add('warn'); }
    if (box) box.classList.add('flash-max');
    clearTimeout(marginFlashTimer);
    marginFlashTimer = setTimeout(() => {
      if (box) box.classList.remove('flash-max');
    }, 700);
  }

  function maxLevForNotional(notional) {
    const absMax = levMax();
    const n = Number(notional) || 0;
    if (!(n > 0)) return absMax;
    const id = currentCoin().id;
    if (isHl()) {
      const tiers = hlTiers[id];
      if (!Array.isArray(tiers) || !tiers.length) return absMax;
      let hit = null;
      tiers.forEach(function (t) {
        if (n >= Number(t.lower) && (!hit || Number(t.lower) >= Number(hit.lower))) hit = t;
      });
      const v = hit && hit.maxLev > 0 ? hit.maxLev : absMax;
      return Math.max(1, Math.min(absMax, v));
    }
    if (isMexc()) {
      const spec = coinSpec() || {};
      const px = plannedEntry() || displayPx(state.coin);
      const tiers = mexcTiers[id] || spec.tiers || [];
      const list = tiers.length ? tiers : (spec.maxVol > 0 ? [{ maxVol: spec.maxVol, maxLeverage: spec.max }] : []);
      if (!list.length || !(px > 0) || !(spec.contractSize > 0)) return absMax;
      const fits = list.filter(function (row) {
        const cap = Number(row.maxVol) * spec.contractSize * px;
        return cap + 1e-8 >= n;
      });
      const pool = fits.length ? fits : list;
      const v = Math.max.apply(null, pool.map(function (row) { return Number(row.maxLeverage || spec.max || 1); }));
      return Math.max(1, Math.min(absMax, v || absMax));
    }
    const rows = isBinance() ? binanceBrackets[id] : asterBrackets[id];
    if (!Array.isArray(rows) || !rows.length) return absMax;
    const fits = rows.filter(function (r) { return Number(r.cap) + 1e-8 >= n; });
    const pool = fits.length ? fits : rows;
    const v = Math.max.apply(null, pool.map(function (r) { return Number(r.max || 1); }));
    return Math.max(1, Math.min(absMax, v || absMax));
  }
  function effectiveLevMax() {
    const notional = (state.margin || 0) * (state.lev || 1);
    return Math.max(1, Math.min(levMax(), maxLevForNotional(notional)));
  }
  function wouldExceedLimit() {
    const lim = sizeLimit();
    const notional = (state.margin || 0) * (state.lev || 1);
    if (lim.available && !lim.uncapped && lim.cap > 0 && notional > lim.cap + 1e-6) return true;
    if (state.lev > effectiveLevMax() + 1e-9) return true;
    if (lim.available && !lim.uncapped && lim.maxMargin >= 0 && state.margin > lim.maxMargin + 1e-6) return true;
    return false;
  }
  function venueLimitMessage() {
    const lim = sizeLimit();
    const allowed = effectiveLevMax();
    if (state.lev > allowed) return 'Max leverage at this size is ' + allowed + 'x.';
    if (lim.available && !lim.uncapped && lim.cap > 0 && (state.margin || 0) * (state.lev || 1) > lim.cap + 1e-6) {
      return 'Max position at ' + state.lev + 'x is ' + fmtCap(lim.cap) + ' (max margin ' + fmtMaxMargin(lim.maxMargin) + ').';
    }
    if (lim.available && !lim.uncapped && lim.maxMargin >= 0 && state.margin > lim.maxMargin + 1e-6) {
      return 'Max margin at ' + state.lev + 'x is ' + fmtMaxMargin(lim.maxMargin) + '.';
    }
    if (state.margin > freeMargin() + 1e-8) return 'Not enough available margin.';
    return '';
  }
  function enforceVenueLimits({ flash, prefer } = {}) {
    let downgraded = false;
    const intended = (state.margin || 0) * (state.lev || 1);
    const allowed = maxLevForNotional(intended);
    /* When the trader picks a higher leverage, keep that leverage (up to
       the market max) and shrink margin to the venue bracket instead of
       silently lowering the advertised max. */
    if (prefer !== 'leverage' && state.lev > allowed) {
      state.lev = allowed;
      downgraded = true;
      if (flash) flashMarginMax('Max ' + allowed + 'x at this size');
    }
    const capped = clampMarginToLimit({ flash: flash && !downgraded });
    const free = freeMargin();
    let clipped = false;
    if (state.margin > free + 1e-9) {
      state.margin = Math.max(0, Math.floor(free * 100) / 100);
      clipped = true;
      if (flash && !downgraded && !capped) flashMarginMax('Max available ' + fmtUsd(state.margin));
    }
    return downgraded || capped || clipped;
  }

  function validBase() { return state.margin > 0 && plannedEntry() > 0 && state.lev >= 1; }
  function plannedEntry() {
    if (state.typ === 'limit' && state.limitPx > 0) return state.limitPx;
    return state.livePrice > 0 ? state.livePrice : state.entry;
  }
  function qty() {
    const e = plannedEntry();
    if (!(e > 0)) return 0;
    return roundQty((state.margin * state.lev) / e);
  }
  function qtyStep() {
    const s = coinSpec() || {};
    if (isMexc() && s.contractSize > 0) return s.contractSize * (s.volUnit > 0 ? s.volUnit : 1);
    if (s.step > 0) return s.step;
    return 0;
  }
  function minQty() {
    const s = coinSpec() || {};
    if (isMexc() && s.contractSize > 0) return (s.minVol > 0 ? s.minVol : 1) * s.contractSize;
    if (s.minQty > 0) return s.minQty;
    return 0;
  }
  function roundQty(q) {
    if (!(q > 0)) return 0;
    const step = qtyStep();
    if (step > 0) q = Math.floor(q / step + 1e-12) * step;
    const min = minQty();
    if (min > 0 && q + 1e-12 < min) return 0;
    const s = coinSpec() || {};
    if (s.maxQty > 0 && q > s.maxQty) q = s.maxQty;
    if (isBinance() && s.minNotional > 0) {
      const e = plannedEntry();
      if (e > 0 && q * e < s.minNotional) return 0;
    }
    return q;
  }
  function positionNotional() { return state.margin * state.lev; }
  function pnlAt(exit) {
    const q = qty(), e = plannedEntry();
    return state.side === 'long' ? q * (exit - e) : q * (e - exit);
  }
  function exitFromPnl(target) {
    const q = qty(), e = plannedEntry();
    if (!(q > 0)) return NaN;
    return state.side === 'long' ? e + target / q : e - target / q;
  }
  function exitFromRoi(roiPct) { return exitFromPnl(state.margin * (roiPct / 100)); }
  function effectiveFeePct() {
    if (isMexc()) {
      const s = coinSpec() || {};
      if (s.taker != null && isFinite(s.taker)) return Math.max(0, s.taker * 100);
    }
    return Math.max(0, state.feePct);
  }
  function feesAt(exit) {
    const rate = effectiveFeePct() / 100;
    const open = positionNotional() * rate;
    const close = qty() * exit * rate;
    return { open, close, total: open + close };
  }
  function mmr() {
    const maxL = levMax() || 40;
    if (isHl()) return 1 / (2 * maxL);
    const lim = sizeLimit();
    if ((isBinance() || isMexc()) && lim && lim.mmr > 0) return lim.mmr;
    const cap = Math.max(0.0001, 1 / maxL - 0.0005);
    return Math.min(BASE_MMR, cap);
  }
  function liqPriceOf(side, entry, lev, maxL, plat, qtyArg) {
    if (!(entry > 0) || !(lev >= 1)) return NaN;
    const p = plat || state.platform;
    if (p === 'binance' || p === 'mexc') {
      const q = qtyArg > 0 ? qtyArg : qty();
      const notional = (q > 0 ? q : (state.margin * lev / entry)) * entry;
      let m = 0, cum = 0;
      if (p === 'binance') {
        const rows = binanceBrackets[state.coin] || [];
        const br = rows.find((r) => notional <= r.cap) || rows[rows.length - 1] || rows.find((r) => lev >= r.min && lev <= r.max);
        if (br) { m = br.mmr || 0; cum = br.cum || 0; }
      } else {
        const spec = coinSpec(currentCoin(), 'mexc') || {};
        const tiers = mexcTiers[state.coin] || spec.tiers || [];
        const vol = (spec.contractSize > 0 && q > 0) ? (q / spec.contractSize) : 0;
        let hit = null;
        (tiers.length ? tiers : []).forEach((t) => {
          if (vol <= t.maxVol && (!hit || t.maxVol < hit.maxVol)) hit = t;
        });
        if (!hit && spec.mmr > 0) hit = { mmr: spec.mmr };
        m = (hit && hit.mmr) || 0;
      }
      if (!(m > 0)) m = 1 / (maxL || lev);
      const margin = (q > 0 ? q * entry : notional) / lev;
      const qq = q > 0 ? q : (notional / entry);
      if (!(qq > 0)) return NaN;
      if (side === 'long') {
        const den = qq * (1 - m);
        return den > 0 ? (qq * entry - margin + cum) / den : NaN;
      }
      const den = qq * (1 + m);
      return den > 0 ? (margin + qq * entry - cum) / den : NaN;
    }
    const hl = p === 'hyperliquid';
    const mm = hl ? 1 / (2 * (maxL || lev)) : Math.min(BASE_MMR, Math.max(0.0001, 1 / (maxL || lev) - 0.0005));
    if (side === 'long') {
      const k = 1 - 1 / lev + mm;
      return (k > 0 && k < 1) ? entry * k : NaN;
    }
    const k = 1 + 1 / lev - mm;
    return (k > 1) ? entry * k : NaN;
  }
  function liqPrice() { return liqPriceOf(state.side, plannedEntry(), state.lev, levMax(), state.platform); }
  function liqMovePct(liq) {
    const e = plannedEntry();
    if (!isFinite(liq) || !(e > 0)) return NaN;
    return ((liq - e) / e) * 100;
  }
  function slBeyondLiq(slExit, liq) {
    if (!isFinite(slExit) || !isFinite(liq)) return false;
    return state.side === 'long' ? slExit <= liq : slExit >= liq;
  }

  function usedMargin() {
    let s = 0;
    (book.positions || []).forEach((p) => { s += +p.margin || 0; });
    (book.pending || []).forEach((p) => { s += +p.margin || 0; });
    return s;
  }
  function upnlTotal() {
    let s = 0;
    (book.positions || []).forEach((p) => { s += posPnl(p); });
    return s;
  }
  function freeMargin() {
    return Math.max(0, book.balance - usedMargin());
  }
  function equity() { return book.balance + upnlTotal(); }
  function posPnl(p) {
    const px = markOf(p.coin);
    if (!(px > 0) || !(p.qty > 0)) return 0;
    return p.side === 'long' ? p.qty * (px - p.entry) : p.qty * (p.entry - px);
  }
  function posRoe(p) {
    if (!(p.margin > 0)) return 0;
    return (posPnl(p) / p.margin) * 100;
  }

  let syncApplying = false;
  function notifySync() {
    if (syncApplying) return;
    const api = window.TradingDeskSync;
    if (api && typeof api.notifyLocalChange === 'function') api.notifyLocalChange();
    if (window.TDJournal && typeof TDJournal.onBookChange === 'function') TDJournal.onBookChange();
  }
  function savePaper() {
    try { localStorage.setItem(PAPER_KEY, JSON.stringify(book)); } catch (e) { /* */ }
    notifySync();
  }
  function saveCalc() {
    try {
      localStorage.setItem(CALC_KEY, JSON.stringify({
        coin: state.coin, platform: state.platform, side: state.side,
        margin: state.margin, lev: state.lev, entry: plannedEntry(),
        tp: state.tp, sl: state.sl, fees: state.fees, feePct: state.feePct
      }));
    } catch (e) { /* */ }
  }
  function saveUi() {
    try {
      localStorage.setItem(UI_KEY, JSON.stringify({
        tf: state.tf, chartLines: state.chartLines, filter: state.filter, typ: state.typ, marginMode: state.marginMode
      }));
    } catch (e) { /* */ }
  }
  function loadSaved() {
    try {
      const raw = localStorage.getItem(CALC_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        if (COIN_BY_ID[o.coin]) state.coin = o.coin;
        if (PLATFORMS.indexOf(o.platform) >= 0) state.platform = o.platform;
        if (o.side === 'long' || o.side === 'short') state.side = o.side;
        if (o.margin > 0) state.margin = +o.margin;
        if (o.lev >= 1) state.lev = +o.lev;
        if (o.entry > 0) state.entry = +o.entry;
        if (isFinite(o.tp)) state.tp = o.tp;
        if (isFinite(o.sl)) state.sl = o.sl;
        if (o.fees) state.fees = Object.assign({}, state.fees, o.fees);
        if (isFinite(o.feePct) && o.feePct >= 0) state.fees[state.platform] = o.feePct;
      }
    } catch (e) { /* */ }
    state.feePct = state.fees[state.platform];
    try {
      const u = JSON.parse(localStorage.getItem(UI_KEY) || 'null');
      if (u) {
        if (TFS.indexOf(u.tf) >= 0) state.tf = u.tf;
        if (u.chartLines) state.chartLines = Object.assign(state.chartLines, u.chartLines);
        if (u.filter) state.filter = u.filter;
        if (u.typ === 'limit' || u.typ === 'market') state.typ = u.typ;
        if (u.marginMode === 'cross' || u.marginMode === 'isolated') state.marginMode = u.marginMode;
      }
    } catch (e) { /* */ }
    try {
      const b = JSON.parse(localStorage.getItem(PAPER_KEY) || 'null');
      if (b && isFinite(b.balance)) {
        book.balance = +b.balance;
        book.positions = Array.isArray(b.positions) ? b.positions : [];
        book.pending = Array.isArray(b.pending) ? b.pending : [];
        book.history = Array.isArray(b.history) ? b.history : [];
        book.seq = +b.seq || book.positions.length + 1;
        book.resetAt = +b.resetAt || 0;
        if (Math.abs(book.balance - OLD_START_BAL) < 0.005) {
          book.balance = START_BAL;
          try { localStorage.setItem(PAPER_KEY, JSON.stringify(book)); } catch (err) { /* */ }
        }
      }
    } catch (e) { /* */ }
    state.lev = clampLev(state.lev);
  }

  function nextId(prefix) {
    book.seq = (book.seq || 1) + 1;
    return prefix + book.seq + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function hlTickerRow(map, coin) {
    const spec = coin.hl;
    if (!spec || !map) return null;
    const raw = spec.coin;
    const short = raw.replace(/^xyz:/, '');
    return map[raw] || map[short] || map['xyz:' + short] || map['xyz:xyz:' + short] || null;
  }

  async function hlInfo(body, signal) {
    const r = await fetch(HL_INFO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: signal || undefined
    });
    if (!r.ok) throw new Error('hl ' + r.status);
    return r.json();
  }

  function ingestHl(pair, dex) {
    const meta = pair && pair[0];
    const ctxs = pair && pair[1];
    const uni = (meta && meta.universe) || [];
    const out = {};
    uni.forEach((u, i) => {
      const ctx = ctxs && ctxs[i];
      const mark = parseFloat(ctx && ctx.markPx);
      const mid = parseFloat(ctx && ctx.midPx);
      const px = mid > 0 ? mid : (mark > 0 ? mark : parseFloat(ctx && ctx.oraclePx));
      const prev = parseFloat(ctx && ctx.prevDayPx);
      const fund = parseFloat(ctx && ctx.funding);
      const oi = parseFloat(ctx && ctx.openInterest);
      const vol = parseFloat(ctx && (ctx.dayNtlVlm || ctx.dayNtlVlM));
      const oracle = parseFloat(ctx && ctx.oraclePx);
      const row = {
        px: px > 0 ? px : null,
        mid: mid > 0 ? mid : null,
        mark: mark > 0 ? mark : null,
        oracle: oracle > 0 ? oracle : null,
        max: u.maxLeverage,
        prevDay: prev > 0 ? prev : null,
        funding: isFinite(fund) ? fund : null,
        oi: oi > 0 ? oi : null,
        volume: vol > 0 ? vol : null
      };
      const key = hlCoinKey(u.name, dex);
      out[key] = row;
      if (u.name !== key) out[u.name] = row;
      const short = coinShortName(key);
      if (short !== key) out[short] = out[short] || row;
    });
    return out;
  }

  function applyHlTiers(pair, dex) {
    const meta = pair && pair[0];
    if (!meta) return;
    const tables = {};
    (meta.marginTables || []).forEach((item) => {
      if (Array.isArray(item)) tables[item[0]] = item[1];
    });
    const byName = {};
    (meta.universe || []).forEach((u) => { byName[u.name] = u; });
    COINS.forEach((c) => {
      if (!c.hl) return;
      const wantDex = c.hl.dex || null;
      if ((wantDex || null) !== (dex || null)) return;
      const raw = c.hl.coin;
      const short = raw.replace(/^xyz:/, '');
      const u = byName[raw] || byName[short] || byName['xyz:' + short];
      if (!u) return;
      const tid = u.marginTableId;
      const tbl = tables[tid];
      let tiers = null;
      if (tbl && Array.isArray(tbl.marginTiers) && tbl.marginTiers.length) {
        tiers = tbl.marginTiers.map((row) => ({
          lower: parseFloat(row.lowerBound),
          maxLev: row.maxLeverage
        }));
      } else if (tid != null && tid < 50) {
        tiers = [{ lower: 0, maxLev: u.maxLeverage || tid }];
      }
      if (tiers && tiers.length) hlTiers[c.id] = tiers;
    });
  }

  function hlCoinKey(name, dex) {
    const raw = String(name || '');
    if (!dex) return raw;
    if (raw.indexOf(':') >= 0) return raw;
    return dex + ':' + raw;
  }
  function loadHlFavs() {
    if (hlFavs) return hlFavs;
    try {
      const raw = localStorage.getItem(HL_FAV_KEY);
      if (raw) {
        const arr = JSON.parse(raw);
        if (Array.isArray(arr)) { hlFavs = new Set(arr); return hlFavs; }
      }
    } catch (e) { /* defaults */ }
    hlFavs = new Set(DEFAULT_HL_FAVS);
    try { localStorage.setItem(HL_FAV_KEY, JSON.stringify(DEFAULT_HL_FAVS)); } catch (err) { /* */ }
    return hlFavs;
  }
  function isHlFav(id) { return loadHlFavs().has(id); }
  function toggleHlFav(id, ev) {
    if (ev) { ev.preventDefault(); ev.stopPropagation(); }
    const set = loadHlFavs();
    if (set.has(id)) set.delete(id); else set.add(id);
    try { localStorage.setItem(HL_FAV_KEY, JSON.stringify(Array.from(set))); } catch (e) { /* */ }
    renderMarkets();
    if (mktPicker.open) renderMktPicker({ keepScroll: true });
  }
  function findCoinByHl(full, dex) {
    const key = hlCoinKey(full, dex);
    const short = coinShortName(key);
    if (COIN_BY_ID[key]) return COIN_BY_ID[key];
    for (let i = 0; i < COINS.length; i++) {
      const c = COINS[i];
      if (!c.hl) continue;
      if (c.hl.coin === key || c.hl.coin === full) return c;
      if ((c.hl.dex || null) === (dex || null) && (c.hl.coin === short || c.id === short)) return c;
    }
    return null;
  }
  function registerHlCoin(u, dex) {
    if (!u || !u.name) return null;
    const full = hlCoinKey(u.name, dex);
    const existing = findCoinByHl(full, dex);
    if (existing) {
      if (u.maxLeverage > 0) existing.hl.max = u.maxLeverage;
      if (u.szDecimals != null) existing.hl.szDecimals = u.szDecimals;
      existing.hl.coin = existing.hl.coin || full;
      if (dex) existing.hl.dex = existing.hl.dex || dex;
      existing.delisted = !!u.isDelisted;
      return existing;
    }
    if (u.isDelisted) return null;
    const short = coinShortName(full);
    const coin = {
      id: full,
      name: short,
      hl: { coin: full, max: u.maxLeverage || 1, fallback: 0, dex: dex || undefined },
      dynamic: true
    };
    COINS.push(coin);
    COIN_BY_ID[full] = coin;
    return coin;
  }
  function hlMarketKind(c) {
    if (!c || !c.hl) return '';
    if (!c.hl.dex) return 'crypto';
    if (TRADFI_DEX[c.hl.dex]) return 'tradfi';
    return 'crypto';
  }
  async function listHlDexes() {
    if (hlDexCache.list && (Date.now() - hlDexCache.at) < 10 * 60e3) return hlDexCache.list;
    try {
      const raw = await hlInfo({ type: 'perpDexs' });
      if (Array.isArray(raw) && raw.length) {
        const list = raw.map((d) => d ? { name: d.name, fullName: d.fullName || d.name } : { name: null, fullName: 'Hyperliquid' });
        hlDexCache = { at: Date.now(), list: list };
        return list;
      }
    } catch (e) { /* fallback */ }
    const fallback = [{ name: null, fullName: 'Hyperliquid' }, { name: 'xyz', fullName: 'XYZ' }];
    if (!hlDexCache.list) hlDexCache = { at: Date.now(), list: fallback };
    return hlDexCache.list;
  }
  async function fetchHlMap(force) {
    if (!force && hlCache.map && (Date.now() - hlCache.at) < 60 * 1000) return hlCache.map;
    const dexes = await listHlDexes();
    const map = {};
    const BATCH = 3;
    for (let i = 0; i < dexes.length; i += BATCH) {
      const chunk = dexes.slice(i, i + BATCH);
      const pairs = await Promise.all(chunk.map((d) =>
        hlInfo(d.name ? { type: 'metaAndAssetCtxs', dex: d.name } : { type: 'metaAndAssetCtxs' }).catch(function () { return null; })
      ));
      pairs.forEach((pair, j) => {
        if (!pair) return;
        const dex = chunk[j] && chunk[j].name;
        Object.assign(map, ingestHl(pair, dex));
        const uni = (pair[0] && pair[0].universe) || [];
        uni.forEach((u) => { registerHlCoin(u, dex); });
        applyHlTiers(pair, dex);
      });
      if (i + BATCH < dexes.length) await new Promise(function (r) { setTimeout(r, 0); });
    }
    COINS.forEach((c) => {
      if (!c.hl) return;
      const row = hlTickerRow(map, c);
      if (row && row.max > 0) c.hl.max = row.max;
      if (row && isHl()) {
        liveMeta[c.id] = Object.assign({}, liveMeta[c.id], row);
        if (row.prevDay > 0 && row.px > 0) dayChange[c.id] = ((row.px / row.prevDay) - 1) * 100;
      }
    });
    hlCache = { at: Date.now(), map: map };
    rebuildVenueIndex();
    if (mktPicker.open) renderMktPicker({ keepScroll: true });
    return map;
  }

  function fmtFundingRate(rate) {
    if (!isFinite(rate)) return '—';
    const pct = rate * 100;
    const abs = Math.abs(pct);
    const body = (abs >= 1 ? abs.toFixed(3) : abs.toFixed(4)) + '%';
    const sign = pct > 0 ? '+' : (pct < 0 ? '−' : '');
    return sign + body;
  }
  function fundClass(rate) {
    if (!isFinite(rate) || rate === 0) return 'chg';
    return chgClass(-rate);
  }
  function mktPickerList() {
    loadHlFavs();
    const q = (mktPicker.q || '').trim().toLowerCase();
    const tab = mktPicker.tab || 'fav';
    const plat = mktPicker.venue || state.platform;
    const out = [];
    COINS.forEach((c) => {
      if (!coinAvailable(c, plat)) return;
      if (c.delisted && !isHlFav(c.id) && c.id !== state.coin) return;
      if (tab === 'fav' && !isHlFav(c.id)) return;
      if (tab === 'crypto' && kindOf(c) !== 'crypto' && hlMarketKind(c) !== 'crypto') return;
      if (tab === 'tradfi') {
        if (plat === 'hyperliquid') { if (hlMarketKind(c) !== 'tradfi') return; }
        else if (kindOf(c) !== 'stock' && kindOf(c) !== 'other') return;
      }
      if (tab === 'hip3' && !(c.hl && c.hl.dex)) return;
      if (tab === 'perps') { /* all perps on this venue */ }
      if (q) {
        const blob = (c.name + ' ' + c.id + ' ' + (NAMES[c.id] || '') + ' ' + ((c.hl && c.hl.coin) || '') + ' ' + ((c.hl && c.hl.dex) || '')).toLowerCase();
        if (blob.indexOf(q) < 0) return;
      }
      const meta = liveMeta[c.id] || {};
      const px = displayPx(c.id);
      const chg = dayChange[c.id];
      const mark = meta.mark > 0 ? meta.mark : px;
      const volume = meta.volume || 0;
      const oi = (meta.oi > 0 && mark > 0) ? meta.oi * mark : 0;
      out.push({ c: c, px: px, chg: chg, fund: meta.funding, volume: volume, oi: oi });
    });
    const key = mktPicker.sort || 'volume';
    const dir = mktPicker.dir < 0 ? -1 : 1;
    out.sort((a, b) => {
      let av, bv;
      if (key === 'name') { av = a.c.name; bv = b.c.name; return av < bv ? -dir : av > bv ? dir : 0; }
      if (key === 'fav') { av = isHlFav(a.c.id) ? 1 : 0; bv = isHlFav(b.c.id) ? 1 : 0; }
      else if (key === 'px') { av = a.px || 0; bv = b.px || 0; }
      else if (key === 'chg') { av = isFinite(a.chg) ? a.chg : -Infinity; bv = isFinite(b.chg) ? b.chg : -Infinity; }
      else if (key === 'fund') { av = isFinite(a.fund) ? a.fund : -Infinity; bv = isFinite(b.fund) ? b.fund : -Infinity; }
      else if (key === 'oi') { av = a.oi || 0; bv = b.oi || 0; }
      else { av = a.volume || 0; bv = b.volume || 0; }
      if (av === bv) return a.c.name < b.c.name ? -1 : 1;
      return av > bv ? dir : -dir;
    });
    return out;
  }
  function renderMktPicker(opts) {
    const body = $('mktPickerBody');
    const wrap = document.querySelector('.mkt-picker-table-wrap');
    const scroll = (opts && opts.keepScroll && wrap) ? wrap.scrollTop : 0;
    const rows = mktPickerList();
    mktPicker.rows = rows;
    if (mktPicker.cursor >= rows.length) mktPicker.cursor = Math.max(0, rows.length - 1);
    if (mktPicker.cursor < 0) mktPicker.cursor = 0;
    document.querySelectorAll('#mktPickerTabs [data-ptab]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-ptab') === mktPicker.tab);
      const ptab = b.getAttribute('data-ptab');
      if (ptab === 'hip3') b.style.display = (mktPicker.venue === 'hyperliquid') ? '' : 'none';
    });
    document.querySelectorAll('#mktPickerVenues [data-venue]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-venue') === (mktPicker.venue || state.platform));
    });
    document.querySelectorAll('.mkt-picker-table thead th[data-sort]').forEach((th) => {
      const k = th.getAttribute('data-sort');
      th.classList.toggle('sort-on', k === mktPicker.sort);
      th.classList.toggle('asc', k === mktPicker.sort && mktPicker.dir > 0);
    });
    if (!body) return;
    if (wrap && !wrap._tdVirt) {
      wrap._tdVirt = true;
      wrap.addEventListener('scroll', function () {
        if (!mktPicker.open) return;
        if (mktPicker._sRaf) return;
        mktPicker._sRaf = requestAnimationFrame(function () {
          mktPicker._sRaf = 0;
          renderMktPicker({ keepScroll: true, fromScroll: true });
        });
      }, { passive: true });
    }
    const ROW_H = 40;
    function rowHtml(row, i) {
      const c = row.c;
      const fav = isHlFav(c.id);
      const plat = mktPicker.venue || state.platform;
      const spec = coinSpec(c, plat);
      const dex = (plat === 'hyperliquid' && c.hl && c.hl.dex) ? c.hl.dex : '';
      const max = (spec && spec.max) || '';
      return '<tr data-coin="' + c.id + '" class="' + (i === mktPicker.cursor ? 'on' : '') + (c.id === state.coin ? ' current' : '') + '">' +
        '<td class="star"><button type="button" class="mkt-star' + (fav ? ' on' : '') + '" data-star="' + c.id + '" aria-label="Favorite">' + (fav ? '★' : '☆') + '</button></td>' +
        '<td><div class="mkt-cell-name">' + logoHtml(c.id, c.name) + '<b>' + c.name + '</b>' +
        '<span class="mkt-badges">' + (max ? '<span class="lev-badge">' + max + 'x</span>' : '') +
        (dex ? '<span class="dex-badge">' + dex + '</span>' : '') + '</span></div></td>' +
        '<td class="num">' + fmtPrice(row.px, true, c) + '</td>' +
        '<td class="num ' + chgClass(row.chg) + '">' + fmtChgPct(row.chg) + '</td>' +
        '<td class="num ' + fundClass(row.fund) + '">' + fmtFundingRate(row.fund) + '</td>' +
        '<td class="num">' + (row.volume > 0 ? fmtCompactUsd(row.volume) : '—') + '</td>' +
        '<td class="num">' + (row.oi > 0 ? fmtCompactUsd(row.oi) : '—') + '</td>' +
        '</tr>';
    }
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="7" class="pos-empty" style="text-align:center;padding:28px 8px">No markets</td></tr>';
    } else {
      if (wrap && !(opts && opts.fromScroll) && !(opts && opts.keepScroll)) {
        const y = mktPicker.cursor * ROW_H;
        const vh = wrap.clientHeight || 480;
        if (y < wrap.scrollTop) wrap.scrollTop = y;
        else if (y + ROW_H > wrap.scrollTop + vh) wrap.scrollTop = Math.max(0, y + ROW_H - vh);
      } else if (wrap && !(opts && opts.fromScroll)) {
        const y = mktPicker.cursor * ROW_H;
        const vh = wrap.clientHeight || 480;
        if (y < wrap.scrollTop || y + ROW_H > wrap.scrollTop + vh) {
          wrap.scrollTop = Math.max(0, y - vh / 3);
        }
      }
      const top = wrap ? wrap.scrollTop : 0;
      const vh = wrap ? (wrap.clientHeight || 480) : 480;
      const buf = 10;
      const start = Math.max(0, Math.floor(top / ROW_H) - buf);
      const end = Math.min(rows.length, start + Math.ceil(vh / ROW_H) + buf * 2);
      const topPad = start * ROW_H;
      const botPad = Math.max(0, rows.length - end) * ROW_H;
      let html = '';
      if (topPad) html += '<tr class="mkt-sp" aria-hidden="true"><td colspan="7" style="height:' + topPad + 'px;padding:0;border:0"></td></tr>';
      for (let i = start; i < end; i++) html += rowHtml(rows[i], i);
      if (botPad) html += '<tr class="mkt-sp" aria-hidden="true"><td colspan="7" style="height:' + botPad + 'px;padding:0;border:0"></td></tr>';
      body.innerHTML = html;
    }
    const foot = $('mktPickerFoot');
    if (foot) {
      const names = { hyperliquid: 'Hyperliquid', aster: 'Aster', binance: 'Binance', mexc: 'MEXC' };
      const vn = names[mktPicker.venue] || 'this venue';
      foot.textContent = rows.length + ' market' + (rows.length === 1 ? '' : 's') + ' · Enter to open on ' + vn;
    }
    if (wrap && (opts && opts.keepScroll)) wrap.scrollTop = scroll;
    const qel = $('mktPickerQ');
  }
  function openMktPicker(opts) {
    const scrim = $('mktPickerScrim');
    if (!scrim) return;
    mktPicker.open = true;
    if (opts && opts.q != null) mktPicker.q = opts.q;
    if (!mktPicker.tab) mktPicker.tab = 'fav';
    mktPicker.venue = (opts && opts.venue) || state.platform || 'aster';
    if (mktPicker.venue !== 'hyperliquid' && mktPicker.tab === 'hip3') mktPicker.tab = 'all';
    scrim.hidden = false;
    const qel = $('mktPickerQ');
    if (qel) { qel.value = mktPicker.q || ''; }
    renderMktPicker();
    setTimeout(() => { if (qel) qel.focus(); }, 0);
    fetchHlMap(false).then(() => { if (mktPicker.open) renderMktPicker({ keepScroll: true }); }).catch(function () {});
  }
  function closeMktPicker() {
    mktPicker.open = false;
    const scrim = $('mktPickerScrim');
    if (scrim) scrim.hidden = true;
  }
  function moveMktPicker(delta) {
    if (!mktPicker.rows.length) return;
    mktPicker.cursor = Math.max(0, Math.min(mktPicker.rows.length - 1, mktPicker.cursor + delta));
    renderMktPicker();
  }
  function pickMarket(id, plat) {
    const coin = COIN_BY_ID[id];
    const venue = plat || mktPicker.venue || state.platform;
    if (!coin || !coinAvailable(coin, venue)) return;
    closeMktPicker();
    if (state.platform !== venue) setPlatform(venue, { skipChart: true });
    openCoin(id);
  }
  function pickHlMarket(id) { pickMarket(id, 'hyperliquid'); }
  function confirmMktPicker() {
    const row = mktPicker.rows[mktPicker.cursor];
    if (row && row.c) pickMarket(row.c.id);
  }
  function bindMktPicker() {
    const scrim = $('mktPickerScrim');
    const qel = $('mktPickerQ');
    if (scrim) scrim.addEventListener('click', (ev) => { if (ev.target === scrim) closeMktPicker(); });
    if (qel) {
      qel.addEventListener('input', () => { mktPicker.q = qel.value || ''; mktPicker.cursor = 0; renderMktPicker(); });
    }
    const tabs = $('mktPickerTabs');
    if (tabs) tabs.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-ptab]');
      if (!b) return;
      mktPicker.tab = b.getAttribute('data-ptab');
      mktPicker.cursor = 0;
      renderMktPicker();
    });
    const venues = $('mktPickerVenues');
    if (venues) venues.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-venue]');
      if (!b) return;
      mktPicker.venue = b.getAttribute('data-venue');
      if (mktPicker.venue !== 'hyperliquid' && mktPicker.tab === 'hip3') mktPicker.tab = 'all';
      mktPicker.cursor = 0;
      renderMktPicker();
    });
    const table = document.querySelector('.mkt-picker-table');
    if (table) table.addEventListener('click', (ev) => {
      const star = ev.target.closest('[data-star]');
      if (star) { toggleHlFav(star.getAttribute('data-star'), ev); return; }
      const th = ev.target.closest('th[data-sort]');
      if (th) {
        const k = th.getAttribute('data-sort');
        if (k === 'fav') return;
        if (mktPicker.sort === k) mktPicker.dir = -mktPicker.dir;
        else { mktPicker.sort = k; mktPicker.dir = (k === 'name') ? 1 : -1; }
        renderMktPicker({ keepScroll: true });
        return;
      }
      const tr = ev.target.closest('tbody tr[data-coin]');
      if (tr) pickMarket(tr.getAttribute('data-coin'));
    });
    if (table) table.addEventListener('mousemove', (ev) => {
      const tr = ev.target.closest('tbody tr[data-coin]');
      if (!tr || !mktPicker.open) return;
      const id = tr.getAttribute('data-coin');
      const i = mktPicker.rows.findIndex((r) => r.c.id === id);
      if (i < 0 || i === mktPicker.cursor) return;
      mktPicker.cursor = i;
      table.querySelectorAll('tbody tr.on').forEach((el) => el.classList.remove('on'));
      tr.classList.add('on');
    });
  }
  function onMktPickerKeys(ev) {
    if ((ev.metaKey || ev.ctrlKey) && ev.code === 'KeyK') {
      ev.preventDefault();
      if (mktPicker.open) {
        const qel = $('mktPickerQ');
        if (qel) qel.focus();
      } else openMktPicker();
      return;
    }
    if (!mktPicker.open) return;
    if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); closeMktPicker(); return; }
    if (ev.key === 'ArrowDown') { ev.preventDefault(); moveMktPicker(1); return; }
    if (ev.key === 'ArrowUp') { ev.preventDefault(); moveMktPicker(-1); return; }
    if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); confirmMktPicker(); return; }
  }


  async function fetchAsterPrice(symbol) {
    let mark = 0, fund = NaN, last = 0, indexPx = 0, nft = 0;
    try {
      const r = await fetch(ASTER_API + '/premiumIndex?symbol=' + encodeURIComponent(symbol), { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        mark = parseFloat(j.markPrice);
        fund = parseFloat(j.lastFundingRate);
        indexPx = parseFloat(j.indexPrice);
        nft = parseFloat(j.nextFundingTime);
      }
    } catch (e) { /* try last price */ }
    try {
      const r = await fetch(ASTER_API + '/ticker/price?symbol=' + encodeURIComponent(symbol), { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        last = parseFloat(j.price);
      }
    } catch (e) { /* fallback */ }
    if (!(mark > 0) && !(last > 0)) return null;
    const out = {};
    if (mark > 0) out.mark = mark;
    if (isFinite(fund)) out.funding = fund;
    if (indexPx > 0) out.index = indexPx;
    if (nft > 0) out.nextFunding = nft;
    if (last > 0) { out.trade = last; out.px = last; }
    else out.px = mark;
    return out;
  }

  async function refreshAsterDayChange() {
    try {
      const r = await fetch(ASTER_API + '/ticker/24hr', { cache: 'no-store' });
      if (!r.ok) return;
      const list = await r.json();
      const by = {};
      (Array.isArray(list) ? list : []).forEach((row) => { by[row.symbol] = row; });
      COINS.forEach((c) => {
        if (!c.aster) return;
        const row = by[c.aster.symbol];
        if (!row) return;
        const pct = parseFloat(row.priceChangePercent);
        if (isFinite(pct)) dayChange[c.id] = pct;
        const last = parseFloat(row.lastPrice);
        const vol = parseFloat(row.quoteVolume || row.volume);
        const chgAbs = parseFloat(row.priceChange);
        const patch = {};
        if (last > 0) patch.px = last;
        if (vol > 0) patch.volume = vol;
        if (isFinite(chgAbs)) patch.changeAbs = chgAbs;
        if (Object.keys(patch).length) liveMeta[c.id] = Object.assign({}, liveMeta[c.id], patch);
      });
    } catch (e) { /* keep last */ }
  }

  async function refreshAsterBrackets() {
    try {
      const r = await fetch(ASTER_BRACKET_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: '{}',
        cache: 'no-store'
      });
      if (!r.ok) return;
      const j = await r.json();
      const list = j && j.data && j.data.brackets;
      if (!Array.isArray(list)) return;
      const by = {};
      list.forEach((item) => { by[item.symbol] = item.riskBrackets || []; });
      COINS.forEach((c) => {
        const rows = c.aster && by[c.aster.symbol];
        if (!rows || !rows.length) return;
        asterBrackets[c.id] = rows.map((row) => ({
          min: row.minOpenPosLeverage,
          max: row.maxOpenPosLeverage,
          cap: Number(row.bracketNotionalCap)
        }));
      });
      enforceVenueLimits({ flash: false });
      renderOrder();
    } catch (e) { /* snapshot */ }
  }

  async function fetchLiveFor(coin) {
    const c = coin || currentCoin();
    if (isHl()) {
      try {
        let map = (hlCache.map && (Date.now() - hlCache.at) < 60 * 1000) ? hlCache.map : null;
        let row = map ? hlTickerRow(map, c) : null;
        if (!row) {
          const dex = c.hl && c.hl.dex;
          const pair = await hlInfo(dex ? { type: 'metaAndAssetCtxs', dex: dex } : { type: 'metaAndAssetCtxs' });
          const part = ingestHl(pair, dex);
          if (hlCache.map) Object.assign(hlCache.map, part);
          else hlCache = { at: Date.now(), map: part };
          applyHlTiers(pair, dex);
          row = hlTickerRow(hlCache.map || part, c);
        }
        if (row) {
          setMeta(c.id, row);
          if (row.trade > 0) return row.trade;
          return null;
        }
      } catch (e) { /* */ }
      return null;
    }
    if (isBinance()) {
      if (!c.binance || !c.binance.symbol) return null;
      const got = await fetchBinancePrice(c.binance.symbol);
      if (got) {
        setMeta(c.id, got);
        if (got.trade > 0) return got.trade;
      }
      return null;
    }
    if (isMexc()) {
      if (!c.mexc || !c.mexc.symbol) return null;
      const got = await fetchMexcPrice(c.mexc.symbol);
      if (got) {
        setMeta(c.id, got);
        if (got.trade > 0) return got.trade;
      }
      return null;
    }
    if (!c.aster || !c.aster.symbol) return null;
    const got = await fetchAsterPrice(c.aster.symbol);
    if (got) {
      setMeta(c.id, got);
      if (got.trade > 0) return got.trade;
      return null;
    }
    return null;
  }

  async function refreshPrice({ fillEntry, quiet } = {}) {
    const coin = currentCoin();
    const spec = coinSpec(coin);
    const gen = ++fetchGen;
    state.priceStatus = 'loading';
    const live = await fetchLiveFor(coin);
    if (gen !== fetchGen) return;
    const fallback = spec && spec.fallback;
    if (live > 0) {
      state.livePrice = live;
      state.priceStatus = 'live';
      if (fillEntry) state.entry = live;
    } else if (state.livePrice > 0) {
      state.priceStatus = wsIsLive() || lastTickAt ? 'live' : state.priceStatus;
      if (fillEntry) state.entry = state.livePrice;
    } else {
      const mid = (liveMeta[coin.id] && (liveMeta[coin.id].mid || liveMeta[coin.id].px || liveMeta[coin.id].mark)) || 0;
      state.livePrice = mid || fallback || null;
      state.priceStatus = mid ? 'live' : 'fallback';
      if (fillEntry && state.livePrice > 0) state.entry = state.livePrice;
      if (!quiet && !(state.livePrice > 0)) toast('No price from ' + platformName() + ', using last known');
    }
    if (!quiet) saveCalc();
    tickBook();
    renderAll();
    renderLiveSrc();
  }

  async function refreshDayChange() {
    try {
      if (isHl()) { if (hlCache.map) await fetchHlMap(false); }
      else if (isBinance()) {
        const c = currentCoin();
        if (c.binance && c.binance.symbol) await refreshBinanceStats(c.binance.symbol, c.id).catch(function () {});
      } else if (isMexc()) {
        const c = currentCoin();
        if (c.mexc && c.mexc.symbol) {
          const got = await fetchMexcPrice(c.mexc.symbol);
          if (got) setMeta(c.id, got);
        }
      } else await Promise.all([
        refreshAsterDayChange().catch(function () {}),
        hlCache.map ? fetchHlMap(false).catch(function () {}) : Promise.resolve(),
        currentCoin().aster && currentCoin().aster.symbol
          ? refreshAsterOi(currentCoin().aster.symbol, currentCoin().id).catch(function () {})
          : Promise.resolve()
      ]);
    } catch (e) { /* keep last */ }
    renderMarkets();
    renderAssetHead();
  }

  const SCRIPT_VER = (function () {
    const s = document.querySelector('script[src*="app.js"]');
    const m = s && /[?&]v=([^&]+)/.exec(s.src);
    return (m && m[1]) || '20261202a';
  })();
  const featureWait = {};
  function featureSrc(file) {
    const el = document.querySelector('script[src*="app.js"]');
    const src = el && el.src;
    if (src) return src.replace(/app\.js(\?.*)?$/, file);
    return file;
  }
  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const found = document.querySelector('script[src="' + src + '"]');
      if (found) {
        if (found.getAttribute('data-ok') === '1') { resolve(); return; }
        found.addEventListener('load', function () { resolve(); }, { once: true });
        found.addEventListener('error', function () { reject(new Error('Failed to load ' + src)); }, { once: true });
        return;
      }
      const el = document.createElement('script');
      el.src = src;
      el.onload = function () { el.setAttribute('data-ok', '1'); resolve(); };
      el.onerror = function () { el.remove(); reject(new Error('Failed to load ' + src)); };
      document.head.appendChild(el);
    });
  }
  function wireInfo() {
    if (window.TDInfo) TDInfo.init({
      coins: COINS.map((c) => ({ id: c.id, label: c.label || c.id, hl: c.hl || null }))
    });
  }
  function wireHolders() {
    if (window.TDHolders) TDHolders.init({
      getCoin: function () { return currentCoin(); },
      toast: toast,
      onChartChange: function () {
        requestDecorPaint();
      }
    });
  }
  function wireHeatmap() {
    if (window.TDHeatmap) TDHeatmap.init({
      getRows: function () {
        return COINS.filter(function (c) { return c.hl && !c.delisted; }).map(function (c) {
          const row = (hlCache.map && hlTickerRow(hlCache.map, c)) || {};
          const meta = Object.assign({}, row, liveMeta[c.id] || {});
          const px = displayPx(c.id) || meta.px || meta.mark || 0;
          const mark = meta.mark > 0 ? meta.mark : px;
          const oi = (meta.oi > 0 && mark > 0) ? meta.oi * mark : 0;
          let chg = dayChange[c.id];
          if (!isFinite(chg) && meta.prevDay > 0 && (meta.px > 0 || mark > 0)) {
            chg = (((meta.px > 0 ? meta.px : mark) / meta.prevDay) - 1) * 100;
          }
          return {
            id: c.id, name: c.name, dex: c.hl.dex || '', kind: hlMarketKind(c),
            px: px, chg: chg, volume: meta.volume || 0, oi: oi
          };
        });
      },
      refresh: function () { return fetchHlMap(false); },
      openCoin: function (id) {
        if (state.platform !== 'hyperliquid') setPlatform('hyperliquid');
        openCoin(id);
      }
    });
  }
  function wireQuant() {
    if (window.TDQuant) TDQuant.init({
      getCoin: function () { return currentCoin(); },
      getPlatform: function () { return state.platform; }
    });
  }
  function wireJournal() {
    if (window.TDJournal) TDJournal.init({
      getBook: function () { return book; }
    });
  }
  function ensureFeature(name) {
    if (featureWait[name]) return featureWait[name];
    let job;
    if (name === 'info') {
      job = loadScript(featureSrc('info-data.js?v=' + SCRIPT_VER))
        .then(function () { return loadScript(featureSrc('info.js?v=' + SCRIPT_VER)); })
        .then(wireInfo);
    } else if (name === 'holders') {
      job = loadScript(featureSrc('holders.js?v=' + SCRIPT_VER)).then(wireHolders);
    } else if (name === 'heatmap') {
      job = loadScript(featureSrc('heatmap.js?v=' + SCRIPT_VER)).then(wireHeatmap);
    } else if (name === 'quant') {
      job = loadScript(featureSrc('quant.js?v=' + SCRIPT_VER)).then(wireQuant);
    } else if (name === 'journal') {
      job = loadScript(featureSrc('journal.js?v=' + SCRIPT_VER)).then(wireJournal);
    } else {
      job = Promise.resolve();
    }
    featureWait[name] = job.then(function (v) { return v; }, function (err) {
      delete featureWait[name];
      throw err;
    });
    return featureWait[name];
  }

  function setView(name) {
    const prev = state.view;
    state.view = name;
    document.body.classList.toggle('view-info', name === 'info');
    document.body.classList.toggle('view-holders', name === 'holders');
    document.body.classList.toggle('view-heatmap', name === 'heatmap');
    document.body.classList.toggle('view-quant', name === 'quant');
    document.body.classList.toggle('view-journal', name === 'journal');
    const tradeNav = $('deskNavTrade');
    const infoBtn = $('btnDeskInfo');
    const holdBtn = $('btnDeskHolders');
    const heatBtn = $('btnDeskHeatmap');
    const quantBtn = $('btnDeskQuant');
    const journalBtn = $('btnDeskJournal');
    const overlayViews = name === 'info' || name === 'holders' || name === 'heatmap' || name === 'quant' || name === 'journal';
    if (tradeNav) tradeNav.classList.toggle('on', !overlayViews);
    if (infoBtn) infoBtn.classList.toggle('on', name === 'info');
    if (holdBtn) holdBtn.classList.toggle('on', name === 'holders');
    if (heatBtn) heatBtn.classList.toggle('on', name === 'heatmap');
    if (quantBtn) quantBtn.classList.toggle('on', name === 'quant');
    if (journalBtn) journalBtn.classList.toggle('on', name === 'journal');
    if (name === 'info' || name === 'holders' || name === 'heatmap' || name === 'quant' || name === 'journal') {
      const rootId = { info: 'infoRoot', holders: 'holdersRoot', heatmap: 'heatmapRoot', quant: 'quantRoot', journal: 'journalRoot' }[name];
      if (rootId && $(rootId) && !$(rootId).getAttribute('data-ready') && !$(rootId).innerHTML.trim()) {
        $(rootId).innerHTML = '<div class="quant-stat" id="featureLoading">Loading…</div>';
      }
      ensureFeature(name).then(function () {
        if (state.view !== name) return;
        if (name === 'info' && window.TDInfo) TDInfo.show();
        else if (name === 'holders' && window.TDHolders) TDHolders.show();
        else if (name === 'heatmap' && window.TDHeatmap) TDHeatmap.show();
        else if (name === 'quant' && window.TDQuant) TDQuant.show();
        else if (name === 'journal' && window.TDJournal) TDJournal.show();
        else if (rootId && $(rootId)) {
          $(rootId).innerHTML = '<div class="quant-stat">Could not start this tab. <button type="button" class="quant-retry" data-feature-retry="' + name + '">Retry</button></div>';
        }
      }).catch(function (e) {
        console.error(e);
        if (state.view !== name) return;
        const root = rootId && $(rootId);
        if (root) {
          root.innerHTML = '<div class="quant-stat">Could not load this tab' + (e && e.message ? ' · ' + String(e.message).replace(/[<>]/g, '') : '') + '. <button type="button" class="quant-retry" data-feature-retry="' + name + '">Retry</button></div>';
        }
      });
    }
    if (prev === 'info' && name !== 'info' && window.TDInfo) TDInfo.hide();
    if (prev === 'holders' && name !== 'holders' && window.TDHolders) TDHolders.hide();
    if (prev === 'heatmap' && name !== 'heatmap' && window.TDHeatmap) TDHeatmap.hide();
    if (prev === 'quant' && name !== 'quant' && window.TDQuant) TDQuant.hide();
    if (prev === 'journal' && name !== 'journal' && window.TDJournal) TDJournal.hide();
    if (isDesktop()) {
      if (name === 'calc') setRightTab('calc');
      else if (name === 'asset' || name === 'markets' || name === 'positions') setRightTab('trade');
      document.querySelectorAll('#tabbar [data-view]').forEach((b) => {
        b.classList.toggle('on', b.getAttribute('data-view') === name);
      });
      requestAnimationFrame(() => { sizeChart(); requestDecorPaint(); });
      renderPositions();
      renderAccount();
      return;
    }
    ['markets', 'asset', 'positions', 'calc', 'info', 'holders', 'heatmap', 'quant', 'journal'].forEach((v) => {
      const map = { markets: 'screenMarkets', asset: 'screenAsset', positions: 'screenPos', calc: 'screenCalc', info: 'screenInfo', holders: 'screenHolders', heatmap: 'screenHeatmap', quant: 'screenQuant', journal: 'screenJournal' };
      const el = $(map[v]);
      if (el) el.classList.toggle('on', v === name);
    });
    document.querySelectorAll('#tabbar [data-view]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-view') === name);
    });
    if (name === 'asset') {
      requestAnimationFrame(() => { sizeChart(); renderOverlay(); renderSessionMarks(); });
    }
    renderPositions();
    renderAccount();
  }

  function setRightTab(tab) {
    state.rightTab = tab === 'calc' ? 'calc' : 'trade';
    const dock = $('deskRight');
    if (dock) dock.classList.toggle('calc-on', state.rightTab === 'calc');
    document.querySelectorAll('#deskRightTabs [data-rtab]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-rtab') === state.rightTab);
    });
    if (isDesktop()) {
      if ($('orderSheet')) $('orderSheet').hidden = state.rightTab === 'calc';
      if ($('orderScrim')) $('orderScrim').hidden = true;
      if (state.rightTab === 'trade') renderOrder();
    }
  }

  function setBookTab(tab) {
    if (tab !== 'positions' && tab !== 'orders' && tab !== 'history') tab = 'positions';
    state.bookTab = tab;
    document.querySelectorAll('#bookTabs [data-book]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-book') === tab);
    });
    const title = $('screenPos') && $('screenPos').querySelector('.sec-title');
    if (title) title.textContent = tab === 'orders' ? 'Open orders' : tab === 'history' ? 'History' : 'Positions';
    renderPositions();
  }

  function openCoin(id) {
    const coin = COIN_BY_ID[id];
    if (!coin || !coinAvailable(coin)) { toast('Not on ' + platformName()); return; }
    state.coin = coin.id;
    state.livePrice = null;
    lastTickAt = 0;
    pendingTick = null;
    clearCrosshair();
    resetOrderBook();
    state.lev = clampLev(state.lev);
    if (isMexc()) state.feePct = effectiveFeePct();
    enforceVenueLimits({ flash: false });
    saveCalc();
    if (window.TDFootprint) TDFootprint.setSession(state.platform, id);
    loadChart();
    if (typeof onMcCoinChange === 'function') onMcCoinChange(id);
    setView('asset');
    renderAssetHead();
    renderTf();
    requestAnimationFrame(function () {
      renderAll();
      if (window.TDHolders) TDHolders.setCoin(id);
      refreshPrice({ fillEntry: true, quiet: true });
      if (coin.aster && coin.aster.symbol && state.platform === 'aster') refreshAsterOi(coin.aster.symbol, coin.id).catch(function () {});
      if (isBinance() && coin.binance && coin.binance.symbol) refreshBinanceStats(coin.binance.symbol, coin.id).catch(function () {});
    });
  }

  function setPlatform(id, opts) {
    if (PLATFORMS.indexOf(id) < 0) return;
    if (state.platform === id) return;
    state.platform = id;
    state.feePct = (id === 'mexc') ? effectiveFeePct() : (state.fees[id] != null ? state.fees[id] : FEE_DEFAULTS[id]);
    if (!coinAvailable(currentCoin())) {
      const first = COINS.find((c) => coinAvailable(c));
      if (first) state.coin = first.id;
    }
    state.lev = clampLev(state.lev);
    state.livePrice = null;
    enforceVenueLimits({ flash: true });
    saveCalc();
    if (typeof onMcPlatformChange === 'function') onMcPlatformChange(id);
    if (!(opts && opts.skipChart) && (state.view === 'asset' || isDesktop())) loadChart();
    else if (!(opts && opts.skipChart)) subscribeLive();
    renderAssetHead();
    requestAnimationFrame(function () {
      renderAll();
      refreshPrice({ fillEntry: true, quiet: true });
      refreshDayChange();
    });
  }

  /* ——— paper engine ——— */
  function err(msg) {
    const el = $('orderErr');
    if (!el) return;
    if (!msg) { el.hidden = true; el.textContent = ''; return; }
    el.hidden = false; el.textContent = msg;
  }

  function placeOrder() {
    err('');
    const inp = $('amtInput');
    if (inp && (focused.has(inp) || marginDraft != null)) {
      const typed = parseNum(inp.value);
      if (isFinite(typed) && typed >= 0) state.margin = typed;
    }
    const c = currentCoin();
    const entry = plannedEntry();
    if (!(state.margin > 0)) { err('Enter a margin amount.'); return; }
    if (!(entry > 0)) { err('No price yet.'); return; }
    const over = wouldExceedLimit();
    enforceVenueLimits({ flash: true });
    if (over) {
      const msg = venueLimitMessage() || ('Max position at ' + state.lev + 'x is above the venue limit.');
      err(msg);
      renderOrder();
      return;
    }
    if (state.margin > freeMargin() + 1e-8) { err('Not enough available margin.'); return; }
    const q = qty();
    if (!(q > 0)) { err('Size is too small.'); return; }
    const liq = liqPrice();
    const tpPx = state.tp == null ? null : exitFromRoi(state.tp);
    const slPx = state.sl == null ? null : exitFromRoi(state.sl);
    const rate = effectiveFeePct() / 100;
    const rec = {
      id: nextId('P'),
      coin: c.id,
      platform: state.platform,
      side: state.side,
      typ: state.typ,
      marginMode: state.marginMode,
      margin: state.margin,
      lev: state.lev,
      maxLev: levMax(),
      qty: q,
      entry: entry,
      tp: isFinite(tpPx) ? tpPx : null,
      sl: isFinite(slPx) ? slPx : null,
      liq: isFinite(liq) ? liq : null,
      feeRate: rate,
      openFee: positionNotional() * rate,
      t: Date.now()
    };
    if (state.typ === 'limit') {
      const px = displayPx(c.id);
      const fillNow = rec.side === 'long' ? px <= rec.entry : px >= rec.entry;
      if (!fillNow) {
        book.pending.push(rec);
        savePaper();
        closeOrder();
        clearCrosshair();
        toast('Limit resting at ' + fmtPrice(rec.entry, true));
        renderAll();
        renderOverlay();
        return;
      }
    }
    fillPosition(rec, rec.entry, rec.typ === 'limit' ? 'limit' : 'market');
  }

  function fillPosition(rec, fill, reason) {
    if (!rec || !rec.id) return;
    if ((book.positions || []).some((p) => p.id === rec.id)) return;
    if ((book.history || []).some((h) => h.id === rec.id)) {
      book.pending = (book.pending || []).filter((p) => p.id !== rec.id);
      savePaper();
      return;
    }
    rec.entry = fill;
    rec.liq = liqPriceOf(rec.side, rec.entry, rec.lev, rec.maxLev, rec.platform);
    rec.openFee = Math.abs(rec.entry * rec.qty) * (rec.feeRate || 0);
    rec.openedAt = Date.now();
    rec.fills = Array.isArray(rec.fills) ? rec.fills.slice() : [];
    rec.fills.push({
      t: rec.openedAt, px: fill, qty: rec.qty,
      side: rec.side === 'long' ? 'buy' : 'sell',
      kind: reason === 'limit' ? 'limit' : 'open'
    });
    book.balance -= rec.openFee;
    book.positions.push(rec);
    book.pending = (book.pending || []).filter((p) => p.id !== rec.id);
    savePaper();
    closeOrder();
    clearCrosshair();
    toast((rec.side === 'long' ? 'Long' : 'Short') + ' ' + rec.coin + ' filled at ' + fmtPrice(fill, true));
    setView('asset');
    renderAll();
    renderOverlay();
  }

  function closePosition(id, reason) {
    const i = book.positions.findIndex((p) => p.id === id);
    if (i < 0) return;
    if ((book.history || []).some((h) => h.id === id)) {
      book.positions.splice(i, 1);
      savePaper();
      renderAll();
      renderOverlay();
      return;
    }
    const p = book.positions[i];
    const exit = markOf(p.coin);
    if (!(exit > 0)) { toast('No price to close.'); return; }
    const pnl = p.side === 'long' ? p.qty * (exit - p.entry) : p.qty * (p.entry - exit);
    const closeFee = Math.abs(exit * p.qty) * (p.feeRate || 0);
    const net = pnl - closeFee;
    book.balance += net;
    const closedAt = Date.now();
    const closeFill = {
      t: closedAt, px: exit, qty: p.qty,
      side: p.side === 'long' ? 'sell' : 'buy',
      kind: reason || 'manual',
      pnl: net
    };
    const fills = (Array.isArray(p.fills) ? p.fills.slice() : []).concat([closeFill]);
    book.history.unshift({
      id: p.id, coin: p.coin, platform: p.platform, side: p.side, typ: p.typ,
      qty: p.qty, entry: p.entry, exit: exit,
      pnl: net, reason: reason || 'manual', t: closedAt,
      openedAt: p.openedAt || p.t,
      fills: fills
    });
    book.positions.splice(i, 1);
    savePaper();
    toast((reason === 'tp' ? 'Take profit' : reason === 'sl' ? 'Stop loss' : reason === 'liq' ? 'Liquidated' : 'Closed') +
      ' ' + p.coin + ' · ' + fmtUsd(net, true));
    renderAll();
    renderOverlay();
  }

  function tickBook() {
    const pending = (book.pending || []).slice();
    pending.forEach((o) => {
      const px = displayPx(o.coin);
      if (!(px > 0)) return;
      const hit = o.side === 'long' ? px <= o.entry : px >= o.entry;
      if (hit) fillPosition(o, o.entry, 'limit');
    });
    (book.positions || []).slice().forEach((p) => {
      const px = markOf(p.coin);
      if (!(px > 0)) return;
      if (p.liq > 0) {
        const hitLiq = p.side === 'long' ? px <= p.liq : px >= p.liq;
        if (hitLiq) { closePosition(p.id, 'liq'); return; }
      }
      if (p.sl > 0) {
        const hitSl = p.side === 'long' ? px <= p.sl : px >= p.sl;
        if (hitSl) { closePosition(p.id, 'sl'); return; }
      }
      if (p.tp > 0) {
        const hitTp = p.side === 'long' ? px >= p.tp : px <= p.tp;
        if (hitTp) { closePosition(p.id, 'tp'); }
      }
    });
  }

  function resetAccount() {
    if (!confirm('Reset the paper account to $30,000? Positions and orders will be cleared.')) return;
    book = { balance: START_BAL, positions: [], pending: [], history: [], seq: 1, resetAt: Date.now() };
    savePaper();
    toast('Account reset to $30,000');
    renderAll();
    renderOverlay();
  }

  /* ——— chart ——— */

  const DISPLAY_TZ = 'Asia/Almaty';
  const _tzFmt = {};
  function tzFormatter(opts) {
    const key = JSON.stringify(opts);
    if (!_tzFmt[key]) _tzFmt[key] = new Intl.DateTimeFormat('en-GB', Object.assign({ timeZone: DISPLAY_TZ, hourCycle: 'h23' }, opts));
    return _tzFmt[key];
  }
  function toTimeMs(time) {
    if (time == null) return 0;
    if (typeof time === 'object') {
      if (time.year && time.month && time.day) return Date.UTC(time.year, time.month - 1, time.day);
      if (time.timestamp) time = time.timestamp;
    }
    const n = Number(time);
    if (!(n > 0)) return 0;
    return n > 1e11 ? n : n * 1000;
  }
  function fmtAlmatyClock(ms, withSeconds) {
    if (!(ms > 0)) return '';
    const opts = { hour: '2-digit', minute: '2-digit' };
    if (withSeconds) opts.second = '2-digit';
    return tzFormatter(opts).format(new Date(ms));
  }
  function chartTickMarkFormatter(time, tickMarkType) {
    const ms = toTimeMs(time);
    if (!ms) return '';
    const Type = (window.LightweightCharts && LightweightCharts.TickMarkType) || { Year: 0, Month: 1, DayOfMonth: 2, Time: 3, TimeWithSeconds: 4 };
    if (tickMarkType === Type.Year) return tzFormatter({ year: 'numeric' }).format(new Date(ms));
    if (tickMarkType === Type.Month) return tzFormatter({ month: 'short', year: '2-digit' }).format(new Date(ms));
    if (tickMarkType === Type.DayOfMonth) return tzFormatter({ day: 'numeric', month: 'short' }).format(new Date(ms));
    if (tickMarkType === Type.TimeWithSeconds) return fmtAlmatyClock(ms, true);
    return fmtAlmatyClock(ms, false);
  }
  function chartTimeFormatter(time) {
    const ms = toTimeMs(time);
    if (!ms) return '';
    const opts = { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' };
    if (state.tf === '1m') opts.second = '2-digit';
    return tzFormatter(opts).format(new Date(ms));
  }
  function chartOptions() {
    return {
      layout: { background: { color: '#0b0b0f' }, textColor: '#8a8a9a', fontSize: 11, fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" },
      grid: {
        vertLines: { visible: false },
        horzLines: { color: '#1c1c28', style: 2, visible: true }
      },
      rightPriceScale: { borderColor: '#1c1c28', scaleMargins: { top: 0.08, bottom: 0.12 } },
      timeScale: {
        borderColor: '#1c1c28', timeVisible: true, secondsVisible: state.tf === '1m',
        barSpacing: 8, minBarSpacing: 0.25, rightOffset: 6
      },
      crosshair: {
        mode: (window.LightweightCharts && LightweightCharts.CrosshairMode && LightweightCharts.CrosshairMode.Normal) || 0,
        vertLine: { color: '#2a2a3a', labelBackgroundColor: '#14141c' },
        horzLine: { color: '#2a2a3a', labelBackgroundColor: '#14141c' }
      },
      localization: {
        locale: 'en-GB',
        timeFormatter: chartTimeFormatter,
        tickMarkFormatter: chartTickMarkFormatter
      },
      handleScroll: { pinch: true, mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { pinch: true, mouseWheel: true, axisPressedMouseMove: { price: true, time: true }, axisDoubleClickReset: { price: true, time: true } }
    };
  }
  function candleStyle() {
    return {
      upColor: UP, downColor: DN,
      borderVisible: true,
      borderUpColor: UP, borderDownColor: DN,
      wickUpColor: UP, wickDownColor: DN
    };
  }
  function sizeChart() {
    function sizeOne(ch, host) {
      if (!ch || !host) return;
      const w = host.clientWidth, h = host.clientHeight;
      if (!(w > 0 && h > 0)) return;
      if (host._tdCw === w && host._tdCh === h) return;
      host._tdCw = w;
      host._tdCh = h;
      try { ch.applyOptions({ width: w, height: h }); } catch (e) { /* */ }
    }
    if (typeof isMulti === 'function' && isMulti() && mcRuntime && mcRuntime.length) {
      mcRuntime.forEach(function (p) { sizeOne(p.chart, p.host); });
      return;
    }
    sizeOne(chart, $('chart'));
  }
  function bindChartResize() {
    const el = $('chartWrap') || $('chart');
    if (!el || el._tdRo || typeof ResizeObserver === 'undefined') return;
    let roRaf = 0;
    el._tdRo = new ResizeObserver(function () {
      if (roRaf) return;
      roRaf = requestAnimationFrame(function () {
        roRaf = 0;
        sizeChart();
        requestDecorPaint();
        placeTradeTip();
      });
    });
    el._tdRo.observe(el);
  }
  function chartViewDebug() {
    if (!chart) return null;
    try {
      const vr = chart.timeScale().getVisibleLogicalRange();
      const host = $('chart') || $('chartWrap');
      let pTop = null, pBot = null;
      if (series && host) {
        pTop = series.coordinateToPrice(0);
        pBot = series.coordinateToPrice(host.clientHeight || 0);
      }
      const tool = document.querySelector('#chartTools [data-tool].on');
      return {
        from: vr && vr.from, to: vr && vr.to,
        span: vr ? (vr.to - vr.from) : null,
        pTop: pTop, pBot: pBot,
        w: host && host.clientWidth, h: host && host.clientHeight,
        live: !chartPanOff,
        tool: tool ? tool.getAttribute('data-tool') : null,
        about: !!(document.getElementById('aboutPanel') && document.getElementById('aboutPanel').classList.contains('open'))
      };
    } catch (e) { return { error: String(e), live: !chartPanOff }; }
  }
  window.__tdChartView = chartViewDebug;
  function tfSeconds(tf) {
    return (TF_MS[tf || state.tf] || 60e3) / 1000;
  }
  function toUnixSec(t) {
    t = Number(t);
    if (!isFinite(t) || t <= 0) return 0;
    if (t > 1e11) t = t / 1000;
    return Math.floor(t);
  }
  function bucketTime(t, tf) {
    const step = tfSeconds(tf);
    t = toUnixSec(t);
    if (!t || !step) return 0;
    return Math.floor(t / step) * step;
  }
  function parseBar(row, tf) {
    if (!row) return null;
    const time = bucketTime(row.t || row.T || row.time, tf);
    const open = +row.o, high = +row.h, low = +row.l, close = +row.c;
    if (!time || !(close > 0) || !(open > 0)) return null;
    const vol = parseFloat(row.v != null ? row.v : (row.vol != null ? row.vol : row.volume));
    const quote = parseFloat(row.quote != null ? row.quote : row.quoteVolume);
    return {
      time: time,
      open: open,
      high: high > 0 ? Math.max(high, open, close) : Math.max(open, close),
      low: low > 0 ? Math.min(low, open, close) : Math.min(open, close),
      close: close,
      vol: vol > 0 ? vol : 0,
      quote: quote > 0 ? quote : 0
    };
  }
  function normalizeBars(list, tf) {
    const map = new Map();
    (list || []).forEach((raw) => {
      let b = null;
      if (raw && raw.time && raw.close != null && raw.open != null && raw.o == null) {
        const time = bucketTime(raw.time, tf) || toUnixSec(raw.time);
        if (!time || !(+raw.close > 0) || !(+raw.open > 0)) return;
        const vol = parseFloat(raw.vol != null ? raw.vol : raw.v);
        const quote = parseFloat(raw.quote != null ? raw.quote : raw.quoteVolume);
        b = {
          time: time,
          open: +raw.open,
          high: Math.max(+raw.high || 0, +raw.open, +raw.close),
          low: Math.min(+raw.low || +raw.open, +raw.open, +raw.close),
          close: +raw.close,
          vol: vol > 0 ? vol : 0,
          quote: quote > 0 ? quote : 0
        };
      } else {
        b = parseBar(raw, tf);
      }
      if (!b || !b.time || !(b.close > 0)) return;
      const prev = map.get(b.time);
      if (!prev) map.set(b.time, b);
      else {
        map.set(b.time, {
          time: b.time,
          open: prev.open,
          high: Math.max(prev.high, b.high),
          low: Math.min(prev.low, b.low),
          close: b.close,
          vol: (prev.vol || 0) + (b.vol || 0),
          quote: (prev.quote || 0) + (b.quote || 0)
        });
      }
    });
    return Array.from(map.values()).sort((a, b) => a.time - b.time);
  }
  function showRecentBars() {
    /* Initial view only (symbol / TF change). Never call this on ticks, pinch, or backfill. */
    if (!chart || !bars.length) return;
    const host = $('chart');
    const w = (host && host.clientWidth) || 400;
    const target = 8;
    const vis = Math.max(50, Math.min(160, Math.round(Math.max(80, w - 56) / target)));
    const from = Math.max(0, bars.length - vis);
    try { chart.timeScale().setVisibleLogicalRange({ from: from, to: bars.length + 4 }); } catch (e) { /* */ }
  }
  function fillBarGap(untilTime) {
    const step = tfSeconds(state.tf);
    if (!series || !bars.length || !step || !(untilTime > 0)) return;
    const last = bars[bars.length - 1];
    if (!last || untilTime <= last.time + step / 2) return;
    const gap = Math.round((untilTime - last.time) / step) - 1;
    if (gap <= 0) return;
    if (gap > 5) {
      scheduleHoleFill();
      return;
    }
    const px = last.close;
    for (let t = last.time + step; t < untilTime - step / 2; t += step) {
      const bar = { time: t, open: px, high: px, low: px, close: px, vol: 0, quote: 0 };
      bars.push(bar);
      series.update(bar);
    }
  }
  let holeFillTimer = 0;
  function scheduleHoleFill() {
    if (holeFillTimer) return;
    holeFillTimer = setTimeout(function () { holeFillTimer = 0; patchRecentHoles(); }, 500);
  }
  async function patchRecentHoles() {
    if (!bars.length || !series || !chart) return;
    const c = currentCoin();
    const tf = state.tf;
    const end = Date.now();
    const start = end - Math.max((TF_MS[tf] || 60e3) * 240, 30 * 60e3);
    let recent = [];
    const gen = (typeof currentGen === 'function') ? currentGen() : histGen;
    const signal = chartAbort && chartAbort.signal;
    try {
      if (useBinanceChart(c)) recent = await fetchBinanceKlines(c.binance.symbol, tf, end, 500, signal);
      else if (useAsterChart(c)) recent = await fetchAsterKlines(c.aster.symbol, tf, end, 500, signal);
      else recent = await fetchHlKlines(c.hl && c.hl.coin, tf, start, end, signal);
    } catch (e) { return; }
    if (gen !== ((typeof currentGen === 'function') ? currentGen() : histGen)) return;
    recent = normalizeBars(recent, tf);
    if (!recent.length) return;
    let logical = null;
    try { logical = chart.timeScale().getVisibleLogicalRange(); } catch (e) { /* */ }
    const map = new Map();
    bars.forEach((b) => map.set(b.time, b));
    recent.forEach((b) => {
      const prev = map.get(b.time);
      if (!prev) map.set(b.time, b);
      else map.set(b.time, {
        time: b.time,
        open: prev.open,
        high: Math.max(prev.high, b.high),
        low: Math.min(prev.low, b.low),
        close: b.close
      });
    });
    const merged = Array.from(map.values()).sort((a, b) => a.time - b.time);
    if (merged.length === bars.length) {
      let same = true;
      for (let i = 0; i < merged.length; i++) {
        if (merged[i].time !== bars[i].time || merged[i].close !== bars[i].close) { same = false; break; }
      }
      if (same) return;
    }
    bars = merged;
    series.setData(bars);
    putBarCache(barCacheKey(c, tf), bars);
    refreshTradeMarkers();
    if (logical) {
      try { chart.timeScale().setVisibleLogicalRange(logical); } catch (e) { /* */ }
    }
  }
  function barCacheKey(c, tf, plat) {
    c = c || currentCoin();
    tf = tf || state.tf;
    plat = plat || state.platform;
    if (plat === 'binance' && c.binance && c.binance.symbol) return 'bn|' + c.binance.symbol + '|' + tf;
    if (plat === 'aster' && c.aster && c.aster.symbol) return 'as|' + c.aster.symbol + '|' + tf;
    if (plat === 'mexc' && c.mexc && c.mexc.symbol) return 'mx|' + c.mexc.symbol + '|' + tf;
    return 'hl|' + ((c.hl && c.hl.coin) || c.id) + '|' + tf;
  }
  const pinnedCacheKeys = [];
  function pinCacheKey(key) {
    if (!key) return;
    const i = pinnedCacheKeys.indexOf(key);
    if (i >= 0) pinnedCacheKeys.splice(i, 1);
    pinnedCacheKeys.push(key);
    while (pinnedCacheKeys.length > 24) pinnedCacheKeys.shift();
  }
  function putBarCache(key, data, meta) {
    if (!key || !data || !data.length) return;
    if (barCache.has(key)) barCache.delete(key);
    barCache.set(key, {
      bars: data.slice(),
      at: Date.now(),
      coin: meta && meta.coin,
      plat: meta && meta.plat,
      tf: meta && meta.tf
    });
    while (barCache.size > BAR_CACHE_MAX) {
      let evict = null;
      barCache.forEach(function (_, k) {
        if (evict) return;
        if (k === liveChartKey || pinnedCacheKeys.indexOf(k) >= 0) return;
        evict = k;
      });
      if (!evict) break;
      barCache.delete(evict);
    }
  }
  function getBarCache(key) {
    const hit = barCache.get(key);
    if (hit && hit.bars && hit.bars.length) {
      barCache.delete(key);
      barCache.set(key, hit);
      return hit;
    }
    return null;
  }
  function stashCurrentBars() {
    if (bars && bars.length && liveChartKey) putBarCache(liveChartKey, bars);
  }
  function newChartSignal() {
    const pane = (typeof loadPaneRef === 'function') ? loadPaneRef() : null;
    if (pane) {
      if (pane.abort) try { pane.abort.abort(); } catch (e) { /* */ }
      pane.abort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      return pane.abort && pane.abort.signal;
    }
    if (chartAbort) try { chartAbort.abort(); } catch (e) { /* */ }
    chartAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    return chartAbort && chartAbort.signal;
  }
  function isAbortErr(e) {
    return !!(e && (e.name === 'AbortError' || e.code === 20));
  }
  let prefetchGen = 0, prefetchAbort = null;
  function cancelPrefetch() {
    prefetchGen += 1;
    if (prefetchTimer) { clearTimeout(prefetchTimer); prefetchTimer = 0; }
    if (prefetchAbort) { try { prefetchAbort.abort(); } catch (e) { /* */ } prefetchAbort = null; }
  }
  function chartWantOf(c, plat, tf, gen, key) {
    return {
      coin: (c && c.id) || state.coin,
      plat: plat || state.platform,
      tf: tf || state.tf,
      gen: gen,
      key: key
    };
  }
  function chartMatches(want) {
    if (!want) return false;
    const gen = (typeof currentGen === 'function') ? currentGen() : histGen;
    return want.gen === gen && want.key === liveChartKey && state.coin === want.coin && state.tf === want.tf && state.platform === want.plat;
  }
  function resetSeriesFor(c) {
    if (!chart) return;
    try { if (series) chart.removeSeries(series); } catch (e) { /* */ }
    series = chart.addCandlestickSeries(Object.assign({}, candleStyle(), {
      priceFormat: { type: 'price', precision: marketPriceDecimals(c), minMove: priceMinMove(c) }
    }));
    bars = [];
    tradeMarks = [];
    const pane = (typeof loadPaneRef === 'function') ? loadPaneRef() : null;
    if (pane) pane.series = series;
  }
  async function fetchInitialBars(c, tf, signal, plat) {
    c = c || currentCoin();
    tf = tf || state.tf;
    plat = plat || state.platform;
    const end = Date.now();
    const limit = TF_INIT_BARS;
    const start = end - (TF_MS[tf] || 60e3) * limit;
    if (plat === 'binance' && c.binance && c.binance.symbol)
      return fetchBinanceKlines(c.binance.symbol, tf, end, limit, signal);
    if (plat === 'aster' && c.aster && c.aster.symbol)
      return fetchAsterKlines(c.aster.symbol, tf, end, Math.min(limit, ASTER_KLINE_LIMIT), signal);
    if (plat === 'mexc') throw new Error('mexc-cors');
    return fetchHlKlines(c.hl && c.hl.coin, tf, start, end, signal);
  }
  async function fetchRecentBars(c, tf, signal, plat) {
    c = c || currentCoin();
    tf = tf || state.tf;
    plat = plat || state.platform;
    const end = Date.now();
    const limit = 300;
    const start = end - (TF_MS[tf] || 60e3) * limit;
    if (plat === 'binance' && c.binance && c.binance.symbol)
      return fetchBinanceKlines(c.binance.symbol, tf, end, limit, signal);
    if (plat === 'aster' && c.aster && c.aster.symbol)
      return fetchAsterKlines(c.aster.symbol, tf, end, Math.min(limit, ASTER_KLINE_LIMIT), signal);
    if (plat === 'mexc') return [];
    return fetchHlKlines(c.hl && c.hl.coin, tf, start, end, signal);
  }
  function mergeBars(existing, incoming, tf) {
    const map = new Map();
    (existing || []).forEach((b) => map.set(b.time, b));
    (incoming || []).forEach((b) => {
      const prev = map.get(b.time);
      if (!prev) map.set(b.time, b);
      else map.set(b.time, {
        time: b.time,
        open: prev.open,
        high: Math.max(prev.high, b.high),
        low: Math.min(prev.low, b.low),
        close: b.close,
        vol: b.vol || prev.vol || 0,
        quote: b.quote || prev.quote || 0
      });
    });
    return normalizeBars(Array.from(map.values()), tf);
  }
  function ensureChart(c) {
    const host = (typeof chartHost === 'function' ? chartHost() : $('chart'));
    if (!host) return false;
    if (!window.LightweightCharts) {
      host.innerHTML = '<div style="padding:20px;color:#8a8a8a">Chart library failed to load.</div>';
      return false;
    }
    host.querySelectorAll('.chart-empty').forEach(function (el) { el.remove(); });
    if (chart && series) {
      applySeriesPriceFormat();
      return true;
    }
    host.innerHTML = '';
    chart = LightweightCharts.createChart(host, Object.assign({ width: host.clientWidth, height: host.clientHeight }, chartOptions()));
    series = chart.addCandlestickSeries(Object.assign({}, candleStyle(), { priceFormat: { type: 'price', precision: marketPriceDecimals(c), minMove: priceMinMove(c) } }));
    bindChartResize();
    sizeChart();
    const pane = (typeof loadPaneRef === 'function') ? loadPaneRef() : null;
    if (pane && typeof bindPaneChartEvents === 'function') {
      pane.chart = chart;
      pane.series = series;
      bindPaneChartEvents(pane);
    } else {
      chart.timeScale().subscribeVisibleLogicalRangeChange(function (range) {
        requestDecorPaint();
        placeTradeTip();
        maybeLoadOlder(range);
      });
      if (chart.timeScale().subscribeVisibleTimeRangeChange) {
        chart.timeScale().subscribeVisibleTimeRangeChange(function () { requestDecorPaint(); });
      }
      chart.subscribeCrosshairMove(function (param) { onTradeTipCrosshair(param); });
      chartRangeBound = true;
    }
    return true;
  }
  function paintBars(list, opts) {
    const want = opts && opts.want;
    if (want && !chartMatches(want)) return;
    bars = list || [];
    try { series.setData(bars); } catch (e) { /* */ }
    applySeriesPriceFormat();
    refreshTradeMarkers();
    sizeChart();
    if (!opts || opts.fit !== false) showRecentBars();
    refreshDecorAfterLayout();
    if (bars.length && bars[bars.length - 1].close > 0) {
      const close = bars[bars.length - 1].close;
      if (!want || want.coin === state.coin) {
        state.livePrice = close;
        setMeta(state.coin, { trade: close, px: close });
      }
    }
    if (bars.length) {
      chartReady = {
        seq: (chartReady.seq || 0) + 1,
        coin: (want && want.coin) || state.coin,
        tf: (want && want.tf) || state.tf,
        bars: bars.length,
        cached: !!(opts && opts.cached),
        loading: false,
        t: Date.now(),
        last: bars[bars.length - 1].close
      };
    }
  }
  function schedulePrefetch() {
    if (prefetchTimer) clearTimeout(prefetchTimer);
    const gen = prefetchGen;
    prefetchTimer = setTimeout(function () { if (gen === prefetchGen) runPrefetch(gen); }, 900);
  }
  async function runPrefetch(gen) {
    prefetchTimer = 0;
    if (gen != null && gen !== prefetchGen) return;
    const plat = state.platform;
    if (plat === 'mexc') return;
    const tf = state.tf;
    const cur = currentCoin();
    const jobs = [];
    const seen = {};
    function add(c, t) {
      if (!c || !t) return;
      const key = barCacheKey(c, t, plat);
      if (seen[key] || getBarCache(key)) return;
      seen[key] = 1;
      jobs.push({ c: c, tf: t, key: key, plat: plat });
    }
    TFS.forEach(function (t) { add(cur, t); });
    let n = 0;
    const favs = isHl()
      ? Array.from(loadHlFavs())
      : COINS.filter(function (x) { return coinAvailable(x); }).slice(0, 8).map(function (x) { return x.id; });
    favs.forEach(function (id) {
      if (id === cur.id || n >= 4) return;
      const c = COIN_BY_ID[id];
      if (!c || !coinAvailable(c, plat)) return;
      add(c, tf);
      n += 1;
    });
    if (prefetchAbort) { try { prefetchAbort.abort(); } catch (e) { /* */ } }
    prefetchAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const signal = prefetchAbort && prefetchAbort.signal;
    const myGen = prefetchGen;
    let i = 0;
    async function worker() {
      while (i < jobs.length) {
        const job = jobs[i++];
        if (myGen !== prefetchGen || state.platform !== plat) return;
        if (getBarCache(job.key)) continue;
        try {
          const data = await fetchInitialBars(job.c, job.tf, signal, job.plat);
          if (myGen !== prefetchGen || state.platform !== plat) return;
          if (data && data.length) putBarCache(job.key, data, { coin: job.c.id, plat: job.plat, tf: job.tf });
        } catch (e) { if (isAbortErr(e)) return; }
      }
    }
    await Promise.all([worker(), worker()]);
  }
  async function loadChart(opts) {
    const host = (typeof chartHost === 'function' ? chartHost() : $('chart'));
    if (!host) return;
    const c = currentCoin();
    const plat = state.platform;
    const tf = state.tf;
    if (window.TDFootprint && !(opts && opts.background)) TDFootprint.setSession(plat, c && c.id);
    const paneRef = (typeof loadPaneRef === 'function') ? loadPaneRef() : null;
    const background = !!(opts && opts.background);
    stashCurrentBars();
    cancelPrefetch();
    const gen = (typeof bumpGen === 'function') ? bumpGen(paneRef) : (histGen += 1, histGen);
    const signal = newChartSignal();
    pendingTick = null;
    histLoading = false;
    histEOF = false;
    if (!background) closeLiveWs();
    if (!ensureChart(c)) return;
    hideTradeTip(true);
    const key = barCacheKey(c, tf, plat);
    const want = chartWantOf(c, plat, tf, gen, key);
    const switching = liveChartKey !== key;
    const cached = getBarCache(key);
    let usedCache = false;
    tradeMarks = [];
    chartReady.loading = true;
    chartReady.coin = c.id;
    chartReady.tf = tf;
    chartReady.last = null;
    chartReady.bars = 0;
    liveChartKey = key;
    pinCacheKey(key);
    if (cached) {
      usedCache = true;
      applySeriesPriceFormat();
      paintBars(cached.bars.slice(), { fit: true, cached: true, want: want });
      requestAnimationFrame(function () {
        if (!chartMatches(want)) return;
        sizeChart();
        showRecentBars();
        try { if (chart) chart.priceScale('right').applyOptions({ autoScale: true }); } catch (e) { /* */ }
      });
      if (!background) subscribeLive();
      if (!background) {
        renderLiveSrc();
        renderAssetHead();
      }
    } else if (switching) {
      resetSeriesFor(c);
    } else {
      bars = [];
      try { if (series) series.setData([]); } catch (e) { /* */ }
    }
    try {
      const incoming = usedCache
        ? await fetchRecentBars(c, tf, signal, plat)
        : await fetchInitialBars(c, tf, signal, plat);
      if (!chartMatches(want)) return;
      const fresh = normalizeBars(incoming, tf);
      let logical = null;
      if (usedCache) {
        try { logical = chart.timeScale().getVisibleLogicalRange(); } catch (e) { /* */ }
      }
      paintBars(usedCache ? mergeBars(bars, fresh, tf) : fresh, { fit: !usedCache, want: want });
      if (usedCache && logical) {
        try { chart.timeScale().setVisibleLogicalRange(logical); } catch (e) { /* */ }
      }
      if (!usedCache) {
        requestAnimationFrame(function () {
          if (!chartMatches(want)) return;
          sizeChart();
          showRecentBars();
          try { if (chart) chart.priceScale('right').applyOptions({ autoScale: true }); } catch (e) { /* */ }
        });
      }
      putBarCache(key, bars, { coin: c.id, plat: plat, tf: tf });
    } catch (e) {
      if (!chartMatches(want) || isAbortErr(e)) return;
      if (!usedCache) {
        bars = [];
        try { if (series) series.setData([]); } catch (err) { /* */ }
        host.insertAdjacentHTML('beforeend', '<div class="chart-empty">' + chartEmptyMsg(c, e) + '</div>');
      }
    }
    if (gen !== ((typeof currentGen === 'function') ? currentGen() : histGen)) return;
    if (typeof saveGlobalsToPane === 'function' && typeof isMulti === 'function' && isMulti()) {
      const ap = (typeof loadCtx !== 'undefined' && loadCtx && loadCtx.pane) || (typeof activePane === 'function' && activePane());
      if (ap) saveGlobalsToPane(ap);
    }
    if (!background) {
      subscribeLive();
      if (typeof subscribeMcExtras === 'function') subscribeMcExtras();
    }
    if (!background) {
      refreshDecorAfterLayout();
      refreshTradeMarkers();
      renderLiveSrc();
      renderAssetHead();
      schedulePrefetch();
    }
    if (typeof isMulti === 'function' && isMulti() && typeof mcRuntime !== 'undefined') {
      mcRuntime.forEach(function (p) { if (typeof renderPaneDecor === 'function') renderPaneDecor(p); });
    }
  }
  async function fetchCandlePages(tf, wantStartMs, endMs, fetchPage) {
    let end = endMs || Date.now();
    const want = wantStartMs || (end - (TF_INIT_MS[tf] || 7 * 86400e3));
    let all = [];
    for (let i = 0; i < 8 && end > want; i++) {
      const chunk = await fetchPage(want, end);
      if (!chunk || !chunk.length) break;
      all = chunk.concat(all);
      const oldest = chunk[0].time * 1000;
      if (oldest <= want + tfSeconds(tf) * 1000) break;
      if (chunk.length < 5) break;
      end = oldest - 1;
    }
    return normalizeBars(all, tf);
  }
  async function maybeLoadOlder(range) {
    if (!range || histLoading || histEOF || !bars.length || !chart || !series) return;
    const span = (range.to - range.from) || 0;
    /* Zoom-out and pan-left should both fetch older pages before the left edge is hit. */
    if (!(range.from < 40 || (span > 0 && range.from < span * 0.15))) return;
    histLoading = true;
    const gen = histGen;
    const oldest = bars[0].time;
    const endMs = oldest * 1000 - 1;
    const tf = state.tf;
    const c = currentCoin();
    let more = [];
    const paneSig = (typeof loadPaneRef === 'function' && loadPaneRef() && loadPaneRef().abort);
    const signal = (paneSig && paneSig.signal) || (chartAbort && chartAbort.signal);
    try {
      if (useBinanceChart(c)) more = await fetchBinanceKlines(c.binance.symbol, tf, endMs, 1500, signal);
      else if (useAsterChart(c)) more = await fetchAsterKlines(c.aster.symbol, tf, endMs, ASTER_KLINE_LIMIT, signal);
      else more = await fetchHlKlines(c.hl && c.hl.coin, tf, endMs - (TF_MS[tf] || 60e3) * HL_CANDLE_CAP, endMs, signal);
    } catch (e) { more = isAbortErr(e) ? null : []; }
    if (gen !== ((typeof currentGen === 'function') ? currentGen() : histGen)) { histLoading = false; return; }
    if (!more) { histLoading = false; return; }
    more = normalizeBars(more, tf).filter((b) => b.time < oldest);
    if (!more.length) { histEOF = true; histLoading = false; return; }
    let logical = null;
    try { logical = chart.timeScale().getVisibleLogicalRange(); } catch (e) { /* */ }
    const added = more.length;
    bars = normalizeBars(more.concat(bars), tf);
    series.setData(bars);
    putBarCache(barCacheKey(c, tf), bars);
    refreshTradeMarkers();
    if (logical) {
      try {
        chart.timeScale().setVisibleLogicalRange({ from: logical.from + added, to: logical.to + added });
      } catch (e) { /* */ }
    }
    histLoading = false;
    refreshDecorAfterLayout();
    /* If the user is still zoomed out against the new left edge, keep fetching. */
    try {
      const next = chart.timeScale().getVisibleLogicalRange();
      if (next) setTimeout(function () { maybeLoadOlder(next); }, 0);
    } catch (e) { /* */ }
  }

  function yAt(price) {
    if (!series || !(price > 0)) return null;
    const y = series.priceToCoordinate(price);
    return y == null ? null : y;
  }

  function fillKindLabel(kind, side) {
    if (kind === 'tp') return 'Take profit';
    if (kind === 'sl') return 'Stop loss';
    if (kind === 'liq') return 'Liquidated';
    if (kind === 'limit') return 'Limit ' + (side === 'buy' ? 'buy' : 'sell');
    if (kind === 'partial') return 'Partial close';
    if (kind === 'manual') return 'Close';
    if (kind === 'open' || kind === 'market' || kind === 'add') return side === 'buy' ? 'Buy' : 'Sell';
    return side === 'buy' ? 'Buy' : 'Sell';
  }
  function fillsFromTrade(rec, isOpenPos) {
    if (!rec) return [];
    if (Array.isArray(rec.fills) && rec.fills.length) {
      return rec.fills.filter(function (f) { return f && f.px > 0 && f.t > 0; });
    }
    const out = [];
    const openT = rec.openedAt || (isOpenPos ? rec.t : 0);
    if (rec.entry > 0 && openT > 0) {
      out.push({
        t: openT, px: rec.entry, qty: rec.qty || 0,
        side: rec.side === 'long' ? 'buy' : 'sell',
        kind: rec.typ === 'limit' ? 'limit' : 'open'
      });
    }
    if (!isOpenPos && rec.exit > 0 && rec.t > 0) {
      out.push({
        t: rec.t, px: rec.exit, qty: rec.qty || 0,
        side: rec.side === 'long' ? 'sell' : 'buy',
        kind: rec.reason || 'manual',
        pnl: rec.pnl
      });
    }
    return out;
  }
  function collectTradeFills() {
    const coin = state.coin, plat = state.platform;
    const out = [];
    function consider(rec, isOpenPos) {
      if (!rec || rec.coin !== coin) return;
      if (rec.platform && rec.platform !== plat) return;
      const list = fillsFromTrade(rec, isOpenPos);
      for (let i = 0; i < list.length; i++) out.push(list[i]);
    }
    (book.positions || []).forEach(function (p) { consider(p, true); });
    (book.history || []).forEach(function (h) { consider(h, false); });
    return out;
  }
  function groupedTradeMarks() {
    const groups = new Map();
    const known = new Set();
    (bars || []).forEach(function (b) { if (b && b.time) known.add(b.time); });
    collectTradeFills().forEach(function (f) {
      let time = bucketTime(f.t, state.tf);
      if (!time) return;
      if (!known.has(time) && bars.length) {
        const last = bars[bars.length - 1];
        if (last && time > last.time && time <= last.time + tfSeconds(state.tf)) time = last.time;
      }
      if (!known.has(time)) return;
      const side = f.side === 'buy' ? 'buy' : 'sell';
      const key = time + '|' + side;
      let g = groups.get(key);
      if (!g) {
        g = { time: time, side: side, fills: [], qty: 0, pnl: 0, hasPnl: false, id: 'tf-' + time + '-' + side };
        groups.set(key, g);
      }
      g.fills.push(f);
      if (f.qty > 0) g.qty += f.qty;
      if (f.pnl != null && isFinite(f.pnl)) { g.pnl += f.pnl; g.hasPnl = true; }
    });
    return Array.from(groups.values()).sort(function (a, b) { return a.time - b.time || (a.side === 'buy' ? -1 : 1); });
  }
  function refreshTradeMarkers() {
    if (!series) {
      tradeMarks = [];
      hideTradeTip(true);
      return;
    }
    tradeMarks = groupedTradeMarks();
    try {
      series.setMarkers(tradeMarks.map(function (g) {
        const n = g.fills.length;
        const letter = g.side === 'buy' ? 'B' : 'S';
        return {
          time: g.time,
          position: g.side === 'buy' ? 'belowBar' : 'aboveBar',
          color: g.side === 'buy' ? UP : DN,
          shape: g.side === 'buy' ? 'arrowUp' : 'arrowDown',
          text: (n > 1 ? n : '') + letter,
          size: 1,
          id: g.id
        };
      }));
    } catch (e) { /* */ }
    if (tradeTipPinned && tradeTipGroup) {
      const id = tradeTipGroup.id;
      tradeTipGroup = tradeMarks.filter(function (g) { return g.id === id; })[0] || null;
      if (!tradeTipGroup) hideTradeTip(true);
      else placeTradeTip();
    }
  }
  function tradeMarksAt(time) {
    const t = toUnixSec(time);
    if (!t) return [];
    return tradeMarks.filter(function (g) { return g.time === t; });
  }
  function tradeTipHtml(groups) {
    let html = '';
    (groups || []).forEach(function (g) {
      g.fills.forEach(function (f) {
        const side = f.side === 'buy' ? 'buy' : 'sell';
        const label = fillKindLabel(f.kind, side);
        html += '<div class="tt-row"><span class="tt-side ' + side + '">' + label + '</span>';
        if (f.px > 0) html += ' · ' + fmtPrice(f.px, true);
        if (f.qty > 0) html += ' · ' + trimFixed(f.qty, 6);
        if (f.pnl != null && isFinite(f.pnl)) {
          html += ' · <span class="tt-pnl ' + (f.pnl >= 0 ? 'up' : 'dn') + '">PnL ' + fmtUsd(f.pnl, true) + '</span>';
        }
        html += '</div>';
      });
    });
    return html;
  }
  function hideTradeTip(clearPin) {
    if (clearPin) { tradeTipPinned = false; tradeTipGroup = null; }
    const tip = $('tradeTip');
    if (tip) tip.hidden = true;
  }
  function showTradeTipGroups(groups, pin) {
    const tip = $('tradeTip');
    if (!tip) return false;
    if (!groups || !groups.length) {
      if (!tradeTipPinned || pin) hideTradeTip(!!pin);
      return false;
    }
    tip.innerHTML = tradeTipHtml(groups);
    tradeTipGroup = groups[0];
    if (pin) tradeTipPinned = true;
    tip.hidden = false;
    placeTradeTip();
    return true;
  }
  function placeTradeTip() {
    const tip = $('tradeTip');
    if (!tip || tip.hidden || !chart || !series || !tradeTipGroup) return;
    const g = tradeTipGroup;
    const x = chart.timeScale().timeToCoordinate(g.time);
    if (x == null) { tip.hidden = true; return; }
    const bar = (bars || []).filter(function (b) { return b.time === g.time; })[0];
    let y = null;
    if (g.side === 'buy') y = bar ? series.priceToCoordinate(bar.low) : null;
    else y = bar ? series.priceToCoordinate(bar.high) : null;
    if (y == null) y = 40;
    const host = $('chartWrap') || $('chart');
    const w = (host && host.clientWidth) || 0;
    const h = (host && host.clientHeight) || 0;
    let left = x;
    let top = g.side === 'buy' ? (y + 28) : (y - 8);
    if (g.side === 'buy') tip.style.transform = 'translate(-50%, 0)';
    else tip.style.transform = 'translate(-50%, -100%)';
    left = Math.max(44, Math.min(w - 44, left));
    top = Math.max(8, Math.min(h - 8, top));
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
    tip.hidden = false;
  }
  function onTradeTipCrosshair(param) {
    if (tradeTipPinned) return;
    if (!param || param.time == null || !param.point) { hideTradeTip(false); return; }
    let groups = [];
    if (param.hoveredObjectId) {
      const hit = tradeMarks.filter(function (g) { return g.id === param.hoveredObjectId; })[0];
      if (hit) groups = [hit];
    }
    if (!groups.length) groups = tradeMarksAt(param.time);
    if (!groups.length) { hideTradeTip(false); return; }
    showTradeTipGroups(groups, false);
  }
  function showTradeTipAtTime(time, pin) {
    const groups = tradeMarksAt(time);
    if (!groups.length) {
      if (pin) hideTradeTip(true);
      return false;
    }
    return showTradeTipGroups(groups, pin);
  }

  function renderOverlay() {
    const el = (typeof mcLayer === 'function' ? mcLayer('overlay') : $('chartOverlay'));
    if (!el) return;
    const lines = state.chartLines || {};
    const list = (book.positions || []).filter((p) => p.coin === state.coin);
    let html = '';
    list.forEach((p) => {
      const lc = p.side === 'long' ? UP : DN;
      const u = posPnl(p), roe = posRoe(p);
      if (lines.entry !== false && yAt(p.entry) != null) {
        const y = yAt(p.entry);
        html += '<div class="tv-row" style="top:' + y + 'px;--lc:' + lc + '">' +
          '<div class="tv-hline solid"></div>' +
          '<div class="tv-pnl' + (u < 0 ? ' neg' : '') + '">' + fmtUsd(u, true) + ' · ' + fmtPct(roe, true) +
          '<button type="button" class="tv-x" data-close="' + p.id + '" aria-label="Close position">×</button></div>' +
          '<div class="tv-lab">Entry ' + fmtPrice(p.entry) + '</div></div>';
      }
      if (lines.tp !== false && p.tp > 0 && yAt(p.tp) != null) {
        html += '<div class="tv-row" style="top:' + yAt(p.tp) + 'px;--lc:' + UP + '"><div class="tv-hline"></div><div class="tv-lab">TP ' + fmtPrice(p.tp) + '</div></div>';
      }
      if (lines.sl !== false && p.sl > 0 && yAt(p.sl) != null) {
        html += '<div class="tv-row" style="top:' + yAt(p.sl) + 'px;--lc:' + DN + '"><div class="tv-hline"></div><div class="tv-lab">SL ' + fmtPrice(p.sl) + '</div></div>';
      }
      if (lines.liq !== false && p.liq > 0 && yAt(p.liq) != null) {
        html += '<div class="tv-row" style="top:' + yAt(p.liq) + 'px;--lc:' + ORANGE + '"><div class="tv-hline"></div><div class="tv-lab liq">Liq ' + fmtPrice(p.liq) + '</div></div>';
      }
    });
    (book.pending || []).filter((o) => o.coin === state.coin).forEach((o) => {
      if (!(o.entry > 0) || yAt(o.entry) == null) return;
      const y = yAt(o.entry);
      const side = o.side === 'short' ? 'Short' : 'Long';
      const qty = trimFixed(o.qty, o.qty >= 1 ? 4 : 6);
      html += '<div class="tv-row tv-limit-row" style="top:' + y + 'px;--lc:#fff">' +
        '<div class="tv-hline tv-limit-line"></div>' +
        '<div class="tv-limit-box" data-drag-limit="' + o.id + '">Limit ' + side + ' ' + qty + ' @ ' + fmtPrice(o.entry) +
        '<button type="button" class="tv-x" data-cancel="' + o.id + '" aria-label="Cancel order">×</button></div></div>';
    });
    if (html) el.innerHTML = html;
    else if (el.innerHTML) el.innerHTML = '';
    if (!mcDecorLock && typeof paintOtherPaneDecor === 'function') paintOtherPaneDecor();
  }

  function movePending(id, price) {
    if (!(price > 0)) return;
    const o = (book.pending || []).find((p) => p.id === id);
    if (!o) return;
    o.entry = price;
    o.liq = liqPriceOf(o.side, o.entry, o.lev, o.maxLev, o.platform);
    savePaper();
    renderOverlay();
    renderPositions();
  }

  /* ——— render ——— */
  let lastAccKey = '';
  function renderAccount() {
    const eq = equity(), upnl = upnlTotal();
    const accKey = String(book.balance) + '|' + eq + '|' + upnl;
    if (accKey === lastAccKey) return;
    lastAccKey = accKey;
    const set = (id, val, cls) => {
      const el = $(id); if (!el) return;
      if (el.textContent !== val) el.textContent = val;
      if (cls != null && el.className !== cls) el.className = cls;
    };
    const pnlCls = 'bal-pnl' + (upnl > 0 ? ' up' : upnl < 0 ? ' dn' : '');
    set('hdrBal', fmtUsd(book.balance));
    set('hdrPnl', fmtUsd(upnl, true), pnlCls);
    set('deskBal', fmtUsd(book.balance));
    set('deskPnl', fmtUsd(upnl, true), pnlCls);
    set('posBal', fmtUsd(eq));
    set('availBal', fmtUsd(freeMargin()));
  }

  function renderMarkets() {
    if (isDesktop()) return;
    const list = $('mktList'); if (!list) return;
    const q = (state.mktQuery || '').trim().toLowerCase();
    const onHl = isHl();
    if (onHl) loadHlFavs();
    let html = '';
    COINS.forEach((c) => {
      if (!coinAvailable(c)) return;
      if (onHl && !isHlFav(c.id) && c.id !== state.coin) return;
      if (state.filter === 'crypto' && kindOf(c) !== 'crypto') return;
      if (state.filter === 'stock' && kindOf(c) === 'crypto') return;
      if (q && !onHl) {
        const blob = (c.name + ' ' + (NAMES[c.id] || '') + ' ' + c.id).toLowerCase();
        if (blob.indexOf(q) < 0) return;
      }
      const px = displayPx(c.id);
      const chg = dayChange[c.id];
      const max = (coinSpec(c) && coinSpec(c).max) || '';
      const on = c.id === state.coin ? ' on' : '';
      const dex = onHl && c.hl && c.hl.dex ? '<span class="dex-badge">' + c.hl.dex + '</span>' : '';
      html += '<button type="button" class="mkt-row' + on + '" data-coin="' + c.id + '">' +
        logoHtml(c.id, c.name) +
        '<div class="mkt-id"><b>' + c.name + '</b><span>' + (NAMES[c.id] || c.name) + '</span></div>' +
        '<div class="mkt-badges"><span class="lev-badge">' + max + 'x</span>' + dex + '</div>' +
        '<div class="mkt-px"><b>' + fmtPrice(px, true, c) + '</b><span class="' + chgClass(chg) + '">' + fmtChgPct(chg) + '</span></div>' +
        '</button>';
    });
    list.innerHTML = html || '<div class="pos-empty">' + (onHl ? 'No favorites yet. Search markets (Ctrl+K).' : 'No markets') + '</div>';
  }

  let markTick = { id: '', px: 0, dir: 0 };
  let headIdent = '';
  function setTextIf(el, text, cls) {
    if (!el) return;
    if (text != null && el.textContent !== text) el.textContent = text;
    if (cls != null && el.className !== cls) el.className = cls;
  }
  function renderAssetHead() {
    if (document.hidden) return;
    const c = currentCoin();
    const ident = state.platform + ':' + c.id;
    if (ident !== headIdent) {
      headIdent = ident;
      setTextIf($('assetName'), c.name);
      const logo = $('assetLogo');
      const wrap = $('assetLogoWrap');
      const fb = $('assetLogoFb');
      if (fb) setTextIf(fb, (c.name || c.id || '•').slice(0, 2).toUpperCase());
      if (logo) {
        const srcs = logoCandidates(c.id);
        let i = 0;
        if (wrap) wrap.classList.remove('no-img');
        logo.style.display = '';
        logo.alt = c.name;
        logo.onerror = function () {
          i += 1;
          if (i < srcs.length) logo.src = srcs[i];
          else if (wrap) wrap.classList.add('no-img');
        };
        const next = srcs[0] || '';
        if (logo.getAttribute('src') !== next) logo.src = next;
      }
      setTextIf($('assetLev'), levMax() + 'x');
      const xyz = $('assetXyz');
      if (xyz) {
        xyz.hidden = !(isHl() && c.hl && c.hl.dex);
        xyz.textContent = (c.hl && c.hl.dex && c.hl.dex !== 'xyz') ? c.hl.dex : 'xyz';
      }
      setTextIf($('statOracleLab'), isHl() ? 'Oracle' : 'Index');
    }
    patchAssetPrices(c);
  }
  function patchAssetPrices(c) {
    c = c || currentCoin();
    const px = displayPx(c.id);
    const chg = dayChange[c.id];
    const meta = liveMeta[c.id] || {};
    if ($('assetPx')) setTextIf($('assetPx'), fmtPrice(px, true, c), 'v ' + chgClass(chg));
    const markEl = $('statMark');
    if (markEl) {
      const mk = meta.mark > 0 ? meta.mark : 0;
      if (markTick.id !== c.id) { markTick = { id: c.id, px: mk, dir: 0 }; }
      else if (mk > 0 && markTick.px > 0) {
        if (mk > markTick.px + 1e-12) markTick.dir = 1;
        else if (mk < markTick.px - 1e-12) markTick.dir = -1;
        markTick.px = mk;
      } else if (mk > 0) markTick.px = mk;
      setTextIf(markEl, mk > 0 ? fmtPrice(mk, true, c) : '—', 'v' + (markTick.dir > 0 ? ' up' : markTick.dir < 0 ? ' dn' : ''));
    }
    const refPx = isHl() ? meta.oracle : meta.index;
    setTextIf($('statOracle'), refPx > 0 ? fmtPrice(refPx, true, c) : '—');
    const chgEl = $('assetChg');
    if (chgEl) {
      let abs = meta.changeAbs;
      if (!isFinite(abs) && meta.prevDay > 0 && px > 0) abs = px - meta.prevDay;
      const bits = [];
      const signed = fmtSignedUsdPx(abs);
      if (signed) bits.push(signed);
      bits.push(fmtChgPct(chg));
      setTextIf(chgEl, bits.join(' / '), 'v ' + chgClass(chg));
    }
    setTextIf($('statVol'), meta.volume > 0 ? fmtUsdFull(meta.volume) : '—');
    const mark = meta.mark > 0 ? meta.mark : px;
    setTextIf($('statOi'), meta.oi > 0 ? fmtUsdFull(meta.oi * (mark || 0)) : '—');
    updateTabTitle();
  }

  function posHtml(p, compact) {
    const u = posPnl(p), roe = posRoe(p);
    return '<div class="pos-item" data-open="' + p.coin + '">' +
      '<div class="pos-h"><span class="side ' + p.side + '">' + p.side.toUpperCase() + '</span><b>' + p.coin + '</b>' +
      '<span class="meta">' + (p.marginMode || 'isolated') + ' ' + p.lev + 'x</span></div>' +
      '<div class="pos-grid">' +
      '<div><span>Size</span><b>' + trimFixed(p.qty, 6) + '</b></div>' +
      '<div><span>Margin</span><b data-margin="' + p.id + '">' + fmtUsd(p.margin || 0) + '</b></div>' +
      '<div><span>Position</span><b data-notional="' + p.id + '">' + fmtUsd(posNotional(p)) + '</b></div>' +
      '<div><span>Entry</span><b>' + fmtPrice(p.entry, true) + '</b></div>' +
      '<div><span>Mark</span><b data-mark="' + p.coin + '">' + fmtPrice(displayPx(p.coin), true) + '</b></div>' +
      '<div><span>Liq</span><b>' + (p.liq ? fmtPrice(p.liq, true) : '—') + '</b></div>' +
      '<div><span>TP / SL</span><b>' + (p.tp ? fmtPrice(p.tp) : '—') + ' / ' + (p.sl ? fmtPrice(p.sl) : '—') + '</b></div>' +
      '<div><span>PnL</span><b class="' + chgClass(u) + '" data-pnl="' + p.id + '">' + fmtUsd(u, true) + ' · ' + fmtPct(roe, true) + '</b></div>' +
      '</div>' +
      '<button type="button" class="pos-close" data-close="' + p.id + '">Close position</button></div>';
  }

  function renderPosCard() {
    const el = $('posCard'); if (!el) return;
    const list = (book.positions || []).filter((p) => p.coin === state.coin);
    if (!list.length) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    el.innerHTML = list.map((p) => posHtml(p)).join('');
  }

  function reasonLabel(r) {
    return r === 'tp' ? 'Take profit' : r === 'sl' ? 'Stop loss' : r === 'liq' ? 'Liquidated' : r === 'limit' ? 'Limit' : 'Closed';
  }
  function fmtTime(t) {
    const ms = toTimeMs(t);
    if (!ms) return '—';
    try {
      return tzFormatter({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
    } catch (e) {
      return fmtAlmatyClock(ms, false);
    }
  }
  function renderBookTable() {
    const el = $('posList'); if (!el) return;
    const tab = state.bookTab || 'positions';
    document.querySelectorAll('#bookTabs [data-book]').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-book') === tab);
    });
    const title = $('screenPos') && $('screenPos').querySelector('.sec-title');
    if (title) title.textContent = tab === 'orders' ? 'Open orders' : tab === 'history' ? 'History' : 'Positions';
    if (tab === 'orders') {
      const pend = book.pending || [];
      if (!pend.length) { el.innerHTML = '<div class="pos-empty">No open orders</div>'; return; }
      el.innerHTML = '<table class="book-table"><thead><tr><th>Side</th><th>Market</th><th class="num">Limit</th><th class="num">Margin</th><th>Lev</th><th></th></tr></thead><tbody>' +
        pend.map((o) =>
          '<tr data-open="' + o.coin + '"><td class="side ' + o.side + '">' + o.side.toUpperCase() + '</td><td><b>' + o.coin + '</b></td>' +
          '<td class="num">' + fmtPrice(o.entry, true) + '</td><td class="num">' + fmtUsd(o.margin) + '</td><td>' + o.lev + 'x</td>' +
          '<td><button type="button" class="pos-close" data-cancel="' + o.id + '">Cancel</button></td></tr>'
        ).join('') + '</tbody></table>';
      return;
    }
    if (tab === 'history') {
      const hist = book.history || [];
      if (!hist.length) { el.innerHTML = '<div class="pos-empty">No history yet</div>'; return; }
      el.innerHTML = '<table class="book-table"><thead><tr><th>Time</th><th>Side</th><th>Market</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">PnL</th><th>Reason</th></tr></thead><tbody>' +
        hist.map((h) =>
          '<tr data-open="' + h.coin + '"><td>' + fmtTime(h.t) + '</td><td class="side ' + h.side + '">' + (h.side || '').toUpperCase() + '</td><td><b>' + h.coin + '</b></td>' +
          '<td class="num">' + fmtPrice(h.entry, true) + '</td><td class="num">' + fmtPrice(h.exit, true) + '</td>' +
          '<td class="num ' + chgClass(h.pnl) + '">' + fmtUsd(h.pnl, true) + '</td><td>' + reasonLabel(h.reason) + '</td></tr>'
        ).join('') + '</tbody></table>';
      return;
    }
    const list = book.positions || [];
    if (!list.length) { el.innerHTML = '<div class="pos-empty">No open positions</div>'; return; }
    el.innerHTML = '<table class="book-table"><thead><tr><th>Side</th><th>Market</th><th>Mode</th><th class="num">Size</th><th class="num">Margin</th><th class="num">Position</th><th class="num">Entry</th><th class="num">Mark</th><th class="num">Liq</th><th>TP / SL</th><th class="num">PnL</th><th></th></tr></thead><tbody>' +
      list.map((p) => {
        const u = posPnl(p), roe = posRoe(p);
        return '<tr data-open="' + p.coin + '"><td class="side ' + p.side + '">' + p.side.toUpperCase() + '</td><td><b>' + p.coin + '</b></td>' +
          '<td>' + (p.marginMode || 'isolated') + ' ' + p.lev + 'x</td>' +
          '<td class="num">' + trimFixed(p.qty, 6) + '</td>' +
          '<td class="num" data-margin="' + p.id + '">' + fmtUsd(p.margin || 0) + '</td>' +
          '<td class="num" data-notional="' + p.id + '">' + fmtUsd(posNotional(p)) + '</td>' +
          '<td class="num">' + fmtPrice(p.entry, true) + '</td>' +
          '<td class="num" data-mark="' + p.coin + '">' + fmtPrice(markOf(p.coin), true) + '</td>' +
          '<td class="num">' + (p.liq ? fmtPrice(p.liq, true) : '—') + '</td>' +
          '<td>' + (p.tp ? fmtPrice(p.tp) : '—') + ' / ' + (p.sl ? fmtPrice(p.sl) : '—') + '</td>' +
          '<td class="num ' + chgClass(u) + '" data-pnl="' + p.id + '">' + fmtUsd(u, true) + ' · ' + fmtPct(roe, true) + '</td>' +
          '<td><button type="button" class="pos-close" data-close="' + p.id + '">Close</button></td></tr>';
      }).join('') + '</tbody></table>';
  }
  function renderPositions() {
    renderPosCard();
    const el = $('posList'); if (!el) return;
    if (isDesktop()) { renderBookTable(); return; }
    const list = book.positions || [];
    const pend = book.pending || [];
    if (!list.length && !pend.length) {
      el.innerHTML = '<div class="pos-empty">No open positions</div>';
      return;
    }
    let html = list.map((p) => posHtml(p)).join('');
    if (pend.length) {
      html += pend.map((o) =>
        '<div class="pos-item"><div class="pos-h"><span class="side ' + o.side + '">' + o.side.toUpperCase() + '</span><b>' + o.coin + '</b><span class="meta">Limit ' + fmtPrice(o.entry, true) + '</span></div>' +
        '<button type="button" class="pos-close" data-cancel="' + o.id + '">Cancel order</button></div>'
      ).join('');
    }
    el.innerHTML = html;
  }
  function patchLiveUi() {
    if (document.hidden) return;
    if (mktPicker.open) {
      document.querySelectorAll('.mkt-row[data-coin]').forEach((row) => {
        const id = row.getAttribute('data-coin');
        const px = displayPx(id);
        const chg = dayChange[id];
        const b = row.querySelector('.mkt-px b');
        const c = row.querySelector('.mkt-px .chg, .mkt-px [class*="chg"]');
        if (b) b.textContent = fmtPrice(px, true);
        if (c) { c.textContent = fmtChgPct(chg); c.className = chgClass(chg); }
      });
      renderMktPicker({ keepScroll: true });
    }
    const pos = book.positions || [];
    if (pos.length) {
      document.querySelectorAll('[data-mark]').forEach((el) => {
        el.textContent = fmtPrice(markOf(el.getAttribute('data-mark')), true);
      });
      document.querySelectorAll('[data-notional]').forEach((el) => {
        const p = pos.find((x) => x.id === el.getAttribute('data-notional'));
        if (p) el.textContent = fmtUsd(posNotional(p));
      });
      document.querySelectorAll('[data-pnl]').forEach((el) => {
        const p = pos.find((x) => x.id === el.getAttribute('data-pnl'));
        if (!p) return;
        const u = posPnl(p), roe = posRoe(p);
        el.textContent = fmtUsd(u, true) + ' · ' + fmtPct(roe, true);
        el.className = (el.className || '').replace(/\b(chg|up|dn)\b/g, '').trim() + ' ' + chgClass(u);
      });
    }
    renderAccount();
  }

  function renderTf() {
    const row = $('tfRow'); if (!row) return;
    row.innerHTML = TFS.map((tf) =>
      '<button type="button" data-tf="' + tf + '"' + (tf === state.tf ? ' class="on"' : '') + '>' + TF_LABEL[tf] + '</button>'
    ).join('');
  }

  function limitsSourceNote() {
    if (!isBinance() && !isMexc()) return '';
    if (venueLimitsLive[state.platform]) return '';
    if (!venueLimitsAt) return '';
    try {
      const d = tzFormatter({ day: 'numeric', month: 'short' }).format(new Date(venueLimitsAt));
      return ' · cached ' + d;
    } catch (e) { return ' · cached'; }
  }
  function applyVenueSnapshot(snap) {
    snap = snap || (typeof window !== 'undefined' && window.TDVenueSnapshot) || null;
    if (!snap) return;
    if (snap.at) venueLimitsAt = snap.at;
    const fb = snap.fallback || {};
    function attach(plat, rows, field) {
      if (!rows) return;
      Object.keys(rows).forEach(function (id) {
        const c = COIN_BY_ID[id];
        if (!c) return;
        const src = rows[id];
        const prev = c[field] || {};
        const fallback = prev.fallback || fb[id] || prev.fallback;
        c[field] = Object.assign({}, prev, src, { fallback: fallback });
      });
    }
    attach('binance', snap.binance, 'binance');
    attach('mexc', snap.mexc, 'mexc');
    if (snap.binance) {
      Object.keys(snap.binance).forEach(function (id) {
        const br = snap.binance[id] && snap.binance[id].brackets;
        if (br && br.length) binanceBrackets[id] = br;
      });
    }
    if (snap.mexc) {
      Object.keys(snap.mexc).forEach(function (id) {
        const t = snap.mexc[id] && snap.mexc[id].tiers;
        mexcTiers[id] = t && t.length ? t : [];
      });
    }
  }
  async function refreshVenueLimits() {
    await Promise.all([refreshBinanceLimits(), refreshMexcLimits()]);
    state.lev = clampLev(state.lev);
    enforceVenueLimits({ flash: false });
    if (isMexc()) state.feePct = effectiveFeePct();
    renderOrder();
  }
  async function refreshBinanceLimits() {
    /* Brackets endpoint is the official UI API; it often has no CORS. exchangeInfo is CORS-open on www.binance.com. */
    try {
      const r = await fetch(BINANCE_API + '/exchangeInfo', { cache: 'no-store' });
      if (r.ok) {
        const j = await r.json();
        const list = j && j.symbols;
        if (Array.isArray(list)) {
          const by = {};
          list.forEach(function (s) { if (s && s.symbol) by[s.symbol] = s; });
          COINS.forEach(function (c) {
            const spec = c.binance;
            const s = spec && by[spec.symbol];
            if (!s || s.status !== 'TRADING') return;
            const fl = {};
            (s.filters || []).forEach(function (f) { fl[f.filterType] = f; });
            const lot = fl.LOT_SIZE || {}, mkt = fl.MARKET_LOT_SIZE || {}, px = fl.PRICE_FILTER || {}, mn = fl.MIN_NOTIONAL || {};
            c.binance = Object.assign({}, spec, {
              tick: parseFloat(px.tickSize) || spec.tick,
              step: parseFloat(lot.stepSize) || spec.step,
              minQty: parseFloat(lot.minQty) || spec.minQty,
              maxQty: parseFloat((mkt.maxQty != null ? mkt.maxQty : lot.maxQty)) || spec.maxQty,
              minNotional: parseFloat(mn.notional || mn.minNotional) || spec.minNotional
            });
          });
        }
      }
    } catch (e) { /* keep snapshot filters */ }
    try {
      const r = await fetch(BINANCE_BRACKET_URL, { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const list = j && j.data && j.data.brackets;
      if (!Array.isArray(list)) return;
      const by = {};
      list.forEach(function (item) { by[item.symbol] = item.riskBrackets || []; });
      COINS.forEach(function (c) {
        const rows = c.binance && by[c.binance.symbol];
        if (!rows || !rows.length) return;
        binanceBrackets[c.id] = rows.map(function (row) {
          return {
            min: row.minOpenPosLeverage,
            max: row.maxOpenPosLeverage,
            cap: Number(row.bracketNotionalCap),
            mmr: Number(row.bracketMaintenanceMarginRate),
            cum: Number(row.cumFastMaintenanceAmount || 0)
          };
        });
        const mx = Math.max.apply(null, binanceBrackets[c.id].map(function (b) { return b.max; }));
        if (mx > 0) c.binance.max = mx;
      });
      venueLimitsLive.binance = true;
    } catch (e) { /* CORS — keep official snapshot */ }
  }
  async function refreshMexcLimits() {
    try {
      const r = await fetch(MEXC_API + '/contract/detail', { cache: 'no-store' });
      if (!r.ok) return;
      const j = await r.json();
      const list = j && j.data;
      if (!Array.isArray(list)) return;
      const by = {};
      list.forEach(function (item) { if (item && item.symbol) by[item.symbol] = item; });
      COINS.forEach(function (c) {
        const spec = c.mexc;
        const it = spec && by[spec.symbol];
        if (!it) return;
        const tiers = (it.riskLimitCustom || []).map(function (t) {
          return { maxVol: +t.maxVol, mmr: +t.mmr, imr: +t.imr || 0, maxLeverage: +t.maxLeverage };
        });
        c.mexc = Object.assign({}, spec, {
          max: +it.maxLeverage || spec.max,
          contractSize: +it.contractSize || spec.contractSize,
          minVol: +it.minVol || spec.minVol,
          maxVol: +it.maxVol || spec.maxVol,
          priceUnit: +it.priceUnit || spec.priceUnit,
          volUnit: +it.volUnit || spec.volUnit,
          taker: it.takerFeeRate != null ? +it.takerFeeRate : spec.taker,
          maker: it.makerFeeRate != null ? +it.makerFeeRate : spec.maker,
          mmr: +it.maintenanceMarginRate || spec.mmr,
          tiers: tiers
        });
        mexcTiers[c.id] = tiers;
      });
      venueLimitsLive.mexc = true;
    } catch (e) { /* CORS — keep official snapshot */ }
  }

  function renderPlatform() {

    if ($('btnAster')) $('btnAster').classList.toggle('on', state.platform === 'aster');
    if ($('btnHl')) $('btnHl').classList.toggle('on', isHl());
    if ($('btnBinance')) $('btnBinance').classList.toggle('on', isBinance());
    if ($('btnMexc')) $('btnMexc').classList.toggle('on', isMexc());
  }

  function placeLevPill(max) {
    const pill = $('levPill');
    if (!pill) return;
    pill.textContent = state.lev + 'x';
    const wrap = pill.parentElement;
    const top = Number(max != null ? max : ( $('levRange') && $('levRange').max ) || levMax());
    const pct = !(top > 1) ? 0 : (state.lev - 1) / (top - 1);
    if (!wrap || wrap.clientWidth <= 0) {
      pill.style.left = (pct * 100) + '%';
      return;
    }
    /* Center on the thumb, but clamp so the bubble never clips at 1x or max. */
    const wrapW = wrap.clientWidth;
    const half = Math.max(1, (pill.offsetWidth || 36) / 2);
    const clamped = Math.max(half, Math.min(wrapW - half, pct * wrapW));
    pill.style.left = clamped + 'px';
  }
  function bindLevPillResize() {
    const wrap = $('levPill') && $('levPill').parentElement;
    if (!wrap || wrap._tdLevRo) return;
    const place = function () { placeLevPill(levMax()); };
    if (typeof ResizeObserver !== 'undefined') {
      wrap._tdLevRo = new ResizeObserver(function () { place(); });
      wrap._tdLevRo.observe(wrap);
    }
    window.addEventListener('resize', place);
  }

  function renderOrder() {
    const c = currentCoin();
    const sideWord = state.side === 'short' ? 'Short' : 'Long';
    if ($('orderTitle')) $('orderTitle').textContent = sideWord + ' ' + c.name;
    if ($('orderSub')) $('orderSub').textContent = fmtPrice(markOf(c.id), true) + ' · ' + platformName() + ' · paper';
    if ($('isoLabel')) $('isoLabel').textContent = state.marginMode === 'cross' ? 'Cross' : 'Isolated';
    if ($('typLabel')) $('typLabel').textContent = state.typ === 'limit' ? 'Limit' : 'Market';
    const lf = $('limitFld'); if (lf) lf.hidden = state.typ !== 'limit';
    if (state.typ === 'limit' && !focused.has($('limitPx'))) {
      if ($('limitPx') && state.limitPx > 0) $('limitPx').value = copyPrice(state.limitPx);
      else if ($('limitPx') && plannedEntry() > 0) $('limitPx').value = copyPrice(plannedEntry());
    }
    const amtInput = $('amtInput');
    if (amtInput && !focused.has(amtInput) && marginDraft == null) {
      amtInput.value = isFinite(state.margin) ? trimFixed(state.margin, 2) : '';
    } else if (amtInput && marginDraft != null && !focused.has(amtInput)) {
      amtInput.value = marginDraft;
    }
    const posNotional = (state.margin || 0) * state.lev;
    if ($('amtSub')) {
      const q = qty();
      const qtyBit = q > 0 ? ' · ' + trimFixed(q, q >= 1 ? 4 : 6) + ' ' + c.name : '';
      $('amtSub').textContent = 'Margin ' + fmtUsd(state.margin || 0) + ' · Position ' + fmtUsd(posNotional) + qtyBit;
    }
    if ($('amtBox')) $('amtBox').classList.toggle('on', !!state.amountOn);
    const max = levMax();
    const range = $('levRange');
    if (range) { range.max = String(max); range.value = String(state.lev); }
    placeLevPill(max);
    if ($('maxHint')) $('maxHint').textContent = 'max ' + max + 'x';
    const lim = sizeLimit();
    const over = wouldExceedLimit();
    const capTxt = !lim.available
      ? ''
      : (lim.uncapped
        ? ('No notional cap at ' + state.lev + 'x')
        : ('Max ' + fmtMaxMargin(lim.maxMargin) + ' margin · ' + fmtCap(lim.cap) + ' position at ' + state.lev + 'x' + limitsSourceNote()));
    const amtMax = $('amtMax');
    if (amtMax) {
      amtMax.textContent = !lim.available
        ? ''
        : (lim.uncapped
          ? ('No notional cap at ' + state.lev + 'x')
          : ('Max size ' + fmtCap(lim.cap) + ' at ' + state.lev + 'x'));
      amtMax.classList.toggle('warn', over);
    }
    const line = $('maxLine');
    if (line) {
      line.classList.toggle('warn', over);
      line.textContent = capTxt;
    }
    const liq = liqPrice();
    if ($('estLiq')) $('estLiq').textContent = isFinite(liq) ? fmtPrice(liq, true) : '—';
    if ($('estLiqPct')) $('estLiqPct').textContent = isFinite(liq) ? fmtPct(liqMovePct(liq), true) : '';
    const slExit = state.sl == null ? NaN : exitFromRoi(state.sl);
    const alert = $('liqAlert');
    if (alert) alert.hidden = !slBeyondLiq(slExit, liq);
    const hasTpsl = state.tp != null || state.sl != null;
    if ($('tpslPanel')) $('tpslPanel').hidden = !state.showTpsl;
    if ($('sizeTools')) $('sizeTools').hidden = !!state.showTpsl;
    if ($('btnAddTpsl')) {
      $('btnAddTpsl').hidden = !!(state.showTpsl || hasTpsl);
      $('btnAddTpsl').textContent = hasTpsl ? 'Edit TP/SL' : 'Add TP/SL +';
    }
    const sum = $('tpslSum');
    if (sum) {
      sum.hidden = !(!state.showTpsl && hasTpsl);
      if (!sum.hidden) {
        const parts = [];
        if (state.tp != null) parts.push('TP ' + fmtUsd(pnlAt(exitFromRoi(state.tp)), true) + ' (' + trimFixed(state.tp, 2) + '%)');
        if (state.sl != null) parts.push('SL ' + fmtUsd(pnlAt(exitFromRoi(state.sl)), true) + ' (' + trimFixed(state.sl, 2) + '%)');
        sum.textContent = parts.join(' · ') || 'TP / SL';
      }
    }
    renderTpslFields();
    if ($('availBal')) $('availBal').textContent = fmtUsd(freeMargin());
    const go = $('btnSubmit');
    if (go) {
      go.textContent = sideWord + ' ' + c.name;
      go.className = 'submit ' + (state.side === 'short' ? 'short' : 'long') + (over ? ' is-off' : '');
      go.disabled = !!over;
    }
    if (over) {
      const msg = venueLimitMessage();
      if (msg) err(msg);
    } else if ($('orderErr') && /venue limit|Max (position|margin|leverage)/.test($('orderErr').textContent || '')) {
      err('');
    }
    if ($('pasteTitle')) $('pasteTitle').textContent = 'Enter on ' + platformName();
    if ($('feePct') && !focused.has($('feePct'))) $('feePct').value = String(state.feePct);
    if ($('btnSideLong')) $('btnSideLong').classList.toggle('on', state.side === 'long');
    if ($('btnSideShort')) $('btnSideShort').classList.toggle('on', state.side === 'short');
  }

  function renderTpslFields() {
    const tpExit = state.tp == null ? NaN : exitFromRoi(state.tp);
    const slExit = state.sl == null ? NaN : exitFromRoi(state.sl);
    if ($('tpPrice') && !focused.has($('tpPrice'))) $('tpPrice').value = isFinite(tpExit) ? copyPrice(tpExit) : '';
    if ($('tpPct') && !focused.has($('tpPct'))) $('tpPct').value = state.tp == null ? '' : trimFixed(state.tp, 2);
    if ($('slPrice') && !focused.has($('slPrice'))) $('slPrice').value = isFinite(slExit) ? copyPrice(slExit) : '';
    if ($('slPct') && !focused.has($('slPct'))) $('slPct').value = state.sl == null ? '' : trimFixed(state.sl, 2);
    const tpPnl = isFinite(tpExit) ? pnlAt(tpExit) : NaN;
    const slPnl = isFinite(slExit) ? pnlAt(slExit) : NaN;
    if ($('tpLine')) $('tpLine').textContent = 'Gain: ' + (isFinite(tpPnl) ? fmtUsd(tpPnl, true) : '—');
    if ($('slLine')) $('slLine').textContent = 'Loss: ' + (isFinite(slPnl) ? fmtUsd(slPnl, true) : '—');
    if ($('outTp')) $('outTp').textContent = isFinite(tpExit) ? fmtPrice(tpExit, true) : '—';
    if ($('outSl')) $('outSl').textContent = isFinite(slExit) ? fmtPrice(slExit, true) : '—';
    if ($('outLiq')) $('outLiq').textContent = isFinite(liqPrice()) ? fmtPrice(liqPrice(), true) : '—';
  }

  function renderAll() {
    renderPlatform();
    renderAccount();
    renderMarkets();
    renderAssetHead();
    renderTf();
    renderPositions();
    if (!$('orderSheet').hidden || isDesktop()) renderOrder();
    renderOverlay();
    renderDrawings();
    refreshTradeMarkers();
    renderAbout();
    renderLiveSrc();
    if (isDesktop()) renderOb();
  }

  function openOrder(side) {
    state.side = side;
    state.amountOn = true;
    padFresh = true;
    state.showTpsl = !!(state.tp != null || state.sl != null);
    if (state.typ === 'limit' && !(state.limitPx > 0)) state.limitPx = plannedEntry();
    enforceVenueLimits({ flash: false });
    if (isDesktop()) {
      setRightTab('trade');
      $('orderSheet').hidden = false;
      if ($('orderScrim')) $('orderScrim').hidden = true;
    } else {
      $('orderSheet').hidden = false;
      $('orderScrim').hidden = false;
    }
    err('');
    renderOrder();
  }
  function closeOrder() {
    if (isDesktop()) {
      if ($('orderScrim')) $('orderScrim').hidden = true;
      return;
    }
    $('orderSheet').hidden = true;
    $('orderScrim').hidden = true;
  }
  function closeMinis() {
    ['isoSheet', 'typSheet', 'lineSheet', 'setSheet', 'miniScrim'].forEach((id) => { const el = $(id); if (el) el.hidden = true; });
  }
  function openMini(id) {
    closeMinis();
    $('miniScrim').hidden = false;
    $(id).hidden = false;
  }

  function bindInput(el, onCommit, { live } = {}) {
    if (!el) return;
    el.addEventListener('focus', () => focused.add(el));
    el.addEventListener('blur', () => {
      focused.delete(el);
      onCommit(el.value);
      renderOrder();
    });
    if (live) el.addEventListener('input', () => onCommit(el.value));
  }

  function setLev(v) {
    state.lev = clampLev(v);
    enforceVenueLimits({ flash: true, prefer: 'leverage' });
    saveCalc();
    renderOrder();
  }

  function commitMargin(n, { flash } = {}) {
    if (!isFinite(n) || n < 0) n = 0;
    state.margin = n;
    enforceVenueLimits({ flash: !!flash });
    marginDraft = null;
    saveCalc();
  }

  function setMarginRaw(s, { commit } = {}) {
    const raw = String(s == null ? '' : s);
    const n = parseNum(raw);
    if (raw === '' || raw === '.' || raw === '0.') {
      marginDraft = raw;
      state.margin = 0;
      if (commit) commitMargin(0, { flash: false });
      else renderOrder();
      return;
    }
    if (!isFinite(n) || n < 0) return;
    if (commit) {
      commitMargin(n, { flash: true });
      renderOrder();
      return;
    }
    marginDraft = raw;
    state.margin = n;
    renderOrder();
  }

  function padKey(k) {
    state.amountOn = true;
    state.showTpsl = false;
    let v = padFresh ? '' : (marginDraft != null ? marginDraft : String(state.margin || ''));
    padFresh = false;
    if (k === 'del') v = v.slice(0, -1);
    else if (k === '.') { if (v.indexOf('.') < 0) v = (v || '0') + '.'; }
    else v += k;
    if (v === '' || v === '.') {
      marginDraft = v;
      state.margin = 0;
      if ($('amtInput')) $('amtInput').value = v === '.' ? '0.' : '';
      if ($('amtSub')) $('amtSub').textContent = 'Margin $0.00 · Position $0.00';
      return;
    }
    setMarginRaw(v, { commit: false });
    if ($('amtInput')) $('amtInput').value = marginDraft != null ? marginDraft : v;
  }

  async function copy(kind) {
    let val = '';
    if (kind === 'tp') val = copyPrice(exitFromRoi(state.tp));
    else if (kind === 'sl') val = copyPrice(exitFromRoi(state.sl));
    else val = copyPrice(liqPrice());
    if (!val) return;
    try { await navigator.clipboard.writeText(val); toast('Copied ' + val); }
    catch (e) { toast('Could not copy'); }
  }

  function bind() {
    $('mktList').addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-coin]');
      if (row) openCoin(row.getAttribute('data-coin'));
    });
    document.querySelectorAll('#filters [data-filter]').forEach((b) => {
      b.addEventListener('click', () => {
        state.filter = b.getAttribute('data-filter');
        document.querySelectorAll('#filters [data-filter]').forEach((x) => x.classList.toggle('on', x === b));
        saveUi();
        renderMarkets();
      });
    });
    if ($('btnAster')) $('btnAster').onclick = () => setPlatform('aster');
    if ($('btnHl')) $('btnHl').onclick = () => setPlatform('hyperliquid');
    if ($('btnBinance')) $('btnBinance').onclick = () => setPlatform('binance');
    if ($('btnMexc')) $('btnMexc').onclick = () => setPlatform('mexc');
    $('btnBack').onclick = () => { setView('markets'); };
    $('btnLong').onclick = () => openOrder('long');
    $('btnShort').onclick = () => openOrder('short');
    if ($('btnSideLong')) $('btnSideLong').onclick = () => openOrder('long');
    if ($('btnSideShort')) $('btnSideShort').onclick = () => openOrder('short');
    $('btnOrderClose').onclick = closeOrder;
    $('orderScrim').onclick = closeOrder;
    if ($('btnDeskDeposit')) $('btnDeskDeposit').onclick = resetAccount;
    if ($('btnDeskGear')) $('btnDeskGear').onclick = () => openMini('setSheet');
    bindMktPicker();
    if (isDesktop()) { loadPosH(); bindPosResize(); }

    window.addEventListener('keydown', onMktPickerKeys, true);
    if ($('mktSearch')) {
      const openFromSearch = () => {
        openMktPicker({ q: $('mktSearch').value || state.mktQuery || '' });
        try { $('mktSearch').blur(); } catch (e) { /* */ }
      };
      $('mktSearch').addEventListener('focus', openFromSearch);
      $('mktSearch').addEventListener('click', openFromSearch);
      $('mktSearch').addEventListener('input', () => {
        state.mktQuery = $('mktSearch').value || '';
        if (!isHl()) renderMarkets();
        else openMktPicker({ q: state.mktQuery });
      });
      $('mktSearch').addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') { ev.preventDefault(); $('mktSearch').value = ''; state.mktQuery = ''; renderMarkets(); $('mktSearch').blur(); }
        if (ev.key === 'Enter') {
          ev.preventDefault();
          openFromSearch();
        }
      });
    }
    if ($('deskRightTabs')) $('deskRightTabs').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-rtab]');
      if (b) setRightTab(b.getAttribute('data-rtab'));
    });
    if ($('bookTabs')) $('bookTabs').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-book]');
      if (b) setBookTab(b.getAttribute('data-book'));
    });
    if ($('assetTabs')) $('assetTabs').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-atab="about"]');
      if (b) toggleAbout();
    });
    if ($('btnAbout')) $('btnAbout').addEventListener('click', (ev) => { ev.preventDefault(); toggleAbout(); });
    if ($('btnAssetSym')) $('btnAssetSym').addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); openMktPicker(); });
    if ($('obTabs')) $('obTabs').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-obtab]');
      if (!b) return;
      obTab = b.getAttribute('data-obtab') || 'book';
      $('obTabs').querySelectorAll('[data-obtab]').forEach((x) => x.classList.toggle('on', x.getAttribute('data-obtab') === obTab));
      renderOb();
    });
    if ($('obGroup')) $('obGroup').addEventListener('change', () => {
      obGroup = parseFloat($('obGroup').value) || 0;
      renderOb();
    });
    if ($('deskBook')) $('deskBook').addEventListener('click', (ev) => {
      const row = ev.target.closest('[data-ob-px]');
      if (row) useObPrice(parseFloat(row.getAttribute('data-ob-px')));
    });
    $('btnIso').onclick = () => openMini('isoSheet');
    $('btnTyp').onclick = () => openMini('typSheet');
    $('btnChartGear').onclick = () => {
      ['entry', 'tp', 'sl', 'liq'].forEach((k) => {
        const box = $('line' + k.charAt(0).toUpperCase() + k.slice(1));
        if (box) box.checked = state.chartLines[k] !== false;
      });
      openMini('lineSheet');
    };
    $('btnGear').onclick = () => openMini('setSheet');
    $('btnDeposit').onclick = resetAccount;
    $('miniScrim').onclick = closeMinis;
    $('isoSheet').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-mm]');
      if (!b) return;
      state.marginMode = b.getAttribute('data-mm');
      saveUi(); closeMinis(); renderOrder();
    });
    $('typSheet').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-typ]');
      if (!b) return;
      state.typ = b.getAttribute('data-typ');
      if (state.typ === 'limit' && !(state.limitPx > 0)) state.limitPx = plannedEntry();
      saveUi(); closeMinis(); renderOrder();
    });
    $('btnLineDone').onclick = () => {
      state.chartLines = {
        entry: $('lineEntry').checked, tp: $('lineTp').checked,
        sl: $('lineSl').checked, liq: $('lineLiq').checked
      };
      saveUi(); closeMinis(); renderOverlay();
    };
    $('btnSetDone').onclick = closeMinis;
    bindInput($('feePct'), (v) => {
      const n = parseNum(v);
      if (!isFinite(n) || n < 0) return;
      state.feePct = n;
      state.fees[state.platform] = n;
      saveCalc();
    }, { live: true });

    function revealAmountPad() {
      state.amountOn = true;
      state.showTpsl = false;
      padFresh = true;
      renderOrder();
    }
    $('amtBox').addEventListener('click', (ev) => {
      revealAmountPad();
      const inp = $('amtInput');
      if (!inp) return;
      if (ev.target !== inp) inp.focus();
      try { inp.select(); } catch (e) { /* */ }
    });
    bindInput($('amtInput'), (v) => {
      setMarginRaw(v, { commit: !focused.has($('amtInput')) });
    }, { live: true });
    if ($('amtInput')) {
      $('amtInput').addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          $('amtInput').blur();
          if (isDesktop()) placeOrder();
        }
      });
      const origCommit = $('amtInput').onblur;
      $('amtInput').addEventListener('focus', () => {
        state.amountOn = true;
        state.showTpsl = false;
        padFresh = true;
        renderOrder();
        try { $('amtInput').select(); } catch (e) { /* */ }
      });
    }
    $('levRange').addEventListener('input', () => setLev($('levRange').value));
    bindLevPillResize();
    $('btnAddTpsl').onclick = () => { state.showTpsl = true; state.amountOn = false; renderOrder(); };
    $('btnSaveTpsl').onclick = () => { state.showTpsl = false; state.amountOn = true; saveCalc(); renderOrder(); };
    if ($('tpslSum')) $('tpslSum').onclick = () => { state.showTpsl = true; state.amountOn = false; renderOrder(); };
    $('clearTp').onclick = () => { state.tp = null; saveCalc(); renderOrder(); };
    $('clearSl').onclick = () => { state.sl = null; saveCalc(); renderOrder(); };
    bindInput($('tpPrice'), (v) => {
      if (!String(v).trim()) { state.tp = null; saveCalc(); return; }
      const n = parseNum(v);
      if (!isFinite(n) || !validBase()) return;
      const roi = pnlAt(n) / state.margin * 100;
      if (isFinite(roi)) state.tp = roi;
      saveCalc();
    }, { live: true });
    bindInput($('tpPct'), (v) => {
      if (!String(v).trim()) { state.tp = null; saveCalc(); return; }
      const n = parseNum(v);
      if (!isFinite(n)) return;
      state.tp = n;
      saveCalc();
    }, { live: true });
    bindInput($('slPrice'), (v) => {
      if (!String(v).trim()) { state.sl = null; saveCalc(); return; }
      const n = parseNum(v);
      if (!isFinite(n) || !validBase()) return;
      const roi = pnlAt(n) / state.margin * 100;
      if (isFinite(roi)) state.sl = roi;
      saveCalc();
    }, { live: true });
    bindInput($('slPct'), (v) => {
      if (!String(v).trim()) { state.sl = null; saveCalc(); return; }
      const n = parseNum(v);
      if (!isFinite(n)) return;
      state.sl = n;
      saveCalc();
    }, { live: true });
    bindInput($('limitPx'), (v) => {
      const n = parseNum(v);
      if (n > 0) state.limitPx = n;
      saveCalc();
    }, { live: true });

    const tpChips = $('tpChips');
    TP_CHIPS.forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '+' + n + '%';
      b.onclick = () => { state.tp = n; saveCalc(); renderOrder(); };
      tpChips.appendChild(b);
    });
    const slChips = $('slChips');
    SL_CHIPS.forEach((n) => {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = n + '%';
      b.onclick = () => { state.sl = n; saveCalc(); renderOrder(); };
      slChips.appendChild(b);
    });
    $('copyTp').onclick = () => copy('tp');
    $('copySl').onclick = () => copy('sl');
    $('copyLiq').onclick = () => copy('liq');

    $('pcts').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-pct]');
      if (!b) return;
      const pct = +b.getAttribute('data-pct') / 100;
      let cap = marginCap();
      state.amountOn = true;
      state.showTpsl = false;
      commitMargin(Math.floor(cap * pct * 100) / 100, { flash: false });
      padFresh = true;
      renderOrder();
    });
    $('pad').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-key]');
      if (b) padKey(b.getAttribute('data-key'));
    });
    $('btnSubmit').onclick = placeOrder;

    $('tfRow').addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-tf]');
      if (!b) return;
      state.tf = b.getAttribute('data-tf');
      saveUi();
      renderTf();
      if (typeof onMcTfChange === 'function') onMcTfChange(state.tf);
      loadChart();
    });

    document.addEventListener('click', (ev) => {
      const cl = ev.target.closest && ev.target.closest('[data-close]');
      if (cl) { closePosition(cl.getAttribute('data-close'), 'manual'); ev.stopPropagation(); return; }
      const can = ev.target.closest && ev.target.closest('[data-cancel]');
      if (can) {
        book.pending = book.pending.filter((p) => p.id !== can.getAttribute('data-cancel'));
        savePaper(); toast('Order canceled'); renderAll(); ev.stopPropagation(); return;
      }
      const open = ev.target.closest && ev.target.closest('[data-open]');
      if (open && ev.target.closest('[data-close]')) return;
      if (open) openCoin(open.getAttribute('data-open'));
    });

    document.querySelectorAll('#tabbar [data-view]').forEach((b) => {
      b.addEventListener('click', () => {
        const v = b.getAttribute('data-view');
        if (v === 'asset' && !state.coin) setView('markets');
        else setView(v);
        if (v === 'asset') loadChart();
      });
    });

    window.addEventListener('resize', () => { syncDesktopLayout(); sizeChart(); placeLevPill(levMax()); });
    if (DESK_MQ.addEventListener) DESK_MQ.addEventListener('change', syncDesktopLayout);
    else if (DESK_MQ.addListener) DESK_MQ.addListener(syncDesktopLayout);
    window.addEventListener('keydown', (ev) => {
      if (!isDesktop()) return;
      const tag = ((ev.target && ev.target.tagName) || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable);
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeMinis();
        clearCrosshair();
        hideTradeTip(true);
        if (measure) { measure = null; }
        pendingTrend = null;
        selectedDraw = null;
        if (state.view === 'info') {
          setView(state.coin ? 'asset' : 'markets');
          if (typing && ev.target && ev.target.blur) ev.target.blur();
          return;
        }
        if (drawTool !== 'cursor') setDrawTool('cursor');
        else renderDrawings();
        if (typing && ev.target && ev.target.blur) ev.target.blur();
        return;
      }
      if (ev.key === '/' && !typing && !ev.metaKey && !ev.ctrlKey) {
        ev.preventDefault();
        if ($('mktSearch')) $('mktSearch').focus();
        return;
      }
      if (!typing && (ev.ctrlKey || ev.metaKey) && ev.code === 'KeyZ' && !ev.shiftKey && !ev.altKey) {
        ev.preventDefault();
        undoDraw();
        return;
      }
      if (ev.key === 'Shift' && !typing) {
        if (isDesktop()) setChartInteractive(false);
      }
      if (typing || ev.metaKey || ev.ctrlKey) return;
      if ((ev.key === 'v' || ev.key === 'V' || ev.code === 'KeyV') && !ev.altKey) {
        ev.preventDefault();
        measure = null;
        pendingTrend = null;
        setDrawTool('cursor');
        return;
      }
      if (ev.altKey && !ev.shiftKey) {
        if (ev.code === 'KeyH') { ev.preventDefault(); setDrawTool('hline'); }
        else if (ev.code === 'KeyT') { ev.preventDefault(); setDrawTool('trend'); }
        else if (ev.code === 'KeyC') { ev.preventDefault(); clearAllDraws(); }
        else if (ev.code === 'KeyM') { ev.preventDefault(); setDrawTool('measure'); }
        return;
      }
      if (ev.altKey) return;
      if ((ev.key === 'Delete' || ev.key === 'Backspace') && selectedDraw) {
        ev.preventDefault();
        deleteSelectedDraw();
        return;
      }
      if (ev.key === 'l' || ev.key === 'L') openOrder('long');
      else if (ev.key === 's' || ev.key === 'S') openOrder('short');
      else if (ev.key === 'c' || ev.key === 'C') setRightTab(state.rightTab === 'calc' ? 'trade' : 'calc');
    });
    window.addEventListener('keyup', (ev) => {
      if (!isDesktop() || ev.key !== 'Shift') return;
      const tag = ((ev.target && ev.target.tagName) || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable);
      if (typing) return;
      if (measure && measure.live) return;
      if (drawTool !== 'cursor') return;
      restoreChartInteractive();
    });
  }

  function syncDesktopLayout() {
    const desk = isDesktop();
    document.body.classList.toggle('is-desk', desk);
    setAboutOpen(false);
    if (desk) {
      if ($('orderScrim')) $('orderScrim').hidden = true;
      setRightTab(state.rightTab || 'trade');
      const tools = $('chartTools');
      if (tools) tools.classList.remove('collapsed');
      requestAnimationFrame(() => { sizeChart(); renderOverlay(); renderDrawings(); renderPositions(); });
      if (!chart) loadChart();
      else sizeChart();
    } else {
      const dock = $('deskRight');
      if (dock) dock.classList.remove('calc-on');
      if ($('orderSheet') && state.view !== 'calc') {
        /* keep sheet closed when returning to the phone layout unless it was mid-ticket */
        if ($('orderScrim') && $('orderScrim').hidden) $('orderSheet').hidden = true;
      }
      const map = { markets: 'screenMarkets', asset: 'screenAsset', positions: 'screenPos', calc: 'screenCalc', info: 'screenInfo' };
      ['markets', 'asset', 'positions', 'calc', 'info'].forEach((v) => {
        const el = $(map[v]);
        if (el) el.classList.toggle('on', v === state.view);
      });
      renderPositions();
    }
  }


  async function fetchBinancePrice(symbol) {
    if (!symbol) return null;
    try {
      const r = await fetch(BINANCE_API + '/premiumIndex?symbol=' + encodeURIComponent(symbol), { cache: 'no-store' });
      if (!r.ok) return null;
      const j = await r.json();
      const mark = parseFloat(j.markPrice), indexPx = parseFloat(j.indexPrice);
      const trade = mark > 0 ? mark : indexPx;
      const extra = {};
      if (mark > 0) extra.mark = mark;
      if (indexPx > 0) extra.index = indexPx;
      if (trade > 0) { extra.trade = trade; extra.px = trade; }
      const nft = parseFloat(j.nextFundingTime);
      const fund = parseFloat(j.lastFundingRate);
      if (nft > 0) extra.nextFunding = nft;
      if (isFinite(fund)) extra.funding = fund;
      return extra;
    } catch (e) { return null; }
  }
  async function refreshBinanceStats(symbol, id) {
    if (!symbol) return;
    try {
      const [oiR, hrR] = await Promise.all([
        fetch(BINANCE_API + '/openInterest?symbol=' + encodeURIComponent(symbol), { cache: 'no-store' }),
        fetch(BINANCE_API + '/ticker/24hr?symbol=' + encodeURIComponent(symbol), { cache: 'no-store' })
      ]);
      const extra = {};
      if (oiR && oiR.ok) {
        const j = await oiR.json();
        const oi = parseFloat(j.openInterest);
        if (oi > 0) extra.oi = oi;
      }
      if (hrR && hrR.ok) {
        const j = await hrR.json();
        const vol = parseFloat(j.quoteVolume);
        const prev = parseFloat(j.prevClosePrice || j.openPrice);
        const last = parseFloat(j.lastPrice);
        if (vol > 0) extra.volume = vol;
        if (prev > 0 && last > 0) dayChange[id || state.coin] = ((last / prev) - 1) * 100;
      }
      if (Object.keys(extra).length) setMeta(id || state.coin, extra);
    } catch (e) { /* */ }
  }
  async function fetchMexcPrice(symbol) {
    if (!symbol) return null;
    try {
      const r = await fetch(MEXC_API + '/contract/ticker?symbol=' + encodeURIComponent(symbol), { cache: 'no-store' });
      if (!r.ok) return null;
      const j = await r.json();
      const d = (j && j.data) || j;
      const row = Array.isArray(d) ? d[0] : d;
      if (!row) return null;
      const last = parseFloat(row.lastPrice || row.last);
      const fair = parseFloat(row.fairPrice || row.fair);
      const indexPx = parseFloat(row.indexPrice || row.index);
      const extra = {};
      if (fair > 0) extra.mark = fair;
      if (indexPx > 0) extra.index = indexPx;
      if (last > 0) { extra.trade = last; extra.px = last; }
      else if (fair > 0) { extra.trade = fair; extra.px = fair; }
      const fund = parseFloat(row.fundingRate);
      const nft = parseFloat(row.nextSettleTime || row.timestamp);
      if (isFinite(fund)) extra.funding = fund;
      if (nft > 0) extra.nextFunding = nft;
      const vol = parseFloat(row.amount24 || row.volume24);
      if (vol > 0) extra.volume = vol;
      return extra;
    } catch (e) { return null; }
  }
  async function fetchBinanceKlines(symbol, tf, endMs, limit, signal) {
    const interval = tf === '1d' ? '1d' : tf;
    let url = BINANCE_API + '/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + interval + '&limit=' + (limit || 1500);
    if (endMs) url += '&endTime=' + Math.floor(endMs);
    const r = await fetch(url, { cache: 'no-store', signal: signal || undefined });
    if (!r.ok) throw new Error('klines ' + r.status);
    const raw = await r.json();
    const list = (Array.isArray(raw) ? raw : []).map((row) => ({
      time: toUnixSec(row[0]), open: +row[1], high: +row[2], low: +row[3], close: +row[4],
      vol: +row[5] || 0, quote: +row[7] || 0
    }));
    return normalizeBars(list, tf);
  }

  let binancePollTimer = 0, mexcPingTimer = 0;
  function stopBinancePoll() {
    if (binancePollTimer) { clearInterval(binancePollTimer); binancePollTimer = 0; }
  }
  function startBinancePoll() {
    stopBinancePoll();
    const tick = async function () {
      if (!isBinance()) { stopBinancePoll(); return; }
      const c = currentCoin();
      const sym = c.binance && c.binance.symbol;
      if (!sym) return;
      const got = await fetchBinancePrice(sym);
      if (got) {
        setMeta(c.id, got);
        const px = got.trade || got.mark;
        if (px > 0) applyTradeTick(px, 'binance');
        renderAssetHead();
      }
    };
    tick();
    binancePollTimer = setInterval(tick, 1500);
  }
  function openBinanceWs() {
    const c = currentCoin();
    const sym = (c.binance && c.binance.symbol || '').toLowerCase();
    if (!sym) return;
    const tf = state.tf === '1d' ? '1d' : state.tf;
    const streams = '!markPrice@arr@1s/' + sym + '@markPrice@1s/' + sym + '@aggTrade/' + sym + '@kline_' + tf + '/' + sym + '@depth20@100ms';
    const url = BINANCE_WS + '?streams=' + streams;
    wsKind = 'binance';
    try {
      ws = new WebSocket(url);
      ws.onopen = function () { wsRetry = 0; stopBinancePoll(); };
      ws.onmessage = function (ev) {
        try { handleBinanceMessage(JSON.parse(ev.data)); } catch (e) { /* */ }
      };
      ws.onclose = function () {
        if (wsKind === 'binance') {
          ws = null;
          startBinancePoll();
          wsBackoff();
        }
      };
      ws.onerror = function () { try { ws.close(); } catch (e) { /* */ } };
    } catch (e) {
      ws = null;
      startBinancePoll();
      wsBackoff();
    }
  }
  function handleBinanceMessage(msg) {
    if (document.hidden || !isBinance()) return;
    const d = msg.data || msg;
    if (!d) return;
    if (Array.isArray(d)) {
      ingestMarkArray(d, binanceBySym);
      return;
    }
    const type = d.e;
    if (d.s && !sameBinanceSym(d.s)) return;
    if (type === 'markPriceUpdate' || (d.s && d.p && d.i && !d.k && !d.a && d.e !== 'aggTrade' && type !== 'depthUpdate')) {
      const px = parseFloat(d.p || d.markPrice);
      const extra = {};
      const fund = parseFloat(d.r);
      const indexPx = parseFloat(d.i);
      const nft = parseFloat(d.T);
      if (isFinite(fund)) extra.funding = fund;
      if (indexPx > 0) extra.index = indexPx;
      if (nft > 0) extra.nextFunding = nft;
      if (px > 0) extra.mark = px;
      setMeta(state.coin, extra);
      scheduleHead();
    }
    if (type === 'aggTrade') {
      const px = parseFloat(d.p);
      const sz = parseFloat(d.q);
      if (px > 0) applyTradeTick(px, 'binance');
      if (px > 0 && sz > 0) pushTape(px, sz, d.m ? 'sell' : 'buy', d.T);
    }
    if (type === 'kline' && d.k) {
      if (d.k.s && !sameBinanceSym(d.k.s)) return;
      const k = d.k;
      const bar = normalizeBars([{ time: toUnixSec(k.t), open: +k.o, high: +k.h, low: +k.l, close: +k.c, vol: +k.v || 0, quote: +k.q || 0 }], state.tf)[0];
      if (bar) {
        applyOfficialBar(bar);
        applyTradeTick(bar.close, 'binance');
      }
    }
    if (type === 'depthUpdate' || d.b || d.a || d.bids || d.asks) {
      applyL2FromAster(d);
    }
  }
  function openMexcWs() {
    const c = currentCoin();
    const sym = c.mexc && c.mexc.symbol;
    if (!sym) return;
    wsKind = 'mexc';
    try {
      ws = new WebSocket(MEXC_WS);
      ws.onopen = function () {
        wsRetry = 0;
        const send = function (obj) { try { ws.send(JSON.stringify(obj)); } catch (e) { /* */ } };
        send({ method: 'sub.ticker', param: { symbol: sym } });
        send({ method: 'sub.deal', param: { symbol: sym } });
        send({ method: 'sub.depth', param: { symbol: sym } });
        if (mexcPingTimer) clearInterval(mexcPingTimer);
        mexcPingTimer = setInterval(function () {
          if (ws && ws.readyState === 1 && wsKind === 'mexc') send({ method: 'ping' });
        }, 15000);
      };
      ws.onmessage = function (ev) {
        try { handleMexcMessage(JSON.parse(ev.data), sym); } catch (e) { /* */ }
      };
      ws.onclose = function () {
        if (mexcPingTimer) { clearInterval(mexcPingTimer); mexcPingTimer = 0; }
        if (wsKind === 'mexc') { ws = null; wsBackoff(); }
      };
      ws.onerror = function () { try { ws.close(); } catch (e) { /* */ } };
    } catch (e) { ws = null; wsBackoff(); }
  }
  function handleMexcMessage(msg, sym) {
    if (document.hidden || !isMexc() || !msg) return;
    const ch = msg.channel || msg.method || '';
    const d = msg.data || msg;
    if (ch.indexOf('ticker') >= 0 || (d && (d.lastPrice || d.fairPrice) && d.symbol)) {
      if (d.symbol && !sameMexcSym(d.symbol)) return;
      const last = parseFloat(d.lastPrice || d.last);
      const fair = parseFloat(d.fairPrice || d.fair);
      const indexPx = parseFloat(d.indexPrice);
      const extra = {};
      if (fair > 0) extra.mark = fair;
      if (indexPx > 0) extra.index = indexPx;
      if (last > 0) { extra.trade = last; extra.px = last; }
      const fund = parseFloat(d.fundingRate);
      const nft = parseFloat(d.nextSettleTime);
      if (isFinite(fund)) extra.funding = fund;
      if (nft > 0) extra.nextFunding = nft;
      const vol = parseFloat(d.amount24 || d.volume24);
      if (vol > 0) extra.volume = vol;
      setMeta(state.coin, extra);
      if (last > 0) applyTradeTick(last, 'mexc');
      else scheduleHead();
      return;
    }
    if (ch.indexOf('deal') >= 0) {
      const list = Array.isArray(d) ? d : (d && d.deals) || (d ? [d] : []);
      list.forEach(function (t) {
        const px = parseFloat(t.p || t.price);
        const sz = parseFloat(t.v || t.volume || t.q);
        const side = (t.T === 1 || t.side === 1 || t.side === 'buy') ? 'buy' : 'sell';
        if (px > 0) applyTradeTick(px, 'mexc');
        if (px > 0 && sz > 0) pushTape(px, sz, side, t.t || Date.now());
      });
      return;
    }
    if (ch.indexOf('depth') >= 0) {
      const bids = d.bids || d.asks && d.bids;
      applyL2FromMexc(d);
    }
  }
  function applyL2FromMexc(d) {
    if (!d) return;
    const bids = (d.bids || d.b || []).map(function (x) {
      return Array.isArray(x) ? { px: +x[0], sz: +x[1] } : { px: +(x.p || x.price), sz: +(x.v || x.q || x.vol) };
    }).filter(function (x) { return x.px > 0 && x.sz > 0; });
    const asks = (d.asks || d.a || []).map(function (x) {
      return Array.isArray(x) ? { px: +x[0], sz: +x[1] } : { px: +(x.p || x.price), sz: +(x.v || x.q || x.vol) };
    }).filter(function (x) { return x.px > 0 && x.sz > 0; });
    if (!bids.length && !asks.length) return;
    /* reuse the same book renderer as Aster if it expects {b,a} arrays */
    applyL2FromAster({ b: (d.bids || d.b || []), a: (d.asks || d.a || []) });
  }

  function useAsterChart(c) {

    c = c || currentCoin();
    return state.platform === 'aster' && !!(c && c.aster && c.aster.symbol);
  }
  function useBinanceChart(c) {
    c = c || currentCoin();
    return state.platform === 'binance' && !!(c && c.binance && c.binance.symbol);
  }
  function useMexcChart() { return false; }
  function chartEmptyMsg(c, err) {
    if (isMexc()) return 'MEXC charts are unavailable in the browser — their API blocks CORS. Leverage and limits still come from MEXC\'s public contract data.';
    if (useBinanceChart(c)) return 'No candles from Binance';
    if (useAsterChart(c)) return 'No candles from Aster';
    return 'No candles from Hyperliquid';
  }
  function wsIsLive() {
    return !!(ws && ws.readyState === 1 && lastTickAt && (Date.now() - lastTickAt) < 5000);
  }
  function renderLiveSrc() {
    const el = $('liveSrc');
    const lbl = $('liveSrcLbl');
    if (!el || !lbl) return;
    const src = isBinance() ? 'Binance' : isMexc() ? 'MEXC' : useAsterChart() ? 'Aster' : 'HL';
    lbl.textContent = src;
    const age = lastTickAt ? (Date.now() - lastTickAt) : 1e9;
    const connected = !!(ws && ws.readyState === 1);
    el.className = 'live-src' + (age < 2500 ? ' on' : connected || age < 8000 ? ' stale' : ' off');
  }

  async function fetchHlKlines(coin, tf, startMs, endMs, signal) {
    if (!coin) return [];
    const end = endMs || Date.now();
    const start = startMs || (end - (TF_MS[tf] || 60e3) * HL_CANDLE_CAP);
    const raw = await hlInfo({ type: 'candleSnapshot', req: { coin: coin, interval: tf, startTime: start, endTime: end } }, signal);
    return normalizeBars(raw, tf);
  }

  async function fetchAsterKlines(symbol, tf, endMs, limit, signal) {
    const interval = tf === '1d' ? '1d' : tf;
    let url = ASTER_API + '/klines?symbol=' + encodeURIComponent(symbol) + '&interval=' + interval + '&limit=' + (limit || ASTER_KLINE_LIMIT);
    if (endMs) url += '&endTime=' + Math.floor(endMs);
    const r = await fetch(url, { cache: 'no-store', signal: signal || undefined });
    if (!r.ok) throw new Error('klines ' + r.status);
    const raw = await r.json();
    const list = (Array.isArray(raw) ? raw : []).map((row) => ({
      time: toUnixSec(row[0]), open: +row[1], high: +row[2], low: +row[3], close: +row[4],
      vol: +row[5] || 0, quote: +row[7] || 0
    }));
    return normalizeBars(list, tf);
  }

  function closeLiveWs() {
    stopBinancePoll();
    if (mexcPingTimer) { clearInterval(mexcPingTimer); mexcPingTimer = 0; }
    if (ws) {
      try {
        ws.onmessage = null;
        ws.onopen = null;
        ws.onclose = null;
        ws.onerror = null;
        ws.close();
      } catch (e) { /* */ }
      ws = null;
    }
    wsKey = '';
    wsCoin = '';
  }

  function liveWantKey() {
    const c = currentCoin();
    if (useBinanceChart(c)) return 'binance:' + c.binance.symbol + ':' + state.tf;
    if (isMexc() && c.mexc && c.mexc.symbol) return 'mexc:' + c.mexc.symbol + ':' + state.tf;
    if (useAsterChart(c)) return 'aster:' + c.aster.symbol + ':' + state.tf;
    return 'hl:' + ((c.hl && c.hl.coin) || '') + ':' + state.tf;
  }

  function subscribeLive() {
    const key = liveWantKey();
    if (ws && wsKey === key && ws.readyState === 1) return;
    closeLiveWs();
    wsKey = key;
    wsCoin = key;
    wsTf = state.tf;
    if (key.startsWith('binance:')) openBinanceWs();
    else if (key.startsWith('mexc:')) openMexcWs();
    else if (key.startsWith('aster:')) openAsterWs();
    else openHlWs();
  }

  function wsBackoff() {
    wsRetry = Math.min(8, (wsRetry || 0) + 1);
    const ms = Math.min(10000, 600 * Math.pow(2, wsRetry - 1));
    setTimeout(() => {
      if (liveWantKey() === wsKey) subscribeLive();
    }, ms);
  }

  function openHlWs() {
    const c = currentCoin();
    const coin = c.hl && c.hl.coin;
    if (!coin) return;
    wsKind = 'hl';
    try {
      ws = new WebSocket(HL_WS);
      ws.onopen = function () {
        wsRetry = 0;
        const subs = [
          { type: 'candle', coin: coin, interval: state.tf },
          { type: 'trades', coin: coin },
          { type: 'l2Book', coin: coin },
          { type: 'allMids' },
          { type: 'allMids', dex: 'xyz' },
          { type: 'activeAssetCtx', coin: coin }
        ];
        if (c.hl.dex && c.hl.dex !== 'xyz') subs.push({ type: 'allMids', dex: c.hl.dex });
        if (c.hl.dex) subs.push({ type: 'activeAssetCtx', coin: coin, dex: c.hl.dex });
        subs.forEach((subscription) => {
          try { ws.send(JSON.stringify({ method: 'subscribe', subscription: subscription })); } catch (e) { /* */ }
        });
        mcExtraSubs = [];
        if (typeof subscribeMcExtras === 'function') subscribeMcExtras();
      };
      ws.onmessage = function (ev) {
        try { handleHlMessage(JSON.parse(ev.data), coin); } catch (e) { /* */ }
      };
      ws.onclose = function () { if (wsKind === 'hl') { ws = null; wsBackoff(); } };
      ws.onerror = function () { try { ws.close(); } catch (e) { /* */ } };
    } catch (e) { ws = null; wsBackoff(); }
  }

  function openAsterWs() {
    const c = currentCoin();
    const sym = (c.aster && c.aster.symbol || '').toLowerCase();
    if (!sym) return;
    const tf = state.tf === '1d' ? '1d' : state.tf;
    const streams = '!markPrice@arr@1s/' + sym + '@markPrice@1s/' + sym + '@aggTrade/' + sym + '@kline_' + tf + '/' + sym + '@depth20@100ms';
    const url = 'wss://fstream.asterdex.com/stream?streams=' + streams;
    wsKind = 'aster';
    try {
      ws = new WebSocket(url);
      ws.onopen = function () { wsRetry = 0; };
      ws.onmessage = function (ev) {
        try { handleAsterMessage(JSON.parse(ev.data)); } catch (e) { /* */ }
      };
      ws.onclose = function () { if (wsKind === 'aster') { ws = null; wsBackoff(); } };
      ws.onerror = function () { try { ws.close(); } catch (e) { /* */ } };
    } catch (e) { ws = null; wsBackoff(); }
  }

  function handleHlMessage(msg, coin) {
    if (document.hidden || isHl() === false) return;
    const ch = msg.channel || msg.type;
    const d = msg.data;
    if (!d) return;
    if (ch === 'candle') {
      const msgCoin = d.s || d.coin || coin;
      const interval = d.i || d.interval || state.tf;
      const bar = parseBar(d, interval);
      if (bar) {
        const forActive = (!msgCoin || sameHlCoin(msgCoin)) && interval === state.tf;
        if (forActive) {
          applyOfficialBar(bar);
          applyTradeTick(bar.close, 'hl');
        }
        if (typeof routeCandleToPanes === 'function') routeCandleToPanes(bar, msgCoin, interval, 'hyperliquid');
      }
      return;
    }
    if (coin && !sameHlCoin(coin) && ch !== 'allMids') return;
    if (ch === 'trades') {
      const list = Array.isArray(d) ? d : [d];
      list.forEach((t) => applyHlTrade(t));
    } else if (ch === 'l2Book') {
      applyL2FromHl(d);
    } else if (ch === 'allMids' || d.mids) {
      const mids = d.mids || d;
      applyMids(mids);
      const px = midForCoin(mids, currentCoin());
      if (px > 0) {
        setMeta(state.coin, { mid: px, px: (metaOf(state.coin).trade > 0 ? metaOf(state.coin).px : px) });
        if (!(state.livePrice > 0)) state.livePrice = px;
        scheduleHead();
      }
    } else if (ch === 'activeAssetCtx') {
      const ctx = d.ctx || d;
      const mark = parseFloat(ctx.markPx);
      const mid = parseFloat(ctx.midPx);
      const oracle = parseFloat(ctx.oraclePx);
      const prev = parseFloat(ctx.prevDayPx);
      const extra = {};
      if (mark > 0) extra.mark = mark;
      if (mid > 0) extra.mid = mid;
      if (oracle > 0) extra.oracle = oracle;
      if (prev > 0) extra.prevDay = prev;
      const fund = parseFloat(ctx.funding);
      const oi = parseFloat(ctx.openInterest);
      const vol = parseFloat(ctx.dayNtlVlm);
      if (isFinite(fund)) extra.funding = fund;
      if (oi > 0) extra.oi = oi;
      if (vol > 0) extra.volume = vol;
      setMeta(state.coin, extra);
      if (prev > 0 && (mark > 0 || mid > 0)) {
        const last = (mid > 0 ? mid : mark);
        dayChange[state.coin] = ((last / prev) - 1) * 100;
      }
      scheduleHead();
    }
  }

  function midForCoin(mids, c) {
    if (!mids || !c || !c.hl) return 0;
    const raw = c.hl.coin;
    const short = raw.replace(/^xyz:/, '');
    const v = mids[raw] || mids[short] || mids['xyz:' + short];
    const n = parseFloat(v);
    return n > 0 ? n : 0;
  }

  let asterBySym = Object.create(null);
  let binanceBySym = Object.create(null);
  let mexcBySym = Object.create(null);
  function rebuildVenueIndex() {
    const a = Object.create(null), b = Object.create(null), m = Object.create(null);
    for (let i = 0; i < COINS.length; i++) {
      const c = COINS[i];
      if (c.aster && c.aster.symbol) a[String(c.aster.symbol).toUpperCase()] = c;
      if (c.binance && c.binance.symbol) b[String(c.binance.symbol).toUpperCase()] = c;
      if (c.mexc && c.mexc.symbol) m[String(c.mexc.symbol).toUpperCase()] = c;
    }
    asterBySym = a; binanceBySym = b; mexcBySym = m;
  }
  function needBroadMids() {
    if (mktPicker && mktPicker.open) return true;
    if (state.view === 'heatmap') return true;
    if (document.body && document.body.classList.contains('view-heatmap')) return true;
    return false;
  }
  function applyMids(mids) {
    if (!mids || document.hidden) return;
    if (!needBroadMids()) {
      const c = currentCoin();
      const px = midForCoin(mids, c);
      if (px > 0) {
        const extra = { mid: px };
        if (!(liveMeta[c.id] && liveMeta[c.id].trade > 0)) extra.px = px;
        setMeta(c.id, extra);
      }
      return;
    }
    COINS.forEach((c) => {
      const px = midForCoin(mids, c);
      if (px > 0) {
        const extra = { mid: px };
        if (!(liveMeta[c.id] && liveMeta[c.id].trade > 0)) extra.px = px;
        setMeta(c.id, extra);
      }
    });
  }
  function ingestMarkArray(rows, bySym) {
    if (!rows || document.hidden) return;
    const broad = needBroadMids();
    const wantId = state.coin;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (!row || !row.s) continue;
      const coin = bySym[String(row.s).toUpperCase()];
      if (!coin) continue;
      if (!broad && coin.id !== wantId) continue;
      const px = parseFloat(row.p);
      if (!(px > 0)) continue;
      const extra = { mark: px };
      const fund = parseFloat(row.r);
      const indexPx = parseFloat(row.i || row.indexPrice);
      const nft = parseFloat(row.T || row.nextFundingTime);
      if (isFinite(fund)) extra.funding = fund;
      if (indexPx > 0) extra.index = indexPx;
      if (nft > 0) extra.nextFunding = nft;
      setMeta(coin.id, extra);
      if (!broad) break;
    }
    scheduleHead();
    if (broad) scheduleDecor();
  }

  function handleAsterMessage(msg) {
    if (document.hidden) return;
    const d = msg.data || msg;
    if (!d) return;
    if (Array.isArray(d)) {
      ingestMarkArray(d, asterBySym);
      if (state.view === 'markets' && !document.hidden) scheduleHead();
      return;
    }
    const type = d.e;
    if (state.platform !== 'aster') return;
    if (d.s && !sameAsterSym(d.s)) return;
    if (type === 'markPriceUpdate' || (d.s && d.p && d.i && !d.k && !d.a && d.e !== 'aggTrade' && type !== 'depthUpdate')) {
      const px = parseFloat(d.p || d.markPrice);
      const extra = {};
      const fund = parseFloat(d.r);
      const indexPx = parseFloat(d.i || d.indexPrice);
      const nft = parseFloat(d.T || d.nextFundingTime);
      if (isFinite(fund)) extra.funding = fund;
      if (indexPx > 0) extra.index = indexPx;
      if (nft > 0) extra.nextFunding = nft;
      if (px > 0) extra.mark = px;
      setMeta(state.coin, extra);
      scheduleHead();
    }
    if (type === 'aggTrade') {
      const px = parseFloat(d.p);
      const sz = parseFloat(d.q);
      if (px > 0) applyTradeTick(px, 'aster');
      if (px > 0 && sz > 0) pushTape(px, sz, d.m ? 'sell' : 'buy', d.T);
    }
    if (type === 'kline' && d.k) {
      if (d.k.s && !sameAsterSym(d.k.s)) return;
      const k = d.k;
      const bar = normalizeBars([{ time: toUnixSec(k.t), open: +k.o, high: +k.h, low: +k.l, close: +k.c, vol: +k.v || 0, quote: +k.q || 0 }], state.tf)[0];
      if (bar) {
        applyOfficialBar(bar);
        applyTradeTick(bar.close, 'aster');
      }
    }
    if (type === 'depthUpdate' || d.b || d.a || d.bids || d.asks) {
      applyL2FromAster(d);
    }
  }

  function applyOfficialBar(bar) {
    if (!bar || !bar.time || !(bar.close > 0) || !series) return;
    if (liveChartKey && liveChartKey !== barCacheKey(currentCoin(), state.tf, state.platform)) return;
    bar = normalizeBars([bar], state.tf)[0];
    if (!bar) return;
    const last = bars[bars.length - 1];
    if (last && !pxPlausible(bar.close, last.close) && !pxPlausible(bar.high, last.close) && !pxPlausible(bar.low, last.close)) {
      if (last.close > 0 && bar.close > 0 && (bar.close > last.close * 4 || bar.close < last.close / 4)) {
        bars = [bar];
        try { series.setData(bars); } catch (e) { /* */ }
      }
      return;
    }
    if (!last) {
      bars = [bar];
      series.setData(bars);
      refreshTradeMarkers();
      return;
    }
    lastTickAt = Date.now();
    if (bar.time === last.time) {
      bars[bars.length - 1] = {
        time: bar.time, open: last.open,
        high: Math.max(last.high, bar.high),
        low: Math.min(last.low, bar.low),
        close: bar.close,
        vol: (bar.vol > 0 ? bar.vol : last.vol) || 0,
        quote: (bar.quote > 0 ? bar.quote : last.quote) || 0
      };
      series.update(bars[bars.length - 1]);
    } else if (bar.time > last.time) {
      fillBarGap(bar.time);
      bars.push(bar);
      series.update(bar);
      stashCurrentBars();
    }
  }

  function venueOk(src) {
    if (src === state.platform) return true;
    if (src === 'hl' && isHl()) return true;
    return false;
  }
  function sameBinanceSym(s) {
    const cur = currentCoin();
    return !!(s && cur.binance && String(s).toUpperCase() === String(cur.binance.symbol).toUpperCase());
  }
  function sameMexcSym(s) {
    const cur = currentCoin();
    return !!(s && cur.mexc && String(s).toUpperCase() === String(cur.mexc.symbol).toUpperCase());
  }
  function sameAsterSym(s) {
    const cur = currentCoin();
    return !!(s && cur.aster && String(s).toUpperCase() === String(cur.aster.symbol).toUpperCase());
  }
  function sameHlCoin(coin) {
    const cur = currentCoin();
    return !!(coin && cur.hl && coin === cur.hl.coin);
  }
  function pxPlausible(px, ref) {
    if (!(px > 0)) return false;
    if (!(ref > 0)) return true;
    return px < ref * 8 && px > ref / 8;
  }
  function seedLiveBar(px) {
    if (!series || bars.length || !(px > 0)) return false;
    const t0 = bucketTime(Date.now() / 1000, state.tf);
    if (!t0) return false;
    const bar = { time: t0, open: px, high: px, low: px, close: px, vol: 0, quote: 0 };
    bars = [bar];
    try {
      series.setData(bars);
      showRecentBars();
      const host = $('chart');
      if (host) host.querySelectorAll('.chart-empty').forEach(function (el) { el.remove(); });
      return true;
    } catch (e) {
      bars = [];
      return false;
    }
  }
  let decorAt = 0, decorTimer = 0;
  function scheduleDecor() {
    if (document.hidden) return;
    if (decorTimer) return;
    const wait = Math.max(0, 200 - (Date.now() - decorAt));
    decorTimer = setTimeout(function () {
      decorTimer = 0;
      if (document.hidden) return;
      decorAt = Date.now();
      patchLiveUi();
    }, wait);
  }
  let decorRaf = 0;
  function requestDecorPaint() {
    if (document.hidden) return;
    if (decorRaf) return;
    decorRaf = requestAnimationFrame(function () {
      decorRaf = 0;
      renderOverlay();
      renderDrawings();
      renderSessionMarks();
      if (crosshair) renderCrosshair();
      paintWalTrades();
    });
  }
  function refreshDecorAfterLayout() {
    requestDecorPaint();
    requestAnimationFrame(function () { requestDecorPaint(); });
  }
  let headAt = 0, headTimer = 0;
  function scheduleHead() {
    if (document.hidden) return;
    if (headTimer) return;
    const wait = Math.max(0, 200 - (Date.now() - headAt));
    headTimer = setTimeout(function () {
      headTimer = 0;
      if (document.hidden) return;
      headAt = Date.now();
      renderAssetHead();
      renderLiveSrc();
    }, wait);
  }
  let tickFlushAt = 0;
  function applyTradeTick(px, src) {
    if (!(px > 0) || !venueOk(src)) return;
    pendingTick = { px: px, src: src, t: Date.now(), coin: state.coin, gen: (typeof currentGen === 'function' ? currentGen() : histGen) };
    if (document.hidden) return;
    if (liveRaf) return;
    const wait = Math.max(0, 100 - (Date.now() - tickFlushAt));
    liveRaf = setTimeout(function () {
      liveRaf = 0;
      tickFlushAt = Date.now();
      requestAnimationFrame(flushTick);
    }, wait);
  }
  function applyPriceTick(px, extra) {
    /* legacy: treat as trade only when no separate mark path is used */
    if (extra && (extra.mark || extra.funding || extra.oi)) {
      if (extra.mark > 0 || px > 0) setMeta(state.coin, Object.assign({}, extra, extra.mark ? {} : {}));
      return;
    }
    applyTradeTick(px, state.platform === 'hyperliquid' ? 'hyperliquid' : state.platform);
  }
  function flushTick() {
    liveRaf = 0;
    const t = pendingTick;
    if (!t) return;
    pendingTick = null;
    if (!venueOk(t.src)) return;
    if (t.coin && t.coin !== state.coin) return;
    if (t.gen != null && t.gen !== ((typeof currentGen === 'function') ? currentGen() : histGen)) return;
    const last0 = bars[bars.length - 1];
    if (last0 && !pxPlausible(t.px, last0.close)) return;
    lastTickAt = t.t;
    state.livePrice = t.px;
    state.priceStatus = 'live';
    setMeta(state.coin, { trade: t.px, px: t.px });
    if (series && !bars.length) seedLiveBar(t.px);
    if (series && bars.length) {
      const buck = bucketTime(t.t / 1000 || Date.now() / 1000, state.tf);
      const last = bars[bars.length - 1];
      if (last && last.time === buck) {
        const bar = {
          time: last.time,
          open: last.open,
          high: Math.max(last.high, t.px),
          low: Math.min(last.low, t.px),
          close: t.px,
          vol: last.vol || 0,
          quote: last.quote || 0
        };
        bars[bars.length - 1] = bar;
        series.update(bar);
      } else if (last && buck > last.time) {
        fillBarGap(buck);
        const last2 = bars[bars.length - 1];
        const bar = {
          time: buck,
          open: last2.close,
          high: Math.max(last2.close, t.px),
          low: Math.min(last2.close, t.px),
          close: t.px,
          vol: 0,
          quote: 0
        };
        bars.push(bar);
        series.update(bar);
      }
    }
    if ((book.positions && book.positions.length) || (book.pending && book.pending.length)) tickBook();
    requestDecorPaint();
    scheduleHead();
    scheduleDecor();
    const sub = $('orderSub');
    if (sub && (isDesktop() || ($('orderSheet') && !$('orderSheet').hidden))) {
      const txt = fmtPrice(t.px, true) + ' · ' + platformName() + ' · paper';
      if (sub.textContent !== txt) sub.textContent = txt;
    }
  }

  function applyHlTrade(t) {
    if (!t) return;
    const px = parseFloat(t.px);
    const sz = parseFloat(t.sz);
    if (px > 0) applyTradeTick(px, 'hl');
    if (px > 0 && sz > 0) {
      const side = (t.side === 'A' || t.side === 'sell') ? 'sell' : 'buy';
      pushTape(px, sz, side, t.time);
    }
  }
  function applyL2FromHl(d) {
    if (!d || !d.levels || d.levels.length < 2) return;
    const bids = (d.levels[0] || []).map((x) => [parseFloat(x.px || x[0]), parseFloat(x.sz || x[1])]).filter((r) => r[0] > 0 && r[1] > 0);
    const asks = (d.levels[1] || []).map((x) => [parseFloat(x.px || x[0]), parseFloat(x.sz || x[1])]).filter((r) => r[0] > 0 && r[1] > 0);
    lastTickAt = Date.now();
    obRaw = { bids: bids, asks: asks };
    scheduleOb();
  }
  function applyL2FromAster(d) {
    const bidsRaw = d.b || d.bids || [];
    const asksRaw = d.a || d.asks || [];
    if (!bidsRaw.length && !asksRaw.length) return;
    const bids = bidsRaw.map((x) => [parseFloat(x[0]), parseFloat(x[1])]).filter((r) => r[0] > 0 && r[1] > 0);
    const asks = asksRaw.map((x) => [parseFloat(x[0]), parseFloat(x[1])]).filter((r) => r[0] > 0 && r[1] > 0);
    lastTickAt = Date.now();
    obRaw = { bids: bids, asks: asks };
    scheduleOb();
  }
  function pushTape(px, sz, side, t) {
    tape.unshift({ px: px, sz: sz, side: side, t: t || Date.now() });
    if (tape.length > 80) tape.length = 80;
    if (window.TDFootprint) TDFootprint.ingest(px, sz, side, t || Date.now());
    scheduleOb();
  }
  function resetOrderBook() {
    obRaw = { bids: [], asks: [] };
    tape = [];
    lastObKey = '';
    scheduleOb();
  }
  let obPaintAt = 0, obTimer = 0, lastObKey = '';
  function scheduleOb() {
    if (!isDesktop() || document.hidden) return;
    if (obTimer) return;
    const wait = Math.max(0, 100 - (Date.now() - obPaintAt));
    obTimer = setTimeout(function () {
      obTimer = 0;
      requestAnimationFrame(function () {
        obPaintAt = Date.now();
        renderOb();
      });
    }, wait);
  }
  function groupSteps(px) {
    if (px >= 10000) return [1, 2, 5, 10, 50, 100];
    if (px >= 1000) return [0.1, 0.5, 1, 2, 5, 10];
    if (px >= 100) return [0.01, 0.05, 0.1, 0.5, 1, 5];
    if (px >= 10) return [0.001, 0.01, 0.05, 0.1, 0.5, 1];
    return [0.0001, 0.001, 0.01, 0.05, 0.1];
  }
  function groupLevels(rows, step, isBid) {
    const map = new Map();
    const s = step || 0;
    rows.forEach((r) => {
      const px = s > 0 ? (isBid ? Math.floor(r[0] / s) * s : Math.ceil(r[0] / s) * s) : r[0];
      map.set(px, (map.get(px) || 0) + r[1]);
    });
    const out = Array.from(map.entries()).map((e) => [e[0], e[1]]);
    out.sort((a, b) => isBid ? b[0] - a[0] : a[0] - b[0]);
    return out;
  }
  function renderOb() {
    if (!isDesktop()) return;
    const bookEl = $('obBook');
    const tradesEl = $('obTrades');
    if (!bookEl || !tradesEl) return;
    const sel = $('obGroup');
    const mid = displayPx(state.coin) || ((obRaw.bids[0] && obRaw.bids[0][0]) || 0);
    const steps = groupSteps(mid || 1);
    if (sel && (obSteps.join() !== steps.join())) {
      obSteps = steps;
      const cur = obGroup;
      sel.innerHTML = '<option value="0">Tick</option>' + steps.map((g) => '<option value="' + g + '"' + (g === cur ? ' selected' : '') + '>' + g + '</option>').join('');
      if (cur && steps.indexOf(cur) < 0) { obGroup = 0; sel.value = '0'; }
    }
    if (obTab === 'trades') {
      bookEl.hidden = true; tradesEl.hidden = false;
      if (!tape.length) { tradesEl.innerHTML = '<div class="ob-empty">No trades yet</div>'; return; }
      const tkey = 'tr|' + tape.slice(0, 24).map((t) => t.t + ':' + t.px + ':' + t.sz).join(',');
      if (tkey === lastObKey) return;
      lastObKey = tkey;
      tradesEl.innerHTML = '<div class="ob-head"><span>Price</span><span class="sz">Size</span><span class="t">Time</span></div>' +
        tape.map((t) => {
          const hh = fmtAlmatyClock(toTimeMs(t.t) || Date.now(), true);
          return '<div class="ob-tr ' + t.side + '"><span class="px">' + fmtPrice(t.px) + '</span><span class="sz">' + trimFixed(t.sz, t.sz >= 1 ? 3 : 5) + '</span><span class="t">' + hh + '</span></div>';
        }).join('');
      return;
    }
    bookEl.hidden = false; tradesEl.hidden = true;
    const step = obGroup > 0 ? obGroup : 0;
    const bids = groupLevels(obRaw.bids, step, true).slice(0, 14);
    const asks = groupLevels(obRaw.asks, step, false).slice(0, 14).reverse();
    if (!bids.length && !asks.length) { bookEl.innerHTML = '<div class="ob-empty">No book</div>'; return; }
    const bestBid = bids.length ? bids[0][0] : 0;
    const bestAsk = asks.length ? asks[asks.length - 1][0] : 0;
    const spread = (bestBid && bestAsk) ? (bestAsk - bestBid) : 0;
    const midPx = (bestBid && bestAsk) ? (bestBid + bestAsk) / 2 : mid;
    let acc = 0;
    const askRows = asks.map((r) => { acc += r[1]; return [r[0], r[1], acc]; });
    acc = 0;
    const bidRows = bids.map((r) => { acc += r[1]; return [r[0], r[1], acc]; });
    const maxSz = Math.max.apply(null, askRows.map((r) => r[1]).concat(bidRows.map((r) => r[1])).concat([0.0001]));
    function rowHtml(r, kind) {
      const pct = Math.max(4, Math.min(100, (r[1] / maxSz) * 100));
      const sz = trimFixed(r[1], r[1] >= 1 ? 3 : 5);
      const px = fmtPrice(r[0]);
      if (kind === 'ask') {
        return '<button type="button" class="ob-row ask" data-ob-px="' + r[0] + '" title="Total ' + trimFixed(r[2], r[2] >= 1 ? 3 : 5) + '">' +
          '<span class="ob-left"></span>' +
          '<span class="px">' + px + '</span>' +
          '<span class="ob-right"><i class="ob-bar" style="width:' + pct.toFixed(1) + '%"></i><span class="sz">' + sz + '</span></span></button>';
      }
      return '<button type="button" class="ob-row bid" data-ob-px="' + r[0] + '" title="Total ' + trimFixed(r[2], r[2] >= 1 ? 3 : 5) + '">' +
        '<span class="ob-left"><i class="ob-bar" style="width:' + pct.toFixed(1) + '%"></i><span class="sz">' + sz + '</span></span>' +
        '<span class="px">' + px + '</span>' +
        '<span class="ob-right"></span></button>';
    }
    const key = step + '|' + askRows.map((r) => r[0] + ':' + r[1]).join(',') + '|' + bidRows.map((r) => r[0] + ':' + r[1]).join(',') + '|' + midPx + '|' + spread;
    if (key === lastObKey) return;
    const existing = bookEl.querySelectorAll('.ob-row');
    if (existing.length === askRows.length + bidRows.length && bookEl.querySelector('.ob-mid')) {
      let samePx = true;
      for (let i = 0; i < askRows.length; i++) {
        if (existing[i].getAttribute('data-ob-px') !== String(askRows[i][0])) { samePx = false; break; }
      }
      if (samePx) {
        for (let i = 0; i < bidRows.length; i++) {
          if (existing[askRows.length + i].getAttribute('data-ob-px') !== String(bidRows[i][0])) { samePx = false; break; }
        }
      }
      if (samePx) {
        function patch(el, r) {
          const pct = Math.max(4, Math.min(100, (r[1] / maxSz) * 100));
          const sz = trimFixed(r[1], r[1] >= 1 ? 3 : 5);
          const bar = el.querySelector('.ob-bar');
          const szEl = el.querySelector('.sz');
          if (bar) bar.style.width = pct.toFixed(1) + '%';
          if (szEl) szEl.textContent = sz;
          el.setAttribute('title', 'Total ' + trimFixed(r[2], r[2] >= 1 ? 3 : 5));
        }
        askRows.forEach((r, i) => patch(existing[i], r));
        bidRows.forEach((r, i) => patch(existing[askRows.length + i], r));
        const midEl = bookEl.querySelector('.ob-mid .px');
        const sprEl = bookEl.querySelector('.ob-mid .spr');
        if (midEl) midEl.textContent = fmtPrice(midPx, true);
        if (sprEl) sprEl.textContent = spread ? fmtPrice(spread) : '—';
        lastObKey = key;
        return;
      }
    }
    lastObKey = key;
    bookEl.innerHTML = '<div class="ob-head"><span>Size</span><span class="px">Price</span><span>Size</span></div>' +
      askRows.map((r) => rowHtml(r, 'ask')).join('') +
      '<div class="ob-mid"><span></span><span class="px">' + fmtPrice(midPx, true) + '</span><span class="spr">' + (spread ? fmtPrice(spread) : '—') + '</span></div>' +
      bidRows.map((r) => rowHtml(r, 'bid')).join('');
  }
  function useObPrice(px) {
    if (!(px > 0)) return;
    state.typ = 'limit';
    state.limitPx = px;
    saveUi();
    setRightTab('trade');
    openOrder(state.side || 'long');
    renderOrder();
  }

  /* ——— about ——— */
  const ASSET_INFO = {
    BTC: { blurb: 'Bitcoin is the first and largest cryptocurrency, used as a benchmark for crypto markets.', more: ' BTC perpetual futures let you trade its price with leverage, long or short, without holding the coin.', web: 'https://bitcoin.org' },
    HYPE: { blurb: 'HYPE is the token of Hyperliquid, a decentralized perpetual futures exchange.', more: ' It is one of the most active perps on both Hyperliquid and Aster.', web: 'https://hyperliquid.xyz', x: 'https://x.com/HyperliquidX' },
    SOL: { blurb: 'Solana is a high-throughput smart-contract blockchain. SOL is its native token.', more: ' SOL perps are among the most liquid crypto contracts after Bitcoin and Ethereum.', web: 'https://solana.com', x: 'https://x.com/solana' },
    VVV: { blurb: 'VVV is a perpetual market listed on Aster and Hyperliquid.', more: '' },
    NVDA: { blurb: 'NVIDIA designs GPUs that power most AI training and inference today. Its earnings often move the whole AI sector.', more: ' Data-center demand for H100/Blackwell chips is the main driver of the stock.', web: 'https://www.nvidia.com', x: 'https://x.com/nvidia' },
    AMD: { blurb: 'AMD is NVIDIA’s main rival in data-center GPUs and also sells CPUs.', more: ' Its MI-series accelerators are the closest large-scale alternative to NVIDIA in AI clusters.', web: 'https://www.amd.com', x: 'https://x.com/AMD' },
    MU: { blurb: 'Micron makes DRAM and HBM memory used in AI GPUs. Its reports are an early read on memory demand.', more: ' HBM supply is tight when AI capex is strong, which often lifts Micron with SK Hynix.', web: 'https://www.micron.com', x: 'https://x.com/MicronTech' },
    AVGO: { blurb: 'Broadcom makes custom AI accelerators for Google and Meta, plus networking silicon for data centers.', more: ' It is a core way to follow AI capex outside of NVIDIA itself.', web: 'https://www.broadcom.com' },
    TSM: { blurb: 'TSMC manufactures chips for NVIDIA, Apple, AMD and others. Monthly revenue is an early industry signal.', more: ' Almost every leading AI GPU is built on TSMC process nodes.', web: 'https://www.tsmc.com' },
    SKHYNIX: { blurb: 'SK Hynix is the leading supplier of HBM, the high-bandwidth memory stacked on AI GPUs.', more: ' This contract tracks the pre-IPO / overseas listing used on Aster and Hyperliquid, not the Korean cash equity itself.', web: 'https://www.skhynix.com' },
    SOXL: { blurb: 'Direxion Daily Semiconductor Bull 3X is a leveraged ETF on semiconductor stocks.', more: ' It is much more volatile than the underlying SOX/SOXX sector and is meant for short-term trading.', web: 'https://www.direxion.com' },
    MRNA: { blurb: 'Moderna is a biotechnology company known for mRNA vaccines and therapeutics.', more: '', web: 'https://www.modernatx.com', x: 'https://x.com/moderna_tx' },
    ANT: { blurb: 'Anthropic is an AI research company that builds the Claude models. This is a pre-IPO perpetual, not a listed stock.', more: ' The contract trades on Aster and on Hyperliquid’s xyz dex.', web: 'https://www.anthropic.com', x: 'https://x.com/AnthropicAI' },
    TSLA: { blurb: 'Tesla makes electric vehicles, energy storage, and is expanding in autonomy and robotics.', more: '', web: 'https://www.tesla.com', x: 'https://x.com/Tesla' },
    SPCX: { blurb: 'SpaceX is a private space and satellite-internet company. This is a pre-IPO perpetual, not a listed share.', more: ' The contract trades on Aster and on Hyperliquid’s xyz dex.', web: 'https://www.spacex.com', x: 'https://x.com/SpaceX' },
    ASML: { blurb: 'ASML builds the extreme-ultraviolet lithography machines that leading chipmakers need to make advanced chips.', more: ' Its order book is often read as a one-year-ahead signal for semiconductor capex.', web: 'https://www.asml.com' },
    AMAT: { blurb: 'Applied Materials supplies equipment used to fabricate semiconductors inside chip plants.', more: ' It sits in the same factory-equipment group as Lam Research and KLA.', web: 'https://www.appliedmaterials.com' },
    LRCX: { blurb: 'Lam Research makes wafer-fabrication equipment, especially etch and deposition tools used in memory and logic plants.', more: ' Listed as a Hyperliquid xyz perpetual; it is not on Aster yet.', web: 'https://www.lamresearch.com' },
    SAMSUNG: { blurb: 'Samsung is a major producer of DRAM, NAND and HBM, and also a large contract chip manufacturer.', more: ' On Hyperliquid this contract is xyz:SMSN; on Aster it is SAMSUNGUSDT.', web: 'https://www.samsung.com' },
    SMCI: { blurb: 'Super Micro builds AI servers and racks. The stock often reacts first when AI hardware hype rises or fades.', more: ' This perpetual is listed on Hyperliquid’s xyz dex and is not on Aster yet.', web: 'https://www.supermicro.com' },
    SMH: { blurb: 'VanEck Semiconductor ETF (SMH) is a liquid way to trade the chip sector as a group.', more: ' It is the closest SOX/SOXX-style product on Hyperliquid. SOXL, a 3x bull ETF, is also listed. SOXX itself is not on Aster or Hyperliquid.', web: 'https://www.vaneck.com' },
    SP500: { blurb: 'This contract tracks the S&P 500, the main US large-cap equity index.', more: ' It trades on Hyperliquid as xyz:SP500 (index level, around seven thousand). Aster lists SPY and a meme coin called SPX, not this index, so the market appears only on Hyperliquid.', web: 'https://www.spglobal.com/spdji/en/indices/equity/sp-500/' },
    XYZ100: { blurb: 'XYZ100 is TradeXYZ’s US 100 index: 100 large non-financial US-listed companies, weighted by modified market cap.', more: ' It trades on Hyperliquid’s xyz dex with up to 30× leverage. On MEXC the closest contract is NAS100. It is not listed on Aster or Binance.', web: 'https://trade.xyz' },
    ETH: { blurb: 'Ethereum is the largest smart-contract network, used for DeFi, stablecoins and most token issuance.', more: ' ETH-USDT perpetuals trade on Aster, Hyperliquid, Binance USDⓈ-M and MEXC.', web: 'https://ethereum.org' },
    BNB: { blurb: 'BNB is the native token of the BNB Chain and is used for fees on Binance’s chain.', more: ' BNB-USDT perpetuals trade on Aster, Hyperliquid, Binance USDⓈ-M and MEXC.', web: 'https://www.bnbchain.org' },
    QQQ: { blurb: 'Invesco QQQ tracks the Nasdaq-100, the main US large-cap technology index.', more: ' The QQQ perpetual is listed on Aster, Binance TradFi and MEXC. Hyperliquid lists TQQQ (3×) but not QQQ itself.', web: 'https://www.invesco.com' },
    BRENTOIL: { blurb: 'Brent crude is the main international oil benchmark, distinct from WTI (CL).', more: ' This contract is xyz:BRENTOIL on Hyperliquid and OIL(BRENT) / UKOIL on MEXC. Aster and Binance list WTI (CL), not Brent, so those venues are hidden for this ticker.', web: 'https://www.eia.gov' }
  };

  function fundingApr(rate) {
    if (!isFinite(rate)) return null;
    const perYear = isHl() ? rate * 24 * 365 : rate * 3 * 365;
    return perYear * 100;
  }

  function applyPosH(px) {
    const vh = window.innerHeight || 900;
    const h = Math.max(72, Math.min(Math.round(vh * 0.45), Math.round(px) || 180));
    document.documentElement.style.setProperty('--pos-h', h + 'px');
    return h;
  }
  function loadPosH() {
    try {
      const v = parseInt(localStorage.getItem('td-pos-h-v1'), 10);
      applyPosH(isFinite(v) ? v : 180);
    } catch (e) { applyPosH(180); }
  }
  function bindPosResize() {
    const handle = $('posResize');
    if (!handle || handle._bound) return;
    handle._bound = true;
    handle.addEventListener('mousedown', function (ev) {
      if (!isDesktop()) return;
      ev.preventDefault();
      const startY = ev.clientY;
      const startH = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--pos-h'), 10) || 180;
      let dragRaf = 0;
      function move(e) {
        applyPosH(startH - (e.clientY - startY));
        if (dragRaf) return;
        dragRaf = requestAnimationFrame(function () { dragRaf = 0; sizeChart(); });
      }
      function up() {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        try {
          localStorage.setItem('td-pos-h-v1', String(parseInt(getComputedStyle(document.documentElement).getPropertyValue('--pos-h'), 10) || 180));
        } catch (e) { /* */ }
        sizeChart();
      }
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }

  function setAboutOpen(on) {
    state.aboutOpen = !!on;
    const panel = $('aboutPanel');
    const btns = document.querySelectorAll('#assetTabs [data-atab="about"], #btnAbout');
    const screen = $('screenAsset');
    if (panel) panel.classList.toggle('open', state.aboutOpen);
    btns.forEach(function (btn) {
      btn.classList.toggle('on', state.aboutOpen);
      btn.setAttribute('aria-expanded', state.aboutOpen ? 'true' : 'false');
    });
    if (screen) screen.classList.toggle('about-open', state.aboutOpen);
    requestAnimationFrame(function () {
      sizeChart();
      renderOverlay();
      renderDrawings();
    });
  }
  function toggleAbout() {
    setAboutOpen(!state.aboutOpen);
  }

  function renderAbout() {
    const box = $('aboutPanel');
    if (!box) return;
    const c = currentCoin();
    const info = ASSET_INFO[c.id] || {};
    const meta = liveMeta[c.id] || {};
    const ticker = c.name;
    const short = info.blurb || ('Perpetual market for ' + (NAMES[c.id] || c.name) + '.');
    const more = info.more || '';
    let chips = '<button type="button" id="copyTicker">Copy $' + ticker + '</button>';
    chips += '<a href="https://x.com/search?q=' + encodeURIComponent('$' + ticker) + '&src=typed_query" target="_blank" rel="noopener noreferrer">Search on X</a>';
    if (info.web) chips += '<a href="' + info.web + '" target="_blank" rel="noopener noreferrer">Website</a>';
    if (info.x) chips += '<a href="' + info.x + '" target="_blank" rel="noopener noreferrer">X account</a>';
    const fund = meta.funding;
    const fundTxt = fund == null ? '—' : ((fund * 100).toFixed(4) + '%');
    const apr = fundingApr(fund);
    const fundLine = apr == null ? fundTxt : (fundTxt + '  ·  APR ' + (apr >= 0 ? '+' : '') + apr.toFixed(1) + '%');
    box.innerHTML = '<h3>Overview</h3>' +
      '<div class="about-blurb' + (more ? '' : ' open') + '" id="aboutBlurb">' + short +
      (more ? '<span class="more">' + more + '</span> <button type="button" class="about-more" id="aboutMore">Show more</button>' : '') +
      '</div>' +
      '<div class="about-chips">' + chips + '</div>' +
      '<div class="about-stats">' +
      '<div class="row"><span class="k">Funding / APR</span><span class="v">' + fundLine + '</span></div>' +
      '</div>';
    const moreBtn = $('aboutMore');
    if (moreBtn) moreBtn.onclick = function () {
      const el = $('aboutBlurb');
      const open = el.classList.toggle('open');
      moreBtn.textContent = open ? 'Show less' : 'Show more';
    };
    const copyBtn = $('copyTicker');
    if (copyBtn) copyBtn.onclick = async function () {
      try { await navigator.clipboard.writeText('$' + ticker); toast('Copied $' + ticker); }
      catch (e) { toast('Could not copy'); }
    };
    setAboutOpen(false);
  }

  /* ——— drawings ——— */
  function loadDrawings() {
    try { drawings = JSON.parse(localStorage.getItem(DRAW_KEY) || '{}') || {}; }
    catch (e) { drawings = {}; }
  }
  function saveDrawings() {
    try { localStorage.setItem(DRAW_KEY, JSON.stringify(drawings)); } catch (e) { /* */ }
    notifySync();
  }
  function drawStoreId(coin, plat) {
    return (plat || state.platform || 'aster') + ':' + (coin || state.coin || '');
  }
  function coinDraws() {
    const id = drawStoreId();
    if (!Array.isArray(drawings[id])) {
      drawings[id] = (Array.isArray(drawings[state.coin]) && drawings[state.coin].length)
        ? drawings[state.coin].slice()
        : [];
    }
    return drawings[id];
  }
  function xAtTime(t) {
    if (!chart || t == null) return null;
    const x = chart.timeScale().timeToCoordinate(t);
    return x == null ? null : x;
  }
  function timeAtX(x) {
    if (!chart) return null;
    return chart.timeScale().coordinateToTime(x);
  }
  function timeAtXGuess(x) {
    const raw = timeAtX(x);
    if (typeof raw === 'number' && isFinite(raw)) return raw;
    if (!chart) return null;
    const list = bars || [];
    if (list.length >= 2) {
      const x0 = xAtTime(list[0].time);
      const x1 = xAtTime(list[list.length - 1].time);
      if (x0 != null && x1 != null && x1 !== x0) {
        return list[0].time + (list[list.length - 1].time - list[0].time) * (x - x0) / (x1 - x0);
      }
    }
    if (list.length === 1) {
      const x1 = xAtTime(list[0].time);
      const step = tfSeconds(state.tf) || 60;
      const spacing = (chart.timeScale().options() || {}).barSpacing || 8;
      if (x1 != null && spacing > 0) return list[0].time + ((x - x1) / spacing) * step;
    }
    return null;
  }
  function priceAtY(y) {
    if (!series) return null;
    const p = series.coordinateToPrice(y);
    return p > 0 ? p : null;
  }

  function chartLiveOpts() {
    return {
      handleScroll: { pinch: true, mouseWheel: true, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: true },
      handleScale: { pinch: true, mouseWheel: true, axisPressedMouseMove: { price: true, time: true }, axisDoubleClickReset: { price: true, time: true } }
    };
  }
  function setChartInteractive(on) {
    if (!chart) return;
    chartPanOff = !on;
    if (on) chart.applyOptions(chartLiveOpts());
    else chart.applyOptions({ handleScroll: false, handleScale: false });
  }
  function restoreChartInteractive() {
    setChartInteractive(true);
  }
  function finishDrawing() {
    pendingTrend = null;
    drawTool = 'cursor';
    const list = $('toolList');
    if (list) list.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x.getAttribute('data-tool') === 'cursor'));
    restoreChartInteractive();
    renderDrawings();
  }

  function renderDrawings() {
    const host = (typeof mcLayer === 'function' ? mcLayer('draw') : $('chartDraw'));
    if (!host) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!(w > 0 && h > 0)) { if (host.innerHTML) host.innerHTML = ''; return; }
    const draws = coinDraws();
    if (!draws.length && !measure) {
      if (host.innerHTML) host.innerHTML = '';
      return;
    }
    let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">';
    draws.forEach((d) => {
      const col = d.color || '#3b8aff';
      const thick = selectedDraw === d.id ? 2.4 : 1.4;
      if (d.type === 'hline') {
        const y = yAt(d.price);
        if (y == null) return;
        svg += '<line x1="0" y1="' + y + '" x2="' + (w - 48) + '" y2="' + y + '" stroke="' + col + '" stroke-width="' + thick + '"/>';
      } else if (d.type === 'trend') {
        const x1 = xAtTime(d.t1), y1 = yAt(d.p1), x2 = xAtTime(d.t2), y2 = yAt(d.p2);
        if (x1 == null || y1 == null || x2 == null || y2 == null) return;
        svg += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + col + '" stroke-width="' + thick + '"/>';
      }
    });
    if (measure && measure.a && measure.b) svg += measureSvg(measure, w, h);
    let extra = '';
    svg += '</svg>';
    if (measure && measure.a && measure.b) extra += measureLabelHtml(measure, w, h);
    host.innerHTML = svg + extra;
    if (window.TDFootprint && (!TDFootprint.isActive || TDFootprint.isActive())) TDFootprint.paint();
  }

  function paintWalTrades() {
    const host = (typeof mcLayer === 'function' ? mcLayer('wal') : $('walTrades'));
    if (!host) return;
    if (!window.TDHolders || typeof TDHolders.chartItems !== 'function' || (TDHolders.tradesOn && !TDHolders.tradesOn())) {
      if (host.innerHTML) host.innerHTML = '';
      return;
    }
    const w = host.clientWidth, h = host.clientHeight;
    if (!(w > 0 && h > 0) || !series || !chart) { if (host.innerHTML) host.innerHTML = ''; return; }
    const items = TDHolders.chartItems(currentCoin()) || {};
    let tFrom = null, tTo = null;
    try {
      const vr = chart.timeScale().getVisibleRange();
      if (vr) { tFrom = vr.from; tTo = vr.to; }
    } catch (e) { /* */ }
    let fills = (items.fills || []).filter(function (f) {
      if (tFrom != null && f.t < tFrom) return false;
      if (tTo != null && f.t > tTo) return false;
      const x = xAtTimeOrNear(f.t), y = yAt(f.px);
      if (x == null || y == null || y < -20 || y > h + 20) return false;
      f._x = x; f._y = y;
      return true;
    });
    if (fills.length > 250) {
      fills = fills.slice().sort(function (a, b) { return (b.notional || 0) - (a.notional || 0); }).slice(0, 250);
    }
    (function stagger() {
      const buckets = {};
      fills.forEach(function (f) {
        const key = Math.round(f._x / 10) + '|' + Math.round(f._y / 10);
        const n = buckets[key] || 0;
        buckets[key] = n + 1;
        if (!n) return;
        const ang = n * 2.15, off = 6 + Math.min(n, 8) * 3;
        f._x += Math.cos(ang) * off;
        f._y += Math.sin(ang) * off;
      });
    })();
    const notionals = fills.map(function (f) { return f.notional || 0; }).filter(function (n) { return n > 0; }).sort(function (a, b) { return a - b; });
    const med = notionals.length ? notionals[Math.floor(notionals.length / 2)] : 1;
    function rad(f) {
      const n = f.notional || 0;
      if (!(n > 0) || !(med > 0)) return 5;
      const r = 5 + Math.sqrt(n / med) * 4;
      return Math.max(4, Math.min(16, r));
    }
    let svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" preserveAspectRatio="none">';
    let extra = '';
    (items.entries || []).forEach(function (e) {
      const y = yAt(e.px);
      if (y == null || y < 2 || y > h - 2) return;
      svg += '<line x1="0" y1="' + y + '" x2="' + (w - 48) + '" y2="' + y + '" stroke="' + e.color + '" stroke-width="1.1" stroke-dasharray="4 3" pointer-events="none"/>';
      extra += '<div class="wal-lab" style="top:' + y + 'px;background:' + e.color + '">' + escHtml(e.label) + ' · ' + (e.side || '') + ' @ ' + fmtPrice(e.px, false, currentCoin()) + '</div>';
    });
    fills.forEach(function (f, i) {
      const x = f._x, y = f._y, r = rad(f);
      if (x == null || y == null) return;
      const col = f.side === 'sell' ? '#ff4d6a' : '#00ff9c';
      svg += '<circle class="wal-fill" data-fi="' + i + '" cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + col + '" fill-opacity="0.85" stroke="#0b0b0f" stroke-width="1"/>';
    });
    svg += '</svg>';
    extra += '<div class="wal-tip" id="walTip" hidden></div>';
    host.innerHTML = svg + extra;
    host._walFills = fills;
    if (!host._walBound) {
      host._walBound = true;
      host.addEventListener('pointermove', function (ev) {
        const t = ev.target && ev.target.closest && ev.target.closest('.wal-fill');
        const tip = host.querySelector('.wal-tip');
        if (!t || !tip) { if (tip) tip.hidden = true; return; }
        const f = (host._walFills || [])[Number(t.getAttribute('data-fi'))];
        if (!f) { tip.hidden = true; return; }
        const r = host.getBoundingClientRect();
        tip.hidden = false;
        tip.style.left = Math.max(8, Math.min(r.width - 180, ev.clientX - r.left + 10)) + 'px';
        tip.style.top = Math.max(8, ev.clientY - r.top - 12) + 'px';
        const when = (function () {
          try {
            return tzFormatter({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(f.t * 1000));
          } catch (e) { return ''; }
        })();
        tip.innerHTML = '<b>' + escHtml(f.name || shortWallet(f.address)) + '</b> · <span class="' + (f.side === 'sell' ? 'dn' : 'up') + '">' + (f.side === 'sell' ? 'Sell' : 'Buy') + '</span>' +
          (f.dir ? ' · ' + escHtml(f.dir) : '') +
          '<div>' + fmtPrice(f.px, true, currentCoin()) + (f.sz > 0 ? ' · ' + trimFixed(f.sz, 6) : '') +
          (f.notional > 0 ? ' · ' + fmtUsd(f.notional) : '') + '</div>' +
          (f.pnl ? '<div class="' + (f.pnl >= 0 ? 'up' : 'dn') + '">Closed PnL ' + fmtUsd(f.pnl, true) + '</div>' : '') +
          (when ? '<div class="muted">' + when + '</div>' : '');
      });
      host.addEventListener('pointerleave', function () {
        const tip = host.querySelector('.wal-tip');
        if (tip) tip.hidden = true;
      });
    }
  }
  function shortWallet(a) {
    a = String(a || '');
    return a.length > 12 ? a.slice(0, 6) + '…' + a.slice(-4) : a;
  }
  function escHtml(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function renderWalTradesMenu() {
    const menu = $('walTradesMenu');
    if (!menu || !window.TDHolders || typeof TDHolders.traderList !== 'function') return;
    const on = !TDHolders.tradesOn || TDHolders.tradesOn();
    const rows = TDHolders.traderList() || [];
    menu.innerHTML = '<label class="wal-menu-on"><input type="checkbox" id="walTradesOn"' + (on ? ' checked' : '') + '><span>Wallet trades</span></label>' +
      (rows.length ? rows.map(function (r) {
        if (r.kind === 'link') return '<div class="wal-menu-row muted">' + escHtml(r.name) + ' · no public address</div>';
        return '<label class="wal-menu-row"><input type="checkbox" data-mute="' + r.address + '"' + (r.muted ? '' : ' checked') + (on ? '' : ' disabled') + '>' +
          '<i style="background:' + r.color + '"></i><span>' + escHtml(r.name) + '</span></label>';
      }).join('') : '<div class="wal-menu-row muted">No wallets yet. Add one in Holders.</div>') +
      '<button type="button" class="wal-menu-link" id="walOpenHolders">Open Holders</button>';
  }
  function bindWalTradesUi() {
    const btn = $('btnWalTrades');
    const menu = $('walTradesMenu');
    if (!btn || btn._bound) return;
    btn._bound = true;
    function syncBtn() {
      const on = window.TDHolders && TDHolders.tradesOn ? TDHolders.tradesOn() : true;
      btn.classList.toggle('on', !!on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      const open = menu && menu.hidden;
      if (menu) menu.hidden = !open;
      if (open) {
        const go = function () { renderWalTradesMenu(); syncBtn(); };
        if (window.TDHolders) go();
        else if (typeof ensureFeature === 'function') ensureFeature('holders').then(go);
      }
    });
    document.addEventListener('click', function (ev) {
      if (!menu || menu.hidden) return;
      if (menu.contains(ev.target) || ev.target === btn) return;
      menu.hidden = true;
    });
    if (menu) menu.addEventListener('change', function (ev) {
      const t = ev.target;
      if (!t || !window.TDHolders) return;
      if (t.id === 'walTradesOn') TDHolders.setTradesOn(t.checked);
      const addr = t.getAttribute && t.getAttribute('data-mute');
      if (addr && TDHolders.setTraderMuted) TDHolders.setTraderMuted(addr, !t.checked);
      renderWalTradesMenu();
      syncBtn();
      requestDecorPaint();
    });
    if (menu) menu.addEventListener('click', function (ev) {
      if (ev.target && ev.target.id === 'walOpenHolders') {
        menu.hidden = true;
        if (typeof setView === 'function') setView('holders');
      }
    });
    syncBtn();
  }

  function tickSizeOf(px) {
    const p = px > 0 ? px : displayPx(state.coin);
    const meta = liveMeta[state.coin] || {};
    if (meta.tick > 0) return meta.tick;
    return priceMinMove(currentCoin(), p);
  }
  function fmtMeasVol(x) {
    if (!(x > 0)) return '';
    const units = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];
    for (let i = 0; i < units.length; i++) {
      if (x >= units[i][0]) {
        const n = x / units[i][0];
        const s = n.toFixed(3);
        return s.replace(/\.0+$/, '').replace(/(\.[1-9]*)0+$/, '$1') + ' ' + units[i][1];
      }
    }
    return (x >= 10 ? x.toFixed(3) : x.toFixed(4)).replace(/\.?0+$/, '');
  }
  function measurePointTime(pt) {
    if (!pt) return null;
    if (typeof pt.time === 'number' && isFinite(pt.time)) return pt.time;
    return timeAtXGuess(pt.x);
  }
  function measureRangeStats(m) {
    const p1 = m.a.price, p2 = m.b.price;
    const dp = (p2 || 0) - (p1 || 0);
    const pct = p1 ? (dp / p1) * 100 : 0;
    const up = dp >= 0;
    let barsN = 0, dur = '', volSum = 0, hasVol = false, quoteSum = 0, hasQuote = false;
    const t1 = measurePointTime(m.a), t2 = measurePointTime(m.b);
    if (t1 != null && t2 != null) {
      const lo = Math.min(t1, t2), hi = Math.max(t1, t2);
      const dt = Math.abs(hi - lo);
      const step = (bars.length >= 2) ? Math.abs(bars[bars.length - 1].time - bars[bars.length - 2].time) : tfSeconds(state.tf);
      barsN = step ? Math.max(1, Math.round(dt / step) || 1) : 1;
      dur = fmtDuration(dt) || '0s';
      (bars || []).forEach(function (b) {
        if (!b || b.time < lo || b.time > hi) return;
        if (b.quote > 0) { quoteSum += b.quote; hasQuote = true; }
        if (b.vol > 0) { volSum += b.vol; hasVol = true; }
      });
    }
    const tick = tickSizeOf(p1 || p2);
    const ticks = tick > 0 ? Math.round(Math.abs(dp) / tick) : 0;
    const vol = hasQuote ? quoteSum : (hasVol ? volSum : 0);
    return { dp: dp, pct: pct, up: up, barsN: barsN, dur: dur, ticks: ticks, vol: vol };
  }
  function measureSvg(m, w, h) {
    const x1 = m.a.x, y1 = m.a.y, x2 = m.b.x, y2 = m.b.y;
    const rx = Math.min(x1, x2), ry = Math.min(y1, y2);
    const rw = Math.max(1, Math.abs(x2 - x1)), rh = Math.max(1, Math.abs(y2 - y1));
    const st = measureRangeStats(m);
    const col = st.up ? '#00ff9c' : '#ff4d6a';
    const fill = st.up ? 'rgba(41,98,255,0.2)' : 'rgba(242,54,69,0.2)';
    const midX = rx + rw / 2, midY = ry + rh / 2;
    let s = '<defs><marker id="measArrV" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">' +
      '<path d="M0 1 L10 5 L0 9 z" fill="' + col + '"/></marker>' +
      '<marker id="measArrH" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">' +
      '<path d="M0 1 L10 5 L0 9 z" fill="' + col + '"/></marker></defs>';
    s += '<rect x="' + rx + '" y="' + ry + '" width="' + rw + '" height="' + rh + '" fill="' + fill + '" stroke="none"/>';
    /* vertical arrow in the middle, pointing at the end price */
    s += '<line x1="' + midX + '" y1="' + y1 + '" x2="' + midX + '" y2="' + y2 + '" stroke="' + col + '" stroke-width="1.6" marker-end="url(#measArrV)"/>';
    /* horizontal arrow across time, pointing toward the end */
    s += '<line x1="' + x1 + '" y1="' + midY + '" x2="' + x2 + '" y2="' + midY + '" stroke="' + col + '" stroke-width="1.6" marker-end="url(#measArrH)"/>';
    return s;
  }
  function measureLabelHtml(m, w, h) {
    const st = measureRangeStats(m);
    const x1 = m.a.x, y1 = m.a.y, x2 = m.b.x, y2 = m.b.y;
    const rx = Math.min(x1, x2), ry = Math.min(y1, y2);
    const rw = Math.abs(x2 - x1), rh = Math.abs(y2 - y1);
    const abs = Math.abs(st.dp);
    const d = marketPriceDecimals(currentCoin(), abs || Math.abs(st.dp) || 1);
    const body = abs.toFixed(d).replace(/\.0+$/, '').replace(/(\.[1-9]*)0+$/, '$1');
    const sign = st.dp > 0 ? '+' : (st.dp < 0 ? '-' : '');
    const pctSign = st.pct > 0 ? '+' : (st.pct < 0 ? '-' : '');
    const line1 = sign + body + ' (' + pctSign + Math.abs(st.pct).toFixed(2) + '%)' + (st.ticks ? ' , ' + st.ticks : '');
    const line2 = (st.barsN ? (st.barsN + ' bars') : '—') + (st.dur ? (', ' + st.dur) : '');
    const line3 = 'Vol ' + (st.vol > 0 ? fmtMeasVol(st.vol) : '—');
    /* Estimate box size so we can clamp/flip and keep every line on-screen. */
    const lines = [line1, line2, line3];
    let maxChars = 0;
    lines.forEach(function (s) { if (s.length > maxChars) maxChars = s.length; });
    const boxW = Math.min(Math.max(w - 16, 80), Math.ceil(maxChars * 7.4) + 22);
    const boxH = 16 * lines.length + 14;
    const cx = rx + rw / 2;
    const pad = 6;
    let top;
    if (st.up) {
      top = ry - 8 - boxH;
      if (top < pad) top = Math.min(h - boxH - pad, ry + rh + 8);
    } else {
      top = ry + rh + 8;
      if (top + boxH > h - pad) top = Math.max(pad, ry - 8 - boxH);
    }
    if (top < pad) top = pad;
    if (top + boxH > h - pad) top = Math.max(pad, h - boxH - pad);
    let left = cx - boxW / 2;
    if (left < pad) left = pad;
    if (left + boxW > w - pad) left = Math.max(pad, w - boxW - pad);
    let html = '<div class="meas-lab' + (st.up ? '' : ' dn') + '" style="left:' + left + 'px;top:' + top + 'px;width:' + boxW + 'px;transform:none">';
    html += '<span>' + line1 + '</span>';
    html += '<span>' + line2 + '</span>';
    html += '<span>' + line3 + '</span>';
    html += '</div>';
    return html;
  }

  function fmtDuration(sec) {
    if (!(sec > 0)) return '';
    if (sec < 60) return sec + 's';
    if (sec < 3600) return Math.round(sec / 60) + 'm';
    if (sec < 86400) {
      const h = Math.floor(sec / 3600), m = Math.round((sec % 3600) / 60);
      return h + 'h' + (m ? (' ' + m + 'm') : '');
    }
    const d = Math.floor(sec / 86400), h = Math.round((sec % 86400) / 3600);
    return d + 'd' + (h ? (' ' + h + 'h') : '');
  }

  function renderCrosshair() {
    renderDrawings();
  }

  function clearCrosshair() {
    crosshair = null;
    if (chartPanOff && drawTool === 'cursor' && !measure) setChartInteractive(true);
    renderDrawings();
  }

  function localXY(ev, host) {
    const r = host.getBoundingClientRect();
    const pt = ev.touches ? ev.touches[0] || ev.changedTouches[0] : ev;
    return { x: pt.clientX - r.left, y: pt.clientY - r.top };
  }

  function hitDrawing(x, y) {
    const list = coinDraws();
    for (let i = list.length - 1; i >= 0; i--) {
      const d = list[i];
      if (d.type === 'hline') {
        const yy = yAt(d.price);
        if (yy != null && Math.abs(yy - y) <= 7) return d;
      } else if (d.type === 'trend') {
        const x1 = xAtTime(d.t1), y1 = yAt(d.p1), x2 = xAtTime(d.t2), y2 = yAt(d.p2);
        if (x1 == null || y1 == null || x2 == null || y2 == null) continue;
        if (distToSeg(x, y, x1, y1, x2, y2) <= 7) return d;
      }
    }
    return null;
  }
  function distToSeg(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    if (!l2) return Math.hypot(px - x1, py - y1);
    let t = ((px - x1) * dx + (py - y1) * dy) / l2;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function setDrawTool(t) {
    if (t !== 'cursor' && t !== 'hline' && t !== 'trend' && t !== 'measure') return;
    drawTool = t;
    pendingTrend = null;
    if (t !== 'measure') measure = null;
    const list = $('toolList');
    if (list) list.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x.getAttribute('data-tool') === t));
    setChartInteractive(t === 'cursor');
    renderDrawings();
  }
  function pushDrawUndo() {
    const id = drawStoreId();
    if (!drawUndo[id]) drawUndo[id] = [];
    drawUndo[id].push(JSON.parse(JSON.stringify(coinDraws())));
    if (drawUndo[id].length > 40) drawUndo[id].shift();
  }
  function undoDraw() {
    const id = drawStoreId();
    const st = drawUndo[id];
    if (!st || !st.length) return false;
    drawings[id] = st.pop();
    selectedDraw = null;
    saveDrawings();
    requestDecorPaint();
    return true;
  }
  function deleteSelectedDraw() {
    if (!selectedDraw) return false;
    pushDrawUndo();
    drawings[drawStoreId()] = coinDraws().filter((d) => d.id !== selectedDraw);
    selectedDraw = null;
    saveDrawings();
    requestDecorPaint();
    return true;
  }
  function clearAllDraws() {
    if (!coinDraws().length) return;
    if (!confirm('Clear all drawings on ' + state.coin + '?')) return;
    pushDrawUndo();
    drawings[drawStoreId()] = [];
    selectedDraw = null;
    saveDrawings();
    requestDecorPaint();
  }

  function bindChartUi() {
    loadDrawings();
    const colors = $('toolColors');
    if (colors && !colors.childElementCount) {
      DRAW_COLORS.forEach((c) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.style.background = c;
        b.setAttribute('data-color', c);
        if (c === drawColor) b.classList.add('on');
        colors.appendChild(b);
      });
    }
    const toggle = $('toolsToggle');
    const tools = $('chartTools');
    if (toggle && tools) {
      if (window.matchMedia && window.matchMedia('(max-width: 480px)').matches) tools.classList.add('collapsed');
      else tools.classList.remove('collapsed');
      toggle.onclick = function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        tools.classList.toggle('collapsed');
      };
    }
    if ($('toolList')) $('toolList').addEventListener('click', (ev) => {
      ev.stopPropagation();
      const col = ev.target.closest && ev.target.closest('[data-color]');
      if (col) {
        drawColor = col.getAttribute('data-color');
        $('toolColors').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === col));
        if (selectedDraw) {
          const d = coinDraws().find((x) => x.id === selectedDraw);
          if (d && d.color !== drawColor) { pushDrawUndo(); d.color = drawColor; saveDrawings(); renderDrawings(); }
        }
        return;
      }
      const b = ev.target.closest && ev.target.closest('[data-tool]');
      if (!b) return;
      const t = b.getAttribute('data-tool');
      if (t === 'del') { deleteSelectedDraw(); return; }
      if (t === 'clear') { clearAllDraws(); return; }
      setDrawTool(t);
    });
    const host = $('chartWrap');
    if (!host) return;
    let start = null;
    let moved = false;

    let dragLimit = null;
    const activePtrs = new Set();
    function cancelLongPress() {
      if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = 0; }
    }
    function axisHit(pt) {
      const w = host.clientWidth || 0, h = host.clientHeight || 0;
      let rw = 60, th = 28;
      try {
        if (chart && chart.priceScale) {
          const pw = chart.priceScale('right').width();
          if (pw > 0) rw = Math.max(48, pw + 4);
        }
      } catch (e) { /* */ }
      return (w > 0 && pt.x >= w - rw) || (h > 0 && pt.y >= h - th);
    }
    function resetTouchState(opts) {
      const abort = !opts || opts.abort !== false;
      cancelLongPress();
      start = null;
      if (abort) {
        dragLimit = null;
        pendingTrend = null;
        if (crosshair && crosshair.drag) {
          crosshair.drag = false;
          crosshair.pinned = true;
        }
      }
      restoreChartInteractive();
    }
    function releasePinch() {
      cancelLongPress();
      start = null;
      dragLimit = null;
      if (crosshair && crosshair.drag) { crosshair.drag = false; crosshair.pinned = true; }
      restoreChartInteractive();
    }
    function onDown(ev) {
      /* A new primary pointer means the previous gesture is over — drop stale ids
         so a lost pointerup on iOS cannot leave the chart in a multi-touch lock. */
      if (ev.isPrimary) activePtrs.clear();
      if (ev.pointerId != null) activePtrs.add(ev.pointerId);
      if (activePtrs.size > 1) {
        releasePinch();
        return;
      }
      /* Right-click cancels an active or finished measure; no browser menu. */
      if (ev.button === 2 || ev.button === 3) {
        ev.preventDefault();
        ev.stopPropagation();
        suppressChartMenu = Date.now();
        if (measure) {
          measure = null;
          start = null;
          renderDrawings();
          if (drawTool === 'cursor') restoreChartInteractive();
        }
        return;
      }
      if (ev.target.closest && (ev.target.closest('#chartTools') || ev.target.closest('.tv-x'))) {
        restoreChartInteractive();
        return;
      }
      const dragEl = ev.target.closest && ev.target.closest('[data-drag-limit]');
      if (dragEl) {
        ev.preventDefault();
        dragLimit = dragEl.getAttribute('data-drag-limit');
        start = { x: 0, y: 0, t: Date.now() };
        moved = false;
        setChartInteractive(false);
        return;
      }
      const pt = localXY(ev, host);
      const useMeasure = drawTool === 'measure' || !!(ev.shiftKey && ev.pointerType !== 'touch' && ev.button === 0);
      /* Hyperliquid / TradingView: Shift+click (or the measure tool) sets point A.
         Release Shift and the button — the box follows the mouse. A second left
         click pins it. A later click or Esc clears it. Right-click still cancels. */
      if (measure && measure.a && measure.live && ev.button === 0) {
        ev.preventDefault();
        ev.stopPropagation();
        setChartInteractive(false);
        measure.b = { x: pt.x, y: pt.y, price: priceAtY(pt.y), time: timeAtXGuess(pt.x) };
        measure.live = false;
        measure.pinned = true;
        start = null;
        renderDrawings();
        return;
      }
      if (measure && measure.a && !measure.live && ev.button === 0 && !useMeasure) {
        measure = null;
        renderDrawings();
        /* Fall through so the same gesture can still pan the chart. */
      }
      /* Price and time scales belong to Lightweight Charts — never steal them. */
      if (drawTool === 'cursor' && !useMeasure && axisHit(pt)) {
        cancelLongPress();
        start = null;
        restoreChartInteractive();
        return;
      }
      start = { x: pt.x, y: pt.y, t: Date.now(), shift: useMeasure && ev.button === 0 && ev.pointerType !== 'touch' && !!ev.shiftKey, btn: ev.button };
      moved = false;
      cancelLongPress();
      /* Unstick a dead chart on a fresh tap, but not when we're about to steal the drag. */
      if (drawTool === 'cursor' && !useMeasure) restoreChartInteractive();
      if (useMeasure) {
        ev.preventDefault();
        ev.stopPropagation();
        setChartInteractive(false);
        try { if (ev.pointerId != null) host.setPointerCapture(ev.pointerId); } catch (e) { /* */ }
        const price = priceAtY(pt.y), time = timeAtXGuess(pt.x);
        measure = { a: { x: pt.x, y: pt.y, price: price, time: time }, b: null, live: true };
        renderDrawings();
        return;
      }
      if (drawTool === 'hline' || drawTool === 'trend') {
        ev.preventDefault();
        setChartInteractive(false);
        return;
      }
      /* Limit-order long-press pill removed; chart stays interactive for pan/pinch. */
    }
    function onMove(ev) {
      if (activePtrs.size > 1) {
        releasePinch();
        return;
      }
      if (measure && measure.a && measure.live) {
        ev.preventDefault();
        const pt = localXY(ev, host);
        if (start && Math.hypot(pt.x - start.x, pt.y - start.y) > 8) moved = true;
        measure.b = { x: pt.x, y: pt.y, price: priceAtY(pt.y), time: timeAtXGuess(pt.x) };
        renderDrawings();
        return;
      }
      if (!start) return;
      const pt = localXY(ev, host);
      if (Math.hypot(pt.x - start.x, pt.y - start.y) > 8) moved = true;
      if (measure && measure.a) {
        ev.preventDefault();
        measure.b = { x: pt.x, y: pt.y, price: priceAtY(pt.y), time: timeAtXGuess(pt.x) };
        renderDrawings();
        return;
      }
      if (crosshair && crosshair.drag) {
        ev.preventDefault();
        const price = priceAtY(pt.y);
        if (price > 0) { crosshair.price = price; crosshair.x = pt.x; renderCrosshair(); }
        return;
      }
      if (dragLimit) {
        ev.preventDefault();
        const price = priceAtY(pt.y);
        if (price > 0) movePending(dragLimit, price);
        return;
      }
      if (drawTool === 'trend' && pendingTrend) {
        ev.preventDefault();
        pendingTrend.preview = pt;
        // preview via temporary measure-like line
        measure = null;
        renderDrawings();
        const hostEl = $('chartDraw');
        if (hostEl && pendingTrend) {
          const x1 = pendingTrend.x, y1 = pendingTrend.y, x2 = pt.x, y2 = pt.y;
          const prev = hostEl.querySelector('svg');
          if (prev) {
            const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
            line.setAttribute('x1', x1); line.setAttribute('y1', y1);
            line.setAttribute('x2', x2); line.setAttribute('y2', y2);
            line.setAttribute('stroke', drawColor); line.setAttribute('stroke-width', '1.4');
            line.setAttribute('stroke-dasharray', '4 3');
            prev.appendChild(line);
          }
        }
      }
    }
    function onUp(ev) {
      if (ev.pointerId != null) activePtrs.delete(ev.pointerId);
      if (activePtrs.size > 0) {
        cancelLongPress();
        start = null;
        restoreChartInteractive();
        return;
      }
      const pt = localXY(ev, host);
      cancelLongPress();
      if (measure && measure.pinned) {
        measure.pinned = false;
        start = null;
        try { if (ev.pointerId != null) host.releasePointerCapture(ev.pointerId); } catch (e) { /* */ }
        if (drawTool === 'cursor' && !ev.shiftKey) restoreChartInteractive();
        else setChartInteractive(drawTool !== 'cursor' ? false : !ev.shiftKey);
        renderDrawings();
        return;
      }
      if (measure && measure.a && measure.live) {
        /* First click released: keep following the mouse with no button held. */
        if (!measure.b) {
          measure.b = { x: pt.x, y: pt.y, price: priceAtY(pt.y), time: timeAtXGuess(pt.x) };
        }
        start = null;
        try { if (ev.pointerId != null) host.releasePointerCapture(ev.pointerId); } catch (e) { /* */ }
        setChartInteractive(false);
        renderDrawings();
        return;
      }
      if (dragLimit) {
        dragLimit = null;
        start = null;
        restoreChartInteractive();
        return;
      }
      if (crosshair && crosshair.drag) {
        crosshair.drag = false;
        crosshair.pinned = true;
        start = null;
        restoreChartInteractive();
        return;
      }
      if (drawTool === 'hline' && start && !moved) {
        const price = priceAtY(pt.y);
        if (price > 0) {
          pushDrawUndo();
          coinDraws().push({ id: 'd' + Date.now(), type: 'hline', price: price, color: drawColor });
          saveDrawings();
        }
        start = null;
        finishDrawing();
        return;
      } else if (drawTool === 'trend') {
        const price = priceAtY(pt.y), time = timeAtX(pt.x);
        if (!pendingTrend) {
          pendingTrend = { x: pt.x, y: pt.y, price: price, time: time };
        } else {
          pushDrawUndo();
          coinDraws().push({
            id: 'd' + Date.now(), type: 'trend',
            t1: pendingTrend.time, p1: pendingTrend.price,
            t2: time, p2: price, color: drawColor
          });
          pendingTrend = null;
          saveDrawings();
          start = null;
          finishDrawing();
          return;
        }
        start = null;
        return;
      } else if (drawTool === 'cursor' && start && !moved) {
        if (measure && !measure.live) {
          measure = null;
          start = null;
          renderDrawings();
          if (drawTool === 'cursor') restoreChartInteractive();
          return;
        }
        const hit = hitDrawing(pt.x, pt.y);
        if (hit) {
          selectedDraw = hit.id;
          if (hit.color) {
            drawColor = hit.color;
            if ($('toolColors')) $('toolColors').querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.getAttribute('data-color') === drawColor));
          }
          renderDrawings();
        } else {
          selectedDraw = null;
          if (measure && !measure.live) measure = null;
          const t = timeAtX(pt.x);
          if (t && showTradeTipAtTime(t, true)) { /* pin B/S tip */ }
          else hideTradeTip(true);
          renderDrawings();
        }
      }
      start = null;
      if (drawTool === 'cursor') restoreChartInteractive();
    }

    function onHover(ev) {
      /* Built-in chart crosshair is enough. */
    }
    function onLeave(ev) { /* built-in crosshair is enough */ }
    function onCancel(ev) {
      if (measure && measure.live) return;
      if (ev && ev.pointerId != null) activePtrs.delete(ev.pointerId);
      activePtrs.clear();
      resetTouchState({ abort: true });
    }
    host.addEventListener('pointerdown', onDown, true);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    host.addEventListener('lostpointercapture', onCancel);
    window.addEventListener('touchcancel', onCancel, { passive: true });
    host.addEventListener('touchstart', function (ev) {
      if (ev.touches && ev.touches.length > 1) releasePinch();
    }, { passive: true });
    window.addEventListener('blur', function () { onCancel({}); });
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        onCancel({});
        if (liveRaf) { clearTimeout(liveRaf); cancelAnimationFrame(liveRaf); liveRaf = 0; }
        if (decorTimer) { clearTimeout(decorTimer); decorTimer = 0; }
        if (headTimer) { clearTimeout(headTimer); headTimer = 0; }
        if (decorRaf) { cancelAnimationFrame(decorRaf); decorRaf = 0; }
        if (obTimer) { clearTimeout(obTimer); obTimer = 0; }
        pendingTick = null;
        if (window.TDFootprint && typeof TDFootprint.pause === 'function') TDFootprint.pause();
        if (window.TDHolders && typeof TDHolders.onPageVis === 'function') TDHolders.onPageVis(true);
      } else {
        if (window.TDFootprint && typeof TDFootprint.resume === 'function') TDFootprint.resume();
        if (window.TDHolders && typeof TDHolders.onPageVis === 'function') TDHolders.onPageVis(false);
        requestDecorPaint();
        scheduleHead();
        scheduleDecor();
        scheduleOb();
        if (!wsIsLive()) refreshPrice({ quiet: true });
        tickSessionClocks();
      }
    });
    host.addEventListener('pointermove', onHover);
    host.addEventListener('pointerleave', onLeave);
    function onChartContextMenu(ev) {
      const over = !!(host && (ev.target === host || (host.contains && host.contains(ev.target))));
      const block = !!(measure || (suppressChartMenu && Date.now() - suppressChartMenu < 1500) || ev.shiftKey && over || drawTool !== 'cursor' || crosshair);
      if (block) {
        ev.preventDefault();
        ev.stopPropagation();
      }
      if (measure && (over || ev.button === 2 || ev.which === 3)) {
        measure = null;
        start = null;
        renderDrawings();
        if (drawTool === 'cursor') restoreChartInteractive();
      }
    }
    host.addEventListener('contextmenu', onChartContextMenu, true);
    window.addEventListener('contextmenu', onChartContextMenu, true);
    window.pendingTrendRef = function () { return pendingTrend; };
  }

  function onCalcMessage(ev) {
    const d = ev.data;
    if (!d || d.type !== 'td-calc-open' || !d.payload) return;
    applyHandoff(d.payload);
  }
  function consumeHandoff() {
    try {
      const raw = localStorage.getItem('td-calc-handoff');
      if (!raw) return;
      const p = JSON.parse(raw);
      localStorage.removeItem('td-calc-handoff');
      if (p && p.v && Date.now() - (p.at || 0) < 60000) applyHandoff(p);
    } catch (e) { /* */ }
  }
  function applyHandoff(p) {
    if (!p) return;
    if (PLATFORMS.indexOf(p.platform) >= 0) {
      state.platform = p.platform;
      state.feePct = state.fees[p.platform];
    }
    if (p.coin && COIN_BY_ID[p.coin]) state.coin = p.coin;
    if (p.side === 'long' || p.side === 'short') state.side = p.side;
    if (p.margin > 0) state.margin = +p.margin;
    if (p.lev >= 1) state.lev = clampLev(p.lev);
    if (p.entry > 0) { state.entry = +p.entry; state.livePrice = state.livePrice || +p.entry; }
    if (p.typ === 'limit' || p.typ === 'market') state.typ = p.typ;
    if (p.limit > 0) state.limitPx = +p.limit;
    if (p.tp > 0 && state.margin > 0) {
      const roi = pnlAt(p.tp) / state.margin * 100;
      if (isFinite(roi)) state.tp = roi;
    }
    if (p.sl > 0 && state.margin > 0) {
      const roi = pnlAt(p.sl) / state.margin * 100;
      if (isFinite(roi)) state.sl = roi;
    }
    saveCalc();
    openOrder(state.side || 'long');
  }



  function getSyncState() {
    return {
      book: {
        balance: book.balance,
        positions: book.positions,
        pending: book.pending,
        history: book.history,
        seq: book.seq,
        resetAt: book.resetAt || 0
      },
      drawings: drawings
    };
  }
  function applySyncState(data) {
    if (!data || !data.book) return;
    syncApplying = true;
    try {
      book.balance = +data.book.balance;
      book.positions = Array.isArray(data.book.positions) ? data.book.positions.slice() : [];
      book.pending = Array.isArray(data.book.pending) ? data.book.pending.slice() : [];
      book.history = Array.isArray(data.book.history) ? data.book.history.slice() : [];
      book.seq = Math.max(+data.book.seq || 1, book.seq || 1);
      book.resetAt = +data.book.resetAt || book.resetAt || 0;
      if (data.drawings && typeof data.drawings === 'object') {
        drawings = data.drawings;
        try { localStorage.setItem(DRAW_KEY, JSON.stringify(drawings)); } catch (e) { /* */ }
      }
      try { localStorage.setItem(PAPER_KEY, JSON.stringify(book)); } catch (e) { /* */ }
    } finally {
      syncApplying = false;
    }
    renderAll();
    renderOverlay();
    try { renderDrawings(); } catch (e) { /* */ }
  }
  function hookCloudSync() {
    function attach() {
      const api = window.TradingDeskSync;
      if (!api || typeof api.connect !== 'function') return false;
      api.connect({
        getState: getSyncState,
        applyState: applySyncState,
        confirm: (msg) => window.confirm(msg)
      });
      return true;
    }
    if (!attach()) window.addEventListener('td-sync-ready', attach, { once: true });
  }


  /* ——— Multi-Chart ——— */
  const MC_KEY = 'td-multi-chart-v1';
  function mcCell(row, col, rowSpan, colSpan) {
    return { row: row, col: col, rowSpan: rowSpan || 1, colSpan: colSpan || 1 };
  }
  function mcGrid(rows, cols) {
    const cells = [];
    for (let r = 1; r <= rows; r++) for (let c = 1; c <= cols; c++) cells.push(mcCell(r, c));
    const col = Array(cols).fill('1fr').join(' ');
    const row = Array(rows).fill('1fr').join(' ');
    return { cols: col, rows: row, cells: cells };
  }
  const MC_LAYOUTS = [
    { id: '1', n: 1, group: 1, cols: '1fr', rows: '1fr', cells: [mcCell(1, 1)] },
    { id: '2v', n: 2, group: 2, cols: '1fr 1fr', rows: '1fr', cells: [mcCell(1, 1), mcCell(1, 2)] },
    { id: '2h', n: 2, group: 2, cols: '1fr', rows: '1fr 1fr', cells: [mcCell(1, 1), mcCell(2, 1)] },
    { id: '3v', n: 3, group: 3, cols: '1fr 1fr 1fr', rows: '1fr', cells: [mcCell(1, 1), mcCell(1, 2), mcCell(1, 3)] },
    { id: '3h', n: 3, group: 3, cols: '1fr', rows: '1fr 1fr 1fr', cells: [mcCell(1, 1), mcCell(2, 1), mcCell(3, 1)] },
    { id: '3l', n: 3, group: 3, cols: '1.15fr 0.85fr', rows: '1fr 1fr', cells: [mcCell(1, 1, 2, 1), mcCell(1, 2), mcCell(2, 2)] },
    { id: '3r', n: 3, group: 3, cols: '0.85fr 1.15fr', rows: '1fr 1fr', cells: [mcCell(1, 1), mcCell(2, 1), mcCell(1, 2, 2, 1)] },
    { id: '3t', n: 3, group: 3, cols: '1fr 1fr', rows: '1.1fr 0.9fr', cells: [mcCell(1, 1, 1, 2), mcCell(2, 1), mcCell(2, 2)] },
    { id: '3b', n: 3, group: 3, cols: '1fr 1fr', rows: '0.9fr 1.1fr', cells: [mcCell(1, 1), mcCell(1, 2), mcCell(2, 1, 1, 2)] },
    { id: '4q', n: 4, group: 4, cols: '1fr 1fr', rows: '1fr 1fr', cells: [mcCell(1, 1), mcCell(1, 2), mcCell(2, 1), mcCell(2, 2)] },
    { id: '4l3', n: 4, group: 4, cols: '1.25fr 0.75fr', rows: '1fr 1fr 1fr', cells: [mcCell(1, 1, 3, 1), mcCell(1, 2), mcCell(2, 2), mcCell(3, 2)] },
    { id: '4r3', n: 4, group: 4, cols: '0.75fr 1.25fr', rows: '1fr 1fr 1fr', cells: [mcCell(1, 1), mcCell(2, 1), mcCell(3, 1), mcCell(1, 2, 3, 1)] },
    { id: '4t3', n: 4, group: 4, cols: '1fr 1fr 1fr', rows: '1.15fr 0.85fr', cells: [mcCell(1, 1, 1, 3), mcCell(2, 1), mcCell(2, 2), mcCell(2, 3)] },
    { id: '4col', n: 4, group: 4, cols: '1fr 1fr 1fr 1fr', rows: '1fr', cells: [mcCell(1, 1), mcCell(1, 2), mcCell(1, 3), mcCell(1, 4)] },
    { id: '5l4', n: 5, group: 5, cols: '1.15fr 0.85fr 0.85fr', rows: '1fr 1fr', cells: [mcCell(1, 1, 2, 1), mcCell(1, 2), mcCell(1, 3), mcCell(2, 2), mcCell(2, 3)] },
    { id: '5r4', n: 5, group: 5, cols: '0.85fr 0.85fr 1.15fr', rows: '1fr 1fr', cells: [mcCell(1, 1), mcCell(1, 2), mcCell(2, 1), mcCell(2, 2), mcCell(1, 3, 2, 1)] },
    { id: '5t4', n: 5, group: 5, cols: '1fr 1fr 1fr 1fr', rows: '1.15fr 0.85fr', cells: [mcCell(1, 1, 1, 4), mcCell(2, 1), mcCell(2, 2), mcCell(2, 3), mcCell(2, 4)] },
    { id: '6x', n: 6, group: 6, cols: '1fr 1fr 1fr', rows: '1fr 1fr', cells: mcGrid(2, 3).cells },
    { id: '6y', n: 6, group: 6, cols: '1fr 1fr', rows: '1fr 1fr 1fr', cells: mcGrid(3, 2).cells },
    { id: '7l6', n: 7, group: 7, cols: '1.1fr 0.8fr 0.8fr 0.8fr', rows: '1fr 1fr', cells: [mcCell(1, 1, 2, 1), mcCell(1, 2), mcCell(1, 3), mcCell(1, 4), mcCell(2, 2), mcCell(2, 3), mcCell(2, 4)] },
    { id: '8x', n: 8, group: 8, cols: '1fr 1fr 1fr 1fr', rows: '1fr 1fr', cells: mcGrid(2, 4).cells },
    { id: '8y', n: 8, group: 8, cols: '1fr 1fr', rows: '1fr 1fr 1fr 1fr', cells: mcGrid(4, 2).cells }
  ];
  const MC_LAYOUT_BY_ID = {};
  MC_LAYOUTS.forEach(function (L) { MC_LAYOUT_BY_ID[L.id] = L; });

  let mc = {
    layout: '1',
    active: 0,
    panes: [{ coin: 'BTC', platform: 'aster', tf: '1m' }],
    sync: { symbol: false, interval: false, crosshair: true, time: false, dateRange: false }
  };
  let mcRuntime = [];
  let loadCtx = null;
  let mcSyncing = false;
  let mcPollTimer = 0;
  let mcExtraSubs = [];
  let mcReady = false;

  function isMulti() { return mc.layout !== '1' && (mcRuntime.length > 1 || mc.panes.length > 1); }
  let decorPane = null;
  let mcDecorLock = false;
  function mcLayer(which) {
    const p = decorPane || (isMulti() && typeof activePane === 'function' && activePane());
    if (p) {
      if (which === 'overlay' && p.overlay) return p.overlay;
      if (which === 'draw' && p.draw) return p.draw;
      if (which === 'sess' && p.sess) return p.sess;
      if (which === 'vp' && p.vp) return p.vp;
      if (which === 'wal' && p.wal) return p.wal;
    }
    if (which === 'overlay') return $('chartOverlay');
    if (which === 'draw') return $('chartDraw');
    if (which === 'sess') return $('sessMarks');
    if (which === 'vp') return $('vpLayer');
    if (which === 'wal') return $('walTrades');
    return $(which);
  }
  function paintOtherPaneDecor() {
    if (mcDecorLock || !isMulti() || !mcRuntime.length) return;
    mcDecorLock = true;
    const snap = { chart: chart, series: series, bars: bars, coin: state.coin, plat: state.platform, tf: state.tf };
    mcRuntime.forEach(function (p) {
      if (p.i === mc.active || !p.chart || !p.series) return;
      decorPane = p;
      chart = p.chart; series = p.series; bars = p.bars || [];
      state.coin = p.coin; state.platform = p.platform; state.tf = p.tf;
      try { renderOverlay(); renderDrawings(); paintWalTrades(); if (typeof renderPaneDecor === 'function') renderPaneDecor(p); } catch (e) { /* */ }
    });
    decorPane = null;
    chart = snap.chart; series = snap.series; bars = snap.bars;
    state.coin = snap.coin; state.platform = snap.plat; state.tf = snap.tf;
    mcDecorLock = false;
  }
  function mcLayout() { return MC_LAYOUT_BY_ID[mc.layout] || MC_LAYOUT_BY_ID['1']; }
  function activePane() { return mcRuntime[mc.active] || mcRuntime[0] || null; }

  function saveMc() {
    try {
      const panes = (mcRuntime.length ? mcRuntime : mc.panes).map(function (p) {
        return { coin: p.coin, platform: p.platform, tf: p.tf };
      });
      if (mcRuntime[mc.active]) {
        panes[mc.active] = { coin: state.coin, platform: state.platform, tf: state.tf };
      }
      localStorage.setItem(MC_KEY, JSON.stringify({
        layout: mc.layout, active: mc.active, panes: panes, sync: mc.sync
      }));
    } catch (e) { /* */ }
  }
  function loadMc() {
    try {
      const raw = JSON.parse(localStorage.getItem(MC_KEY) || 'null');
      if (!raw || typeof raw !== 'object') return;
      if (MC_LAYOUT_BY_ID[raw.layout]) mc.layout = raw.layout;
      if (Array.isArray(raw.panes) && raw.panes.length) {
        mc.panes = raw.panes.map(function (p) {
          return {
            coin: (p && COIN_BY_ID[p.coin]) ? p.coin : state.coin,
            platform: (p && PLATFORMS.indexOf(p.platform) >= 0) ? p.platform : state.platform,
            tf: (p && TFS.indexOf(p.tf) >= 0) ? p.tf : state.tf
          };
        });
      }
      if (raw.sync && typeof raw.sync === 'object') {
        mc.sync.symbol = !!raw.sync.symbol;
        mc.sync.interval = !!raw.sync.interval;
        mc.sync.crosshair = raw.sync.crosshair !== false;
        mc.sync.time = !!raw.sync.time;
        mc.sync.dateRange = !!raw.sync.dateRange;
      }
      const n = (MC_LAYOUT_BY_ID[mc.layout] || {}).n || 1;
      if (mc.panes.length < n) mc.panes = fillMcPanes(mc.panes, n);
      if (mc.panes.length > n) mc.panes = mc.panes.slice(0, n);
      mc.active = Math.max(0, Math.min(n - 1, +raw.active || 0));
    } catch (e) { /* */ }
  }

  function fillMcPanes(existing, n) {
    const out = (existing || []).slice();
    const used = {};
    out.forEach(function (p) { if (p && p.coin) used[p.coin] = 1; });
    const prefer = ['BTC', 'SKHYNIX', 'QQQ', 'BRENTOIL', 'ETH', 'HYPE', 'SOL', 'NVDA', 'AMD', 'TSLA', 'SP500', 'SMH'];
    const pool = prefer.concat(COINS.map(function (c) { return c.id; }));
    const plat = state.platform;
    let i = 0;
    while (out.length < n && i < pool.length * 2) {
      const id = pool[i % pool.length];
      i += 1;
      const c = COIN_BY_ID[id];
      if (!c || used[id]) continue;
      if (!coinAvailable(c, plat) && !(c.hl && plat === 'hyperliquid')) {
        if (!coinAvailable(c)) continue;
        const usePlat = c.hl ? 'hyperliquid' : (c.aster ? 'aster' : (c.binance ? 'binance' : plat));
        if (!coinAvailable(c, usePlat)) continue;
        used[id] = 1;
        out.push({ coin: id, platform: usePlat, tf: state.tf || '1m' });
        continue;
      }
      if (!coinAvailable(c, plat)) continue;
      used[id] = 1;
      out.push({ coin: id, platform: plat, tf: state.tf || '1m' });
    }
    while (out.length < n) {
      out.push({ coin: state.coin, platform: state.platform, tf: state.tf || '1m' });
    }
    return out.slice(0, n);
  }

  function chartHost() {
    if (loadCtx && loadCtx.pane && loadCtx.pane.host) return loadCtx.pane.host;
    if (isMulti()) {
      const p = activePane();
      if (p && p.host) return p.host;
    }
    return $('chart');
  }

  function bumpGen(pane) {
    if (pane) { pane.gen = (pane.gen || 0) + 1; return pane.gen; }
    histGen += 1;
    return histGen;
  }
  function readGen(pane) {
    return pane ? (pane.gen || 0) : histGen;
  }
  function currentGen() {
    return readGen(loadPaneRef());
  }
  function loadPaneRef() {
    if (loadCtx && loadCtx.pane) return loadCtx.pane;
    if (isMulti()) return activePane();
    return null;
  }

  function saveGlobalsToPane(pane) {
    if (!pane) return;
    pane.chart = chart;
    pane.series = series;
    pane.bars = bars;
    pane.coin = state.coin;
    pane.platform = state.platform;
    pane.tf = state.tf;
    pane.liveKey = liveChartKey;
  }
  function bindPaneCharts(pane) {
    if (!pane) return;
    chart = pane.chart || null;
    series = pane.series || null;
    bars = pane.bars || [];
    liveChartKey = pane.liveKey || barCacheKey(COIN_BY_ID[pane.coin], pane.tf, pane.platform);
  }

  function venueShort(plat) {
    if (plat === 'hyperliquid') return 'HL';
    if (plat === 'binance') return 'Binance';
    if (plat === 'mexc') return 'MEXC';
    return 'Aster';
  }

  function updatePaneHead(pane) {
    if (!pane || !pane.el) return;
    const head = pane.el.querySelector('.pane-head');
    if (!head) return;
    const c = COIN_BY_ID[pane.coin] || currentCoin();
    const on = pane.tf;
    head.innerHTML = '<button type="button" class="pane-sym" data-pane-pick>' +
      logoHtml(c.id, c.name) +
      '<b>' + (c.name || c.id) + '</b>' +
      '<em>' + venueShort(pane.platform) + '</em></button>' +
      '<div class="pane-tf">' + TFS.map(function (tf) {
        return '<button type="button" data-tf="' + tf + '"' + (tf === on ? ' class="on"' : '') + '>' + TF_LABEL[tf] + '</button>';
      }).join('') + '</div>';
    head.hidden = !isMulti();
  }

  function renderMcMenu() {
    const box = $('mcMenu');
    if (!box) return;
    let html = '<h4>Multi-Chart</h4>';
    let last = 0;
    MC_LAYOUTS.forEach(function (L) {
      if (L.group !== last) {
        if (last) html += '</div></div>';
        html += '<div class="mc-row"><span class="n">' + L.group + '</span><div class="mc-icons">';
        last = L.group;
      }
      html += '<button type="button" class="mc-icon' + (mc.layout === L.id ? ' on' : '') + '" data-mc-layout="' + L.id + '" title="' + L.n + ' chart' + (L.n > 1 ? 's' : '') + '">' +
        '<span class="mc-icon-grid" style="grid-template-columns:' + L.cols + ';grid-template-rows:' + L.rows + '">' +
        L.cells.map(function (c) {
          return '<i style="grid-column:' + c.col + ' / span ' + c.colSpan + ';grid-row:' + c.row + ' / span ' + c.rowSpan + '"></i>';
        }).join('') +
        '</span></button>';
    });
    if (last) html += '</div></div>';
    html += '<h4 class="sub">Multi-Chart Sync</h4>';
    [['symbol', 'Symbol'], ['interval', 'Interval'], ['crosshair', 'Crosshair'], ['time', 'Time'], ['dateRange', 'Date Range']].forEach(function (row) {
      html += '<div class="mc-sync-row"><span>' + row[1] + '</span>' +
        '<button type="button" class="mc-tog' + (mc.sync[row[0]] ? ' on' : '') + '" data-mc-sync="' + row[0] + '" aria-pressed="' + !!mc.sync[row[0]] + '"><i></i></button></div>';
    });
    box.innerHTML = html;
  }

  function openMcMenu(on) {
    const menu = $('mcMenu');
    const btn = $('btnMultiChart');
    const wrap = $('chartWrap');
    if (!menu || !btn) return;
    const show = on == null ? menu.hidden : !!on;
    if (show) {
      renderMcMenu();
      document.body.appendChild(menu);
      const r = btn.getBoundingClientRect();
      const top = Math.round(r.bottom + 6);
      menu.style.top = top + 'px';
      menu.style.right = Math.max(8, Math.round(window.innerWidth - r.right)) + 'px';
      menu.style.left = 'auto';
      menu.style.maxHeight = Math.max(220, window.innerHeight - top - 16) + 'px';
    } else if (wrap && menu.parentElement !== wrap) {
      wrap.appendChild(menu);
    }
    menu.hidden = !show;
    btn.setAttribute('aria-expanded', show ? 'true' : 'false');
  }

  function placeChartChrome() {
    const tools = $('chartTools');
    const wrap = $('chartWrap');
    if (!tools || !wrap) return;
    const tip = $('tradeTip');
    if (isMulti()) {
      const pane = activePane();
      if (pane && pane.el) {
        pane.el.appendChild(tools);
        if (tip) pane.el.appendChild(tip);
      }
    } else if (tools.parentElement !== wrap) {
      const topbar = wrap.querySelector('.chart-topbar');
      if (topbar && topbar.nextSibling) wrap.insertBefore(tools, topbar.nextSibling);
      else wrap.appendChild(tools);
    }
  }

  function bindPaneChartEvents(pane) {
    if (!pane || !pane.chart || pane._bound) return;
    pane._bound = true;
    pane.chart.timeScale().subscribeVisibleLogicalRangeChange(function (range) {
      if (mcSyncing) return;
      if (pane.i === mc.active) {
        requestDecorPaint();
        placeTradeTip();
        maybeLoadOlder(range);
      }
      syncPaneTimes(pane);
    });
    if (pane.chart.timeScale().subscribeVisibleTimeRangeChange) {
      pane.chart.timeScale().subscribeVisibleTimeRangeChange(function () {
        if (!mcSyncing && pane.i === mc.active) requestDecorPaint();
      });
    }
    pane.chart.subscribeCrosshairMove(function (param) {
      if (pane.i === mc.active) onTradeTipCrosshair(param);
      syncPaneCrosshair(pane, param);
    });
  }

  function ensurePaneDom(i, cell) {
    const grid = $('chartGrid');
    let el = grid && grid.querySelector('.chart-pane[data-pane="' + i + '"]');
    if (!el) {
      el = document.createElement('div');
      el.className = 'chart-pane';
      el.setAttribute('data-pane', String(i));
      el.id = 'chartPane' + i;
      el.innerHTML = '<div class="pane-head"></div>' +
        '<div class="chart pane-chart"></div>' +
        '<div class="sess-marks" aria-hidden="true"></div>' +
        '<div class="chart-overlay"></div>' +
        '<div class="chart-draw"></div>' +
        '<div class="wal-trades"></div>' +
        '<div class="vp-layer"></div>';
      grid.appendChild(el);
    }
    el.style.gridColumn = cell.col + ' / span ' + cell.colSpan;
    el.style.gridRow = cell.row + ' / span ' + cell.rowSpan;
    el.classList.toggle('active', i === mc.active);
    const host = i === 0 ? $('chart') : el.querySelector('.pane-chart');
    const overlay = i === 0 ? $('chartOverlay') : el.querySelector('.chart-overlay');
    const draw = i === 0 ? $('chartDraw') : el.querySelector('.chart-draw');
    const sess = i === 0 ? $('sessMarks') : el.querySelector('.sess-marks');
    const vp = i === 0 ? $('vpLayer') : el.querySelector('.vp-layer');
    const wal = i === 0 ? $('walTrades') : el.querySelector('.wal-trades');
    return { el: el, host: host, overlay: overlay, draw: draw, sess: sess, vp: vp, wal: wal };
  }

  function destroyPaneChart(pane) {
    if (!pane) return;
    if (pane.abort) try { pane.abort.abort(); } catch (e) { /* */ }
    if (pane.chart && pane.chart !== chart) {
      try { pane.chart.remove(); } catch (e) { /* */ }
    }
    pane.chart = pane.series = null;
    pane.bars = [];
    pane._bound = false;
  }

  function applyLayout(id, { fromInit } = {}) {
    const L = MC_LAYOUT_BY_ID[id] || MC_LAYOUT_BY_ID['1'];
    const prevLayout = mc.layout;
    const prevRuntime = mcRuntime.slice();
    if (prevRuntime[mc.active]) saveGlobalsToPane(prevRuntime[mc.active]);

    mc.layout = L.id;
    const keep = [];
    if (prevRuntime.length) {
      prevRuntime.forEach(function (p) {
        keep.push({ coin: p.coin, platform: p.platform, tf: p.tf, chart: p.chart, series: p.series, bars: p.bars, liveKey: p.liveKey, gen: p.gen });
      });
    } else {
      mc.panes.forEach(function (p) { keep.push({ coin: p.coin, platform: p.platform, tf: p.tf }); });
    }
    if (!keep.length) {
      keep.push({ coin: state.coin, platform: state.platform, tf: state.tf, chart: chart, series: series, bars: bars, liveKey: liveChartKey, gen: histGen });
    } else if (keep[0] && !keep[0].chart && chart) {
      keep[0].chart = chart;
      keep[0].series = series;
      keep[0].bars = bars;
      keep[0].liveKey = liveChartKey;
      keep[0].coin = state.coin;
      keep[0].platform = state.platform;
      keep[0].tf = state.tf;
    }
    const filled = fillMcPanes(keep, L.n);
    if (mc.active >= L.n) mc.active = 0;

    const grid = $('chartGrid');
    const wrap = $('chartWrap');
    if (!grid || !wrap) return;
    document.body.classList.toggle('multi-chart', L.id !== '1');
    grid.className = 'chart-grid layout-' + (L.id === '1' ? '1' : L.n);
    grid.style.gridTemplateColumns = L.id === '1' ? '' : L.cols;
    grid.style.gridTemplateRows = L.id === '1' ? '' : L.rows;

    /* Drop unused pane DOM / charts */
    grid.querySelectorAll('.chart-pane').forEach(function (el) {
      const i = +el.getAttribute('data-pane');
      if (i >= L.n && i !== 0) {
        if (keep[i]) destroyPaneChart(keep[i]);
        el.remove();
      }
    });
    if (L.id === '1') {
      for (let i = 1; i < keep.length; i++) destroyPaneChart(keep[i]);
    }

    mcRuntime = [];
    for (let i = 0; i < L.n; i++) {
      const spec = filled[i] || filled[0];
      const dom = ensurePaneDom(i, L.cells[i]);
      const prev = keep[i] || {};
      const pane = {
        i: i,
        coin: prev.coin || spec.coin,
        platform: prev.platform || spec.platform,
        tf: prev.tf || spec.tf,
        el: dom.el,
        host: dom.host,
        overlay: dom.overlay,
        draw: dom.draw,
        sess: dom.sess,
        vp: dom.vp,
        chart: prev.chart || null,
        series: prev.series || null,
        bars: prev.bars || [],
        liveKey: prev.liveKey || '',
        gen: prev.gen || 0,
        abort: null,
        _bound: !!(prev.chart && prev._bound)
      };
      if (i === 0 && !pane.chart && chart) {
        pane.chart = chart;
        pane.series = series;
        pane.bars = bars;
        pane.liveKey = liveChartKey;
        pane.coin = state.coin;
        pane.platform = state.platform;
        pane.tf = state.tf;
        pane._bound = true;
      }
      if (pane.chart) bindPaneChartEvents(pane);
      mcRuntime.push(pane);
      updatePaneHead(pane);
    }

    const active = mcRuntime[mc.active] || mcRuntime[0];
    if (active) {
      state.coin = active.coin;
      state.platform = active.platform;
      state.tf = active.tf;
      bindPaneCharts(active);
    }
    placeChartChrome();
    renderTf();
    renderAll();
    sizeChart();
    saveMc();
    openMcMenu(false);
    if ($('mcMenu') && !$('mcMenu').hidden) renderMcMenu();

    /* Load missing panes: active first, others lazy */
    mcRuntime.forEach(function (pane, i) {
      if (pane.chart && pane.bars && pane.bars.length) {
        try { pane.chart.applyOptions({ width: pane.host.clientWidth, height: pane.host.clientHeight }); } catch (e) { /* */ }
        return;
      }
      const delay = (i === mc.active) ? 0 : (fromInit ? 80 + i * 120 : 40 + i * 80);
      setTimeout(function () {
        if (mc.layout !== L.id) return;
        loadPaneChart(pane, { background: i !== mc.active });
      }, delay);
    });
    if (!fromInit && L.id !== '1') subscribeLive();
    startMcPoll();
    if (prevLayout === '1' && L.id !== '1' && active && active.chart) {
      requestAnimationFrame(function () { sizeChart(); renderOverlay(); renderDrawings(); renderSessionMarks(); });
      setTimeout(function () {
        if (mc.layout !== L.id) return;
        sizeChart();
        renderOverlay(); renderDrawings(); renderSessionMarks();
        if (typeof paintOtherPaneDecor === 'function') paintOtherPaneDecor();
      }, 250);
    }
    if (L.id === '1') {
      requestAnimationFrame(function () {
        sizeChart();
        renderOverlay(); renderDrawings(); renderSessionMarks();
        if (!$('chart') || !$('chart').querySelector('canvas')) {
          chart = series = null;
          loadChart();
        }
      });
      subscribeLive();
    }
  }

  let mcLoadQueue = Promise.resolve();
  function loadPaneChart(pane, opts) {
    const run = function () { return loadPaneChartNow(pane, opts); };
    mcLoadQueue = mcLoadQueue.then(run, run);
    return mcLoadQueue;
  }
  async function loadPaneChartNow(pane, opts) {
    if (!pane || !pane.host) return;
    const background = !!(opts && opts.background);
    const want = { coin: pane.coin, platform: pane.platform, tf: pane.tf };
    const snap = {
      chart: chart, series: series, bars: bars, liveChartKey: liveChartKey,
      coin: state.coin, platform: state.platform, tf: state.tf
    };
    loadCtx = { pane: pane, background: background };
    chart = pane.chart || null;
    series = pane.series || null;
    bars = pane.bars || [];
    liveChartKey = pane.liveKey || barCacheKey(COIN_BY_ID[want.coin], want.tf, want.platform);
    state.coin = want.coin;
    state.platform = want.platform;
    state.tf = want.tf;
    try {
      await loadChart({ background: background });
      saveGlobalsToPane(pane);
      pane.coin = want.coin;
      pane.platform = want.platform;
      pane.tf = want.tf;
      bindPaneChartEvents(pane);
      updatePaneHead(pane);
      if (pane.i === mc.active) {
        refreshTradeMarkers();
        renderOverlay(); renderDrawings(); renderSessionMarks();
        renderAssetHead();
      }
    } catch (e) { /* */ }
    loadCtx = null;
    if (background && pane.i !== mc.active) {
      chart = snap.chart;
      series = snap.series;
      bars = snap.bars;
      liveChartKey = snap.liveChartKey;
      state.coin = snap.coin;
      state.platform = snap.platform;
      state.tf = snap.tf;
      try {
        renderAssetHead();
        renderOverlay(); renderDrawings(); renderSessionMarks();
        if (typeof paintOtherPaneDecor === 'function') paintOtherPaneDecor();
      } catch (e) { /* */ }
    } else if (pane.i === mc.active) {
      state.coin = want.coin;
      state.platform = want.platform;
      state.tf = want.tf;
    }
  }

  function setActivePane(i, { force } = {}) {
    if (!mcRuntime[i]) return;
    if (i === mc.active && !force) {
      document.querySelectorAll('.chart-pane').forEach(function (el) {
        el.classList.toggle('active', el.getAttribute('data-pane') === String(i));
      });
      return;
    }
    const prev = activePane();
    if (prev) saveGlobalsToPane(prev);
    stashCurrentBars();
    mc.active = i;
    const pane = mcRuntime[i];
    state.coin = pane.coin;
    state.platform = pane.platform;
    state.tf = pane.tf;
    state.livePrice = (pane.bars && pane.bars.length) ? pane.bars[pane.bars.length - 1].close : null;
    lastTickAt = 0;
    pendingTick = null;
    bindPaneCharts(pane);
    document.querySelectorAll('.chart-pane').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-pane') === String(i));
    });
    placeChartChrome();
    renderTf();
    renderAll();
    if (window.TDHolders) TDHolders.setCoin(pane.coin);
    if (pane.chart && pane.bars && pane.bars.length) {
      sizeChart();
      refreshTradeMarkers();
      renderOverlay(); renderDrawings(); renderSessionMarks();
      subscribeLive();
    } else {
      loadChart();
    }
    saveMc();
  }

  function setPaneTf(i, tf) {
    if (TFS.indexOf(tf) < 0 || !mcRuntime[i]) return;
    if (mc.sync.interval) {
      mcRuntime.forEach(function (p, idx) {
        p.tf = tf;
        updatePaneHead(p);
        if (idx !== i) loadPaneChart(p, { background: true });
      });
      if (i !== mc.active) setActivePane(i);
      state.tf = tf;
      saveUi();
      renderTf();
      loadChart();
    } else {
      mcRuntime[i].tf = tf;
      updatePaneHead(mcRuntime[i]);
      if (i === mc.active) {
        state.tf = tf;
        saveUi();
        renderTf();
        loadChart();
      } else {
        loadPaneChart(mcRuntime[i], { background: true });
      }
    }
    saveMc();
  }

  function onMcCoinChange(id) {
    if (!isMulti()) return;
    if (mc.sync.symbol) {
      mcRuntime.forEach(function (p, idx) {
        const c = COIN_BY_ID[id];
        if (!c || !coinAvailable(c, p.platform)) return;
        p.coin = id;
        updatePaneHead(p);
        if (idx !== mc.active) loadPaneChart(p, { background: true });
      });
    } else if (activePane()) {
      activePane().coin = id;
      updatePaneHead(activePane());
    }
    saveMc();
  }
  function onMcPlatformChange(id) {
    if (!isMulti() || !activePane()) return;
    activePane().platform = id;
    updatePaneHead(activePane());
    saveMc();
  }
  function onMcTfChange(tf) {
    if (!isMulti()) return;
    if (mc.sync.interval) {
      mcRuntime.forEach(function (p, idx) {
        p.tf = tf;
        updatePaneHead(p);
        if (idx !== mc.active) loadPaneChart(p, { background: true });
      });
    } else if (activePane()) {
      activePane().tf = tf;
      updatePaneHead(activePane());
    }
    saveMc();
  }

  function syncPaneCrosshair(src, param) {
    if (!isMulti() || !mc.sync.crosshair || mcSyncing) return;
    if (!param || param.time == null) {
      mcSyncing = true;
      mcRuntime.forEach(function (p) {
        if (p === src || !p.chart) return;
        try { p.chart.clearCrosshairPosition(); } catch (e) { /* */ }
      });
      mcSyncing = false;
      return;
    }
    const t = toUnixSec(param.time);
    if (!t) return;
    mcSyncing = true;
    mcRuntime.forEach(function (p) {
      if (p === src || !p.chart || !p.series || !p.bars || !p.bars.length) return;
      let bar = null;
      for (let i = p.bars.length - 1; i >= 0; i--) {
        if (p.bars[i].time <= t) { bar = p.bars[i]; break; }
      }
      if (!bar) bar = p.bars[0];
      try { p.chart.setCrosshairPosition(bar.close, bar.time, p.series); } catch (e) { /* */ }
    });
    mcSyncing = false;
  }

  function syncPaneTimes(src) {
    if (!isMulti() || mcSyncing || !src || !src.chart) return;
    if (!mc.sync.time && !mc.sync.dateRange) return;
    let range = null;
    try { range = src.chart.timeScale().getVisibleRange(); } catch (e) { return; }
    if (!range || range.from == null || range.to == null) return;
    mcSyncing = true;
    mcRuntime.forEach(function (p) {
      if (p === src || !p.chart) return;
      try {
        if (mc.sync.dateRange) {
          p.chart.timeScale().setVisibleRange({ from: range.from, to: range.to });
        } else if (mc.sync.time) {
          const pr = p.chart.timeScale().getVisibleRange();
          if (!pr) return;
          const span = pr.to - pr.from;
          if (!(span > 0)) return;
          p.chart.timeScale().setVisibleRange({ from: range.to - span, to: range.to });
        }
      } catch (e) { /* */ }
    });
    mcSyncing = false;
  }

  function routeCandleToPanes(bar, coin, interval, plat) {
    if (!isMulti() || !bar) return;
    mcRuntime.forEach(function (p) {
      if (p.i === mc.active) return;
      if (p.tf !== interval || p.platform !== plat) return;
      const c = COIN_BY_ID[p.coin];
      if (plat === 'hyperliquid') {
        if (!c || !c.hl || c.hl.coin !== coin) return;
      } else if (plat === 'binance') {
        if (!c || !c.binance || String(c.binance.symbol).toUpperCase() !== String(coin).toUpperCase()) return;
      } else if (plat === 'aster') {
        if (!c || !c.aster || String(c.aster.symbol).toUpperCase() !== String(coin).toUpperCase()) return;
      } else return;
      applyBarToPane(p, bar);
    });
  }

  function applyBarToPane(pane, bar) {
    if (!pane || !pane.series || !bar || !bar.time) return;
    bar = normalizeBars([bar], pane.tf)[0];
    if (!bar) return;
    if (!pane.bars) pane.bars = [];
    const last = pane.bars[pane.bars.length - 1];
    if (!last) {
      pane.bars = [bar];
      try { pane.series.setData(pane.bars); } catch (e) { /* */ }
      return;
    }
    if (bar.time === last.time) {
      pane.bars[pane.bars.length - 1] = {
        time: bar.time, open: last.open,
        high: Math.max(last.high, bar.high),
        low: Math.min(last.low, bar.low),
        close: bar.close,
        vol: (bar.vol > 0 ? bar.vol : last.vol) || 0,
        quote: (bar.quote > 0 ? bar.quote : last.quote) || 0
      };
      try { pane.series.update(pane.bars[pane.bars.length - 1]); } catch (e) { /* */ }
    } else if (bar.time > last.time) {
      pane.bars.push(bar);
      try { pane.series.update(bar); } catch (e) { /* */ }
    }
  }

  function subscribeMcExtras() {
    if (!isMulti() || !ws || ws.readyState !== 1 || wsKind !== 'hl') return;
    const next = [];
    mcRuntime.forEach(function (p) {
      if (p.i === mc.active || p.platform !== 'hyperliquid') return;
      const c = COIN_BY_ID[p.coin];
      const coin = c && c.hl && c.hl.coin;
      if (!coin) return;
      const sub = { type: 'candle', coin: coin, interval: p.tf };
      const key = coin + '|' + p.tf;
      next.push({ key: key, sub: sub });
    });
    const nextKeys = {};
    next.forEach(function (x) { nextKeys[x.key] = 1; });
    mcExtraSubs.forEach(function (x) {
      if (nextKeys[x.key]) return;
      try { ws.send(JSON.stringify({ method: 'unsubscribe', subscription: x.sub })); } catch (e) { /* */ }
    });
    const have = {};
    mcExtraSubs.forEach(function (x) { have[x.key] = 1; });
    next.forEach(function (x) {
      if (have[x.key]) return;
      try { ws.send(JSON.stringify({ method: 'subscribe', subscription: x.sub })); } catch (e) { /* */ }
    });
    mcExtraSubs = next;
  }

  function startMcPoll() {
    if (mcPollTimer) { clearInterval(mcPollTimer); mcPollTimer = 0; }
    if (!isMulti()) return;
    mcPollTimer = setInterval(function () {
      if (!isMulti()) return;
      mcRuntime.forEach(function (p) {
        if (p.i === mc.active) return;
        if (p.platform === 'hyperliquid' && wsKind === 'hl' && ws && ws.readyState === 1) return;
        if (!p.chart) return;
        const c = COIN_BY_ID[p.coin];
        if (!c) return;
        fetchRecentBars(c, p.tf, null, p.platform).then(function (recent) {
          if (!isMulti() || !recent || !recent.length || p.i === mc.active) return;
          const merged = mergeBars(p.bars, normalizeBars(recent, p.tf), p.tf);
          p.bars = merged;
          try { p.series.setData(merged); } catch (e) { /* */ }
          putBarCache(barCacheKey(c, p.tf, p.platform), merged);
        }).catch(function () {});
      });
    }, 5000);
  }

  function renderPaneDecor(pane) {
    if (!pane || pane.i === mc.active || !pane.chart || !pane.series) return;
    /* Trade markers for this pane's symbol */
    const snapBars = bars, snapSeries = series, snapCoin = state.coin, snapPlat = state.platform, snapTf = state.tf;
    bars = pane.bars || [];
    series = pane.series;
    state.coin = pane.coin;
    state.platform = pane.platform;
    state.tf = pane.tf;
    try { refreshTradeMarkers(); } catch (e) { /* */ }
    /* Overlay lines for this coin */
    const overlay = pane.overlay || pane.el.querySelector('.chart-overlay');
    const draw = pane.draw || pane.el.querySelector('.chart-draw');
    if (overlay) {
      const holdO = $('chartOverlay');
      if (holdO && holdO !== overlay) {
        /* renderOverlay writes to #chartOverlay; temporarily swap id is too risky. skip or duplicate later. */
      }
    }
    bars = snapBars; series = snapSeries;
    state.coin = snapCoin; state.platform = snapPlat; state.tf = snapTf;
    if (pane.i !== mc.active) {
      /* refreshTradeMarkers set series markers on pane.series already; globals restored so next active render is fine */
    }
  }

  function bindMultiChart() {
    const btn = $('btnMultiChart');
    const menu = $('mcMenu');
    const grid = $('chartGrid');
    if (btn) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        openMcMenu(menu && menu.hidden);
      });
    }
    if (menu) {
      menu.addEventListener('click', function (ev) {
        ev.stopPropagation();
        const lay = ev.target.closest('[data-mc-layout]');
        if (lay) { applyLayout(lay.getAttribute('data-mc-layout')); return; }
        const tog = ev.target.closest('[data-mc-sync]');
        if (tog) {
          const k = tog.getAttribute('data-mc-sync');
          mc.sync[k] = !mc.sync[k];
          tog.classList.toggle('on', mc.sync[k]);
          tog.setAttribute('aria-pressed', mc.sync[k] ? 'true' : 'false');
          saveMc();
        }
      });
    }
    document.addEventListener('click', function (ev) {
      if (!menu || menu.hidden) return;
      if (ev.target.closest && (ev.target.closest('#mcMenu') || ev.target.closest('#btnMultiChart'))) return;
      openMcMenu(false);
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && menu && !menu.hidden) openMcMenu(false);
    });
    if (grid) {
      grid.addEventListener('pointerdown', function (ev) {
        const paneEl = ev.target.closest('.chart-pane');
        if (!paneEl || !isMulti()) return;
        const i = +paneEl.getAttribute('data-pane');
        if (i !== mc.active && !ev.target.closest('[data-mc-layout]')) setActivePane(i);
      }, true);
      grid.addEventListener('click', function (ev) {
        if (!isMulti()) return;
        const paneEl = ev.target.closest('.chart-pane');
        if (!paneEl) return;
        const i = +paneEl.getAttribute('data-pane');
        if (ev.target.closest('[data-pane-pick]')) {
          ev.preventDefault(); ev.stopPropagation();
          setActivePane(i);
          openMktPicker();
          return;
        }
        const tfBtn = ev.target.closest('.pane-tf [data-tf]');
        if (tfBtn) {
          ev.preventDefault(); ev.stopPropagation();
          setPaneTf(i, tfBtn.getAttribute('data-tf'));
        }
      });
    }
  }

  function initMultiChart() {
    loadMc();
    bindMultiChart();
    mcReady = true;
    if (mc.layout !== '1') {
      const saved = mc.layout;
      /* Seed pane 0 from the live chart, then expand. */
      mc.panes[0] = { coin: state.coin, platform: state.platform, tf: state.tf };
      applyLayout(saved, { fromInit: true });
    } else {
      mc.panes = [{ coin: state.coin, platform: state.platform, tf: state.tf }];
    }
  }


  async function init() {
    applyVenueSnapshot();
    loadSaved();
    hookCloudSync();
    bind();
    if (window.TDFootprint) {
      TDFootprint.init({
        getCoin: function () { return currentCoin(); },
        getPlatform: function () { return state.platform; },
        getTf: function () { return state.tf; },
        getChart: function () { return chart; },
        getSeries: function () { return series; },
        getBars: function () { return bars; },
        getHost: function () { return (typeof mcLayer === 'function' ? mcLayer('vp') : $('vpLayer')); },
        tickSize: function (px) { return tickSizeOf(px); },
        hlCoin: function () { const c = currentCoin(); return (c && c.hl && c.hl.coin) || null; }
      });
    }
    if ($('deskNavTrade')) {
      $('deskNavTrade').addEventListener('click', function (ev) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button) return;
        ev.preventDefault();
        setView(state.coin ? 'asset' : 'markets');
      });
    }
    if ($('btnDeskInfo')) $('btnDeskInfo').onclick = () => setView('info');
    if ($('btnInfoClose')) $('btnInfoClose').onclick = () => setView(state.coin ? 'asset' : 'markets');
    if ($('btnDeskHolders')) $('btnDeskHolders').onclick = () => setView('holders');
    if ($('btnHoldersClose')) $('btnHoldersClose').onclick = () => setView(state.coin ? 'asset' : 'markets');
    if ($('btnDeskHeatmap')) $('btnDeskHeatmap').onclick = () => setView('heatmap');
    if ($('btnHeatmapClose')) $('btnHeatmapClose').onclick = () => setView(state.coin ? 'asset' : 'markets');
    if ($('btnDeskQuant')) $('btnDeskQuant').onclick = () => setView('quant');
    if ($('btnQuantClose')) $('btnQuantClose').onclick = () => setView(state.coin ? 'asset' : 'markets');
    document.addEventListener('click', function (ev) {
      const btn = ev.target && ev.target.closest && ev.target.closest('[data-feature-retry]');
      if (!btn) return;
      const name = btn.getAttribute('data-feature-retry');
      if (name) setView(name);
    });
    if ($('btnDeskJournal')) $('btnDeskJournal').onclick = () => setView('journal');
    if ($('btnJournalClose')) $('btnJournalClose').onclick = () => setView(state.coin ? 'asset' : 'markets');
    syncDesktopLayout();
    renderTf();
    renderAll();
    document.querySelectorAll('#filters [data-filter]').forEach((x) => x.classList.toggle('on', x.getAttribute('data-filter') === state.filter));
    loadHlFavs();
    refreshAsterBrackets();
    refreshVenueLimits();
    function pullHlMap() {
      fetchHlMap(false).then(function () { renderMarkets(); renderAssetHead(); }).catch(function () {});
    }
    if (state.coin && !COIN_BY_ID[state.coin]) pullHlMap();
    else if (typeof requestIdleCallback === 'function') requestIdleCallback(pullHlMap, { timeout: 2500 });
    else setTimeout(pullHlMap, 1800);
    refreshDayChange();
    refreshPrice({ fillEntry: !(state.entry > 0), quiet: true });
    window.addEventListener('message', onCalcMessage);
    consumeHandoff();
    bindChartUi();
    bindWalTradesUi();
    rebuildVenueIndex();
    if (isDesktop()) loadChart();
    subscribeLive();
    (function bootWalletTrades() {
      function start() {
        try {
          const raw = JSON.parse(localStorage.getItem('td-hl-wallets-v1') || '{}');
          if (raw && raw.showChart === false) return;
        } catch (e) { /* */ }
        if (typeof ensureFeature !== 'function') return;
        ensureFeature('holders').then(function () {
          if (window.TDHolders && TDHolders.ensureChartFeeds) TDHolders.ensureChartFeeds();
          if (typeof bindWalTradesUi === 'function') bindWalTradesUi();
          if (typeof requestDecorPaint === 'function') requestDecorPaint();
        }).catch(function () {});
      }
      if (typeof requestIdleCallback === 'function') requestIdleCallback(start, { timeout: 2500 });
      else setTimeout(start, 1400);
    })();
    if (typeof initMultiChart === 'function') initMultiChart();
    setInterval(() => { if (!document.hidden) refreshDayChange(); }, 30000);
    setInterval(() => {
      if (document.hidden) return;
      if (!wsIsLive()) refreshPrice({ quiet: true });
      renderLiveSrc();
    }, 8000);
    tickSessionClocks();
    setInterval(tickSessionClocks, 1000);
  }

  init().catch((e) => console.error(e));
})();
