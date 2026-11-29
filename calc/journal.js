(function () {
  var TZ = 'Asia/Almaty';
  var META_KEY = 'td-journal-meta-v1';
  var DB_NAME = 'td-journal-shots-v1';
  var PRESET = ['breakout', 'fade', 'news', 'scalp', 'swing', 'reversal'];
  var VENUE = { hyperliquid: 'Hyperliquid', aster: 'Aster', binance: 'Binance', mexc: 'MEXC' };

  var opts = null;
  var visible = false;
  var ready = false;
  var meta = {};
  var filter = { pnl: 'all', coin: '', tag: '', q: '' };
  var selectedId = null;
  var objectUrls = {};

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function book() {
    return (opts && typeof opts.getBook === 'function' && opts.getBook()) || { history: [], positions: [], balance: 0 };
  }
  function history() { return (book().history || []).slice(); }
  function positions() { return (book().positions || []).slice(); }

  function loadMeta() {
    try { meta = JSON.parse(localStorage.getItem(META_KEY) || '{}') || {}; }
    catch (e) { meta = {}; }
  }
  function saveMeta() {
    try { localStorage.setItem(META_KEY, JSON.stringify(meta)); } catch (e) { /* quota */ }
  }
  function recMeta(id) {
    if (!meta[id]) meta[id] = { notes: '', tags: [], shot: 0 };
    if (!Array.isArray(meta[id].tags)) meta[id].tags = [];
    if (typeof meta[id].notes !== 'string') meta[id].notes = '';
    return meta[id];
  }

  function openDb() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) { reject(new Error('no idb')); return; }
      var req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = function () {
        if (!req.result.objectStoreNames.contains('shots')) req.result.createObjectStore('shots');
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function idbOp(mode, fn) {
    return openDb().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction('shots', mode);
        var store = tx.objectStore('shots');
        var req = fn(store);
        tx.oncomplete = function () { resolve(req && 'result' in req ? req.result : undefined); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function getShot(id) {
    return idbOp('readonly', function (s) { return s.get(id); }).catch(function () { return null; });
  }
  function putShot(id, blob) {
    return idbOp('readwrite', function (s) { return s.put(blob, id); });
  }
  function delShot(id) {
    return idbOp('readwrite', function (s) { return s.delete(id); }).catch(function () { /* */ });
  }

  var _tf = {};
  function fmtWhen(ts, withYear) {
    if (!ts) return '—';
    var key = withYear ? 'y' : 'd';
    if (!_tf[key]) {
      _tf[key] = new Intl.DateTimeFormat('en-GB', {
        timeZone: TZ, hourCycle: 'h23',
        day: '2-digit', month: 'short',
        year: withYear ? 'numeric' : undefined,
        hour: '2-digit', minute: '2-digit'
      });
    }
    try { return _tf[key].format(new Date(ts)); } catch (e) { return '—'; }
  }
  function fmtUsd(n, sign) {
    if (!isFinite(n)) return '—';
    var abs = Math.abs(n);
    var s = (abs >= 1000 ? abs.toLocaleString('en-US', { maximumFractionDigits: 2, minimumFractionDigits: 2 }) : abs.toFixed(2));
    var out = '$' + s;
    if (sign) out = (n > 0 ? '+' : n < 0 ? '−' : '') + out;
    else if (n < 0) out = '−' + out;
    return out;
  }
  function fmtPx(n) {
    if (!(n > 0)) return '—';
    if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (n >= 1) return n.toLocaleString('en-US', { maximumFractionDigits: 4 });
    return n.toPrecision(4);
  }
  function reasonLabel(r) {
    return r === 'tp' ? 'Take profit' : r === 'sl' ? 'Stop loss' : r === 'liq' ? 'Liquidated' : r === 'limit' ? 'Limit' : 'Closed';
  }
  function venueName(p) { return VENUE[p] || p || '—'; }
  function pnlClass(n) { return n > 0 ? 'up' : n < 0 ? 'dn' : ''; }

  function statsOf(rows) {
    var n = rows.length, wins = 0, losses = 0, gp = 0, gl = 0, net = 0, i, p;
    for (i = 0; i < n; i++) {
      p = +rows[i].pnl || 0;
      net += p;
      if (p > 0) { wins++; gp += p; }
      else if (p < 0) { losses++; gl += p; }
    }
    return {
      n: n, wins: wins, losses: losses,
      winRate: n ? wins / n : 0,
      net: net, avg: n ? net / n : 0,
      pf: gl < 0 ? gp / Math.abs(gl) : (gp > 0 ? Infinity : 0)
    };
  }

  function filtered(rows) {
    return rows.filter(function (h) {
      if (filter.pnl === 'win' && !(h.pnl > 0)) return false;
      if (filter.pnl === 'loss' && !(h.pnl < 0)) return false;
      if (filter.coin && h.coin !== filter.coin) return false;
      if (filter.tag) {
        var tags = recMeta(h.id).tags;
        if (tags.indexOf(filter.tag) < 0) return false;
      }
      if (filter.q) {
        var m = recMeta(h.id);
        var blob = (m.notes + ' ' + (m.tags || []).join(' ') + ' ' + (h.coin || '') + ' ' + (h.reason || '') + ' ' + (h.side || '')).toLowerCase();
        if (blob.indexOf(filter.q.toLowerCase()) < 0) return false;
      }
      return true;
    });
  }

  function allTags(rows) {
    var set = {}, i, j, t;
    PRESET.forEach(function (x) { set[x] = 1; });
    rows.forEach(function (h) {
      var tags = recMeta(h.id).tags;
      for (i = 0; i < tags.length; i++) { t = tags[i]; if (t) set[t] = 1; }
    });
    var out = Object.keys(set);
    out.sort();
    return out;
  }

  function byTag(rows) {
    var map = {}, i, j, h, tags, t;
    for (i = 0; i < rows.length; i++) {
      h = rows[i];
      tags = recMeta(h.id).tags;
      if (!tags.length) tags = ['(untagged)'];
      for (j = 0; j < tags.length; j++) {
        t = tags[j];
        if (!map[t]) map[t] = [];
        map[t].push(h);
      }
    }
    return Object.keys(map).sort().map(function (tag) { return { tag: tag, s: statsOf(map[tag]) }; });
  }

  function buildShell() {
    var root = $('journalRoot');
    if (!root || root.getAttribute('data-ready') === '1') return;
    root.innerHTML =
      '<div class="jr-desk">' +
        '<div class="jr-stats" id="jrStats"></div>' +
        '<div class="jr-tools" id="jrTools"></div>' +
        '<div class="jr-body">' +
          '<div class="jr-list-wrap">' +
            '<div class="jr-sec">Closed trades</div>' +
            '<div class="jr-list" id="jrList"></div>' +
          '</div>' +
          '<div class="jr-side">' +
            '<div class="jr-detail" id="jrDetail"></div>' +
            '<div class="jr-bytag" id="jrByTag"></div>' +
          '</div>' +
        '</div>' +
      '</div>';
    root.setAttribute('data-ready', '1');
    root.addEventListener('click', onClick);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    root.addEventListener('keydown', onKey);
  }

  function paintTools(rows) {
    var el = $('jrTools'); if (!el) return;
    var coins = [];
    var seen = {};
    rows.forEach(function (h) {
      if (h.coin && !seen[h.coin]) { seen[h.coin] = 1; coins.push(h.coin); }
    });
    coins.sort();
    var tags = allTags(rows);
    el.innerHTML =
      '<div class="jr-pills" data-kind="pnl">' +
        '<button type="button" data-pnl="all"' + (filter.pnl === 'all' ? ' class="on"' : '') + '>All</button>' +
        '<button type="button" data-pnl="win"' + (filter.pnl === 'win' ? ' class="on"' : '') + '>Wins</button>' +
        '<button type="button" data-pnl="loss"' + (filter.pnl === 'loss' ? ' class="on"' : '') + '>Losses</button>' +
      '</div>' +
      '<select id="jrCoin">' +
        '<option value="">All coins</option>' +
        coins.map(function (c) { return '<option value="' + esc(c) + '"' + (filter.coin === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('') +
      '</select>' +
      '<select id="jrTag">' +
        '<option value="">All setups</option>' +
        tags.map(function (t) { return '<option value="' + esc(t) + '"' + (filter.tag === t ? ' selected' : '') + '>' + esc(t) + '</option>'; }).join('') +
      '</select>' +
      '<input id="jrSearch" type="search" placeholder="Search notes or tags" value="' + esc(filter.q) + '" />';
  }

  function paintStats(rows) {
    var el = $('jrStats'); if (!el) return;
    var s = statsOf(rows);
    var pf = !isFinite(s.pf) ? '∞' : s.pf ? s.pf.toFixed(2) : '—';
    el.innerHTML =
      stat('Trades', String(s.n), '') +
      stat('Wins', s.wins + ' / ' + s.losses, '') +
      stat('Win rate', s.n ? (s.winRate * 100).toFixed(1) + '%' : '—', s.winRate >= 0.5 ? 'up' : s.n ? 'dn' : '') +
      stat('Net PnL', fmtUsd(s.net, true), pnlClass(s.net)) +
      stat('Average', fmtUsd(s.avg, true), pnlClass(s.avg)) +
      stat('Profit factor', pf, s.pf >= 1 ? 'up' : s.n ? 'dn' : '');
  }
  function stat(lab, val, cls) {
    return '<div class="jr-stat"><div class="jr-stat-l">' + esc(lab) + '</div><div class="jr-stat-v ' + cls + '">' + esc(val) + '</div></div>';
  }

  function paintList(rows) {
    var el = $('jrList'); if (!el) return;
    if (!rows.length) {
      el.innerHTML = '<div class="jr-empty">No closed paper trades match this filter. Closed trades from the book appear here. Notes, tags and screenshots are stored separately and do not change the paper book.</div>';
      return;
    }
    el.innerHTML = '<table class="jr-table"><thead><tr>' +
      '<th>Closed</th><th>Market</th><th>Side</th><th class="num">Entry</th><th class="num">Exit</th><th class="num">PnL</th><th>Setup</th><th>Notes</th>' +
      '</tr></thead><tbody>' +
      rows.map(function (h) {
        var m = recMeta(h.id);
        var on = h.id === selectedId ? ' class="on"' : '';
        var tags = (m.tags || []).map(function (t) { return '<span class="jr-chip">' + esc(t) + '</span>'; }).join('');
        var note = (m.notes || '').replace(/\s+/g, ' ').trim();
        if (note.length > 48) note = note.slice(0, 48) + '…';
        return '<tr data-id="' + esc(h.id) + '"' + on + '>' +
          '<td>' + esc(fmtWhen(h.t)) + '</td>' +
          '<td><b>' + esc(h.coin) + '</b><span class="jr-ven">' + esc(venueName(h.platform)) + '</span></td>' +
          '<td class="side ' + esc(h.side) + '">' + esc((h.side || '').toUpperCase()) + '</td>' +
          '<td class="num">' + esc(fmtPx(h.entry)) + '</td>' +
          '<td class="num">' + esc(fmtPx(h.exit)) + '</td>' +
          '<td class="num ' + pnlClass(h.pnl) + '">' + esc(fmtUsd(h.pnl, true)) + '</td>' +
          '<td class="jr-tags">' + (tags || '<span class="jr-muted">—</span>') + '</td>' +
          '<td class="jr-note-prev">' + (note ? esc(note) : '<span class="jr-muted">—</span>') + '</td>' +
        '</tr>';
      }).join('') + '</tbody></table>';
  }

  function findTrade(id) {
    var i, rows = history(), pos = positions();
    for (i = 0; i < rows.length; i++) if (rows[i].id === id) return { kind: 'closed', t: rows[i] };
    for (i = 0; i < pos.length; i++) if (pos[i].id === id) return { kind: 'open', t: pos[i] };
    return null;
  }

  function paintDetail() {
    var el = $('jrDetail'); if (!el) return;
    var hit = selectedId ? findTrade(selectedId) : null;
    if (!hit) {
      el.innerHTML = '<div class="jr-sec">Trade detail</div><div class="jr-empty">Select a trade to add a setup tag, a note, or a screenshot. These stay in a separate journal store.</div>';
      return;
    }
    var t = hit.t;
    var m = recMeta(t.id);
    var tags = m.tags || [];
    var chips = tags.map(function (x) {
      return '<button type="button" class="jr-chip on" data-untag="' + esc(x) + '">' + esc(x) + ' ×</button>';
    }).join('');
    var preset = PRESET.filter(function (x) { return tags.indexOf(x) < 0; }).map(function (x) {
      return '<button type="button" class="jr-chip" data-tag="' + esc(x) + '">' + esc(x) + '</button>';
    }).join('');
    var fills = Array.isArray(t.fills) ? t.fills : [];
    var fillsHtml = fills.length
      ? '<table class="jr-fills"><thead><tr><th>Time</th><th>Kind</th><th>Side</th><th class="num">Price</th><th class="num">Qty</th></tr></thead><tbody>' +
        fills.map(function (f) {
          return '<tr><td>' + esc(fmtWhen(f.t)) + '</td><td>' + esc(f.kind || '') + '</td><td class="side ' + esc(f.side === 'buy' ? 'long' : 'short') + '">' + esc((f.side || '').toUpperCase()) + '</td>' +
            '<td class="num">' + esc(fmtPx(f.px)) + '</td><td class="num">' + esc(isFinite(f.qty) ? String(f.qty) : '—') + '</td></tr>';
        }).join('') + '</tbody></table>'
      : '';
    var hold = (t.openedAt && t.t) ? dur(t.t - t.openedAt) : '';
    el.innerHTML =
      '<div class="jr-sec">' + (hit.kind === 'open' ? 'Open position' : 'Trade detail') + '</div>' +
      '<div class="jr-dh">' +
        '<div><b>' + esc(t.coin) + '</b> <span class="side ' + esc(t.side) + '">' + esc((t.side || '').toUpperCase()) + '</span></div>' +
        '<div class="jr-muted">' + esc(venueName(t.platform)) + (t.typ ? ' · ' + esc(t.typ) : '') + (hold ? ' · held ' + esc(hold) : '') + '</div>' +
        '<div class="jr-kv">' +
          '<span>Entry <b>' + esc(fmtPx(t.entry)) + '</b></span>' +
          (hit.kind === 'closed' ? '<span>Exit <b>' + esc(fmtPx(t.exit)) + '</b></span>' : '') +
          (hit.kind === 'closed' ? '<span class="' + pnlClass(t.pnl) + '">PnL <b>' + esc(fmtUsd(t.pnl, true)) + '</b></span>' : '') +
          '<span>' + esc(reasonLabel(t.reason)) + '</span>' +
        '</div>' +
      '</div>' +
      '<label class="jr-lab">Setup tags</label>' +
      '<div class="jr-tagrow" id="jrTagRow">' + chips + preset + '</div>' +
      '<input id="jrTagIn" type="text" maxlength="24" placeholder="Custom tag, then Enter" />' +
      '<label class="jr-lab">Notes</label>' +
      '<textarea id="jrNotes" rows="5" maxlength="4000" placeholder="What was the setup, and what did you take away?">' + esc(m.notes) + '</textarea>' +
      '<label class="jr-lab">Screenshot</label>' +
      '<div class="jr-shot" id="jrShot">' +
        '<div class="jr-shot-frame' + (m.shot ? '' : ' empty') + '" id="jrShotFrame">' + (m.shot ? 'Loading…' : 'No screenshot') + '</div>' +
        '<div class="jr-shot-actions">' +
          '<label class="jr-file">Upload<input type="file" id="jrFile" accept="image/*" hidden /></label>' +
          (m.shot ? '<button type="button" class="jr-text" id="jrShotDel">Remove</button>' : '') +
        '</div>' +
      '</div>' +
      fillsHtml;
    if (m.shot) loadShotPreview(t.id);
  }

  function dur(ms) {
    if (!(ms > 0)) return '';
    var m = Math.round(ms / 60000);
    if (m < 60) return m + 'm';
    var h = Math.floor(m / 60), rm = m % 60;
    if (h < 48) return h + 'h' + (rm ? ' ' + rm + 'm' : '');
    return Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
  }

  function loadShotPreview(id) {
    getShot(id).then(function (blob) {
      var frame = $('jrShotFrame');
      if (!frame || selectedId !== id) return;
      if (!blob) { frame.textContent = 'Missing file'; frame.classList.add('empty'); return; }
      if (objectUrls[id]) URL.revokeObjectURL(objectUrls[id]);
      var url = URL.createObjectURL(blob);
      objectUrls[id] = url;
      frame.classList.remove('empty');
      frame.innerHTML = '<img alt="Trade screenshot" src="' + url + '" />';
    });
  }

  function paintByTag(rows) {
    var el = $('jrByTag'); if (!el) return;
    var rowsT = byTag(rows);
    if (!rowsT.length) { el.innerHTML = '<div class="jr-sec">Stats by setup</div><div class="jr-empty">Tag a trade to see stats by setup.</div>'; return; }
    el.innerHTML = '<div class="jr-sec">Stats by setup</div><table class="jr-table jr-tagtable"><thead><tr><th>Setup</th><th class="num">N</th><th class="num">Win %</th><th class="num">Net</th><th class="num">PF</th></tr></thead><tbody>' +
      rowsT.map(function (r) {
        var pf = !isFinite(r.s.pf) ? '∞' : r.s.pf ? r.s.pf.toFixed(2) : '—';
        return '<tr data-filter-tag="' + esc(r.tag) + '"><td>' + esc(r.tag) + '</td><td class="num">' + r.s.n + '</td>' +
          '<td class="num">' + (r.s.n ? (r.s.winRate * 100).toFixed(0) + '%' : '—') + '</td>' +
          '<td class="num ' + pnlClass(r.s.net) + '">' + esc(fmtUsd(r.s.net, true)) + '</td>' +
          '<td class="num">' + esc(pf) + '</td></tr>';
      }).join('') + '</tbody></table>';
  }

  function paint(optsPaint) {
    if (!visible) return;
    buildShell();
    var all = history();
    if (!selectedId && all[0]) selectedId = all[0].id;
    var rows = filtered(all);
    if (selectedId && !findTrade(selectedId) && rows[0]) selectedId = rows[0].id;
    if (!(optsPaint && optsPaint.skipTools)) paintTools(all);
    paintStats(rows);
    paintList(rows);
    if (!(optsPaint && optsPaint.keepDetail)) paintDetail();
    paintByTag(all);
  }

  function onClick(ev) {
    var t = ev.target.closest('[data-pnl], [data-id], [data-tag], [data-untag], [data-filter-tag], #jrShotDel');
    if (!t) return;
    if (t.getAttribute('data-pnl')) {
      filter.pnl = t.getAttribute('data-pnl');
      paint();
      return;
    }
    if (t.hasAttribute('data-id')) {
      selectedId = t.getAttribute('data-id');
      paint();
      return;
    }
    if (t.hasAttribute('data-filter-tag')) {
      filter.tag = t.getAttribute('data-filter-tag') === '(untagged)' ? '' : t.getAttribute('data-filter-tag');
      if (filter.tag === '') { /* clicking untagged keeps all unless we add that filter */ }
      if (t.getAttribute('data-filter-tag') === '(untagged)') filter.tag = '';
      else filter.tag = t.getAttribute('data-filter-tag');
      paint();
      return;
    }
    if (!selectedId) return;
    var m = recMeta(selectedId);
    if (t.hasAttribute('data-tag')) {
      var add = t.getAttribute('data-tag');
      if (add && m.tags.indexOf(add) < 0) m.tags.push(add);
      saveMeta();
      paint();
      return;
    }
    if (t.hasAttribute('data-untag')) {
      var drop = t.getAttribute('data-untag');
      m.tags = m.tags.filter(function (x) { return x !== drop; });
      saveMeta();
      paint();
      return;
    }
    if (t.id === 'jrShotDel') {
      m.shot = 0;
      saveMeta();
      delShot(selectedId);
      if (objectUrls[selectedId]) { URL.revokeObjectURL(objectUrls[selectedId]); delete objectUrls[selectedId]; }
      paint();
    }
  }

  function onInput(ev) {
    if (ev.target.id === 'jrSearch') {
      filter.q = ev.target.value || '';
      paint({ skipTools: true, keepDetail: true });
      return;
    }
    if (ev.target.id === 'jrNotes' && selectedId) {
      recMeta(selectedId).notes = ev.target.value;
      saveMeta();
    }
  }

  function onChange(ev) {
    if (ev.target.id === 'jrCoin') { filter.coin = ev.target.value; paint(); return; }
    if (ev.target.id === 'jrTag') { filter.tag = ev.target.value; paint(); return; }
    if (ev.target.id === 'jrFile' && selectedId) ingestFile(ev.target.files && ev.target.files[0]);
  }

  function onKey(ev) {
    if (ev.target.id !== 'jrTagIn' || ev.key !== 'Enter') return;
    ev.preventDefault();
    if (!selectedId) return;
    var tag = (ev.target.value || '').trim().toLowerCase().replace(/\s+/g, '-').slice(0, 24);
    ev.target.value = '';
    if (!tag) return;
    var m = recMeta(selectedId);
    if (m.tags.indexOf(tag) < 0) m.tags.push(tag);
    saveMeta();
    paint();
  }

  function ingestFile(file) {
    if (!file || !selectedId) return;
    if (!/^image\//.test(file.type || '')) return;
    if (file.size > 8 * 1024 * 1024) return;
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      var max = 1280;
      var w = img.naturalWidth || img.width;
      var h = img.naturalHeight || img.height;
      var scale = Math.min(1, max / Math.max(w, h));
      var cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(w * scale));
      cv.height = Math.max(1, Math.round(h * scale));
      var ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob(function (blob) {
        if (!blob || !selectedId) return;
        putShot(selectedId, blob).then(function () {
          recMeta(selectedId).shot = 1;
          saveMeta();
          paint();
        }).catch(function () { /* */ });
      }, 'image/jpeg', 0.82);
    };
    img.onerror = function () { URL.revokeObjectURL(url); };
    img.src = url;
  }

  function init(next) {
    opts = next || opts || {};
    loadMeta();
    ready = true;
  }
  function show() {
    visible = true;
    if (!ready) init(opts);
    loadMeta();
    var root = $('journalRoot');
    if (root) root.setAttribute('data-ready', '');
    paint();
  }
  function hide() {
    visible = false;
    Object.keys(objectUrls).forEach(function (k) { URL.revokeObjectURL(objectUrls[k]); });
    objectUrls = {};
  }
  function onBookChange() {
    if (visible) paint({ keepDetail: true, skipTools: false });
  }

  window.TDJournal = { init: init, show: show, hide: hide, onBookChange: onBookChange };
})();
