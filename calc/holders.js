/* Holders tab: fear & greed, long/short, HL whales, wallet tracker. English UI. */
(function (global) {
  'use strict';

  var FNG_URL = 'https://api.alternative.me/fng/?limit=30';
  var LS_URL = 'https://www.coinboss.com/api/sd/ls?coin=';
  var ML_URL = 'https://marketlight.ai/bt/api/public/long-short?base=';
  var WHALE_LS_URL = 'https://www.coinboss.com/api/hl/whales/long-short?coin=';
  var COIN_URL = 'https://www.coinboss.com/api/hl/coin?symbol=';
  var TAPE_URL = 'https://www.coinboss.com/api/hl/whale-actions';
  var HL_INFO = 'https://api.hyperliquid.xyz/info';
  var HL_WS = 'wss://api.hyperliquid.xyz/ws';
  var STORE = 'td-hl-wallets-v1';
  var MAX_WS = 10;
  var COLORS = ['#60a5fa', '#c084fc', '#f472b6', '#fb923c', '#facc15', '#34d399', '#22d3ee', '#a3e635', '#f87171', '#818cf8'];
  var EX_SHOW = { binance: 'Binance', bybit: 'Bybit', okx: 'OKX' };
  /* Only names/addresses published by independent public sources. Never invent an address. */
  var HIDDEN_TAGS = ['0xnomad'];
  var KNOWN = [
    {
      id: 'aguilatrades',
      name: 'AguilaTrades',
      address: '0x1f250df59a777d61cb8bd043c12970f3afe4f925',
      x: 'https://x.com/AguilaTrades',
      note: 'Address attributed by Lookonchain and later reports. We have not independently verified who controls it.',
      links: {}
    },
    {
      id: 'hugewin',
      name: 'hugewin',
      address: null,
      x: null,
      note: 'No public Hyperliquid address could be confirmed, so this card is a link only.',
      links: { fomo: 'https://fomo.family/profile/hugewin' }
    }
  ];
  var knownData = {};
  var muted = {};
  var feedTimers = {};
  var feedWs = null;

  var $ = function (id) { return document.getElementById(id); };
  var opts = { getCoin: function () { return null; }, toast: function () {}, onChartChange: function () {} };
  var visible = false;
  var mobTab = 'overview';
  var showChart = true;
  var wallets = [];
  var data = { fng: null, ls: null, lsErr: '', whales: null, pos: null, tape: null };
  var timers = {};
  var ws = null;
  var wsUsers = {};

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }
  function shortAddr(a) {
    var s = String(a || '');
    if (s.length <= 12) return s;
    return s.slice(0, 6) + '…' + s.slice(-4);
  }
  function isHiddenParty(s) {
    s = String(s || '').toLowerCase();
    return HIDDEN_TAGS.some(function (t) { return t && s.indexOf(t) >= 0; });
  }
  function normAddr(a) { return String(a || '').trim().toLowerCase(); }
  function windowPnl(port, key) {
    if (!Array.isArray(port)) return null;
    for (var i = 0; i < port.length; i++) {
      if (port[i] && port[i][0] === key && port[i][1] && Array.isArray(port[i][1].pnlHistory) && port[i][1].pnlHistory.length) {
        return parseFloat(port[i][1].pnlHistory[port[i][1].pnlHistory.length - 1][1]);
      }
    }
    return null;
  }
  function coinSymbol() {
    var c = opts.getCoin && opts.getCoin();
    if (!c) return 'BTC';
    if (c.hl && c.hl.coin) {
      var n = c.hl.coin;
      var i = n.indexOf(':');
      return i >= 0 ? n.slice(i + 1) : n;
    }
    return c.name || c.id || 'BTC';
  }
  function hlCoinName() {
    var c = opts.getCoin && opts.getCoin();
    return (c && c.hl && c.hl.coin) || coinSymbol();
  }
  function fmtUsd(x) {
    if (!isFinite(x)) return '—';
    var abs = Math.abs(x);
    var body = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (x < 0 ? '−' : '') + '$' + body;
  }
  function fmtPx(x) {
    if (!isFinite(x)) return '—';
    var d = Math.abs(x) >= 100 ? 2 : (Math.abs(x) >= 1 ? 4 : 6);
    return Number(x).toLocaleString('en-US', { maximumFractionDigits: d });
  }
  function fmtTime(ms) {
    if (!ms) return '—';
    if (ms < 1e12) ms *= 1000;
    try {
      return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Almaty', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
    } catch (e) { return ''; }
  }
  function loadStore() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (Array.isArray(raw)) raw = { wallets: raw };
      showChart = raw.showChart !== false;
      muted = raw.muted || {};
      wallets = (raw.wallets || []).map(function (w, i) {
        return {
          address: String(w.address || w).toLowerCase(),
          color: w.color || COLORS[i % COLORS.length],
          state: null, fills: [], error: ''
        };
      });
    } catch (e) { wallets = []; showChart = true; }
  }
  function saveStore() {
    try {
      localStorage.setItem(STORE, JSON.stringify({
        showChart: showChart,
        muted: muted,
        wallets: wallets.map(function (w) { return { address: w.address, color: w.color }; })
      }));
    } catch (e) { /* */ }
  }

  async function getJson(url) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { try { ctrl.abort(); } catch (e) { /* */ } }, 8000);
    try {
      var r = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: ctrl.signal });
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    } finally {
      clearTimeout(timer);
    }
  }
  async function hlInfo(body) {
    var r = await fetch(HL_INFO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store'
    });
    if (!r.ok) throw new Error('hl ' + r.status);
    return r.json();
  }

  async function loadFng() {
    try {
      var j = await getJson(FNG_URL);
      data.fng = j && j.data ? j : null;
    } catch (e) { if (!data.fng) data.fng = { error: true }; }
  }
  async function loadLs() {
    var sym = coinSymbol();
    try {
      var j = await getJson(LS_URL + encodeURIComponent(sym));
      if (j && j.success) { data.ls = j; data.lsErr = ''; return; }
      throw new Error('no data');
    } catch (e1) {
      try {
        var m = await getJson(ML_URL + encodeURIComponent(sym));
        data.ls = { fallback: 'marketlight', marketlight: m };
        data.lsErr = '';
      } catch (e2) {
        data.lsErr = 'unavailable';
      }
    }
  }
  function symbolTries() {
    var tries = [coinSymbol()];
    var c = opts.getCoin && opts.getCoin();
    if (c && c.hl && c.hl.coin && tries.indexOf(c.hl.coin) < 0) tries.push(c.hl.coin);
    return tries;
  }
  async function loadWhales() {
    var tries = symbolTries();
    for (var i = 0; i < tries.length; i++) {
      try {
        var j = await getJson(WHALE_LS_URL + encodeURIComponent(tries[i]));
        if (j && j.success) { data.whales = j; return; }
      } catch (e) { /* next */ }
    }
    if (!data.whales) data.whales = { error: true };
  }
  async function loadPos() {
    var tries = symbolTries();
    var last404 = false;
    for (var i = 0; i < tries.length; i++) {
      try {
        var j = await getJson(COIN_URL + encodeURIComponent(tries[i]));
        if (j && j.success) { data.pos = j; return; }
      } catch (e) {
        if (String(e.message || e).indexOf('http 404') >= 0) last404 = true;
      }
    }
    data.pos = last404
      ? { success: true, empty: true, data: { top_positions: [] } }
      : { error: true };
  }
  async function loadTape() {
    try {
      data.tape = await getJson(TAPE_URL);
    } catch (e) { if (!data.tape) data.tape = { error: true }; }
  }

  async function refreshWallet(w) {
    try {
      var st = await hlInfo({ type: 'clearinghouseState', user: w.address });
      w.state = st;
      w.error = '';
      var end = Date.now();
      var fills = await hlInfo({ type: 'userFillsByTime', user: w.address, startTime: end - 14 * 86400e3, endTime: end });
      w.fills = Array.isArray(fills) ? fills : [];
    } catch (e) {
      w.error = 'unavailable';
    }
  }
  async function refreshWallets() {
    await Promise.all(wallets.map(function (w) { return refreshWallet(w).catch(function () {}); }));
    if ((visible || showChart) && opts.onChartChange) opts.onChartChange();
  }

  function closeWalletWs() {
    if (!ws) return;
    try { ws.onmessage = null; ws.onopen = null; ws.onclose = null; ws.onerror = null; ws.close(); } catch (e) { /* */ }
    ws = null;
    wsUsers = {};
  }
  function openWalletWs() {
    if (ws) {
      try { ws.close(); } catch (e) { /* */ }
      ws = null;
    }
    wsUsers = {};
    var live = wallets.slice(0, MAX_WS);
    if (!live.length) return;
    try {
      ws = new WebSocket(HL_WS);
      ws.onopen = function () {
        live.forEach(function (w) {
          wsUsers[w.address] = true;
          try {
            ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'userFills', user: w.address } }));
            ws.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'clearinghouseState', user: w.address } }));
          } catch (e) { /* */ }
        });
      };
      ws.onmessage = function (ev) {
        try {
          var msg = JSON.parse(ev.data);
          var ch = msg.channel || msg.type;
          var d = msg.data || msg;
          if (ch === 'userFills' && d) {
            var user = (d.user || '').toLowerCase();
            var w = wallets.find(function (x) { return x.address === user; });
            if (w) {
              var list = d.fills || (d.coin ? [d] : []);
              list.forEach(function (f) { w.fills.unshift(f); });
              if (w.fills.length > 400) w.fills = w.fills.slice(0, 400);
              if (visible) render();
              if ((visible || showChart) && opts.onChartChange) opts.onChartChange();
            }
          } else if (ch === 'clearinghouseState' && d) {
            /* payload may be the state itself; refresh periodically anyway */
          }
        } catch (e) { /* */ }
      };
      ws.onclose = function () { ws = null; };
    } catch (e) { ws = null; }
  }

  function addWallet(addr, silent) {
    addr = String(addr || '').trim().toLowerCase();
    if (!/^0x[a-f0-9]{40}$/.test(addr)) {
      if (!silent && opts.toast) opts.toast('Enter a valid 0x address.');
      return false;
    }
    if (wallets.some(function (w) { return w.address === addr; })) {
      if (!silent && opts.toast) opts.toast('Already watching this wallet.');
      return true;
    }
    wallets.push({ address: addr, color: COLORS[wallets.length % COLORS.length], state: null, fills: [], error: '' });
    saveStore();
    refreshWallet(wallets[wallets.length - 1]).then(function () {
      if (visible) render();
      if (opts.onChartChange) opts.onChartChange();
      ensureChartFeeds();
    });
    if (!showChart) openWalletWs();
    if (!silent && opts.toast) opts.toast('Watching ' + shortAddr(addr));
    return true;
  }
  function removeWallet(addr) {
    wallets = wallets.filter(function (w) { return w.address !== addr; });
    saveStore();
    if (!showChart) openWalletWs();
    if (opts.onChartChange) opts.onChartChange();
    if (visible) render();
    else if (showChart) ensureChartFeeds();
  }

  function chip(ok, err) {
    if (err) return '<span class="chip warn">unavailable</span>';
    if (ok) return '<span class="chip live">live</span>';
    return '<span class="chip">loading</span>';
  }

  function fngColor(n) {
    if (n <= 25) return '#ff4d6a';
    if (n <= 45) return '#fb923c';
    if (n <= 55) return '#fbbf24';
    if (n <= 75) return '#a3e635';
    return '#00ff9c';
  }
  function renderFng() {
    var box = $('holdFngBody');
    if (!box) return;
    if (!data.fng || data.fng.error) {
      box.innerHTML = '<div class="hold-empty">Fear &amp; Greed is unavailable.</div>';
      return;
    }
    var rows = data.fng.data || [];
    var cur = rows[0] || {};
    var n = parseInt(cur.value, 10);
    var label = cur.value_classification || '';
    var spark = '';
    if (rows.length > 2) {
      var pts = rows.slice().reverse().map(function (r, i) {
        var v = parseInt(r.value, 10);
        var x = (i / (rows.length - 1)) * 100;
        var y = 26 - (isFinite(v) ? v : 50) * 0.24;
        return x + ',' + y;
      });
      spark = '<svg class="fng-spark" viewBox="0 0 100 28" preserveAspectRatio="none"><polyline fill="none" stroke="#666" stroke-width="1.2" points="' + pts.join(' ') + '"/></svg>';
    }
    box.innerHTML =
      '<div class="fng-wrap"><div class="fng-val" style="color:' + fngColor(n) + '">' + (isFinite(n) ? n : '—') + '</div>' +
      '<div class="fng-meta"><b>' + esc(label) + '</b><span>alternative.me · 0 fear, 100 greed</span></div></div>' +
      '<div class="fng-bar"><i style="left:calc(' + (isFinite(n) ? n : 50) + '% - 1px)"></i></div>' + spark;
  }

  function pickEx(group) {
    var list = (group && group.by_exchange) || [];
    var want = ['binance', 'bybit', 'okx'];
    return want.map(function (id) {
      return list.find(function (r) { return (r.exchange || '').toLowerCase().indexOf(id) >= 0; });
    }).filter(Boolean);
  }
  function lsRowsHtml(title, group) {
    var rows = pickEx(group);
    if (!rows.length) return '';
    var html = '<div class="hold-h" style="padding-top:10px">' + title + '</div>';
    rows.forEach(function (r) {
      var name = EX_SHOW[(r.exchange || '').toLowerCase()] || r.exchange;
      var lp = Number(r.long_pct);
      var sp = Number(r.short_pct);
      html += '<div class="ls-row"><b>' + esc(name) + '</b><div class="ls-bar"><span class="ln" style="width:' + lp + '%"></span><span class="sh" style="width:' + sp + '%"></span></div>' +
        '<span class="pct"><span class="up">' + lp.toFixed(1) + '%</span> / <span class="dn">' + sp.toFixed(1) + '%</span></span></div>';
    });
    return html;
  }
  function renderLs() {
    var box = $('holdLsBody');
    if (!box) return;
    if (data.lsErr && !data.ls) {
      box.innerHTML = '<div class="hold-empty">Long/short data is unavailable.</div>';
      return;
    }
    if (!data.ls) { box.innerHTML = '<div class="hold-empty">Loading…</div>'; return; }
    if (data.ls.fallback === 'marketlight' && data.ls.marketlight) {
      var m = data.ls.marketlight;
      var html = '<div class="hold-h">Accounts L/S · Marketlight fallback</div>';
      (m.byExchange || []).forEach(function (r) {
        var ex = (r.exchange || '').replace('-futures', '').replace('-perp', '').replace('-swap', '');
        var name = EX_SHOW[ex] || ex;
        if (!EX_SHOW[ex] && ['binance', 'bybit', 'okx'].indexOf(ex) < 0) return;
        var lp = Number(r.longPct);
        html += '<div class="ls-row"><b>' + esc(name) + '</b><div class="ls-bar"><span class="ln" style="width:' + lp + '%"></span><span class="sh" style="width:' + (100 - lp) + '%"></span></div>' +
          '<span class="pct"><span class="up">' + lp.toFixed(1) + '%</span> / <span class="dn">' + (100 - lp).toFixed(1) + '%</span></span></div>';
      });
      box.innerHTML = html || '<div class="hold-empty">No long/short data for this coin.</div>';
      return;
    }
    var a = lsRowsHtml('Accounts L/S', data.ls.account);
    var p = lsRowsHtml('Top trader positions L/S', data.ls.top_position);
    box.innerHTML = (a + p) || '<div class="hold-empty">No long/short data for this coin.</div>';
  }

  function renderWhalesLs() {
    var box = $('holdWhalesLsBody');
    if (!box) return;
    var w = data.whales;
    if (!w || w.error || !w.success) {
      box.innerHTML = '<div class="hold-empty">Hyperliquid whale long/short is unavailable.</div>';
      return;
    }
    var lu = Number(w.longUsd) || 0, su = Number(w.shortUsd) || 0, tot = lu + su;
    var lp = tot > 0 ? (lu / tot) * 100 : 50;
    box.innerHTML =
      '<div class="ls-row"><b>USD</b><div class="ls-bar"><span class="ln" style="width:' + lp + '%"></span><span class="sh" style="width:' + (100 - lp) + '%"></span></div></div>' +
      '<div class="ls-row"><b>Long</b><span class="pct up">' + fmtUsd(lu) + ' · ' + (w.longAddrs || 0) + ' wallets</span></div>' +
      '<div class="ls-row"><b>Short</b><span class="pct dn">' + fmtUsd(su) + ' · ' + (w.shortAddrs || 0) + ' wallets</span></div>';
  }

  function renderPos() {
    var box = $('holdPosBody');
    if (!box) return;
    var j = data.pos;
    var rows = (j && j.data && Array.isArray(j.data.top_positions) && j.data.top_positions)
      || (j && j.data && Array.isArray(j.data.positions) && j.data.positions)
      || [];
    if (!j || j.error) { box.innerHTML = '<div class="hold-empty">Largest positions are unavailable. Source: CoinBoss.</div>'; return; }
    if (!rows.length) { box.innerHTML = '<div class="hold-empty">No large positions for ' + esc(coinSymbol()) + '.</div>'; return; }
    var html = '<table class="hold-table"><thead><tr><th>Side</th><th class="num">Size</th><th class="num">Entry</th><th class="num">Liq</th><th class="num">uPnL</th><th class="num">Lev</th><th>Address</th></tr></thead><tbody>';
    rows.forEach(function (r) {
      var side = (r.side || '').toLowerCase();
      var addr = r.address_full || r.address || '';
      if (isHiddenParty(addr) || isHiddenParty(r.user) || isHiddenParty(r.name) || isHiddenParty(r.handle)) return;
      html += '<tr data-watch="' + esc(addr) + '">' +
        '<td class="' + (side === 'long' ? 'up' : 'dn') + '">' + esc((r.side || '').toUpperCase()) + '</td>' +
        '<td class="num">' + (isFinite(r.size) ? Number(r.size).toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—') + '</td>' +
        '<td class="num">' + fmtPx(r.entry_px) + '</td>' +
        '<td class="num">' + fmtPx(r.liq_px) + '</td>' +
        '<td class="num ' + (r.pnl_usd >= 0 ? 'up' : 'dn') + '">' + fmtUsd(r.pnl_usd) + '</td>' +
        '<td class="num">' + (r.leverage != null ? (r.leverage + 'x') : '—') + '</td>' +
        '<td><button type="button" class="hold-addr" data-watch="' + esc(addr) + '">' + esc(shortAddr(addr)) + '</button></td></tr>';
    });
    box.innerHTML = html + '</tbody></table>';
  }

  function renderTape() {
    var box = $('holdTapeBody');
    if (!box) return;
    var j = data.tape;
    var rows = (j && j.rows) || [];
    if (!j || j.error) { box.innerHTML = '<div class="hold-empty">Whale tape is unavailable. Source: CoinBoss.</div>'; return; }
    var cur = coinSymbol();
    var full = hlCoinName();
    rows = rows.filter(function (r) {
      return !isHiddenParty(r.address) && !isHiddenParty(r.user) && !isHiddenParty(r.name) && !isHiddenParty(r.handle);
    });
    var mine = rows.filter(function (r) {
      var coin = String(r.coin || '').toUpperCase();
      return coin === String(cur).toUpperCase() || coin === String(full).toUpperCase() || coin === ('XYZ:' + cur).toUpperCase();
    });
    var use = mine.length ? mine : rows;
    if (!use.length) { box.innerHTML = '<div class="hold-empty">No whale actions of $1M+ right now.</div>'; return; }
    var note = (!mine.length && use.length) ? '<div class="hold-empty" style="padding:8px 10px;text-align:left">No $1M+ prints in ' + esc(cur) + ' — showing all coins.</div>' : '';
    box.innerHTML = note + use.slice(0, 40).map(function (r) {
      var act = String(r.action || '');
      var dn = /short|sell|liq/.test(act) && !/close_short/.test(act) || /close_long/.test(act);
      var up = /long|buy/.test(act) && !/close_long/.test(act) || /close_short/.test(act);
      var label = act.replace(/_/g, ' ');
      if (r.isLiq) label = 'liq ' + label;
      if (r.isFlip) label = 'flip ' + label;
      return '<div class="tape-act ' + (dn ? 'dn' : (up ? 'up' : '')) + '" data-watch="' + esc(r.address) + '">' +
        '<span>' + fmtTime(r.ts) + '</span><span>' + esc(label) + ' ' + esc(r.coin) + '</span>' +
        '<span>' + fmtUsd(r.sizeUsd) + '</span><span>' + esc(shortAddr(r.address)) + '</span></div>';
    }).join('');
  }

  function walletPosLine(w) {
    var st = w.state;
    var want = hlCoinName();
    var short = coinSymbol();
    var list = (st && st.assetPositions) || [];
    var hits = list.filter(function (p) {
      var coin = p.position && p.position.coin;
      return coin === want || coin === short || coin === 'xyz:' + short;
    });
    if (!hits.length) return 'No position in ' + short;
    return hits.map(function (p) {
      var pos = p.position || {};
      var szi = parseFloat(pos.szi);
      var side = szi >= 0 ? 'Long' : 'Short';
      var lev = pos.leverage && (pos.leverage.value || pos.leverage);
      return side + ' ' + Math.abs(szi) + ' @ ' + fmtPx(parseFloat(pos.entryPx)) + (lev ? (' · ' + lev + 'x') : '') +
        (pos.unrealizedPnl != null ? (' · uPnL ' + fmtUsd(parseFloat(pos.unrealizedPnl))) : '');
    }).join(' · ');
  }

  function renderWallets() {
    var box = $('holdWalBody');
    if (!box) return;
    if (!wallets.length) {
      box.innerHTML = '<div class="hold-empty">Paste a Hyperliquid address to track positions and fills on the chart. Wallets are stored only in this browser. Your own wallet is never added automatically.</div>';
      return;
    }
    box.innerHTML = wallets.map(function (w) {
      return '<div class="wal-item"><i class="wal-dot" style="background:' + w.color + '"></i>' +
        '<div class="meta"><b>' + esc(shortAddr(w.address)) + '</b><span>' + (w.error ? 'Unavailable' : esc(walletPosLine(w))) + '</span></div>' +
        '<button type="button" class="rm" data-unwatch="' + w.address + '" aria-label="Remove">✕</button></div>';
    }).join('');
  }

  function shell() {
    return '' +
      '<div class="holders-mobs" id="holdersMobs">' +
        '<button type="button" data-htab="overview" class="' + (mobTab === 'overview' ? 'on' : '') + '">Overview</button>' +
        '<button type="button" data-htab="whales" class="' + (mobTab === 'whales' ? 'on' : '') + '">Whales</button>' +
        '<button type="button" data-htab="wallets" class="' + (mobTab === 'wallets' ? 'on' : '') + '">Wallets</button>' +
      '</div>' +
      '<div class="holders-desk">' +
        '<div class="hold-col-l" data-hcol="overview">' +
          '<div class="hold-panel"><div class="hold-h">Fear &amp; Greed ' + chip(data.fng && !data.fng.error, data.fng && data.fng.error) + '</div><div id="holdFngBody"></div></div>' +
          '<div class="hold-panel"><div class="hold-h">Long / short · ' + esc(coinSymbol()) + ' ' + chip(data.ls && !data.lsErr, !!data.lsErr) + '</div><div id="holdLsBody"></div></div>' +
          '<div class="hold-panel"><div class="hold-h">HL whale long / short · CoinBoss ' + chip(data.whales && data.whales.success, data.whales && data.whales.error) + '</div><div id="holdWhalesLsBody"></div></div>' +
        '</div>' +
        '<div class="hold-col-m" data-hcol="whales">' +
          '<div class="hold-panel" id="holdKnown"><div class="hold-h">Known traders</div><div id="holdKnownBody"></div></div>' +
          '<div class="hold-panel" id="holdLiq"><div class="hold-h">Liquidation map · ' + esc(coinSymbol()) + '</div><div id="holdLiqBody"></div></div>' +
          '<div class="hold-panel" id="holdPos"><div class="hold-h">Largest HL positions · ' + esc(coinSymbol()) + ' · CoinBoss ' + chip(data.pos && data.pos.success, data.pos && data.pos.error) + '</div><div id="holdPosBody"></div></div>' +
        '</div>' +
        '<div class="hold-col-r">' +
          '<div class="hold-panel grow" id="holdTape" data-hcol="whales"><div class="hold-h">Whale tape · $1M+ · CoinBoss ' + chip(data.tape && data.tape.success, data.tape && data.tape.error) + '</div><div class="hold-tape" id="holdTapeBody"></div></div>' +
          '<div class="hold-panel grow" data-hcol="wallets"><div class="hold-h">Wallet tracker</div>' +
            '<label class="hold-chk"><input type="checkbox" id="holdChartToggle"' + (showChart ? ' checked' : '') + '> Show tracked wallets on the chart</label>' +
            '<form class="wal-add" id="holdWalForm"><input id="holdWalInput" type="text" spellcheck="false" placeholder="0x… Hyperliquid address" autocomplete="off" /><button type="submit">Add</button></form>' +
            '<div id="holdWalBody"></div>' +
          '</div>' +
        '</div>' +
        '<div class="hold-sources" id="holdSources"></div>' +
      '</div>' +
      '<p class="hold-src">Live cards and chart markers use the official Hyperliquid info API. Long/short, large positions and the $1M+ tape come from CoinBoss (a public third-party feed), with Marketlight as a long/short fallback. HyperDash, CoinGlass, AlphaYou and fomo.family cannot be embedded and their official APIs are paid or blocked in the browser, so those are links. Chart markers follow fills of known and tracked wallets on the current coin. This is research data, not financial advice.</p>';
  }

  function applyMob() {
    var desk = window.matchMedia && window.matchMedia('(min-width: 1024px)').matches;
    document.querySelectorAll('[data-hcol]').forEach(function (el) {
      if (desk) { el.style.display = ''; return; }
      var col = el.getAttribute('data-hcol');
      el.style.display = (col === mobTab || (mobTab === 'overview' && col === 'overview') || (mobTab === 'wallets' && col === 'wallets') || (mobTab === 'whales' && (col === 'whales'))) ? '' : 'none';
    });
    /* whales tab should show mid + tape */
    if (!desk && mobTab === 'whales') {
      document.querySelectorAll('[data-hcol="whales"]').forEach(function (el) { el.style.display = ''; });
    }
    if (!desk && mobTab === 'overview') {
      document.querySelectorAll('.hold-col-m, [data-hcol="whales"], [data-hcol="wallets"]').forEach(function (el) {
        if (el.getAttribute('data-hcol') !== 'overview' && !el.classList.contains('hold-col-l')) el.style.display = 'none';
      });
    }
  }

  function render() {
    var root = $('holdersRoot');
    if (!root) return;
    root.innerHTML = shell();
    renderFng();
    renderLs();
    renderWhalesLs();
    renderPos();
    renderTape();
    renderWallets();
    renderKnown();
    renderLiqMap();
    renderSources();
    applyMob();
    bindInner();
  }

  function bindInner() {
    var root = $('holdersRoot');
    var form = $('holdWalForm');
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var inp = $('holdWalInput');
      if (addWallet(inp && inp.value)) { if (inp) inp.value = ''; render(); }
    });
    var tog = $('holdChartToggle');
    if (tog) tog.addEventListener('change', function () {
      setTradesOn(!!tog.checked);
    });
    if (root && !root._holdBound) {
      root._holdBound = true;
      root.addEventListener('click', function (ev) {
        var tab = ev.target.closest && ev.target.closest('[data-htab]');
        if (tab) { mobTab = tab.getAttribute('data-htab'); render(); return; }
        var un = ev.target.closest && ev.target.closest('[data-unwatch]');
        if (un) { removeWallet(un.getAttribute('data-unwatch')); return; }
        var w = ev.target.closest && ev.target.closest('[data-watch]');
        if (w) {
          var addr = w.getAttribute('data-watch');
          if (addWallet(addr)) render();
        }
      });
    }
  }

  function startLoops() {
    stopLoops();
    function tickAll() {
      var jobs = [loadFng(), loadLs(), loadWhales(), loadPos(), loadTape()];
      if (!showChart) jobs.push(refreshWallets());
      return Promise.all(jobs).then(function () {
        if (visible) render();
      }).catch(function () { if (visible) render(); });
    }
    tickAll();
    timers.fast = setInterval(function () {
      Promise.all([loadLs(), loadWhales(), loadPos(), loadTape()]).then(function () { if (visible) render(); });
    }, 20000);
    timers.slow = setInterval(function () { loadFng().then(function () { if (visible) render(); }); }, 5 * 60e3);
    if (!showChart) {
      timers.wallets = setInterval(function () {
        refreshWallets().then(function () { if (visible) render(); });
      }, 12000);
      openWalletWs();
    }
  }
  function stopLoops() {
    Object.keys(timers).forEach(function (k) { clearInterval(timers[k]); });
    timers = {};
    closeWalletWs();
  }

  function chartSources() {
    var out = [], seen = {};
    function push(addr, name, color, state, fills, kind) {
      addr = normAddr(addr);
      if (!/^0x[a-f0-9]{40}$/.test(addr) || seen[addr] || isHiddenParty(addr) || isHiddenParty(name)) return;
      seen[addr] = true;
      out.push({ address: addr, name: name || shortAddr(addr), color: color, state: state, fills: fills || [], kind: kind, muted: !!muted[addr] });
    }
    KNOWN.forEach(function (k, i) {
      if (!k.address) return;
      var d = knownData[normAddr(k.address)] || {};
      push(k.address, k.name, COLORS[i % COLORS.length], d.state, d.fills, 'known');
    });
    wallets.forEach(function (w) {
      push(w.address, shortAddr(w.address), w.color, w.state, w.fills, 'tracked');
    });
    return out;
  }
  function coinMatch(name, want, short) {
    name = String(name || '');
    return name === want || name === short || name === 'xyz:' + short;
  }
  function chartItems(coin) {
    if (!showChart) return { entries: [], fills: [] };
    var c = coin || (opts.getCoin && opts.getCoin());
    var want = (c && c.hl && c.hl.coin) || (c && (c.name || c.id)) || '';
    var short = want.indexOf(':') >= 0 ? want.slice(want.indexOf(':') + 1) : want;
    var entries = [];
    var fills = [];
    chartSources().forEach(function (w) {
      if (w.muted) return;
      var list = (w.state && w.state.assetPositions) || [];
      list.forEach(function (p) {
        var pos = p.position || {};
        if (!coinMatch(pos.coin, want, short)) return;
        var szi = parseFloat(pos.szi);
        var px = parseFloat(pos.entryPx);
        if (!(px > 0) || !isFinite(szi) || szi === 0) return;
        entries.push({
          address: w.address,
          label: w.name,
          color: w.color,
          px: px,
          liq: parseFloat(pos.liquidationPx),
          lev: pos.leverage && (pos.leverage.value || pos.leverage),
          upnl: parseFloat(pos.unrealizedPnl),
          sz: Math.abs(szi),
          side: szi > 0 ? 'long' : 'short'
        });
      });
      var merged = {};
      (w.fills || []).forEach(function (f) {
        if (!coinMatch(f.coin, want, short)) return;
        var px = parseFloat(f.px);
        var sz = parseFloat(f.sz);
        var t = f.time || f.t;
        if (t > 1e12) t = Math.floor(t / 1000);
        if (!(px > 0) || !(t > 0)) return;
        var side = (f.side || '').toLowerCase() === 'a' || (f.side || '').toLowerCase() === 'sell' ? 'sell' : 'buy';
        var key = w.address + '|' + t + '|' + side;
        var row = merged[key];
        if (!row) {
          row = merged[key] = {
            address: w.address, name: w.name, color: w.color, px: px, t: t, sz: 0, notional: 0,
            side: side, pnl: 0, dir: f.dir || ''
          };
        }
        row.sz += isFinite(sz) ? sz : 0;
        row.notional += (isFinite(sz) ? sz : 0) * px;
        row.px = px;
        var pnl = parseFloat(f.closedPnl);
        if (isFinite(pnl)) row.pnl += pnl;
      });
      Object.keys(merged).forEach(function (k) { fills.push(merged[k]); });
    });
    return { entries: entries, fills: fills };
  }
  function traderList() {
    return chartSources().map(function (w) {
      return { address: w.address, name: w.name, color: w.color, kind: w.kind, muted: w.muted };
    }).concat(KNOWN.filter(function (k) { return !k.address; }).map(function (k) {
      return { address: '', name: k.name, color: '#666', kind: 'link', muted: false };
    }));
  }
  function setTraderMuted(addr, off) {
    addr = normAddr(addr);
    if (off) muted[addr] = true;
    else delete muted[addr];
    saveStore();
    if (opts.onChartChange) opts.onChartChange();
  }
  function setTradesOn(on) {
    showChart = !!on;
    saveStore();
    if (showChart) {
      closeWalletWs();
      ensureChartFeeds();
    } else {
      stopChartFeeds();
      if (visible) openWalletWs();
    }
    if (opts.onChartChange) opts.onChartChange();
  }
  function tradesOn() { return !!showChart; }

  async function refreshKnown(k) {
    if (!k || !k.address) return;
    var addr = normAddr(k.address);
    var slot = knownData[addr] || (knownData[addr] = { state: null, portfolio: null, fills: [], error: '', at: 0 });
    try {
      var st = await hlInfo({ type: 'clearinghouseState', user: addr });
      slot.state = st;
      slot.error = '';
      try { slot.portfolio = await hlInfo({ type: 'portfolio', user: addr }); } catch (e) { /* */ }
      var end = Date.now();
      var fills = await hlInfo({ type: 'userFillsByTime', user: addr, startTime: end - 14 * 86400e3, endTime: end });
      slot.fills = Array.isArray(fills) ? fills : [];
      slot.at = Date.now();
    } catch (e) {
      slot.error = 'unavailable';
    }
  }
  async function refreshKnownAll() {
    await Promise.all(KNOWN.map(function (k) { return refreshKnown(k).catch(function () {}); }));
    if (opts.onChartChange) opts.onChartChange();
  }
  function feedAddresses() {
    var list = [];
    chartSources().forEach(function (w) {
      if (!w.muted) list.push(w.address);
    });
    return list.slice(0, MAX_WS);
  }
  function closeFeedWs() {
    if (!feedWs) return;
    try { feedWs.onmessage = null; feedWs.onopen = null; feedWs.onclose = null; feedWs.onerror = null; feedWs.close(); } catch (e) { /* */ }
    feedWs = null;
  }
  function openFeedWs() {
    closeFeedWs();
    if (document.hidden || !showChart) return;
    var live = feedAddresses();
    if (!live.length) return;
    try {
      feedWs = new WebSocket(HL_WS);
      feedWs.onopen = function () {
        live.forEach(function (addr) {
          try { feedWs.send(JSON.stringify({ method: 'subscribe', subscription: { type: 'userFills', user: addr } })); } catch (e) { /* */ }
        });
      };
      feedWs.onmessage = function (ev) {
        var msg;
        try { msg = JSON.parse(ev.data); } catch (e) { return; }
        var d = msg && msg.data;
        var user = d && (d.user || (d.fills && d.user));
        var list = (d && d.fills) || (msg && msg.data && msg.channel === 'userFills' && d) || null;
        if (d && Array.isArray(d) && !d.fills) list = d;
        if (msg && msg.channel === 'userFills' && d && d.fills) { user = d.user; list = d.fills; }
        if (d && d.isSnapshot) return;
        if (!list || !list.length) return;
        user = normAddr(user || (list[0] && list[0].user));
        function into(target) {
          if (!target) return;
          list.forEach(function (f) { target.unshift(f); });
          if (target.length > 2500) target.length = 2500;
        }
        wallets.forEach(function (w) { if (w.address === user) into(w.fills); });
        if (knownData[user]) into(knownData[user].fills);
        if (opts.onChartChange) opts.onChartChange();
      };
      feedWs.onclose = function () { feedWs = null; };
    } catch (e) { feedWs = null; }
  }
  function stopChartFeeds() {
    Object.keys(feedTimers).forEach(function (k) { clearInterval(feedTimers[k]); });
    feedTimers = {};
    closeFeedWs();
  }
  function ensureChartFeeds() {
    if (!showChart || document.hidden) { stopChartFeeds(); return; }
    if (feedTimers.poll) return;
    function tick() {
      var jobs = [refreshKnownAll()];
      if (wallets.length) jobs.push(refreshWallets());
      return Promise.all(jobs).then(function () { if (visible) render(); }).catch(function () {});
    }
    tick();
    feedTimers.poll = setInterval(tick, 15000);
    openFeedWs();
  }
  function onPageVis(hidden) {
    if (hidden) stopChartFeeds();
    else if (showChart) ensureChartFeeds();
  }
  function renderKnown() {
    var box = $('holdKnownBody');
    if (!box) return;
    box.innerHTML = KNOWN.map(function (k) {
      var addr = k.address ? normAddr(k.address) : '';
      var d = addr ? (knownData[addr] || {}) : {};
      var inTrack = addr && wallets.some(function (w) { return w.address === addr; });
      var st = d.state || {};
      var ms = st.marginSummary || {};
      var av = parseFloat(ms.accountValue);
      var month = windowPnl(d.portfolio, 'perpMonth');
      if (month == null) month = windowPnl(d.portfolio, 'month');
      var all = windowPnl(d.portfolio, 'perpAllTime');
      if (all == null) all = windowPnl(d.portfolio, 'allTime');
      var posHtml = '';
      (st.assetPositions || []).forEach(function (p) {
        var pos = p.position || {};
        var szi = parseFloat(pos.szi);
        if (!isFinite(szi) || szi === 0) return;
        var side = szi > 0 ? 'Long' : 'Short';
        var lev = pos.leverage && (pos.leverage.value || pos.leverage);
        posHtml += '<div class="known-pos ' + (szi > 0 ? 'up' : 'dn') + '">' +
          '<b>' + side + ' ' + esc(pos.coin || '') + '</b>' +
          '<span>' + Math.abs(szi).toLocaleString('en-US', { maximumFractionDigits: 4 }) + ' @ ' + fmtPx(parseFloat(pos.entryPx)) +
          (lev ? (' · ' + lev + 'x') : '') +
          (pos.liquidationPx ? (' · liq ' + fmtPx(parseFloat(pos.liquidationPx))) : '') +
          (pos.unrealizedPnl != null ? (' · uPnL ' + fmtUsd(parseFloat(pos.unrealizedPnl))) : '') +
          '</span></div>';
      });
      var links = '';
      if (addr) {
        links += '<a href="https://hypurrscan.io/address/' + addr + '" target="_blank" rel="noopener">Hypurrscan</a>';
        links += '<a href="https://hyperdash.info/trader/' + addr + '" target="_blank" rel="noopener">HyperDash</a>';
      }
      if (k.x) links += '<a href="' + esc(k.x) + '" target="_blank" rel="noopener">X</a>';
      if (k.links && k.links.fomo) links += '<a href="' + esc(k.links.fomo) + '" target="_blank" rel="noopener">fomo.family</a>';
      var btn = '';
      if (addr && !inTrack) btn = '<button type="button" class="hold-add" data-watch="' + addr + '">Add to my tracker</button>';
      else if (addr && inTrack) btn = '<span class="hold-in">In your tracker</span>';
      return '<div class="known-card">' +
        '<div class="known-top"><b>' + esc(k.name) + '</b>' +
          (addr ? '<span class="known-addr">' + esc(shortAddr(addr)) + '</span>' : '<span class="known-addr">no public address</span>') +
        '</div>' +
        (d.error ? '<div class="hold-empty">Live data unavailable.</div>' : '') +
        (addr && !d.error && d.state ? '<div class="known-stats">' +
          '<span>Equity <b>' + fmtUsd(av) + '</b></span>' +
          (month != null ? '<span>30d PnL <b class="' + (month >= 0 ? 'up' : 'dn') + '">' + fmtUsd(month) + '</b></span>' : '') +
          (all != null ? '<span>All-time <b class="' + (all >= 0 ? 'up' : 'dn') + '">' + fmtUsd(all) + '</b></span>' : '') +
        '</div>' : '') +
        (posHtml || (addr && !d.error && d.state ? '<div class="hold-empty">No open positions.</div>' : '')) +
        '<p class="known-note">' + esc(k.note) + '</p>' +
        '<div class="known-links">' + links + btn + '</div></div>';
    }).join('');
  }
  function renderLiqMap() {
    var box = $('holdLiqBody');
    if (!box) return;
    var items = [];
    var c = opts.getCoin && opts.getCoin();
    var want = (c && c.hl && c.hl.coin) || (c && (c.name || c.id)) || '';
    var short = want.indexOf(':') >= 0 ? want.slice(want.indexOf(':') + 1) : want;
    var mark = 0;
    chartSources().forEach(function (w) {
      (w.state && w.state.assetPositions || []).forEach(function (p) {
        var pos = p.position || {};
        if (!coinMatch(pos.coin, want, short)) return;
        var liq = parseFloat(pos.liquidationPx);
        var szi = parseFloat(pos.szi);
        if (!(liq > 0) || !szi) return;
        mark = mark || parseFloat(pos.positionValue) / Math.abs(szi);
        items.push({ name: w.name, color: w.color, liq: liq, side: szi > 0 ? 'long' : 'short' });
      });
    });
    if (!items.length) {
      box.innerHTML = '<div class="hold-empty">No liquidation prices on ' + esc(coinSymbol()) + ' among known or tracked wallets. A full market map lives on <a href="https://hyperdash.info/" target="_blank" rel="noopener">HyperDash</a>.</div>';
      return;
    }
    var lo = items[0].liq, hi = items[0].liq;
    items.forEach(function (e) { if (e.liq < lo) lo = e.liq; if (e.liq > hi) hi = e.liq; });
    /* include a mid if we can from first wallet markPx-ish: use average of liqs ± 1% at least */
    var mid = (lo + hi) / 2;
    lo = lo * 0.998; hi = hi * 1.002;
    if (hi <= lo) { hi = lo + 1; }
    function pct(x) { return ((x - lo) / (hi - lo) * 100).toFixed(2); }
    var html = '<div class="liq-track">';
    items.forEach(function (e) {
      html += '<i class="liq-tick ' + e.side + '" style="left:' + pct(e.liq) + '%;background:' + e.color + '" title="' + esc(e.name) + ' liq ' + fmtPx(e.liq) + '"></i>';
    });
    html += '</div><div class="liq-labs"><span>' + fmtPx(lo) + '</span><span>' + fmtPx(hi) + '</span></div>';
    html += '<div class="liq-leg">' + items.map(function (e) {
      return '<span><i style="background:' + e.color + '"></i>' + esc(e.name) + ' · ' + e.side + ' liq ' + fmtPx(e.liq) + '</span>';
    }).join('') + ' · <a href="https://hyperdash.info/" target="_blank" rel="noopener">Full map on HyperDash</a></div>';
    box.innerHTML = html;
  }
  function renderSources() {
    var box = $('holdSources');
    if (!box) return;
    var rows = [
      ['HyperDash', 'https://hyperdash.info/', 'Top traders, positions, liquidation map — linked (no public browser API).'],
      ['CoinGlass', 'https://www.coinglass.com/hyperliquid', 'Whale feed & long/short — official API needs a key; we show the public CoinBoss feed live instead.'],
      ['Hypurrscan', 'https://hypurrscan.io/', 'Wallet explorer — linked from each card; live positions use the Hyperliquid API.'],
      ['AlphaYou', 'https://app.alphayou.net/', 'Known-trader cards — iframe and API blocked in the browser, so this is a link.'],
      ['fomo · hugewin', 'https://fomo.family/profile/hugewin', 'Profile linked; no public Hyperliquid address confirmed. Chart markers below copy their buy/sell-on-chart idea.'],
      ['Lookonchain', 'https://x.com/lookonchain', 'Whale alerts on X — profile link.'],
      ['EmberCN', 'https://x.com/EmberCN', 'Whale alerts on X — profile link.'],
      ['Yu Jin', 'https://x.com/ai_9684xtpa', 'Whale alerts on X — profile link.']
    ];
    box.innerHTML = '<div class="hold-h">Sources</div><div class="src-grid">' + rows.map(function (r) {
      return '<a class="src-chip" href="' + r[1] + '" target="_blank" rel="noopener"><b>' + r[0] + '</b><span>' + r[2] + '</span></a>';
    }).join('') + '</div>';
  }

  function setCoin() {
    if (visible) {
      Promise.all([loadLs(), loadWhales(), loadPos(), loadTape()]).then(function () { if (visible) render(); });
    }
    if (showChart) ensureChartFeeds();
    if (opts.onChartChange) opts.onChartChange();
  }

  function show() {
    visible = true;
    render();
    startLoops();
    if (showChart) ensureChartFeeds();
    loadFng().catch(function () {});
  }
  function hide() {
    visible = false;
    stopLoops();
    if (showChart) ensureChartFeeds();
  }

  function init(o) {
    opts = o || opts;
    loadStore();
  }

  global.TDHolders = {
    init: init,
    show: show,
    hide: hide,
    setCoin: setCoin,
    chartItems: chartItems,
    addWallet: addWallet,
    setTradesOn: setTradesOn,
    tradesOn: tradesOn,
    traderList: traderList,
    setTraderMuted: setTraderMuted,
    ensureChartFeeds: ensureChartFeeds,
    onPageVis: onPageVis
  };
})(window);
