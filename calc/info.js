/* Info tab UI: terminal layout, English copy, Polymarket-style cards. */
(function (global) {
  'use strict';

  var TZ = 'Asia/Almaty';
  var SEEN_KEY = 'td.info.seen.v1';
  var SOUND_KEY = 'td.info.sound';
  var visible = false;
  var unsub = null;
  var clockTimer = 0;
  var searchTimer = 0;
  var polyFilter = '';
  var feedFilter = 'all';
  var mobileTab = 'feed';
  var soundOn = false;
  var primed = false;
  var seen = {};
  var audioCtx = null;
  var lastSnap = null;
  var histCache = {};
  var histInflight = {};
  var sparkIo = null;
  var expanded = {};
  var WIDGET_KEY = 'td-info-widgets-v1';
  var collapsed = {};
  try { collapsed = JSON.parse(localStorage.getItem(WIDGET_KEY) || '{}') || {}; } catch (e) { collapsed = {}; }
  function isCollapsed(id) {
    if (id === 'globe' && !Object.prototype.hasOwnProperty.call(collapsed, 'globe')) return true;
    return !!collapsed[id];
  }
  function setCollapsed(id, on) {
    collapsed[id] = !!on;
    try { localStorage.setItem(WIDGET_KEY, JSON.stringify(collapsed)); } catch (e) { /* */ }
  }

  try { soundOn = localStorage.getItem(SOUND_KEY) === '1'; } catch (e) { /* */ }
  try { seen = JSON.parse(localStorage.getItem(SEEN_KEY) || '{}') || {}; } catch (e) { seen = {}; }

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function fmtUsd(x) {
    var n = Number(x) || 0, abs = Math.abs(n), sign = n < 0 ? '-' : '';
    if (abs >= 1e9) return sign + '$' + (abs / 1e9).toFixed(2).replace(/\.00$/, '') + 'B';
    if (abs >= 1e6) return sign + '$' + (abs / 1e6).toFixed(2).replace(/\.00$/, '') + 'M';
    if (abs >= 1e3) return sign + '$' + (abs / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return sign + '$' + abs.toFixed(abs >= 100 ? 0 : 2);
  }
  function fmtPct(x, d) {
    if (!isFinite(x)) return '—';
    return Number(x).toFixed(d == null ? 1 : d) + '%';
  }
  function fmtWhen(ts) {
    if (!(ts > 0)) return '';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    }).format(new Date(ts));
  }
  function fmtClock(ts) {
    if (!(ts > 0)) return '';
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(new Date(ts));
  }
  function countdown(ts) {
    if (!(ts > 0)) return '';
    var s = Math.round((ts - Date.now()) / 1000);
    if (s <= 0) return 'now';
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d > 0) return 'in ' + d + 'd ' + h + 'h';
    if (h > 0) return 'in ' + h + 'h ' + m + 'm';
    if (m > 0) return 'in ' + m + 'm';
    return 'in ' + s + 's';
  }
  function fundApr(rate) {
    if (!isFinite(rate)) return null;
    return rate * 24 * 365 * 100;
  }
  function statusChip(snap) {
    if (!snap) return '<span class="info-chip off">no data</span>';
    if (snap.soon) return '<span class="info-chip soon">Soon</span>';
    if (snap.disabled) return '<span class="info-chip off">off</span>';
    if (snap.ok && snap.cached) return '<span class="info-chip cached">cached</span>';
    if (snap.ok) return '<span class="info-chip live">live</span>';
    if (!snap.error) return '<span class="info-chip cached">loading</span>';
    return '<span class="info-chip off">unavailable</span>';
  }
  function forceLabel(force) {
    var st = (force && force.state) || '';
    if (st === 'live') return '<span class="info-chip live">live</span>';
    if (st === 'unavailable' || st === 'blocked') return '<span class="info-chip off">unavailable</span>';
    if (st === 'connecting' || st === 'retry') return '<span class="info-chip cached">' + esc(st) + '</span>';
    return '<span class="info-chip off">' + esc(st || 'idle') + '</span>';
  }
  function saveSeen() {
    try {
      var keys = Object.keys(seen);
      if (keys.length > 800) {
        var cut = {};
        keys.slice(-400).forEach(function (k) { cut[k] = seen[k]; });
        seen = cut;
      }
      localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
    } catch (e) { /* */ }
  }
  function beep() {
    if (!soundOn) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      var o = audioCtx.createOscillator();
      var g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.value = 0.04;
      o.connect(g); g.connect(audioCtx.destination);
      o.start();
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.22);
      o.stop(audioCtx.currentTime + 0.23);
    } catch (e) { /* */ }
  }
  var feedBaseline = false;
  function markNew(items, opts) {
    var nowt = Date.now();
    var list = items || [];
    /* First non-empty snapshot is the baseline — never flash NEW on initial load. */
    if (!feedBaseline) {
      list.forEach(function (it) {
        if (it && it.id) { seen[it.id] = nowt; it.isNew = false; }
      });
      if (list.length) { feedBaseline = true; saveSeen(); }
      return;
    }
    var alerted = 0;
    list.forEach(function (it) {
      if (!it || !it.id) return;
      if (!seen[it.id]) {
        it.isNew = ((it.ts || 0) > nowt - 6 * 3600e3 || !it.ts);
        if (it.isNew && opts && opts.alert && (it.alert || it.kind === 'truth' || (it.importance || 0) >= 3)) alerted += 1;
        seen[it.id] = nowt;
      } else it.isNew = false;
    });
    if (alerted) beep();
    saveSeen();
  }

  function renderFeedItem(it) {
    var cls = 'info-feed-item' + (it.kind === 'gov' ? ' gov' : '') + (it.kind === 'truth' ? ' truth' : '') + (it.isNew ? ' is-new' : '') + ((it.importance || 0) >= 3 ? ' hi' : '');
    var tags = (it.tags || []).slice(0, 4).map(function (t) { return '<em class="info-tag">' + esc(t) + '</em>'; }).join('');
    var href = it.url ? (' href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer"') : '';
    return '<a class="' + cls + '"' + href + '>' +
      '<div class="info-feed-meta">' +
        (it.isNew ? '<span class="info-new">NEW</span>' : '') +
        '<span class="info-src">' + esc(it.sourceName || it.agency || it.source) + '</span>' +
        '<span class="info-time">' + esc(fmtWhen(it.ts)) + '</span>' +
        tags +
      '</div>' +
      '<div class="info-feed-title">' + esc(it.title) + '</div>' +
    '</a>';
  }

  function initials(title) {
    var w = String(title || '').replace(/[^A-Za-z0-9 ]/g, ' ').trim().split(/\s+/);
    var a = (w[0] && w[0][0]) || '?';
    var b = (w[1] && w[1][0]) || '';
    return (a + b).toUpperCase();
  }
  function polyIcon(it) {
    if (it.image) {
      return '<img class="poly-ico" src="' + esc(it.image) + '" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.style.display=\'none\';this.nextElementSibling.style.display=\'grid\'">' +
        '<span class="poly-fb" style="display:none">' + esc(initials(it.title)) + '</span>';
    }
    return '<span class="poly-fb">' + esc(initials(it.title)) + '</span>';
  }
  function sparkSvg(hist, w, h) {
    if (!hist || hist.length < 2) return '<span class="poly-spark-empty">—</span>';
    var min = Infinity, max = -Infinity, i, p, x, y, d, up, col;
    for (i = 0; i < hist.length; i++) {
      p = Number(hist[i].p);
      if (!isFinite(p)) continue;
      if (p < min) min = p;
      if (p > max) max = p;
    }
    if (!(max >= min) || !isFinite(min)) return '<span class="poly-spark-empty">—</span>';
    var span = (max - min) || 0.01;
    var first = Number(hist[0].p), last = Number(hist[hist.length - 1].p);
    up = last >= first;
    col = up ? '#00ff9c' : '#ff4d6a';
    d = '';
    var n = hist.length;
    for (i = 0; i < n; i++) {
      p = Number(hist[i].p);
      if (!isFinite(p)) p = min;
      x = (i / (n - 1)) * (w - 2) + 1;
      y = (h - 2) - ((p - min) / span) * (h - 4) - 1;
      d += (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1);
    }
    return '<svg class="poly-spark-svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" preserveAspectRatio="none" aria-hidden="true"><path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  }

  function polyCard(it) {
    var yp = it.yesPct;
    var yn = !!it.binaryYes;
    var open = !!expanded[it.id];
    var token = it.clobTokenId || '';
    var outs = it.outcomes || it.legs || [];
    var showRows = !yn && outs.length > 1;
    var rows = '';
    if (showRows) {
      var vis = open ? outs : outs.slice(0, 3);
      rows = '<div class="poly-rows">' + vis.map(function (o) {
        var pct = o.pct != null ? o.pct : o.yesPct;
        var w = Math.max(0, Math.min(100, pct || 0));
        return '<div class="poly-row"><span class="poly-row-t">' + esc(o.title || o.question || '') + '</span>' +
          '<span class="poly-row-p">' + (pct != null ? fmtPct(pct, 1) : '—') + '</span>' +
          '<i class="poly-row-bar" style="width:' + w + '%"></i></div>';
      }).join('') +
        ((!open && outs.length > 3) ? ('<button type="button" class="poly-more" data-expand="' + esc(it.id) + '">+' + (outs.length - 3) + ' more</button>') : '') +
      '</div>';
    }
    var sparkW = open ? 160 : 88;
    var sparkH = open ? 48 : 28;
    var spark = token
      ? '<div class="poly-spark' + (open ? ' lg' : '') + '" data-token="' + esc(token) + '" data-w="' + sparkW + '" data-h="' + sparkH + '">' +
          (histCache[token] ? sparkSvg(histCache[token], sparkW, sparkH) : '<span class="poly-spark-empty"> </span>') +
        '</div>'
      : '';
    var yesBlock = yn
      ? '<div class="poly-yes-wrap"><div class="poly-yes">' + (yp != null ? Math.round(yp) + '%' : '—') + '</div><div class="poly-yes-lab">Yes</div></div>'
      : (yp != null && !showRows ? '<div class="poly-yes-wrap"><div class="poly-yes">' + Math.round(yp) + '%</div></div>' : '');
    return '<article class="poly-card' + (open ? ' open' : '') + '" data-poly="' + esc(it.id) + '">' +
      '<div class="poly-main">' +
        '<a class="poly-ico-link" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' + polyIcon(it) + '</a>' +
        '<div class="poly-mid">' +
          '<a class="poly-title" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' + esc(it.title) + '</a>' +
          '<div class="poly-meta"><span>Vol ' + fmtUsd(it.volume) + '</span>' +
            (it.tags && it.tags.length ? ('<em class="info-tag">' + esc(it.tags[0]) + '</em>') : '') +
            (token || showRows ? '<button type="button" class="poly-exp" data-expand="' + esc(it.id) + '">' + (open ? 'Less' : 'Chart') + '</button>' : '') +
          '</div>' +
        '</div>' +
        '<div class="poly-right">' + yesBlock + spark + '</div>' +
      '</div>' +
      rows +
    '</article>';
  }

  function loadSpark(el) {
    var token = el.getAttribute('data-token');
    if (!token || !global.TDInfoData || !global.TDInfoData.fetchPolyHistory) return;
    var w = Number(el.getAttribute('data-w')) || 88;
    var h = Number(el.getAttribute('data-h')) || 28;
    function paint(hist) { el.innerHTML = sparkSvg(hist, w, h); el.setAttribute('data-loaded', '1'); }
    if (histCache[token]) { paint(histCache[token]); return; }
    if (histInflight[token]) { histInflight[token].then(paint).catch(function () { el.innerHTML = '<span class="poly-spark-empty">—</span>'; }); return; }
    histInflight[token] = global.TDInfoData.fetchPolyHistory(token, '1w').then(function (hist) {
      histCache[token] = hist || [];
      delete histInflight[token];
      return histCache[token];
    });
    histInflight[token].then(paint).catch(function () {
      delete histInflight[token];
      el.innerHTML = '<span class="poly-spark-empty">—</span>';
    });
  }
  function bindSparks(root) {
    if (sparkIo) { try { sparkIo.disconnect(); } catch (e) { /* */ } sparkIo = null; }
    var nodes = root.querySelectorAll('.poly-spark[data-token]');
    if (!nodes.length) return;
    var box = root.querySelector('#panelPoly .info-pbody') || root;
    sparkIo = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        sparkIo.unobserve(en.target);
        loadSpark(en.target);
      });
    }, { root: box, threshold: 0.15, rootMargin: '40px' });
    nodes.forEach(function (n) {
      if (n.getAttribute('data-loaded') && histCache[n.getAttribute('data-token')]) return;
      sparkIo.observe(n);
    });
  }

  function calRow(it) {
    var hi = (it.impact || 0) >= 3 ? ' hi' : ((it.impact || 0) >= 2 ? ' mid' : '');
    return '<div class="cal-row' + hi + '">' +
      '<div class="cal-when"><b>' + esc(fmtWhen(it.ts)) + '</b><span data-cd="' + it.ts + '">' + esc(countdown(it.ts)) + '</span></div>' +
      '<div class="cal-body"><div class="cal-title">' + esc(it.title) +
        (it.approx ? ' <em class="info-tag">approx.</em>' : '') +
        ' <em class="info-tag">' + esc((it.type || 'macro').toUpperCase()) + '</em></div>' +
      '</div></div>';
  }

  function liqBar(longUsd, shortUsd) {
    var tot = Math.max(1, (longUsd || 0) + (shortUsd || 0));
    var lp = 100 * (longUsd || 0) / tot;
    return '<div class="liq-bar"><i class="ln" style="width:' + lp + '%"></i><i class="sh" style="width:' + (100 - lp) + '%"></i></div>' +
      '<div class="liq-pair"><span class="up">L ' + fmtUsd(longUsd) + '</span><span class="dn">S ' + fmtUsd(shortUsd) + '</span></div>';
  }

  function tickCountdowns() {
    if (!visible) return;
    var root = $('infoRoot');
    if (!root) return;
    root.querySelectorAll('[data-cd]').forEach(function (el) {
      var ts = Number(el.getAttribute('data-cd'));
      el.textContent = countdown(ts);
    });
  }

  function combinedFeed(snap) {
    var items = [];
    if (feedFilter === 'all' || feedFilter === 'news') (snap.news && snap.news.items || []).forEach(function (x) { items.push(x); });
    if (feedFilter === 'all' || feedFilter === 'gov') (snap.gov && snap.gov.items || []).forEach(function (x) { items.push(x); });
    items.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return items.slice(0, 60);
  }

  function panelHead(id, title, chip, extra) {
    var on = isCollapsed(id);
    return '<header class="info-ph" data-wtoggle="' + id + '" role="button" tabindex="0" aria-expanded="' + (on ? 'false' : 'true') + '">' +
      '<span class="info-chev" aria-hidden="true">' + (on ? '▸' : '▾') + '</span>' +
      '<h2>' + title + '</h2>' + (chip || '') + (extra || '') +
    '</header>';
  }
  function panelStart(id, extraClass) {
    return '<section class="info-panel' + (isCollapsed(id) ? ' is-collapsed' : '') + (extraClass ? ' ' + extraClass : '') +
      '" id="panel' + id.charAt(0).toUpperCase() + id.slice(1) + '" data-widget="' + id + '">';
  }
  function captureScroll(root) {
    var map = {};
    root.querySelectorAll('.info-pbody').forEach(function (el) {
      var w = el.closest('[data-widget]');
      if (w) map[w.getAttribute('data-widget')] = el.scrollTop;
    });
    return map;
  }
  function restoreScroll(root, map) {
    if (!map) return;
    root.querySelectorAll('.info-pbody').forEach(function (el) {
      var w = el.closest('[data-widget]');
      var id = w && w.getAttribute('data-widget');
      if (id && map[id] != null) el.scrollTop = map[id];
    });
  }

  var GLOBE_CITIES = [
    { name: 'Sydney', tz: 'Australia/Sydney', start: '10:00', end: '16:00' },
    { name: 'Tokyo', tz: 'Asia/Tokyo', start: '09:00', end: '15:00' },
    { name: 'Hong Kong', tz: 'Asia/Hong_Kong', start: '09:30', end: '16:00' },
    { name: 'Singapore', tz: 'Asia/Singapore', start: '09:00', end: '17:00' },
    { name: 'Frankfurt', tz: 'Europe/Berlin', start: '09:00', end: '17:30' },
    { name: 'London', tz: 'Europe/London', start: '08:00', end: '16:30' },
    { name: 'New York', tz: 'America/New_York', start: '09:30', end: '16:00' },
    { name: 'Chicago', tz: 'America/Chicago', start: '08:30', end: '15:00' },
    { name: 'Almaty', tz: 'Asia/Almaty', start: '09:00', end: '17:00' }
  ];
  function sessionOpen(city) {
    try {
      var parts = new Intl.DateTimeFormat('en-GB', { timeZone: city.tz, hourCycle: 'h23', weekday: 'short', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date());
      var map = {};
      parts.forEach(function (p) { if (p.type !== 'literal') map[p.type] = p.value; });
      var wd = (map.weekday || '').slice(0, 3);
      if (wd === 'Sat' || wd === 'Sun') return false;
      var now = (+map.hour) * 60 + (+map.minute);
      function hm(t) { var x = String(t).split(':'); return (+x[0]) * 60 + (+x[1] || 0); }
      return now >= hm(city.start) && now < hm(city.end);
    } catch (e) { return false; }
  }
  function sessionChip() {
    var open = GLOBE_CITIES.filter(sessionOpen);
    var label = open.length ? (open.length + ' open') : 'closed';
    return '<span class="info-chip' + (open.length ? ' live' : '') + '">' + label + '</span>';
  }
  var globeWait = null;
  function infoScriptVer() {
    var el = document.querySelector('script[src*="info.js"]');
    var m = el && /[?&]v=([^&]+)/.exec(el.src);
    return (m && m[1]) || '';
  }
  function loadInfoScript(src) {
    return new Promise(function (resolve, reject) {
      var found = document.querySelector('script[src="' + src + '"]');
      if (found) { resolve(); return; }
      var el = document.createElement('script');
      el.src = src;
      el.onload = function () { resolve(); };
      el.onerror = function () { reject(new Error('Failed to load ' + src)); };
      document.head.appendChild(el);
    });
  }
  function ensureGlobe() {
    if (global.TDInfoGlobe) return Promise.resolve();
    if (globeWait) return globeWait;
    globeWait = loadInfoScript('info-globe.js?v=' + infoScriptVer());
    return globeWait;
  }
  function detachGlobeHost() {
    var gh = $('infoGlobeHost');
    if (gh && gh.parentNode) gh.parentNode.removeChild(gh);
    return gh;
  }
  function attachGlobeHost(saved) {
    var slot = $('infoGlobeSlot');
    if (!slot) return;
    if (saved) slot.appendChild(saved);
    else if (!$('infoGlobeHost')) {
      var d = document.createElement('div');
      d.id = 'infoGlobeHost';
      slot.appendChild(d);
    }
  }
  function syncGlobe() {
    var host = $('infoGlobeHost');
    if (!host) return;
    if (!visible || isCollapsed('globe')) {
      if (global.TDInfoGlobe) TDInfoGlobe.stop();
      return;
    }
    ensureGlobe().then(function () {
      if (!visible || isCollapsed('globe')) return;
      var h = $('infoGlobeHost');
      if (h && global.TDInfoGlobe) TDInfoGlobe.start(h);
    }).catch(function (err) {
      var h = $('infoGlobeHost');
      if (h) h.innerHTML = '<div class="globe-wait">Globe failed to load</div>';
      console.error(err);
    });
  }

  function render(snap) {
    lastSnap = snap;
    var root = $('infoRoot');
    if (!root || !snap) return;
    var hasFeed = !!(snap.news.ok || snap.gov.ok || snap.truth.ok || (snap.news.items && snap.news.items.length) || (snap.gov.items && snap.gov.items.length));
    var firstFeed = !primed && hasFeed;
    if (hasFeed) primed = true;
    markNew([].concat(snap.gov.items || [], snap.truth.items || [], snap.news.items || []), { alert: !firstFeed, allowNew: !firstFeed });

    var q = (snap.query || polyFilter || '').trim().toLowerCase();
    var polyItems = (snap.polymarket.items || []).filter(function (it) {
      if (!q) return true;
      var hay = ((it.title || '') + ' ' + (it.question || '') + ' ' + (it.tags || []).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });
    var calItems = (snap.calendar.items || []).filter(function (e) { return e.ts > Date.now() - 30 * 60e3; }).slice(0, 16);
    var coins = (snap.liquidations.items || []).slice(0, 8);
    var mkt = snap.liquidations.market || {};
    var force = snap.forceOrder || {};
    var tape = (snap.tape || []).slice(0, 10);
    var hl = snap.hl.items || [];
    var feed = combinedFeed(snap);
    var truthItems = (snap.truth && snap.truth.items) || [];

    var srcDown = (snap.feedStatus || []).filter(function (s) { return !s.ok; }).map(function (s) { return s.name; });

    var scrolls = captureScroll(root);
    var savedGlobe = detachGlobeHost();
    var hlRows = hl.map(function (r) {
      var apr = fundApr(r.funding);
      var fundCls = (r.funding || 0) >= 0 ? 'up' : 'dn';
      return '<div class="hl-tr"><span>' + esc(r.label || r.coin) + '</span>' +
        '<span>' + (r.mark ? fmtUsd(r.mark) : '—') + '</span>' +
        '<span class="' + fundCls + '">' + (isFinite(r.funding) ? (r.funding * 100).toFixed(4) + '%' : '—') + '</span>' +
        '<span class="' + fundCls + '">' + (apr != null ? apr.toFixed(1) + '%' : '—') + '</span>' +
        '<span>' + (r.oi ? fmtUsd(r.oi * (r.mark || 0)) : '—') + '</span></div>';
    }).join('');

    root.innerHTML =
      '<div class="info-mob-tabs" id="infoMobTabs">' +
        '<button type="button" data-mtab="feed"' + (mobileTab === 'feed' ? ' class="on"' : '') + '>Feed</button>' +
        '<button type="button" data-mtab="poly"' + (mobileTab === 'poly' ? ' class="on"' : '') + '>Markets</button>' +
        '<button type="button" data-mtab="cal"' + (mobileTab === 'cal' ? ' class="on"' : '') + '>Events</button>' +
        '<button type="button" data-mtab="flow"' + (mobileTab === 'flow' ? ' class="on"' : '') + '>Flows</button>' +
      '</div>' +
      '<div class="info-desk" data-mtab="' + mobileTab + '">' +

      panelStart('globe', 'info-w-accent-blue info-panel-globe') +
        panelHead('globe', 'Market sessions', sessionChip(), '<span class="info-tz">3D</span>') +
        '<div class="info-pbody info-globe-body"><div id="infoGlobeSlot"></div><div class="globe-caption">Cash-session hours in each city. The 3D globe loads only when this widget is opened.</div></div>' +
      '</section>' +

      '<div class="info-col info-col-left">' +
        panelStart('cal', 'info-panel-cal info-w-accent-purple') +
          panelHead('cal', 'Events', statusChip(snap.calendar), '<span class="info-tz">UTC+5</span>') +
          '<div class="info-pbody cal-list">' + (calItems.length ? calItems.map(calRow).join('') : '<div class="info-empty">No upcoming events</div>') + '</div>' +
        '</section>' +
        panelStart('flow', 'info-w-accent-green') +
          panelHead('flow', 'Liquidations', statusChip(snap.liquidations)) +
          '<div class="info-pbody">' +
            '<div class="liq-mkt"><div class="liq-tot">Total ' + fmtUsd(mkt.totalUsd) + '</div>' + liqBar(mkt.longUsd, mkt.shortUsd) + '</div>' +
            '<div class="liq-coins">' + coins.map(function (c) {
              return '<div class="liq-coin"><div class="liq-sym">' + esc(c.coin) + ' <b>' + fmtUsd(c.liq) + '</b></div>' + liqBar(c.longUsd, c.shortUsd) + '</div>';
            }).join('') + '</div>' +
            '<div class="liq-tape-h">Force-order tape ' + forceLabel(force) + '</div>' +
            '<div class="liq-tape">' + (tape.length ? tape.map(function (p) {
              return '<div class="tape-row ' + (p.side === 'long' ? 'dn' : 'up') + '"><b>' + esc(p.coin || p.symbol || '') + '</b> ' +
                esc(p.side === 'long' ? 'long liq' : 'short liq') + ' ' + fmtUsd(p.usd) +
                '<span>' + esc(fmtClock(p.ts)) + '</span></div>';
            }).join('') : '<div class="info-empty">No live tape' + (force.error ? ' · ' + esc(force.error) : '') + '</div>') + '</div>' +
          '</div>' +
        '</section>' +
      '</div>' +

      '<div class="info-col info-col-main">' +
        panelStart('poly', 'info-w-accent-green info-w-main') +
          panelHead('poly', 'Polymarket', statusChip(snap.polymarket)) +
          '<div class="info-ptools"><div class="info-search"><input id="infoPolyQ" type="search" placeholder="Search Fed, BTC, CPI…" value="' + esc(snap.query || polyFilter) + '" autocomplete="off"/></div></div>' +
          '<div class="info-pbody poly-list">' + (polyItems.length ? polyItems.slice(0, 20).map(polyCard).join('') : '<div class="info-empty">No markets' + (snap.polymarket.error && !snap.polymarket.ok ? ' · ' + esc(snap.polymarket.error) : '') + '</div>') + '</div>' +
        '</section>' +
        panelStart('hl', 'info-w-accent-blue') +
          panelHead('hl', 'Funding / OI · Hyperliquid', statusChip(snap.hl)) +
          '<div class="info-pbody">' +
            '<div class="hl-table">' +
              '<div class="hl-th"><span>Coin</span><span>Price</span><span>Funding</span><span>APR</span><span>OI</span></div>' +
              (hlRows || '<div class="info-empty">No funding data</div>') +
            '</div>' +
          '</div>' +
        '</section>' +
        '<div class="info-soon-row" data-panel="poly" data-widget="soon">' +
          '<div class="info-soon"><span>Agent calls</span><span class="info-chip soon">Soon</span><em>Agents will read this desk and post trade calls here.</em></div>' +
          '<div class="info-soon"><span>Kalshi</span><span class="info-chip soon">Soon</span><em>Public API is CORS-blocked. A free Cloudflare Worker will unlock it.</em></div>' +
        '</div>' +
      '</div>' +

      '<div class="info-col info-col-right">' +
        panelStart('feed', 'info-w-accent-blue info-w-news') +
          panelHead('feed', 'News &amp; US alerts',
            statusChip((snap.news.ok || snap.gov.ok) ? { ok: true, cached: !!(snap.news.cached || snap.gov.cached) } : snap.news),
            '<button type="button" class="info-bell' + (soundOn ? ' on' : '') + '" id="btnInfoSound" title="Sound for new US government alerts and Trump posts">' + (soundOn ? 'Sound on' : 'Sound off') + '</button>') +
          '<div class="info-ptools">' +
            '<div class="info-filters" id="infoFeedFilters">' +
              '<button type="button" data-ff="all"' + (feedFilter === 'all' ? ' class="on"' : '') + '>All</button>' +
              '<button type="button" data-ff="news"' + (feedFilter === 'news' ? ' class="on"' : '') + '>News</button>' +
              '<button type="button" data-ff="gov"' + (feedFilter === 'gov' ? ' class="on"' : '') + '>US Gov</button>' +
            '</div>' +
            '<div class="info-note slim">Fed chair: Kevin Warsh (since 22 May 2026)' +
              (srcDown.length ? (' · down: ' + esc(srcDown.join(', '))) : '') +
            '</div>' +
          '</div>' +
          '<div class="info-pbody info-feed">' + (feed.length ? feed.map(renderFeedItem).join('') : '<div class="info-empty">No headlines</div>') + '</div>' +
        '</section>' +
        panelStart('truth', 'info-w-accent-purple') +
          panelHead('truth', 'Trump · Truth Social', statusChip(snap.truth)) +
          '<div class="info-pbody info-feed">' +
            (truthItems.length ? truthItems.slice(0, 20).map(renderFeedItem).join('') :
              '<div class="info-empty">No posts' + (!snap.truth.ok && snap.truth.error ? ' · archive feed unavailable' : '') + '</div>') +
          '</div>' +
        '</section>' +
      '</div>' +

      '</div>';

    bindAfterRender();
    restoreScroll(root, scrolls);
    attachGlobeHost(savedGlobe);
    syncGlobe();
  }

  function bindAfterRender() {
    var root = $('infoRoot');
    var input = $('infoPolyQ');
    if (input) {
      input.addEventListener('input', function () {
        polyFilter = input.value || '';
        if (searchTimer) clearTimeout(searchTimer);
        searchTimer = setTimeout(function () {
          if (global.TDInfoData) global.TDInfoData.setQuery(polyFilter);
        }, 280);
      });
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (global.TDInfoData) global.TDInfoData.setQuery(input.value || '');
        }
      });
    }
    var filters = $('infoFeedFilters');
    if (filters) filters.querySelectorAll('[data-ff]').forEach(function (b) {
      b.addEventListener('click', function () {
        feedFilter = b.getAttribute('data-ff') || 'all';
        if (lastSnap) render(lastSnap);
      });
    });
    var tabs = $('infoMobTabs');
    if (tabs) tabs.querySelectorAll('[data-mtab]').forEach(function (b) {
      b.addEventListener('click', function () {
        mobileTab = b.getAttribute('data-mtab') || 'feed';
        if (lastSnap) render(lastSnap);
      });
    });
    var bell = $('btnInfoSound');
    if (bell) bell.addEventListener('click', function () {
      soundOn = !soundOn;
      try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch (e) { /* */ }
      if (soundOn) beep();
      if (lastSnap) render(lastSnap);
    });
    if (root) {
      root.querySelectorAll('[data-wtoggle]').forEach(function (h) {
        h.addEventListener('click', function (ev) {
          if (ev.target.closest('button, input, a')) return;
          var id = h.getAttribute('data-wtoggle');
          if (!id) return;
          setCollapsed(id, !isCollapsed(id));
          if (lastSnap) render(lastSnap);
        });
        h.addEventListener('keydown', function (ev) {
          if (ev.key !== 'Enter' && ev.key !== ' ') return;
          ev.preventDefault();
          var id = h.getAttribute('data-wtoggle');
          if (!id) return;
          setCollapsed(id, !isCollapsed(id));
          if (lastSnap) render(lastSnap);
        });
      });
      root.querySelectorAll('[data-expand]').forEach(function (b) {
        b.addEventListener('click', function (ev) {
          ev.preventDefault();
          ev.stopPropagation();
          var id = b.getAttribute('data-expand');
          if (!id) return;
          expanded[id] = !expanded[id];
          if (lastSnap) render(lastSnap);
        });
      });
      bindSparks(root);
    }
  }

  function show() {
    visible = true;
    var scr = $('screenInfo');
    if (scr) scr.classList.add('on');
    if (global.TDInfoData) {
      if (!unsub) unsub = global.TDInfoData.subscribe(function (snap) { if (visible) render(snap); });
      global.TDInfoData.start();
      render(global.TDInfoData.getState());
    }
    if (clockTimer) clearInterval(clockTimer);
    clockTimer = setInterval(tickCountdowns, 1000);
  }
  function hide() {
    visible = false;
    var scr = $('screenInfo');
    if (scr) scr.classList.remove('on');
    if (global.TDInfoData) global.TDInfoData.stop();
    if (clockTimer) { clearInterval(clockTimer); clockTimer = 0; }
    if (sparkIo) { try { sparkIo.disconnect(); } catch (e) { /* */ } sparkIo = null; }
    if (global.TDInfoGlobe) TDInfoGlobe.stop();
  }
  function init(opts) {
    if (global.TDInfoData) global.TDInfoData.configure(opts || {});
  }

  global.TDInfo = { init: init, show: show, hide: hide };
})(window);
