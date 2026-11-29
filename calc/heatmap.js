/* Finviz-style treemap of all Hyperliquid markets, including HIP-3. */
(function (global) {
  'use strict';

  var STORE = 'td-heatmap-v1';
  var sizeMode = 'volume';
  var visible = false;
  var opts = {};
  var ro = null;

  var SECTOR_MAP = {
    BTC: 'Crypto majors', ETH: 'Crypto majors', SOL: 'Crypto majors', BNB: 'Crypto majors', HYPE: 'Crypto majors',
    NVDA: 'Semiconductors', AMD: 'Semiconductors', AVGO: 'Semiconductors', TSM: 'Semiconductors',
    SKHYNIX: 'Semiconductors', AMAT: 'Semiconductors', LRCX: 'Semiconductors', ASML: 'Semiconductors',
    SMH: 'Semiconductors', SOXL: 'Semiconductors', SMCI: 'Semiconductors', MU: 'Semiconductors', SAMSUNG: 'Semiconductors',
    TSLA: 'Auto & EV', MRNA: 'Biotech',
    SP500: 'Indices', XYZ100: 'Indices', QQQ: 'Indices',
    BRENTOIL: 'Commodities', ANT: 'Pre-IPO', SPCX: 'Pre-IPO'
  };
  var SECTOR_ORDER = [
    'Crypto majors', 'Crypto', 'Semiconductors', 'Indices', 'Commodities',
    'Auto & EV', 'Biotech', 'Pre-IPO', 'TradFi', 'HIP-3 crypto', 'Other'
  ];

  function shortName(id) {
    var s = String(id || '');
    var i = s.indexOf(':');
    return i >= 0 ? s.slice(i + 1) : s;
  }
  function sectorOf(row) {
    var id = row.id, name = shortName(row.name || id);
    if (SECTOR_MAP[id] || SECTOR_MAP[name]) return SECTOR_MAP[id] || SECTOR_MAP[name];
    if (/OIL|GOLD|SILVER|BRENT|CRUDE|NATGAS|COPPER|WHEAT|GAS/i.test(name)) return 'Commodities';
    if (/^(QQQ|SPX|SP500|NDX|DJI|XYZ100|IWM|DIA|US100|NAS100)$/i.test(name)) return 'Indices';
    if (row.kind === 'crypto' && !row.dex) return 'Crypto';
    if (row.kind === 'crypto' && row.dex) return 'HIP-3 crypto';
    if (row.dex) return 'TradFi';
    return 'Other';
  }
  function loadPref() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE) || '{}');
      if (raw.size === 'oi' || raw.size === 'volume') sizeMode = raw.size;
    } catch (e) { /* */ }
  }
  function savePref() {
    try { localStorage.setItem(STORE, JSON.stringify({ size: sizeMode })); } catch (e) { /* */ }
  }

  function chgColor(pct) {
    if (!isFinite(pct)) return '#1a1a1e';
    var t = Math.max(-8, Math.min(8, pct)) / 8;
    if (t >= 0) {
      var g = Math.round(20 + 120 * t);
      return 'rgb(' + Math.round(6 + 10 * (1 - t)) + ',' + g + ',' + Math.round(28 + 40 * t) + ')';
    }
    t = -t;
    return 'rgb(' + Math.round(80 + 140 * t) + ',' + Math.round(16 + 10 * (1 - t)) + ',' + Math.round(28 + 20 * (1 - t)) + ')';
  }
  function textColor(pct) {
    if (!isFinite(pct)) return '#9a9a9a';
    return Math.abs(pct) >= 3 ? '#f4f4f4' : '#e8e8e8';
  }

  function squarify(items, x, y, w, h) {
    var result = [];
    var total = 0;
    items.forEach(function (it) { total += it.size; });
    if (!items.length || !(total > 0) || !(w > 0) || !(h > 0)) return result;
    var nodes = items.map(function (it) {
      return Object.assign({}, it, { area: (it.size / total) * w * h });
    }).filter(function (it) { return it.area > 0; }).sort(function (a, b) { return b.area - a.area; });

    function worst(row, side) {
      var s = 0, max = 0, min = Infinity, i, v;
      for (i = 0; i < row.length; i++) {
        v = row[i].area;
        s += v;
        if (v > max) max = v;
        if (v < min) min = v;
      }
      if (!(s > 0) || !(side > 0)) return Infinity;
      return Math.max((side * side * max) / (s * s), (s * s) / (side * side * min));
    }
    function layoutRow(row, rx, ry, rw, rh) {
      var s = 0, i;
      row.forEach(function (it) { s += it.area; });
      if (rw >= rh) {
        var colW = s / rh, cy = ry;
        for (i = 0; i < row.length; i++) {
          var ih = row[i].area / colW;
          result.push(Object.assign({}, row[i], { x: rx, y: cy, w: colW, h: ih }));
          cy += ih;
        }
        return { x: rx + colW, y: ry, w: rw - colW, h: rh };
      }
      var rowH = s / rw, cx = rx;
      for (i = 0; i < row.length; i++) {
        var iw = row[i].area / rowH;
        result.push(Object.assign({}, row[i], { x: cx, y: ry, w: iw, h: rowH }));
        cx += iw;
      }
      return { x: rx, y: ry + rowH, w: rw, h: rh - rowH };
    }

    var cx = x, cy = y, cw = w, ch = h, row = [], i = 0;
    while (i < nodes.length) {
      var side = Math.min(cw, ch);
      var trial = row.concat([nodes[i]]);
      if (!row.length || worst(trial, side) <= worst(row, side)) {
        row = trial;
        i++;
      } else {
        var box = layoutRow(row, cx, cy, cw, ch);
        cx = box.x; cy = box.y; cw = box.w; ch = box.h;
        row = [];
      }
    }
    if (row.length) layoutRow(row, cx, cy, cw, ch);
    return result;
  }

  function fmtPct(chg) {
    if (!isFinite(chg)) return '—';
    var sign = chg > 0 ? '+' : (chg < 0 ? '−' : '');
    return sign + Math.abs(chg).toFixed(2) + '%';
  }
  function fmtUsd(x) {
    if (!(x > 0)) return '';
    if (x >= 1e9) return '$' + (x / 1e9).toFixed(2) + 'B';
    if (x >= 1e6) return '$' + (x / 1e6).toFixed(1) + 'M';
    if (x >= 1e3) return '$' + (x / 1e3).toFixed(0) + 'k';
    return '$' + x.toFixed(0);
  }

  function groupRows(rows) {
    var groups = {};
    rows.forEach(function (r) {
      var sec = sectorOf(r);
      if (!groups[sec]) groups[sec] = { name: sec, items: [], size: 0 };
      var sz = sizeMode === 'oi' ? (r.oi || 0) : (r.volume || 0);
      if (!(sz > 0)) sz = 1;
      sz = Math.pow(sz, 0.65);
      groups[sec].items.push(Object.assign({}, r, { size: sz }));
      groups[sec].size += sz;
    });
    var list = Object.keys(groups).map(function (k) { return groups[k]; });
    list.sort(function (a, b) {
      var ia = SECTOR_ORDER.indexOf(a.name), ib = SECTOR_ORDER.indexOf(b.name);
      if (ia < 0) ia = 99;
      if (ib < 0) ib = 99;
      if (ia !== ib) return ia - ib;
      return b.size - a.size;
    });
    return list;
  }

  function render() {
    var root = document.getElementById('heatmapRoot');
    if (!root || !visible) return;
    var rows = (opts.getRows && opts.getRows()) || [];
    var groups = groupRows(rows);
    var w = root.clientWidth, h = root.clientHeight;
    if (!(w > 40 && h > 40)) {
      root.innerHTML = '<div class="hm-empty">Open this tab on a wider screen to see the heatmap.</div>';
      return;
    }
    var pad = 8, gap = 6, headH = 18;
    var usable = { x: pad, y: pad, w: w - pad * 2, h: h - pad * 2 };
    var packed = squarify(groups.map(function (g) { return { name: g.name, size: g.size, items: g.items }; }), usable.x, usable.y, usable.w, usable.h);
    var html = '';
    packed.forEach(function (g) {
      var ix = g.x + 1, iy = g.y + headH, iw = Math.max(0, g.w - 2), ih = Math.max(0, g.h - headH - 2);
      html += '<div class="hm-group" style="left:' + g.x + 'px;top:' + g.y + 'px;width:' + g.w + 'px;height:' + g.h + 'px">';
      html += '<div class="hm-ghead">' + esc(g.name) + ' · ' + g.items.length + '</div>';
      if (iw > 2 && ih > 2) {
        var cells = squarify(g.items, 0, 0, iw, ih);
        cells.forEach(function (c) {
          var cw = Math.max(0, c.w - 1), ch = Math.max(0, c.h - 1);
          if (cw < 2 || ch < 2) return;
          var chg = c.chg;
          var label = shortName(c.name || c.id);
          var showPct = cw >= 44 && ch >= 28;
          var showVol = cw >= 70 && ch >= 42;
          var fs = Math.max(9, Math.min(15, Math.floor(Math.min(cw / Math.max(2, label.length) * 1.5, ch * 0.38))));
          html += '<button type="button" class="hm-cell" data-hm="' + esc(c.id) + '" title="' + esc(label) + '  ' + fmtPct(chg) + (c.volume ? '  Vol ' + fmtUsd(c.volume) : '') + (c.oi ? '  OI ' + fmtUsd(c.oi) : '') + '"' +
            ' style="left:' + (c.x + 1) + 'px;top:' + (c.y + headH) + 'px;width:' + cw + 'px;height:' + ch + 'px;background:' + chgColor(chg) + ';color:' + textColor(chg) + ';font-size:' + fs + 'px">';
          html += '<b>' + esc(label) + '</b>';
          if (showPct) html += '<span>' + fmtPct(chg) + '</span>';
          if (showVol) html += '<i>' + fmtUsd(sizeMode === 'oi' ? c.oi : c.volume) + '</i>';
          html += '</button>';
        });
      }
      html += '</div>';
    });
    if (!rows.length) html = '<div class="hm-empty">No Hyperliquid markets loaded yet.</div>';
    root.innerHTML = html;
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (ch) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch];
    });
  }

  function syncToggles() {
    document.querySelectorAll('#heatmapTools [data-hmsize]').forEach(function (b) {
      b.classList.toggle('on', b.getAttribute('data-hmsize') === sizeMode);
    });
  }

  function bind() {
    var tools = document.getElementById('heatmapTools');
    var root = document.getElementById('heatmapRoot');
    if (tools && !tools._hmBound) {
      tools._hmBound = true;
      tools.addEventListener('click', function (ev) {
        var b = ev.target.closest && ev.target.closest('[data-hmsize]');
        if (!b) return;
        sizeMode = b.getAttribute('data-hmsize') === 'oi' ? 'oi' : 'volume';
        savePref();
        syncToggles();
        render();
      });
    }
    if (root && !root._hmBound) {
      root._hmBound = true;
      root.addEventListener('click', function (ev) {
        var cell = ev.target.closest && ev.target.closest('[data-hm]');
        if (!cell) return;
        var id = cell.getAttribute('data-hm');
        if (id && opts.openCoin) opts.openCoin(id);
      });
    }
    syncToggles();
    var host = document.getElementById('screenHeatmap');
    if (host && typeof ResizeObserver !== 'undefined') {
      if (ro) ro.disconnect();
      ro = new ResizeObserver(function () { if (visible) render(); });
      ro.observe(host);
    }
  }

  function show() {
    visible = true;
    bind();
    render();
    if (opts.refresh) {
      Promise.resolve(opts.refresh()).then(function () { if (visible) render(); }).catch(function () {});
    }
  }
  function hide() { visible = false; }
  function init(o) {
    opts = o || {};
    loadPref();
  }

  global.TDHeatmap = { init: init, show: show, hide: hide, render: render };
})(window);
