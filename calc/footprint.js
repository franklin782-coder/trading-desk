/* Session volume profile and optional footprint (bid/ask volume at price).
   Built from the live trades tape (Hyperliquid, Binance, Aster). History starts at load. */
(function (global) {
  'use strict';

  var STORE = 'td-vp-v1';
  var HL_INFO = 'https://api.hyperliquid.xyz/info';
  var MAX_SESS = 8;
  var MAX_LEVELS = 2400;
  var VA_PCT = 0.7;
  var TF_SEC = { '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1D': 86400, '1d': 86400 };

  var opts = {};
  var profileOn = true;
  var footprintOn = false;
  var sessions = [];
  var cur = null;
  var key = '';
  var canvas = null;
  var hostBound = null;
  var paintDue = false;
  var lastPaint = 0;
  var seedTok = 0;

  function loadPref() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (typeof raw.profile === 'boolean') profileOn = raw.profile;
      if (typeof raw.footprint === 'boolean') footprintOn = raw.footprint;
    } catch (e) { /* */ }
  }
  function savePref() {
    try { localStorage.setItem(STORE, JSON.stringify({ profile: profileOn, footprint: footprintOn })); } catch (e) { /* */ }
  }

  function tfSec(tf) { return TF_SEC[tf] || 60; }
  function barTime(tMs, tf) {
    var step = tfSec(tf);
    var t = tMs > 1e12 ? Math.floor(tMs / 1000) : Math.floor(tMs);
    return Math.floor(t / step) * step;
  }
  function tickOf(px) {
    if (!(px > 0)) return 0.01;
    if (opts.tickSize) {
      var t = opts.tickSize(px);
      if (t > 0) return t;
    }
    if (px >= 10000) return 1;
    if (px >= 1000) return 0.1;
    if (px >= 100) return 0.01;
    if (px >= 10) return 0.001;
    if (px >= 1) return 0.0001;
    return 0.00001;
  }
  function bucket(px, tick) {
    if (!(tick > 0)) return px;
    return Math.round(px / tick) * tick;
  }
  function fmtVol(x) {
    if (!(x > 0)) return '0';
    if (x >= 1e6) return (x / 1e6).toFixed(2) + 'M';
    if (x >= 1000) return (x / 1000).toFixed(x >= 10000 ? 1 : 2) + 'k';
    if (x >= 10) return x.toFixed(1);
    if (x >= 1) return x.toFixed(2);
    return x.toFixed(4);
  }

  function makeSess(k, tick) {
    return { key: k, tick: tick || 0.01, buy: new Map(), sell: new Map(), fp: new Map(), start: Date.now(), seeded: false, max: 0 };
  }
  function getSess(k, tick) {
    for (var i = 0; i < sessions.length; i++) if (sessions[i].key === k) {
      var s = sessions[i];
      if (i) { sessions.splice(i, 1); sessions.unshift(s); }
      return s;
    }
    var n = makeSess(k, tick);
    sessions.unshift(n);
    if (sessions.length > MAX_SESS) sessions.pop();
    return n;
  }
  function addAt(map, px, sz) {
    map.set(px, (map.get(px) || 0) + sz);
  }

  function ingest(px, sz, side, t, sess) {
    if (!profileOn && !footprintOn) return;
    if (!(px > 0) || !(sz > 0)) return;
    sess = sess || cur;
    if (!sess) return;
    if (!sess.tick || sess.tick <= 0) sess.tick = tickOf(px);
    var p = bucket(px, sess.tick);
    var isBuy = side === 'buy' || side === 'B' || side === 'b';
    addAt(isBuy ? sess.buy : sess.sell, p, sz);
    var tot = (sess.buy.get(p) || 0) + (sess.sell.get(p) || 0);
    if (tot > sess.max) sess.max = tot;
    var tf = opts.getTf ? opts.getTf() : '1m';
    var bt = barTime(t || Date.now(), tf);
    var row = sess.fp.get(bt);
    if (!row) { row = new Map(); sess.fp.set(bt, row); }
    var cell = row.get(p) || { b: 0, s: 0 };
    if (isBuy) cell.b += sz; else cell.s += sz;
    row.set(p, cell);
    if (sess.buy.size + sess.sell.size > MAX_LEVELS) coarsen(sess);
    schedulePaint();
  }

  function coarsen(sess) {
    var tick = sess.tick * 2;
    var buy = new Map(), sell = new Map(), fp = new Map(), max = 0;
    sess.buy.forEach(function (v, p) { addAt(buy, bucket(p, tick), v); });
    sess.sell.forEach(function (v, p) { addAt(sell, bucket(p, tick), v); });
    sess.fp.forEach(function (row, t) {
      var n = new Map();
      row.forEach(function (cell, p) {
        var bp = bucket(p, tick);
        var c = n.get(bp) || { b: 0, s: 0 };
        c.b += cell.b; c.s += cell.s;
        n.set(bp, c);
      });
      fp.set(t, n);
    });
    buy.forEach(function (v, p) { var t = v + (sell.get(p) || 0); if (t > max) max = t; });
    sess.tick = tick; sess.buy = buy; sess.sell = sell; sess.fp = fp; sess.max = max;
  }

  function sessionKey(plat, id) { return (plat || 'x') + '|' + (id || ''); }

  function setSession(plat, id) {
    var k = sessionKey(plat, id);
    if (k === key && cur) return cur;
    key = k;
    var px = 0;
    try { var c = opts.getCoin && opts.getCoin(); px = (c && (c.last || 0)) || 0; } catch (e) { /* */ }
    cur = getSess(k, tickOf(px || 1));
    if (profileOn || footprintOn) {
      seedIfNeeded(cur, plat, id);
      schedulePaint(true);
    }
    return cur;
  }

  function seedIfNeeded(sess, plat, id) {
    if (!profileOn && !footprintOn) return;
    if (!sess || sess.seeded) return;
    sess.seeded = true;
    if (plat !== 'hyperliquid' && plat !== 'hl') return;
    var coin = opts.hlCoin && opts.hlCoin();
    if (!coin) return;
    var tok = ++seedTok;
    setTimeout(function () {
      if (tok !== seedTok || cur !== sess) return;
      fetch(HL_INFO, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'recentTrades', coin: coin }),
        cache: 'no-store'
      }).then(function (r) { return r.ok ? r.json() : null; }).then(function (list) {
        if (tok !== seedTok || cur !== sess || !Array.isArray(list)) return;
        list.forEach(function (t) {
          var px = parseFloat(t.px), sz = parseFloat(t.sz);
          var side = (t.side === 'A' || t.side === 'sell') ? 'sell' : 'buy';
          ingest(px, sz, side, t.time, sess);
        });
        schedulePaint(true);
      }).catch(function () { /* */ });
    }, 600);
  }

  function ensureCanvas(host) {
    if (!host) return null;
    if (hostBound === host && canvas && canvas.parentNode === host) return canvas;
    hostBound = host;
    canvas = host.querySelector('canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      host.appendChild(canvas);
    }
    return canvas;
  }

  var paused = false;
  function schedulePaint(force) {
    if (!profileOn && !footprintOn) {
      if (canvas) {
        var ctx = canvas.getContext('2d');
        if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      return;
    }
    if ((paused || (typeof document !== 'undefined' && document.hidden)) && !force) return;
    if (paintDue && !force) return;
    paintDue = true;
    var minGap = footprintOn ? 250 : 500;
    var wait = force ? 0 : Math.max(0, minGap - (Date.now() - lastPaint));
    setTimeout(function () {
      paintDue = false;
      if (paused || (typeof document !== 'undefined' && document.hidden)) return;
      requestAnimationFrame(paintNow);
    }, wait);
  }

  function levelsInView(sess, lo, hi) {
    var out = [];
    var pad = sess.tick || 0;
    var a = Math.min(lo, hi) - pad, b = Math.max(lo, hi) + pad;
    var seen = new Set();
    sess.buy.forEach(function (v, p) {
      if (p < a || p > b) return;
      var s = sess.sell.get(p) || 0;
      seen.add(p);
      out.push({ p: p, b: v, s: s, t: v + s });
    });
    sess.sell.forEach(function (v, p) {
      if (p < a || p > b || seen.has(p)) return;
      var bv = sess.buy.get(p) || 0;
      out.push({ p: p, b: bv, s: v, t: bv + v });
    });
    return out;
  }

  function valueArea(rows) {
    if (!rows.length) return { poc: null, lo: null, hi: null, total: 0 };
    var total = 0, poc = rows[0], i;
    for (i = 0; i < rows.length; i++) {
      total += rows[i].t;
      if (rows[i].t > poc.t) poc = rows[i];
    }
    var acc = poc.t, lo = poc.p, hi = poc.p;
    var left = rows.filter(function (r) { return r.p < poc.p; }).sort(function (a, b) { return b.p - a.p; });
    var right = rows.filter(function (r) { return r.p > poc.p; }).sort(function (a, b) { return a.p - b.p; });
    var li = 0, ri = 0;
    while (acc < total * VA_PCT && (li < left.length || ri < right.length)) {
      var lv = li < left.length ? left[li].t : -1;
      var rv = ri < right.length ? right[ri].t : -1;
      if (lv >= rv) { acc += left[li].t; lo = left[li].p; li++; }
      else { acc += right[ri].t; hi = right[ri].p; ri++; }
    }
    return { poc: poc, lo: lo, hi: hi, total: total };
  }

  var lastPaintKey = '';
  function paintNow() {
    if (paused || (typeof document !== 'undefined' && document.hidden)) return;
    lastPaint = Date.now();
    var host = opts.getHost && opts.getHost();
    var chart = opts.getChart && opts.getChart();
    var series = opts.getSeries && opts.getSeries();
    var cv = ensureCanvas(host);
    if (!cv || !host) return;
    var w = host.clientWidth, h = host.clientHeight;
    if (!(w > 0 && h > 0)) return;
    if (!profileOn && !footprintOn) return;
    if (!cur || !chart || !series) return;

    var pTop = series.coordinateToPrice(0);
    var pBot = series.coordinateToPrice(h);
    if (pTop == null || pBot == null) return;
    var hi = Math.max(pTop, pBot), lo = Math.min(pTop, pBot);
    if (!(hi > lo)) return;

    var paintKey = cur.buy.size + '|' + cur.sell.size + '|' + cur.max + '|' + lo + '|' + hi + '|' + w + '|' + h + '|' + (profileOn ? 1 : 0) + '|' + (footprintOn ? 1 : 0);
    if (paintKey === lastPaintKey) return;
    lastPaintKey = paintKey;

    var dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = w + 'px';
      cv.style.height = h + 'px';
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    var scaleW = 56;
    try { if (chart.priceScale) scaleW = chart.priceScale('right').width() || 56; } catch (e) { /* */ }

    if (footprintOn) paintFootprint(ctx, chart, series, w, h, scaleW, lo, hi);
    if (profileOn) paintProfile(ctx, series, w, h, scaleW, lo, hi);
  }

  function paintProfile(ctx, series, w, h, scaleW, lo, hi) {
    var rows = levelsInView(cur, lo, hi);
    if (!rows.length) {
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
      ctx.fillStyle = 'rgba(160,160,160,.7)';
      ctx.textAlign = 'right';
      ctx.fillText('Session profile · waiting for trades', w - scaleW - 8, 18);
      return;
    }
    var va = valueArea(rows);
    var max = 1;
    rows.forEach(function (r) { if (r.t > max) max = r.t; });
    var boxW = Math.max(70, Math.min(110, Math.floor(w * 0.20)));
    var left = w - scaleW - boxW;
    if (left < 40) return;

    rows.forEach(function (r) {
      var y = series.priceToCoordinate(r.p);
      var y2 = series.priceToCoordinate(r.p - cur.tick);
      if (y == null) return;
      var yh = (y2 != null) ? Math.max(1, Math.abs(y2 - y) - 0.4) : 2;
      var yy = (y2 != null && y2 > y) ? y : (y - yh);
      var inVa = va.lo != null && r.p >= va.lo && r.p <= va.hi;
      var bw = Math.max(1, (r.t / max) * (boxW - 4));
      var buyW = r.t > 0 ? (r.b / r.t) * bw : 0;
      ctx.fillStyle = inVa ? 'rgba(134,232,168,.32)' : 'rgba(110,110,140,.22)';
      ctx.fillRect(left, yy, bw, yh);
      ctx.fillStyle = 'rgba(246,70,93,.72)';
      ctx.fillRect(left, yy, bw - buyW, yh);
      ctx.fillStyle = 'rgba(134,232,168,.85)';
      ctx.fillRect(left + (bw - buyW), yy, buyW, yh);
    });

    if (va.poc) {
      var py = series.priceToCoordinate(va.poc.p);
      if (py != null) {
        ctx.strokeStyle = 'rgba(250,204,21,.85)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(left, py + 0.5);
        ctx.lineTo(left + boxW, py + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
        ctx.fillStyle = '#facc15';
        ctx.textAlign = 'left';
        ctx.fillText('POC ' + fmtVol(va.poc.t), left + 2, Math.max(12, py - 3));
      }
    }
    ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
    ctx.fillStyle = 'rgba(190,190,200,.9)';
    ctx.textAlign = 'right';
    ctx.fillText('Session · from this load', w - scaleW - 6, h - 8);
  }

  function paintFootprint(ctx, chart, series, w, h, scaleW, lo, hi) {
    var bars = (opts.getBars && opts.getBars()) || [];
    if (!bars.length || !cur.fp.size) return;
    var ts = chart.timeScale();
    var boxRight = w - scaleW;
    var i, bar, x1, x2, tNext;
    var minX = 0, maxX = boxRight - (profileOn ? 90 : 4);
    for (i = 0; i < bars.length; i++) {
      bar = bars[i];
      x1 = ts.timeToCoordinate(bar.time);
      if (x1 == null) continue;
      tNext = (bars[i + 1] && bars[i + 1].time) || (bar.time + tfSec(opts.getTf && opts.getTf()));
      x2 = ts.timeToCoordinate(tNext);
      if (x2 == null) x2 = x1 + 8;
      if (x2 < minX || x1 > maxX) continue;
      var row = cur.fp.get(bar.time);
      if (!row || !row.size) continue;
      var cw = Math.max(1, x2 - x1 - 1);
      if (cw < 6) continue;
      var x = x1 + 0.5;
      if (x + cw > maxX) cw = maxX - x;
      if (cw < 6) continue;
      row.forEach(function (cell, p) {
        if (p < lo || p > hi) return;
        var y = series.priceToCoordinate(p);
        var y2 = series.priceToCoordinate(p - cur.tick);
        if (y == null) return;
        var yh = (y2 != null) ? Math.max(1, Math.abs(y2 - y) - 0.5) : 3;
        var yy = (y2 != null && y2 > y) ? y : (y - yh);
        var tot = cell.b + cell.s;
        if (!(tot > 0)) return;
        var mid = x + cw * (cell.s / tot);
        ctx.fillStyle = 'rgba(246,70,93,.35)';
        ctx.fillRect(x, yy, Math.max(0, mid - x), yh);
        ctx.fillStyle = 'rgba(134,232,168,.4)';
        ctx.fillRect(mid, yy, Math.max(0, x + cw - mid), yh);
        if (cw >= 36 && yh >= 9) {
          ctx.font = '9px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = '#f87171';
          ctx.textAlign = 'left';
          ctx.fillText(fmtVol(cell.s), x + 2, yy + yh / 2);
          ctx.fillStyle = '#00ff9c';
          ctx.textAlign = 'right';
          ctx.fillText(fmtVol(cell.b), x + cw - 2, yy + yh / 2);
        }
      });
    }
  }

  function syncToggles() {
    var p = document.getElementById('btnVpProfile');
    var f = document.getElementById('btnVpFootprint');
    if (p) { p.classList.toggle('on', profileOn); p.setAttribute('aria-pressed', profileOn ? 'true' : 'false'); }
    if (f) { f.classList.toggle('on', footprintOn); f.classList.toggle('fp', footprintOn); f.setAttribute('aria-pressed', footprintOn ? 'true' : 'false'); }
  }

  function bindUi() {
    var p = document.getElementById('btnVpProfile');
    var f = document.getElementById('btnVpFootprint');
    if (p && !p._vpBound) {
      p._vpBound = true;
      p.addEventListener('click', function () {
        profileOn = !profileOn;
        savePref();
        syncToggles();
        if (profileOn || footprintOn) seedIfNeeded(cur, opts.getPlatform && opts.getPlatform(), (opts.getCoin && opts.getCoin() || {}).id);
        schedulePaint(true);
      });
    }
    if (f && !f._vpBound) {
      f._vpBound = true;
      f.addEventListener('click', function () {
        footprintOn = !footprintOn;
        savePref();
        syncToggles();
        if (profileOn || footprintOn) seedIfNeeded(cur, opts.getPlatform && opts.getPlatform(), (opts.getCoin && opts.getCoin() || {}).id);
        schedulePaint(true);
      });
    }
    syncToggles();
  }

  function init(o) {
    opts = o || {};
    loadPref();
    bindUi();
    var c = opts.getCoin && opts.getCoin();
    var plat = opts.getPlatform && opts.getPlatform();
    if (c && plat) setSession(plat, c.id || c);
  }

  function paint() { schedulePaint(); }

  global.TDFootprint = {
    init: init,
    ingest: function (px, sz, side, t) { ingest(px, sz, side, t, cur); },
    setSession: setSession,
    paint: paint,
    profileOn: function () { return profileOn; },
    footprintOn: function () { return footprintOn; },
    isActive: function () { return !!(profileOn || footprintOn); },
    pause: function () { paused = true; },
    resume: function () { paused = false; if (profileOn || footprintOn) schedulePaint(true); }
  };
})(window);
