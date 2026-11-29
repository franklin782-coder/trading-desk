/* Quant tab: return distribution, funding/OI history, CFTC COT.
   Loaded only when the Quant tab is opened. */
(function (global) {
  'use strict';

  var TZ = 'Asia/Almaty';
  var HL_INFO = 'https://api.hyperliquid.xyz/info';
  var COT_LEGACY = 'https://publicreporting.cftc.gov/resource/6dca-aqww.json';
  var COT_TFF = 'https://publicreporting.cftc.gov/resource/gpe5-46if.json';
  var BN_OI = 'https://fapi.binance.com/futures/data/openInterestHist';

  var MARKETS = [
    { id: 'BTC', label: 'BTC', hl: 'BTC', binance: 'BTCUSDT', tf: '1h' },
    { id: 'ETH', label: 'ETH', hl: 'ETH', binance: 'ETHUSDT', tf: '1h' },
    { id: 'SOL', label: 'SOL', hl: 'SOL', binance: 'SOLUSDT', tf: '1h' },
    { id: 'HYPE', label: 'HYPE', hl: 'HYPE', binance: 'HYPEUSDT', tf: '1h' }
  ];
  var COTS = [
    { id: 'btc', label: 'CME Bitcoin', kind: 'tff', name: 'BITCOIN - CHICAGO MERCANTILE EXCHANGE' },
    { id: 'es', label: 'E-mini S&P 500', kind: 'tff', name: 'E-MINI S&P 500 - CHICAGO MERCANTILE EXCHANGE' },
    { id: 'nq', label: 'Nasdaq-100', kind: 'tff', name: 'NASDAQ-100 STOCK INDEX - CHICAGO MERCANTILE EXCHANGE' },
    { id: 'gc', label: 'Gold', kind: 'legacy', name: 'GOLD - COMMODITY EXCHANGE INC.' },
    { id: 'cl', label: 'WTI Crude', kind: 'legacy', name: 'WTI-PHYSICAL - NEW YORK MERCANTILE EXCHANGE' }
  ];

  var opts = {};
  var visible = false;
  var coinId = 'BTC';
  var retTf = '1h';
  var cotId = 'btc';
  var cache = {};
  var cotCache = {};
  var painted = {};
  var rootRo = null;
  var paintRetry = 0;

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtWhen(ts) {
    if (!(ts > 0)) return '';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    }).format(new Date(ts));
  }
  function fmtUsd(x) {
    var n = Number(x) || 0, abs = Math.abs(n), sign = n < 0 ? '-' : '';
    if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(2).replace(/\.00$/, '') + 'B';
    if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(2).replace(/\.00$/, '') + 'M';
    if (abs >= 1e3) return sign + '$' + (abs / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return sign + '$' + abs.toFixed(abs >= 100 ? 0 : 2);
  }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }

  function hlInfo(body) {
    return fetch(HL_INFO, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store'
    }).then(function (r) {
      if (!r.ok) throw new Error('HL ' + r.status);
      return r.json();
    });
  }

  function market() {
    var cur = opts.getCoin && opts.getCoin();
    var list = MARKETS.slice();
    if (cur && cur.id && !list.some(function (m) { return m.id === cur.id; })) {
      list.unshift({
        id: cur.id,
        label: cur.name || cur.id,
        hl: (cur.hl && cur.hl.coin) || null,
        binance: cur.binance && cur.binance.symbol,
        tf: retTf
      });
    }
    return list.filter(function (m) { return m.id === coinId; })[0] || list[0];
  }

  function fetchHlCandles(coin, interval, days) {
    var end = Date.now();
    var start = end - days * 86400e3;
    return hlInfo({
      type: 'candleSnapshot',
      req: { coin: coin, interval: interval, startTime: start, endTime: end }
    }).then(function (rows) {
      return (rows || []).map(function (r) {
        return { t: r.t || r.T, o: num(r.o), c: num(r.c), v: num(r.v) };
      }).filter(function (b) { return b.t > 0 && b.c > 0; });
    });
  }

  function fetchFunding(coin, days) {
    var startWanted = Date.now() - days * 86400e3;
    var cursor = startWanted;
    var all = [];
    function page() {
      return hlInfo({ type: 'fundingHistory', coin: coin, startTime: cursor }).then(function (rows) {
        rows = rows || [];
        if (!rows.length) return all;
        var last = rows[rows.length - 1].time;
        if (!(last > cursor)) return all;
        all = all.concat(rows);
        if (rows.length < 50 || all.length > 2500 || last >= Date.now() - 3600e3) return all;
        cursor = last + 1;
        return new Promise(function (res) { setTimeout(function () { res(page()); }, 0); });
      });
    }
    return page().then(function (rows) {
      var seen = {};
      return rows.filter(function (r) {
        if (seen[r.time]) return false;
        seen[r.time] = 1;
        return r.time >= startWanted;
      }).sort(function (a, b) { return a.time - b.time; });
    });
  }

  function fetchBinanceOi(symbol) {
    var url = BN_OI + '?symbol=' + encodeURIComponent(symbol) + '&period=4h&limit=200';
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('oi ' + r.status);
      return r.json();
    }).then(function (rows) {
      return (rows || []).map(function (r) {
        return { t: r.timestamp || r.t, oi: num(r.sumOpenInterestValue || r.sumOpenInterest) };
      }).filter(function (p) { return p.t > 0 && p.oi > 0; });
    });
  }

  function fetchCot(spec) {
    if (cotCache[spec.id] && Date.now() - cotCache[spec.id].at < 6 * 3600e3) return Promise.resolve(cotCache[spec.id].rows);
    var base = spec.kind === 'tff' ? COT_TFF : COT_LEGACY;
    var url = base + '?$limit=60&$order=report_date_as_yyyy_mm_dd DESC&$where=' +
      encodeURIComponent("market_and_exchange_names = '" + spec.name.replace(/'/g, "''") + "'");
    return fetch(url, { cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw new Error('COT ' + r.status);
      return r.json();
    }).then(function (rows) {
      rows = (rows || []).slice().reverse();
      cotCache[spec.id] = { at: Date.now(), rows: rows };
      return rows;
    });
  }

  /* ——— canvas helpers ——— */
  function fitCanvas(cv) {
    if (!cv) return null;
    var w = cv.clientWidth, h = cv.clientHeight;
    if (!(w > 0 && h > 0)) return null;
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    var pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }
  function drawAxes(ctx, w, h, pad, yLo, yHi, xLabs) {
    ctx.strokeStyle = '#222233';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, pad.t);
    ctx.lineTo(pad.l, h - pad.b);
    ctx.lineTo(w - pad.r, h - pad.b);
    ctx.stroke();
    ctx.fillStyle = '#6a6a80';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    var i, y, n = 4;
    for (i = 0; i <= n; i++) {
      y = pad.t + (h - pad.t - pad.b) * (1 - i / n);
      ctx.fillText(xLabs ? '' : '', 0, 0);
      var val = yLo + (yHi - yLo) * (i / n);
      var lab = Math.abs(val) >= 1e6 ? fmtUsd(val) : (Math.abs(val) >= 10 ? val.toFixed(0) : val.toFixed(2));
      ctx.fillText(lab, 4, y + 3);
    }
    if (xLabs && xLabs.length) {
      ctx.textAlign = 'center';
      xLabs.forEach(function (lb) { ctx.fillText(lb.text, lb.x, h - 6); });
      ctx.textAlign = 'left';
    }
  }
  function lineChart(cv, pts, color, fmtY) {
    var box = fitCanvas(cv);
    if (!box || !pts || pts.length < 2) return false;
    var ctx = box.ctx, w = box.w, h = box.h;
    var pad = { l: 52, r: 8, t: 10, b: 22 };
    var i, lo = Infinity, hi = -Infinity;
    for (i = 0; i < pts.length; i++) {
      if (pts[i].y < lo) lo = pts[i].y;
      if (pts[i].y > hi) hi = pts[i].y;
    }
    if (!(hi > lo)) { hi = lo + 1; lo = lo - 1; }
    var mid = (hi + lo) / 2, padY = (hi - lo) * 0.12 || 1;
    lo -= padY; hi += padY;
    var iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    function xAt(i) { return pad.l + (i / (pts.length - 1)) * iw; }
    function yAt(v) { return pad.t + (1 - (v - lo) / (hi - lo)) * ih; }
    ctx.strokeStyle = '#222233'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, h - pad.b); ctx.lineTo(w - pad.r, h - pad.b); ctx.stroke();
    ctx.fillStyle = '#6a6a80';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    for (i = 0; i <= 4; i++) {
      var v = lo + (hi - lo) * (i / 4);
      var y = yAt(v);
      ctx.fillText(fmtY ? fmtY(v) : v.toFixed(2), 4, y + 3);
    }
    ctx.textAlign = 'center';
    ctx.fillText(fmtWhen(pts[0].t), pad.l, h - 6);
    ctx.fillText(fmtWhen(pts[pts.length - 1].t), w - pad.r, h - 6);
    ctx.textAlign = 'left';
    if (lo < 0 && hi > 0) {
      ctx.strokeStyle = '#2a2a3a';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(pad.l, yAt(0)); ctx.lineTo(w - pad.r, yAt(0)); ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.strokeStyle = color || '#00ff9c';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) {
      if (i) ctx.lineTo(xAt(i), yAt(pts[i].y));
      else ctx.moveTo(xAt(i), yAt(pts[i].y));
    }
    ctx.stroke();
    return true;
  }

  function histChart(cv, rets) {
    var box = fitCanvas(cv);
    if (!box || !rets || rets.length < 5) return null;
    var ctx = box.ctx, w = box.w, h = box.h;
    var pad = { l: 44, r: 8, t: 10, b: 28 };
    var n = rets.length, i, sum = 0, sum2 = 0;
    for (i = 0; i < n; i++) { sum += rets[i]; sum2 += rets[i] * rets[i]; }
    var mean = sum / n;
    var std = Math.sqrt(Math.max(0, sum2 / n - mean * mean)) || 1e-6;
    var lo = mean - 4 * std, hi = mean + 4 * std;
    var bins = 31, counts = new Array(bins).fill(0);
    var span = hi - lo || 1e-6;
    for (i = 0; i < n; i++) {
      var b = Math.floor((rets[i] - lo) / span * bins);
      if (b < 0) b = 0;
      if (b >= bins) b = bins - 1;
      counts[b]++;
    }
    var maxC = 1;
    for (i = 0; i < bins; i++) if (counts[i] > maxC) maxC = counts[i];
    var iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    var bw = iw / bins;
    ctx.fillStyle = 'rgba(0,255,156,0.35)';
    ctx.strokeStyle = 'rgba(0,255,156,0.85)';
    for (i = 0; i < bins; i++) {
      var bh = (counts[i] / maxC) * ih;
      var x = pad.l + i * bw;
      var y = pad.t + ih - bh;
      ctx.fillRect(x + 0.5, y, Math.max(1, bw - 1), bh);
    }
    /* normal curve scaled to histogram */
    ctx.strokeStyle = '#b18cff';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    var first = true;
    for (i = 0; i <= 80; i++) {
      var xVal = lo + (i / 80) * span;
      var z = (xVal - mean) / std;
      var pdf = Math.exp(-0.5 * z * z) / (std * Math.sqrt(2 * Math.PI));
      var binPdf = pdf * span / bins * n;
      var yv = pad.t + ih - (binPdf / maxC) * ih;
      var xv = pad.l + (i / 80) * iw;
      if (first) { ctx.moveTo(xv, yv); first = false; }
      else ctx.lineTo(xv, yv);
    }
    ctx.stroke();
    ctx.strokeStyle = '#222233'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, h - pad.b); ctx.lineTo(w - pad.r, h - pad.b); ctx.stroke();
    ctx.fillStyle = '#6a6a80';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillText((lo * 100).toFixed(2) + '%', pad.l, h - 8);
    ctx.textAlign = 'center';
    ctx.fillText((mean * 100).toFixed(2) + '%', pad.l + iw / 2, h - 8);
    ctx.textAlign = 'right';
    ctx.fillText((hi * 100).toFixed(2) + '%', w - pad.r, h - 8);
    ctx.textAlign = 'left';
    return { n: n, mean: mean, std: std };
  }

  function cotSeries(spec, rows) {
    return rows.map(function (r) {
      var t = Date.parse(r.report_date_as_yyyy_mm_dd);
      var series;
      if (spec.kind === 'tff') {
        series = {
          lev: num(r.lev_money_positions_long) - num(r.lev_money_positions_short),
          am: num(r.asset_mgr_positions_long) - num(r.asset_mgr_positions_short),
          deal: num(r.dealer_positions_long_all) - num(r.dealer_positions_short_all),
          oi: num(r.open_interest_all)
        };
      } else {
        series = {
          nc: num(r.noncomm_positions_long_all) - num(r.noncomm_positions_short_all),
          comm: num(r.comm_positions_long_all) - num(r.comm_positions_short_all),
          nr: num(r.nonrept_positions_long_all) - num(r.nonrept_positions_short_all),
          oi: num(r.open_interest_all)
        };
      }
      return { t: t, s: series };
    }).filter(function (p) { return p.t > 0; });
  }

  function multiLine(cv, series, colors) {
    var pts = [];
    series.forEach(function (s) { s.pts.forEach(function (p) { pts.push(p.y); }); });
    if (!pts.length) return false;
    var box = fitCanvas(cv);
    if (!box) return false;
    var ctx = box.ctx, w = box.w, h = box.h;
    var pad = { l: 56, r: 8, t: 10, b: 22 };
    var lo = Math.min.apply(null, pts), hi = Math.max.apply(null, pts);
    if (!(hi > lo)) { hi = lo + 1; }
    var padY = (hi - lo) * 0.12 || 1;
    lo -= padY; hi += padY;
    var iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
    var n = series[0].pts.length;
    function xAt(i) { return pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw); }
    function yAt(v) { return pad.t + (1 - (v - lo) / (hi - lo)) * ih; }
    ctx.strokeStyle = '#222233'; ctx.beginPath();
    ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, h - pad.b); ctx.lineTo(w - pad.r, h - pad.b); ctx.stroke();
    ctx.fillStyle = '#6a6a80';
    ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    var i;
    for (i = 0; i <= 4; i++) {
      var v = lo + (hi - lo) * (i / 4);
      ctx.fillText(Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k' : v.toFixed(0), 4, yAt(v) + 3);
    }
    if (lo < 0 && hi > 0) {
      ctx.strokeStyle = '#2a2a3a'; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(pad.l, yAt(0)); ctx.lineTo(w - pad.r, yAt(0)); ctx.stroke();
      ctx.setLineDash([]);
    }
    series.forEach(function (s, si) {
      ctx.strokeStyle = colors[si] || '#00ff9c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      s.pts.forEach(function (p, i) {
        if (i) ctx.lineTo(xAt(i), yAt(p.y));
        else ctx.moveTo(xAt(i), yAt(p.y));
      });
      ctx.stroke();
    });
    if (n) {
      ctx.fillStyle = '#6a6a80';
      ctx.textAlign = 'center';
      ctx.fillText(fmtWhen(series[0].pts[0].t), pad.l, h - 6);
      ctx.fillText(fmtWhen(series[0].pts[n - 1].t), w - pad.r, h - 6);
      ctx.textAlign = 'left';
    }
    return true;
  }

  function setStatus(id, html) {
    var el = $(id);
    if (el) el.innerHTML = html;
  }

  function renderShell() {
    var root = $('quantRoot');
    if (!root) return;
    var coins = MARKETS.slice();
    var cur = opts.getCoin && opts.getCoin();
    if (cur && cur.id && !coins.some(function (m) { return m.id === cur.id; })) {
      coins.unshift({ id: cur.id, label: cur.name || cur.id });
    }
    if (!coins.some(function (m) { return m.id === coinId; })) coinId = coins[0].id;
    root.innerHTML =
      '<div class="quant-desk">' +
        '<section class="quant-card" id="qRet">' +
          '<header class="quant-h"><h2>Return distribution</h2>' +
            '<select id="qCoin">' + coins.map(function (m) {
              return '<option value="' + esc(m.id) + '"' + (m.id === coinId ? ' selected' : '') + '>' + esc(m.label) + '</option>';
            }).join('') + '</select>' +
            '<div class="quant-tf" id="qTf">' +
              ['1h', '4h', '1d'].map(function (t) {
                return '<button type="button" data-tf="' + t + '"' + (retTf === t ? ' class="on"' : '') + '>' + t + '</button>';
              }).join('') +
            '</div>' +
          '</header>' +
          '<div class="quant-stat" id="qRetStat">Loading…</div>' +
          '<canvas class="quant-cv" id="qRetCv"></canvas>' +
        '</section>' +
        '<section class="quant-card" id="qFund">' +
          '<header class="quant-h"><h2>Funding history</h2><span class="quant-sub" id="qFundSub">Hyperliquid</span></header>' +
          '<div class="quant-stat" id="qFundStat">Loading…</div>' +
          '<canvas class="quant-cv" id="qFundCv"></canvas>' +
        '</section>' +
        '<section class="quant-card" id="qOi">' +
          '<header class="quant-h"><h2>Open interest</h2><span class="quant-sub" id="qOiSub"></span></header>' +
          '<div class="quant-stat" id="qOiStat">Loading…</div>' +
          '<canvas class="quant-cv" id="qOiCv"></canvas>' +
        '</section>' +
        '<section class="quant-card" id="qCot">' +
          '<header class="quant-h"><h2>CFTC COT</h2>' +
            '<select id="qCotMkt">' + COTS.map(function (c) {
              return '<option value="' + c.id + '"' + (c.id === cotId ? ' selected' : '') + '>' + esc(c.label) + '</option>';
            }).join('') + '</select>' +
            '<span class="quant-sub">weekly · UTC+5</span>' +
          '</header>' +
          '<div class="quant-legend" id="qCotLeg"></div>' +
          '<div class="quant-stat" id="qCotStat">Loading…</div>' +
          '<canvas class="quant-cv" id="qCotCv"></canvas>' +
        '</section>' +
      '</div>';
    var sel = $('qCoin');
    if (sel) sel.addEventListener('change', function () { coinId = sel.value; loadMarket(); });
    var tf = $('qTf');
    if (tf) tf.querySelectorAll('[data-tf]').forEach(function (b) {
      b.addEventListener('click', function () { retTf = b.getAttribute('data-tf'); loadMarket(); });
    });
    var cm = $('qCotMkt');
    if (cm) cm.addEventListener('change', function () { cotId = cm.value; loadCot(); });
  }

  function loadMarket() {
    var m = market();
    var hl = m.hl || m.id;
    var days = retTf === '1d' ? 180 : retTf === '4h' ? 90 : 45;
    setStatus('qRetStat', 'Loading candles…');
    setStatus('qFundStat', 'Loading funding…');
    setStatus('qOiStat', 'Loading open interest…');

    var key = hl + '|' + retTf;
    var barsP = (cache[key] && Date.now() - cache[key].at < 180e3)
      ? Promise.resolve(cache[key].bars)
      : fetchHlCandles(hl, retTf === '1d' ? '1d' : retTf, days).then(function (bars) {
        cache[key] = { at: Date.now(), bars: bars };
        return bars;
      });

    barsP.then(function (bars) {
      if (!visible) return;
      var rets = [];
      for (var i = 1; i < bars.length; i++) {
        if (bars[i - 1].c > 0 && bars[i].c > 0) rets.push((bars[i].c - bars[i - 1].c) / bars[i - 1].c);
      }
      painted.rets = rets;
      if (rets.length < 5) { setStatus('qRetStat', 'Not enough candles'); return; }
      var st = histChart($('qRetCv'), rets);
      if (!st) { schedulePaintRetry(); setStatus('qRetStat', 'Loading chart…'); return; }
      setStatus('qRetStat',
        '<b>' + rets.length + '</b> ' + esc(retTf) + ' returns · mean <b>' + (st.mean * 100).toFixed(3) + '%</b> · σ <b>' +
        (st.std * 100).toFixed(3) + '%</b> · purple = normal curve');
    }).catch(function (e) {
      setStatus('qRetStat', 'Could not load candles' + (e && e.message ? ' · ' + esc(e.message) : '') +
        '. <button type="button" class="quant-retry" data-q-retry="market">Retry</button>');
    });

    fetchFunding(hl, 60).then(function (rows) {
      if (!visible) return;
      if (!rows.length) { setStatus('qFundStat', 'No funding history'); return; }
      var pts = rows.map(function (r) { return { t: r.time, y: num(r.fundingRate) * 100 }; });
      painted.fund = pts;
      if (!lineChart($('qFundCv'), pts, '#4ea2ff', function (v) { return v.toFixed(4) + '%'; })) schedulePaintRetry();
      var last = pts[pts.length - 1];
      var avg = pts.reduce(function (s, p) { return s + p.y; }, 0) / pts.length;
      var apr = last.y * 24 * 365;
      setStatus('qFundStat',
        'Last <b>' + last.y.toFixed(4) + '%</b> / hour · avg <b>' + avg.toFixed(4) + '%</b> · ~<b>' + apr.toFixed(1) + '%</b> APR · ' +
        pts.length + ' prints');
      var sub = $('qFundSub');
      if (sub) sub.textContent = esc(m.label) + ' · Hyperliquid';
    }).catch(function (e) {
      setStatus('qFundStat', 'Funding unavailable' + (e && e.message ? ' · ' + esc(e.message) : '') +
        '. <button type="button" class="quant-retry" data-q-retry="market">Retry</button>');
    });

    var oiP = m.binance ? fetchBinanceOi(m.binance).catch(function () { return null; }) : Promise.resolve(null);
    oiP.then(function (rows) {
      if (!visible) return;
      if (rows && rows.length > 2) {
        var pts = rows.map(function (r) { return { t: r.t, y: r.oi }; });
        painted.oi = { pts: pts, fmt: 'usd' };
        if (!lineChart($('qOiCv'), pts, '#00ff9c', function (v) { return fmtUsd(v); })) schedulePaintRetry();
        var last = pts[pts.length - 1];
        setStatus('qOiStat', 'Binance USD-M · last <b>' + fmtUsd(last.y) + '</b> · 4h, ' + pts.length + ' points');
        var sub = $('qOiSub');
        if (sub) sub.textContent = m.binance;
        return;
      }
      if (m.id !== 'BTC') { setStatus('qOiStat', 'Perp OI history is blocked in this browser. Weekly futures OI is on the COT chart.'); return; }
      var cotSpec = COTS[0];
      return fetchCot(cotSpec).then(function (rows) {
        if (!visible) return;
        var packed = cotSeries(cotSpec, rows);
        if (packed.length < 2) { setStatus('qOiStat', 'No open-interest history'); return; }
        var pts = packed.map(function (p) { return { t: p.t, y: p.s.oi }; });
        painted.oi = { pts: pts, fmt: 'int' };
        if (!lineChart($('qOiCv'), pts, '#00ff9c', function (v) { return Math.round(v).toLocaleString('en-US'); })) schedulePaintRetry();
        var last = pts[pts.length - 1];
        setStatus('qOiStat', 'CME Bitcoin futures OI (weekly) · last <b>' + Math.round(last.y).toLocaleString('en-US') + '</b> contracts · perp history was blocked here');
        var sub = $('qOiSub');
        if (sub) sub.textContent = 'CFTC';
      });
    });
  }

  function loadCot() {
    var spec = COTS.filter(function (c) { return c.id === cotId; })[0] || COTS[0];
    setStatus('qCotStat', 'Loading CFTC…');
    fetchCot(spec).then(function (rows) {
      if (!visible) return;
      var packed = cotSeries(spec, rows);
      if (!packed.length) { setStatus('qCotStat', 'No COT rows'); return; }
      var series, colors, legend;
      if (spec.kind === 'tff') {
        series = [
          { pts: packed.map(function (p) { return { t: p.t, y: p.s.lev }; }) },
          { pts: packed.map(function (p) { return { t: p.t, y: p.s.am }; }) },
          { pts: packed.map(function (p) { return { t: p.t, y: p.s.deal }; }) }
        ];
        colors = ['#00ff9c', '#b18cff', '#4ea2ff'];
        legend = '<span class="qn g">Leveraged money (net)</span><span class="qn p">Asset managers (net)</span><span class="qn b">Dealers (net)</span>';
      } else {
        series = [
          { pts: packed.map(function (p) { return { t: p.t, y: p.s.nc }; }) },
          { pts: packed.map(function (p) { return { t: p.t, y: p.s.comm }; }) }
        ];
        colors = ['#00ff9c', '#4ea2ff'];
        legend = '<span class="qn g">Non-commercial (net)</span><span class="qn b">Commercial (net)</span>';
      }
      var leg = $('qCotLeg');
      if (leg) leg.innerHTML = legend;
      painted.cot = { series: series, colors: colors };
      if (!multiLine($('qCotCv'), series, colors)) schedulePaintRetry();
      var last = packed[packed.length - 1];
      var lastNet = spec.kind === 'tff' ? last.s.lev : last.s.nc;
      setStatus('qCotStat',
        packed.length + ' weeks · last ' + fmtWhen(last.t) + ' · OI <b>' + Math.round(last.s.oi).toLocaleString('en-US') + '</b> contracts · net <b>' +
        (lastNet >= 0 ? '+' : '') + Math.round(lastNet).toLocaleString('en-US') + '</b>');
    }).catch(function (e) {
      setStatus('qCotStat', 'CFTC unavailable' + (e && e.message ? ' · ' + esc(e.message) : '') +
        '. <button type="button" class="quant-retry" data-q-retry="cot">Retry</button>');
    });
  }

  function schedulePaintRetry() {
    if (paintRetry) return;
    paintRetry = requestAnimationFrame(function () {
      paintRetry = 0;
      if (!visible) return;
      replayPaint();
    });
  }
  function replayPaint() {
    if (painted.rets && painted.rets.length >= 5) histChart($('qRetCv'), painted.rets);
    if (painted.fund) lineChart($('qFundCv'), painted.fund, '#4ea2ff', function (v) { return v.toFixed(4) + '%'; });
    if (painted.oi) {
      var fmt = painted.oi.fmt === 'int'
        ? function (v) { return Math.round(v).toLocaleString('en-US'); }
        : function (v) { return fmtUsd(v); };
      lineChart($('qOiCv'), painted.oi.pts, '#00ff9c', fmt);
    }
    if (painted.cot) multiLine($('qCotCv'), painted.cot.series, painted.cot.colors);
  }
  function bindRootResize() {
    var root = $('quantRoot');
    if (!root || typeof ResizeObserver === 'undefined') return;
    if (rootRo) { try { rootRo.disconnect(); } catch (e) { /* */ } }
    rootRo = new ResizeObserver(function () { if (visible) schedulePaintRetry(); });
    rootRo.observe(root);
  }
  function show() {
    visible = true;
    var scr = $('screenQuant');
    if (scr) scr.classList.add('on');
    var cur = opts.getCoin && opts.getCoin();
    if (cur && cur.id) coinId = cur.id;
    painted = {};
    renderShell();
    var root = $('quantRoot');
    if (root) root.setAttribute('data-ready', '1');
    bindRootResize();
    loadMarket();
    loadCot();
    requestAnimationFrame(function () { schedulePaintRetry(); });
    if (root && !root._qRetry) {
      root._qRetry = true;
      root.addEventListener('click', function (ev) {
        var b = ev.target && ev.target.closest && ev.target.closest('[data-q-retry]');
        if (!b) return;
        if (b.getAttribute('data-q-retry') === 'cot') loadCot();
        else loadMarket();
      });
    }
  }
  function hide() {
    visible = false;
    var scr = $('screenQuant');
    if (scr) scr.classList.remove('on');
    if (paintRetry) { cancelAnimationFrame(paintRetry); paintRetry = 0; }
  }
  function init(o) { opts = o || {}; }

  global.TDQuant = { init: init, show: show, hide: hide };
})(window);
