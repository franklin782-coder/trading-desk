/* Info tab UI: prediction markets, calendar, liquidations, news + US gov + Truth Social. */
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
  var soundOn = false;
  var primed = false;
  var seen = {};
  var audioCtx = null;
  var lastSnap = null;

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
    return (x >= 0 ? '' : '') + Number(x).toFixed(d == null ? 1 : d) + '%';
  }
  function fmtWhen(ts) {
    if (!(ts > 0)) return '';
    var d = new Date(ts);
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    }).format(d);
  }
  function fmtClock(ts) {
    if (!(ts > 0)) return '';
    return new Intl.DateTimeFormat('ru-RU', {
      timeZone: TZ, hour: '2-digit', minute: '2-digit', second: '2-digit'
    }).format(new Date(ts));
  }
  function countdown(ts) {
    if (!(ts > 0)) return '';
    var s = Math.round((ts - Date.now()) / 1000);
    if (s <= 0) return 'сейчас';
    var d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (d > 0) return 'через ' + d + 'д ' + h + 'ч';
    if (h > 0) return 'через ' + h + 'ч ' + m + 'м';
    if (m > 0) return 'через ' + m + 'м';
    return 'через ' + s + 'с';
  }
  function fundApr(rate) {
    if (!isFinite(rate)) return null;
    return rate * 24 * 365 * 100;
  }
  function statusChip(snap) {
    if (!snap) return '<span class="info-chip off">нет данных</span>';
    if (snap.soon) return '<span class="info-chip soon">скоро</span>';
    if (snap.disabled) return '<span class="info-chip off">выкл</span>';
    if (snap.ok && snap.cached) return '<span class="info-chip cached">кэш</span>';
    if (snap.ok) return '<span class="info-chip live">live</span>';
    return '<span class="info-chip off">недоступно</span>';
  }
  function saveSeen() {
    try {
      var keys = Object.keys(seen);
      if (keys.length > 800) {
        keys.sort();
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
  function markNew(items, opts) {
    var now = Date.now();
    var alerted = 0;
    (items || []).forEach(function (it) {
      if (!it || !it.id) return;
      if (!seen[it.id]) {
        it.isNew = primed && ((it.ts || 0) > now - 6 * 3600e3 || !it.ts);
        if (it.isNew && opts && opts.alert && (it.alert || it.kind === 'truth' || (it.importance || 0) >= 3)) alerted += 1;
        seen[it.id] = now;
      } else it.isNew = false;
    });
    if (!primed) {
      (items || []).forEach(function (it) { if (it && it.id) { seen[it.id] = now; it.isNew = false; } });
    }
    if (alerted) beep();
    saveSeen();
  }

  function renderFeedItem(it) {
    var cls = 'info-feed-item' + (it.kind === 'gov' ? ' gov' : '') + (it.kind === 'truth' ? ' truth' : '') + (it.isNew ? ' is-new' : '') + ((it.importance || 0) >= 3 ? ' hi' : '');
    var tags = (it.tags || []).map(function (t) { return '<em class="info-tag">' + esc(t) + '</em>'; }).join('');
    var href = it.url ? (' href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer"') : '';
    return '<a class="' + cls + '"' + href + '>' +
      '<div class="info-feed-meta">' +
        (it.isNew ? '<span class="info-new">NEW</span>' : '') +
        '<span class="info-src">' + esc(it.sourceName || it.agency || it.source) + '</span>' +
        '<span class="info-time">' + esc(fmtWhen(it.ts)) + '</span>' +
      '</div>' +
      '<div class="info-feed-title">' + esc(it.title) + '</div>' +
      (it.summary && it.kind !== 'truth' ? ('<div class="info-feed-sum">' + esc(it.summary) + '</div>') : '') +
      (tags ? ('<div class="info-tags">' + tags + '</div>') : '') +
    '</a>';
  }

  function polyCard(it) {
    var yp = it.yesPct;
    var bar = (yp != null) ? Math.max(0, Math.min(100, yp)) : 0;
    var legs = '';
    if (it.legs && it.legs.length > 1) {
      legs = '<div class="poly-legs">' + it.legs.slice(0, 5).map(function (l) {
        return '<div><span>' + esc(l.title) + '</span><b>' + (l.yesPct != null ? fmtPct(l.yesPct, 1) : '—') + '</b></div>';
      }).join('') + '</div>';
    }
    var tags = (it.tags || []).map(function (t) { return '<em class="info-tag">' + esc(t) + '</em>'; }).join('');
    return '<a class="poly-card" href="' + esc(it.url) + '" target="_blank" rel="noopener noreferrer">' +
      '<div class="poly-top"><div class="poly-title">' + esc(it.title) + '</div>' +
      '<div class="poly-yes">' + (yp != null ? fmtPct(yp, 1) : '—') + '</div></div>' +
      '<div class="poly-bar"><i style="width:' + bar + '%"></i></div>' +
      '<div class="poly-meta"><span>Vol ' + fmtUsd(it.volume) + '</span>' + (tags || '') + '</div>' +
      legs +
    '</a>';
  }

  function calRow(it) {
    var hi = (it.impact || 0) >= 3 ? ' hi' : ((it.impact || 0) >= 2 ? ' mid' : '');
    return '<div class="cal-row' + hi + '">' +
      '<div class="cal-when"><b>' + esc(fmtWhen(it.ts)) + '</b><span data-cd="' + it.ts + '">' + esc(countdown(it.ts)) + '</span></div>' +
      '<div class="cal-body"><div class="cal-title">' + esc(it.title) +
        (it.approx ? ' <em class="info-tag">примерно</em>' : '') +
        ' <em class="info-tag">' + esc((it.type || 'macro').toUpperCase()) + '</em></div>' +
        (it.desc ? '<div class="cal-desc">' + esc(it.desc) + '</div>' : '') +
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
    if (feedFilter === 'all' || feedFilter === 'truth') (snap.truth && snap.truth.items || []).forEach(function (x) { items.push(x); });
    items.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    return items.slice(0, 60);
  }

  function render(snap) {
    lastSnap = snap;
    var root = $('infoRoot');
    if (!root || !snap) return;
    markNew([].concat(snap.gov.items || [], snap.truth.items || [], snap.news.items || []), { alert: true });
    if (!primed && (snap.news.ok || snap.gov.ok || snap.truth.ok || snap.news.items.length || snap.gov.items.length)) primed = true;

    var q = (snap.query || polyFilter || '').trim().toLowerCase();
    var polyItems = (snap.polymarket.items || []).filter(function (it) {
      if (!q) return true;
      var hay = ((it.title || '') + ' ' + (it.question || '') + ' ' + (it.tags || []).join(' ')).toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    var calItems = (snap.calendar.items || []).filter(function (e) { return e.ts > Date.now() - 30 * 60e3; }).slice(0, 16);
    var coins = (snap.liquidations.items || []).slice(0, 10);
    var mkt = snap.liquidations.market || {};
    var force = snap.forceOrder || {};
    var tape = (snap.tape || []).slice(0, 12);
    var hl = snap.hl.items || [];
    var feed = combinedFeed(snap);

    var srcBits = (snap.feedStatus || []).map(function (s) {
      return '<span class="info-srcbit' + (s.ok ? (s.cached ? ' cached' : '') : ' off') + '">' + esc(s.name) + '</span>';
    }).join('');

    root.innerHTML =
      '<div class="info-grid">' +

      '<section class="info-sec info-sec-agents">' +
        '<header><h2>Колы агентов</h2><span class="info-chip soon">скоро</span></header>' +
        '<p class="info-placeholder">Позже агенты будут разбирать эту ленту, Polymarket, календарь, ликвидации и твиты и публиковать торговые колы здесь.</p>' +
      '</section>' +

      '<section class="info-sec info-sec-feed">' +
        '<header><h2>Лента</h2>' +
          statusChip((snap.news.ok || snap.gov.ok || snap.truth.ok) ? { ok: true, cached: !!(snap.news.cached || snap.gov.cached || snap.truth.cached) } : { ok: false }) +
          '<button type="button" class="info-bell' + (soundOn ? ' on' : '') + '" id="btnInfoSound" title="Звук новых госалертов и постов Трампа">' + (soundOn ? 'звук вкл' : 'звук выкл') + '</button>' +
        '</header>' +
        '<p class="info-note">ФРС: председатель Кевин Уорш (с 22 мая 2026). Reuters в браузере может быть недоступен — тогда остаются CNBC, BBC, CoinDesk и The Block.</p>' +
        '<div class="info-filters" id="infoFeedFilters">' +
          '<button type="button" data-ff="all"' + (feedFilter === 'all' ? ' class="on"' : '') + '>Все</button>' +
          '<button type="button" data-ff="news"' + (feedFilter === 'news' ? ' class="on"' : '') + '>Новости</button>' +
          '<button type="button" data-ff="gov"' + (feedFilter === 'gov' ? ' class="on"' : '') + '>США</button>' +
          '<button type="button" data-ff="truth"' + (feedFilter === 'truth' ? ' class="on"' : '') + '>Трамп</button>' +
        '</div>' +
        (srcBits ? ('<div class="info-srcbits">' + srcBits + '</div>') : '') +
        (!snap.truth.ok && !snap.truth.cached ? '<p class="info-note dim">Посты Трампа с Truth Social сейчас не загрузились. Официального API нет; берём бесплатный RSS-архив. Если снова не заработает, понадобится тот же бесплатный Cloudflare Worker, что и для Kalshi.</p>' : '') +
        '<div class="info-feed">' + (feed.length ? feed.map(renderFeedItem).join('') : '<div class="info-empty">Лента пуста или источник недоступен</div>') + '</div>' +
      '</section>' +

      '<section class="info-sec info-sec-poly">' +
        '<header><h2>Polymarket</h2>' + statusChip(snap.polymarket) + '</header>' +
        '<div class="info-search"><input id="infoPolyQ" type="search" placeholder="Поиск: Fed, BTC, CPI…" value="' + esc(snap.query || polyFilter) + '" autocomplete="off"/></div>' +
        '<div class="poly-list">' + (polyItems.length ? polyItems.slice(0, 24).map(polyCard).join('') : '<div class="info-empty">Нет рынков' + (snap.polymarket.error && !snap.polymarket.ok ? ' · ' + esc(snap.polymarket.error) : '') + '</div>') + '</div>' +
      '</section>' +

      '<section class="info-sec info-sec-kalshi">' +
        '<header><h2>Kalshi</h2><span class="info-chip soon">скоро</span></header>' +
        '<p class="info-placeholder">Публичный API Kalshi блокирует запросы из браузера (CORS). Нужен бесплатный Cloudflare Worker: wrangler уже установлен, остаётся войти в бесплатный аккаунт Cloudflare (<code>wrangler login</code>) и задеплоить <code>workers/kalshi-proxy</code>.</p>' +
      '</section>' +

      '<section class="info-sec info-sec-cal">' +
        '<header><h2>Календарь</h2>' + statusChip(snap.calendar) + '<span class="info-tz">UTC+5</span></header>' +
        '<div class="cal-list">' + (calItems.length ? calItems.map(calRow).join('') : '<div class="info-empty">Нет ближайших событий</div>') + '</div>' +
      '</section>' +

      '<section class="info-sec info-sec-liq">' +
        '<header><h2>Ликвидации</h2>' + statusChip(snap.liquidations) + '</header>' +
        '<div class="liq-mkt">' +
          '<div class="liq-tot">Всего ' + fmtUsd(mkt.totalUsd) + '</div>' +
          liqBar(mkt.longUsd, mkt.shortUsd) +
        '</div>' +
        '<div class="liq-coins">' + coins.map(function (c) {
          return '<div class="liq-coin"><div class="liq-sym">' + esc(c.coin) + ' <b>' + fmtUsd(c.liq) + '</b></div>' + liqBar(c.longUsd, c.shortUsd) + '</div>';
        }).join('') + '</div>' +
        '<div class="liq-tape-h">Лента forceOrder ' +
          (force.state === 'live' ? '<span class="info-chip live">live</span>' :
            force.state === 'unavailable' ? '<span class="info-chip off">недоступно</span>' :
            '<span class="info-chip off">' + esc(force.state || 'нет') + '</span>') +
        '</div>' +
        '<div class="liq-tape">' + (tape.length ? tape.map(function (p) {
          return '<div class="tape-row ' + (p.side === 'long' ? 'dn' : 'up') + '"><b>' + esc(p.coin || p.symbol || '') + '</b> ' +
            esc(p.side === 'long' ? 'long liq' : 'short liq') + ' ' + fmtUsd(p.usd) +
            '<span>' + esc(fmtClock(p.ts)) + '</span></div>';
        }).join('') : '<div class="info-empty">Нет live-ленты' + (force.error ? ' · ' + esc(force.error) : '') + '</div>') + '</div>' +
      '</section>' +

      '<section class="info-sec info-sec-hl">' +
        '<header><h2>Funding / OI · Hyperliquid</h2>' + statusChip(snap.hl) + '</header>' +
        '<div class="hl-table">' +
          '<div class="hl-th"><span>Монета</span><span>Цена</span><span>Funding</span><span>APR</span><span>OI</span></div>' +
          hl.map(function (r) {
            var apr = fundApr(r.funding);
            var fundCls = (r.funding || 0) >= 0 ? 'up' : 'dn';
            return '<div class="hl-tr"><span>' + esc(r.label || r.coin) + '</span>' +
              '<span>' + (r.mark ? fmtUsd(r.mark) : '—') + '</span>' +
              '<span class="' + fundCls + '">' + (isFinite(r.funding) ? (r.funding * 100).toFixed(4) + '%' : '—') + '</span>' +
              '<span class="' + fundCls + '">' + (apr != null ? apr.toFixed(1) + '%' : '—') + '</span>' +
              '<span>' + (r.oi ? fmtUsd(r.oi * (r.mark || 0)) : '—') + '</span></div>';
          }).join('') +
        '</div>' +
      '</section>' +

      '</div>';

    bindAfterRender();
  }

  function bindAfterRender() {
    var input = $('infoPolyQ');
    if (input && !input._bound) {
      /* rebound each render — attach fresh */
    }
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
    var bell = $('btnInfoSound');
    if (bell) bell.addEventListener('click', function () {
      soundOn = !soundOn;
      try { localStorage.setItem(SOUND_KEY, soundOn ? '1' : '0'); } catch (e) { /* */ }
      if (soundOn) beep();
      if (lastSnap) render(lastSnap);
    });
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
  }
  function init(opts) {
    if (global.TDInfoData) global.TDInfoData.configure(opts || {});
    var close = $('btnInfoClose');
    if (close && !close._bound) {
      close._bound = true;
      close.addEventListener('click', function () {
        if (typeof global.setView === 'function') return;
        hide();
        document.body.classList.remove('view-info');
      });
    }
  }

  global.TDInfo = { init: init, show: show, hide: hide };
})(window);
