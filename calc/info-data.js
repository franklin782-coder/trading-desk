/* Market-info data layer for the trading desk.
   Normalized snapshots for the Info tab and, later, agent analysis.
   Tweet fetching is stubbed (disabled) — no Twitter UI in this release. */
(function (global) {
  'use strict';

  var POLY_EVENTS = 'https://gamma-api.polymarket.com/events';
  var POLY_SEARCH = 'https://gamma-api.polymarket.com/public-search';
  var POLY_EVENT_URL = 'https://polymarket.com/event/';
  var CALENDAR_URL = 'https://marginpad.io/api/v1/calendar';
  var LIQ_URL = 'https://marginpad.io/api/v1/liquidations';
  var HL_INFO = 'https://api.hyperliquid.xyz/info';
  var FORCE_ORDER_WS = 'wss://fstream.binance.com/ws/!forceOrder@arr';
  var KALSHI_DIRECT = 'https://api.elections.kalshi.com/trade-api/v2/markets';
  var DISPLAY_TZ = 'Asia/Almaty';

  var RELEVANCE = [
    { re: /\b(fed|fomc|federal reserve|interest rate|rate cut|rate hike|powell)\b/i, tag: 'fed', w: 80 },
    { re: /\b(bitcoin|btc)\b/i, tag: 'btc', w: 70 },
    { re: /\b(ethereum|eth)\b/i, tag: 'eth', w: 65 },
    { re: /\b(cpi|inflation|nfp|payroll|jobs report|unemployment|gdp|pce)\b/i, tag: 'macro', w: 75 },
    { re: /\b(crypto|solana|sol\b|binance|xrp|doge)\b/i, tag: 'crypto', w: 50 },
    { re: /\b(oil|brent|wti|crude|opec)\b/i, tag: 'oil', w: 60 },
    { re: /\b(nasdaq|s&p|s & p|spx|spy|qqq|tesla|nvidia|nvda|apple|stock)\b/i, tag: 'stocks', w: 55 }
  ];

  var cfg = {
    coins: [],
    kalshiProxy: (global.TD_KALSHI_PROXY || '').replace(/\/$/, '')
  };

  var last = {
    polymarket: emptySnap('polymarket'),
    kalshi: emptySnap('kalshi'),
    calendar: emptySnap('calendar'),
    liquidations: emptySnap('liquidations'),
    hl: emptySnap('hyperliquid'),
    tweets: emptySnap('tweets')
  };
  last.kalshi.soon = true;
  last.kalshi.error = 'needs-proxy';
  last.tweets.disabled = true;
  last.news = emptySnap('news');
  last.gov = emptySnap('gov');
  last.truth = emptySnap('truth');
  last.feedStatus = [];


  var tape = [];
  var TAPE_MAX = 40;
  var forceStatus = { ok: false, state: 'idle', error: null };
  var forceWs = null;
  var forceTries = 0;
  var forceTimer = null;
  var pollTimer = null;
  var running = false;
  var listeners = [];
  var polyQuery = '';
  var inFlight = {};

  function emptySnap(source) {
    return { source: source, ok: false, cached: false, error: null, ts: 0, items: [] };
  }

  function cloneSnap(s) {
    return {
      source: s.source,
      ok: !!s.ok,
      cached: !!s.cached,
      soon: !!s.soon,
      disabled: !!s.disabled,
      error: s.error || null,
      ts: s.ts || 0,
      items: (s.items || []).slice()
    };
  }

  function now() { return Date.now(); }

  function parseJsonMaybe(v) {
    if (v == null) return null;
    if (typeof v === 'object') return v;
    if (typeof v !== 'string') return v;
    try { return JSON.parse(v); } catch (e) { return null; }
  }

  function num(v) {
    var n = typeof v === 'number' ? v : parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  function relevanceOf(text) {
    var t = text || '';
    var tags = [];
    var w = 0;
    for (var i = 0; i < RELEVANCE.length; i++) {
      if (RELEVANCE[i].re.test(t)) {
        tags.push(RELEVANCE[i].tag);
        w += RELEVANCE[i].w;
      }
    }
    return { tags: tags, weight: w };
  }

  function yesPrice(market) {
    var list = marketOutcomes(market);
    if (!list.length) return null;
    var i, hit = null;
    for (i = 0; i < list.length; i++) {
      if (list[i].title.toLowerCase() === 'yes') { hit = list[i]; break; }
    }
    var p = hit ? hit.price : list[0].price;
    return p;
  }
  function marketOutcomes(market) {
    var outcomes = parseJsonMaybe(market && market.outcomes) || [];
    var prices = parseJsonMaybe(market && market.outcomePrices) || [];
    var ids = parseJsonMaybe(market && market.clobTokenIds) || [];
    if (!Array.isArray(outcomes)) outcomes = [];
    if (!Array.isArray(prices)) prices = [];
    if (!Array.isArray(ids)) ids = [];
    var out = [], i, p;
    for (i = 0; i < outcomes.length; i++) {
      p = num(prices[i]);
      if (!isFinite(p)) p = null;
      else {
        if (p > 1 && p <= 100) p = p / 100;
        if (p < 0 || p > 1) p = null;
      }
      out.push({
        title: String(outcomes[i] || ''),
        price: p,
        pct: p != null ? p * 100 : null,
        clobTokenId: ids[i] != null ? String(ids[i]) : ''
      });
    }
    return out;
  }
  function isYesNo(list) {
    if (!list || list.length !== 2) return false;
    var names = list.map(function (o) { return (o.title || '').toLowerCase(); });
    return names.indexOf('yes') >= 0 && names.indexOf('no') >= 0;
  }
  function evImage(ev, m) {
    return (ev && (ev.image || ev.icon)) || (m && (m.image || m.icon)) || '';
  }
  function yesToken(list) {
    if (!list || !list.length) return '';
    var i;
    for (i = 0; i < list.length; i++) {
      if ((list[i].title || '').toLowerCase() === 'yes' && list[i].clobTokenId) return list[i].clobTokenId;
    }
    return list[0].clobTokenId || '';
  }

  function eventToItems(ev) {
    if (!ev || ev.closed || ev.active === false) return [];
    var markets = ev.markets || [];
    var evTitle = ev.title || ev.ticker || '';
    var evSlug = ev.slug || ev.ticker || '';
    var evVol = num(ev.volume24hr) || num(ev.volume);
    var evText = evTitle + ' ' + (ev.description || '') + ' ' + ((ev.tags || []).map(function (t) { return t.label || t.slug || ''; }).join(' '));
    var rel = relevanceOf(evText);
    var out = [];

    if (markets.length <= 1 || (markets.length && yesPrice(markets[0]) != null && evTitle && evTitle === (markets[0].question || evTitle))) {
      var m0 = markets[0] || ev;
      var outs = marketOutcomes(m0);
      if (!outs.length && ev.outcomePrices) outs = marketOutcomes(ev);
      var yn = isYesNo(outs);
      var yp = yn ? yesPrice(m0) : (outs[0] && outs[0].price);
      if (yp == null && ev.outcomePrices) yp = yesPrice(ev);
      out.push({
        kind: 'prediction',
        source: 'polymarket',
        id: String(ev.id || evSlug || evTitle),
        title: evTitle || (m0 && m0.question) || evSlug,
        question: (m0 && m0.question) || evTitle,
        slug: evSlug,
        yesPct: yp != null ? yp * 100 : null,
        binaryYes: yn,
        image: evImage(ev, m0),
        clobTokenId: yesToken(outs) || (outs[0] && outs[0].clobTokenId) || '',
        outcomes: outs,
        volume: evVol || num(m0 && (m0.volume24hr || m0.volume)),
        volumeTotal: num(ev.volume) || num(m0 && m0.volume),
        liquidity: num(ev.liquidity) || num(m0 && (m0.liquidityNum || m0.liquidity)),
        url: evSlug ? POLY_EVENT_URL + evSlug : 'https://polymarket.com',
        tags: rel.tags.slice(),
        weight: rel.weight,
        endTs: ev.endDate ? Date.parse(ev.endDate) : 0,
        ts: now()
      });
      return out;
    }

    /* Multi-market event: leading outcome plus a compact set of legs. */
    var legs = [];
    markets.forEach(function (m) {
      if (!m || m.closed || m.active === false) return;
      var outs = marketOutcomes(m);
      var yp = yesPrice(m);
      if (yp == null && outs[0]) yp = outs[0].price;
      if (yp == null) return;
      var label = m.groupItemTitle || m.question || m.slug;
      if (evTitle && label && String(label).indexOf(evTitle) === 0) {
        label = String(label).slice(evTitle.length).replace(/^[:\s\-–—]+/, '') || label;
      }
      legs.push({
        id: String(m.id || m.slug || m.question),
        title: label,
        yesPct: yp * 100,
        pct: yp * 100,
        volume: num(m.volume24hr) || num(m.volume),
        clobTokenId: yesToken(outs) || (outs[0] && outs[0].clobTokenId) || '',
        image: m.image || m.icon || ''
      });
    });
    legs.sort(function (a, b) { return (b.volume || 0) - (a.volume || 0) || (b.yesPct || 0) - (a.yesPct || 0); });
    var top = legs[0];
    out.push({
      kind: 'prediction',
      source: 'polymarket',
      id: String(ev.id || evSlug || evTitle),
      title: evTitle,
      question: evTitle,
      slug: evSlug,
      yesPct: top ? top.yesPct : null,
      binaryYes: false,
      image: evImage(ev, markets[0]),
      clobTokenId: (top && top.clobTokenId) || '',
      outcomes: legs.slice(0, 8).map(function (l) {
        return { title: l.title, price: (l.yesPct || 0) / 100, pct: l.yesPct, clobTokenId: l.clobTokenId };
      }),
      volume: evVol,
      volumeTotal: num(ev.volume),
      liquidity: num(ev.liquidity),
      url: evSlug ? POLY_EVENT_URL + evSlug : 'https://polymarket.com',
      tags: rel.tags.slice(),
      weight: rel.weight,
      endTs: ev.endDate ? Date.parse(ev.endDate) : 0,
      legs: legs.slice(0, 8),
      ts: now()
    });
    return out;
  }

  function mergeItems(lists) {
    var byId = {};
    lists.forEach(function (list) {
      (list || []).forEach(function (it) {
        var prev = byId[it.id];
        if (!prev || (it.volume || 0) >= (prev.volume || 0)) byId[it.id] = it;
      });
    });
    return Object.keys(byId).map(function (k) { return byId[k]; });
  }

  function rankPoly(items) {
    return items.slice().sort(function (a, b) {
      var sa = (a.weight || 0) * 1000 + (a.volume || 0);
      var sb = (b.weight || 0) * 1000 + (b.volume || 0);
      return sb - sa;
    });
  }

  function filterPoly(items, q) {
    var s = (q || '').trim().toLowerCase();
    if (!s) return items;
    return items.filter(function (it) {
      var hay = (it.title || '') + ' ' + (it.question || '') + ' ' + (it.tags || []).join(' ') + ' ' +
        ((it.legs || []).map(function (l) { return l.title; }).join(' '));
      return hay.toLowerCase().indexOf(s) !== -1;
    });
  }

  async function getJson(url, opt) {
    var r = await fetch(url, { cache: 'no-store', credentials: 'omit' });
    if (!r.ok) throw new Error((opt && opt.name || 'http') + ' ' + r.status);
    return r.json();
  }

  async function fetchPolyEvents(params) {
    var qs = new URLSearchParams(params || {});
    var data = await getJson(POLY_EVENTS + '?' + qs.toString(), { name: 'polymarket' });
    var list = Array.isArray(data) ? data : (data && data.events) || [];
    var items = [];
    list.forEach(function (ev) { eventToItems(ev).forEach(function (it) { items.push(it); }); });
    return items;
  }

  async function fetchPolySearch(q) {
    var qs = new URLSearchParams({ q: q });
    var data = await getJson(POLY_SEARCH + '?' + qs.toString(), { name: 'polymarket-search' });
    var list = (data && data.events) || [];
    var items = [];
    list.forEach(function (ev) { eventToItems(ev).forEach(function (it) { items.push(it); }); });
    return items;
  }

  async function loadPolymarket(query) {
    var q = (query == null ? polyQuery : query) || '';
    polyQuery = q;
    try {
      var parts = [];
      if (q.trim()) {
        parts.push(fetchPolySearch(q.trim()));
        parts.push(fetchPolyEvents({
          active: 'true', closed: 'false', limit: '40',
          order: 'volume24hr', ascending: 'false'
        }));
      } else {
        parts.push(fetchPolyEvents({
          active: 'true', closed: 'false', limit: '50',
          order: 'volume24hr', ascending: 'false'
        }));
        parts.push(fetchPolySearch('fed rate'));
        parts.push(fetchPolySearch('bitcoin'));
      }
      var lists = await Promise.all(parts.map(function (p) {
        return p.catch(function () { return []; });
      }));
      var merged = mergeItems(lists);
      if (q.trim()) merged = filterPoly(merged, q) ;
      /* If search API missed, still show client-filtered volume list. */
      if (q.trim() && !merged.length) merged = filterPoly(mergeItems(lists), q);
      var items = rankPoly(merged).slice(0, 40);
      if (!items.length) throw new Error('empty');
      last.polymarket = { source: 'polymarket', ok: true, cached: false, error: null, ts: now(), items: items };
    } catch (e) {
      if (last.polymarket.items && last.polymarket.items.length) {
        last.polymarket.cached = true;
        last.polymarket.error = String(e && e.message || e);
        last.polymarket.ok = true;
      } else {
        last.polymarket = { source: 'polymarket', ok: false, cached: false, error: String(e && e.message || e), ts: now(), items: [] };
      }
    }
    return last.polymarket;
  }

  function kalshiToItem(m) {
    if (!m) return null;
    var lastPx = num(m.last_price);
    /* Kalshi last_price is often in cents 0-100. */
    var yes = lastPx;
    if (yes > 1 && yes <= 100) yes = yes;
    else if (yes >= 0 && yes <= 1) yes = yes * 100;
    var title = m.title || m.yes_sub_title || m.ticker || '';
    var rel = relevanceOf(title + ' ' + (m.subtitle || '') + ' ' + (m.event_ticker || ''));
    return {
      kind: 'prediction',
      source: 'kalshi',
      id: String(m.ticker || title),
      title: title,
      ticker: m.ticker,
      eventTicker: m.event_ticker,
      yesPct: isFinite(yes) ? yes : null,
      volume: num(m.volume) || num(m.volume_24h),
      url: m.ticker ? ('https://kalshi.com/markets/' + encodeURIComponent(m.event_ticker || m.ticker)) : 'https://kalshi.com',
      tags: rel.tags,
      weight: rel.weight,
      closeTs: m.close_time ? Date.parse(m.close_time) : 0,
      ts: now()
    };
  }

  async function loadKalshi() {
    var proxy = (cfg.kalshiProxy || (global.TD_KALSHI_PROXY || '')).replace(/\/$/, '');
    if (!proxy) {
      last.kalshi = {
        source: 'kalshi', ok: false, cached: false, soon: true,
        error: 'needs-proxy', ts: last.kalshi.ts || now(), items: last.kalshi.items || []
      };
      return last.kalshi;
    }
    try {
      var url = proxy + '?limit=50&status=open';
      var data = await getJson(url, { name: 'kalshi' });
      var list = (data && data.markets) || [];
      var items = list.map(kalshiToItem).filter(Boolean);
      items = items.sort(function (a, b) {
        return ((b.weight || 0) * 100 + (b.volume || 0)) - ((a.weight || 0) * 100 + (a.volume || 0));
      }).slice(0, 40);
      if (!items.length) throw new Error('empty');
      last.kalshi = { source: 'kalshi', ok: true, cached: false, soon: false, error: null, ts: now(), items: items };
    } catch (e) {
      if (last.kalshi.items && last.kalshi.items.length) {
        last.kalshi.cached = true;
        last.kalshi.error = String(e && e.message || e);
        last.kalshi.ok = true;
        last.kalshi.soon = false;
      } else {
        last.kalshi = { source: 'kalshi', ok: false, cached: false, soon: false, error: String(e && e.message || e), ts: now(), items: [] };
      }
    }
    return last.kalshi;
  }

  async function loadCalendar() {
    try {
      var year = new Date().getFullYear();
      var data = await getJson(CALENDAR_URL + '?year=' + year, { name: 'calendar' });
      var evs = (data && data.data && data.data.events) || (data && data.events) || [];
      var t = now();
      var items = evs.map(function (e) {
        var ts = num(e.ts);
        return {
          kind: 'event',
          source: 'calendar',
          id: String((e.type || '') + '-' + ts + '-' + (e.title || '')),
          title: e.title || e.type || 'Event',
          desc: e.desc || '',
          type: e.type || 'macro',
          impact: num(e.impact) || 1,
          ts: ts,
          approx: !!e.approx
        };
      }).filter(function (e) { return e.ts > t - 30 * 60 * 1000; });
      items.sort(function (a, b) {
        if (a.ts !== b.ts) return a.ts - b.ts;
        return (b.impact || 0) - (a.impact || 0);
      });
      if (!items.length && evs.length) {
        /* Year list might be entirely in the past near Dec — still show the next year if present in payload, else leftover high-impact. */
        items = evs.map(function (e) {
          return {
            kind: 'event', source: 'calendar',
            id: String((e.type || '') + '-' + e.ts + '-' + (e.title || '')),
            title: e.title || e.type || 'Event', desc: e.desc || '',
            type: e.type || 'macro', impact: num(e.impact) || 1, ts: num(e.ts), approx: !!e.approx
          };
        }).sort(function (a, b) { return b.ts - a.ts; }).slice(0, 8);
      }
      last.calendar = { source: 'calendar', ok: true, cached: false, error: null, ts: now(), items: items };
    } catch (e) {
      if (last.calendar.items && last.calendar.items.length) {
        last.calendar.cached = true;
        last.calendar.error = String(e && e.message || e);
        last.calendar.ok = true;
      } else {
        last.calendar = { source: 'calendar', ok: false, cached: false, error: String(e && e.message || e), ts: now(), items: [] };
      }
    }
    return last.calendar;
  }

  async function loadLiquidations() {
    try {
      var data = await getJson(LIQ_URL, { name: 'liquidations' });
      var d = (data && data.data) || data || {};
      var market = d.market || {};
      var coins = (d.coins || []).map(function (c) {
        return {
          kind: 'liq-coin',
          source: 'liquidations',
          id: String(c.s || c.symbol || ''),
          coin: c.s || c.symbol || '',
          liq: num(c.liq),
          longUsd: num(c.long),
          shortUsd: num(c.short),
          ts: num(d.ts) || now()
        };
      }).filter(function (c) { return c.coin; });
      coins.sort(function (a, b) { return (b.liq || 0) - (a.liq || 0); });
      var big = d.big ? {
        kind: 'liq-print',
        source: 'liquidations',
        id: 'big',
        exchange: d.big.ex || '',
        coin: d.big.s || '',
        side: (d.big.side || '').toLowerCase(),
        usd: num(d.big.usd),
        ts: num(d.ts) || now()
      } : null;
      last.liquidations = {
        source: 'liquidations',
        ok: true,
        cached: false,
        error: null,
        ts: now(),
        items: coins,
        market: {
          longUsd: num(market.long),
          shortUsd: num(market.short),
          totalUsd: num(market.total),
          count: num(market.count),
          coinsN: num(market.coinsN)
        },
        big: big,
        src: d.src || ''
      };
    } catch (e) {
      if (last.liquidations.items && last.liquidations.items.length) {
        last.liquidations.cached = true;
        last.liquidations.error = String(e && e.message || e);
        last.liquidations.ok = true;
      } else {
        last.liquidations = {
          source: 'liquidations', ok: false, cached: false,
          error: String(e && e.message || e), ts: now(), items: [], market: null, big: null
        };
      }
    }
    return last.liquidations;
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

  function ingestHl(pair, dex) {
    var meta = pair && pair[0];
    var ctxs = pair && pair[1];
    var uni = (meta && meta.universe) || [];
    var out = {};
    uni.forEach(function (u, i) {
      var ctx = ctxs && ctxs[i];
      var mark = num(ctx && ctx.markPx);
      var mid = num(ctx && ctx.midPx);
      var px = mid > 0 ? mid : (mark > 0 ? mark : num(ctx && ctx.oraclePx));
      var fund = parseFloat(ctx && ctx.funding);
      var oi = num(ctx && ctx.openInterest);
      var vol = num(ctx && (ctx.dayNtlVlm || ctx.dayNtlVlM));
      var row = {
        px: px > 0 ? px : null,
        mark: mark > 0 ? mark : null,
        mid: mid > 0 ? mid : null,
        funding: isFinite(fund) ? fund : null,
        oi: oi > 0 ? oi : null,
        volume: vol > 0 ? vol : null,
        name: u.name,
        dex: dex || null,
        maxLev: u.maxLeverage
      };
      var key = dex ? (dex + ':' + u.name) : u.name;
      out[key] = row;
      out[u.name] = out[u.name] || row;
    });
    return out;
  }

  function wantedHlKeys() {
    var keys = [];
    (cfg.coins || []).forEach(function (c) {
      if (c && c.hl && c.hl.coin) keys.push({ id: c.id || c.hl.coin, coin: c.hl.coin, dex: c.hl.dex || null, label: c.label || c.id || c.hl.coin });
    });
    if (!keys.length) {
      ['BTC', 'ETH', 'SOL', 'BNB', 'HYPE'].forEach(function (s) {
        keys.push({ id: s, coin: s, dex: null, label: s });
      });
    }
    return keys;
  }

  async function loadHl() {
    try {
      var wantDex = {};
      wantedHlKeys().forEach(function (k) { wantDex[k.dex || ''] = true; });
      var jobs = [];
      if (wantDex['']) jobs.push(hlInfo({ type: 'metaAndAssetCtxs' }).then(function (p) { return ingestHl(p, null); }));
      if (wantDex['xyz']) jobs.push(hlInfo({ type: 'metaAndAssetCtxs', dex: 'xyz' }).then(function (p) { return ingestHl(p, 'xyz'); }));
      /* Always get main book so BTC/ETH show even if coins list is stocks-only. */
      if (!wantDex['']) jobs.unshift(hlInfo({ type: 'metaAndAssetCtxs' }).then(function (p) { return ingestHl(p, null); }));
      var maps = await Promise.all(jobs);
      var map = {};
      maps.forEach(function (m) { Object.keys(m).forEach(function (k) { map[k] = m[k]; }); });
      var items = [];
      var seen = {};
      function add(spec) {
        var raw = spec.coin;
        var short = raw.replace(/^xyz:/, '');
        var row = map[raw] || map[short] || map['xyz:' + short];
        if (!row) return;
        var id = spec.id || short;
        if (seen[id]) return;
        seen[id] = true;
        items.push({
          kind: 'funding',
          source: 'hyperliquid',
          id: id,
          coin: short,
          label: spec.label || short,
          mark: row.px || row.mark,
          funding: row.funding,
          oi: row.oi,
          volume: row.volume,
          ts: now()
        });
      }
      wantedHlKeys().forEach(add);
      ['BTC', 'ETH', 'SOL', 'BNB', 'HYPE'].forEach(function (s) { add({ id: s, coin: s, label: s }); });
      if (!items.length) throw new Error('empty');
      last.hl = { source: 'hyperliquid', ok: true, cached: false, error: null, ts: now(), items: items };
    } catch (e) {
      if (last.hl.items && last.hl.items.length) {
        last.hl.cached = true;
        last.hl.error = String(e && e.message || e);
        last.hl.ok = true;
      } else {
        last.hl = { source: 'hyperliquid', ok: false, cached: false, error: String(e && e.message || e), ts: now(), items: [] };
      }
    }
    return last.hl;
  }

  /* Future hook: agents will consume a tweet feed here. UI is not shown in this release. */
  async function fetchTweets() {
    last.tweets = { source: 'tweets', ok: false, disabled: true, cached: false, error: 'not-enabled', ts: now(), items: [] };
    return last.tweets;
  }

  function emit() {
    var snap = getState();
    listeners.forEach(function (fn) {
      try { fn(snap); } catch (e) { /* */ }
    });
  }

  function pushTape(item) {
    tape.unshift(item);
    if (tape.length > TAPE_MAX) tape = tape.slice(0, TAPE_MAX);
    emit();
  }

  function parseForceOrder(msg) {
    try {
      var d = typeof msg === 'string' ? JSON.parse(msg) : msg;
      var o = d && (d.o || d.data && d.data.o);
      if (!o && d && d.e === 'forceOrder') o = d.o;
      if (!o) return null;
      var side = String(o.S || o.side || '').toUpperCase();
      /* SELL liquidation ≈ long liquidated. */
      var liqSide = side === 'SELL' ? 'long' : (side === 'BUY' ? 'short' : side.toLowerCase());
      var qty = num(o.q || o.l || o.z);
      var px = num(o.ap || o.p);
      var usd = (qty > 0 && px > 0) ? qty * px : 0;
      return {
        kind: 'liq-print',
        source: 'binance-force',
        id: String(o.T || d.E || now()) + '-' + (o.s || ''),
        coin: String(o.s || '').replace(/USDT$/, ''),
        symbol: o.s || '',
        side: liqSide,
        orderSide: side,
        qty: qty,
        price: px,
        usd: usd,
        ts: num(o.T || d.E) || now()
      };
    } catch (e) { return null; }
  }

  function stopForceOrder() {
    if (forceTimer) { clearTimeout(forceTimer); forceTimer = null; }
    if (forceWs) {
      try { forceWs.onclose = null; forceWs.onerror = null; forceWs.close(); } catch (e) { /* */ }
      forceWs = null;
    }
  }

  function startForceOrder() {
    if (forceWs && (forceWs.readyState === 0 || forceWs.readyState === 1)) return;
    stopForceOrder();
    forceStatus = { ok: false, state: 'connecting', error: null };
    var ws;
    try { ws = new WebSocket(FORCE_ORDER_WS); }
    catch (e) {
      forceStatus = { ok: false, state: 'unavailable', error: String(e && e.message || e) };
      emit();
      return;
    }
    forceWs = ws;
    var opened = false;
    ws.onopen = function () {
      opened = true;
      forceTries = 0;
      forceStatus = { ok: true, state: 'live', error: null };
      emit();
    };
    ws.onmessage = function (ev) {
      var item = parseForceOrder(ev.data);
      if (item) pushTape(item);
    };
    ws.onerror = function () { /* onclose handles it */ };
    ws.onclose = function () {
      forceWs = null;
      if (!running) {
        forceStatus = { ok: false, state: 'idle', error: null };
        return;
      }
      forceTries += 1;
      if (forceTries >= 3) {
        forceStatus = { ok: false, state: 'unavailable', error: opened ? 'closed' : 'blocked' };
        emit();
        return;
      }
      forceStatus = { ok: false, state: 'retry', error: 'closed' };
      emit();
      forceTimer = setTimeout(startForceOrder, 4000 * forceTries);
    };
  }


  var RSS2JSON = 'https://api.rss2json.com/v1/api.json?rss_url=';
  var TAG_RULES = [
    { re: /\b(bitcoin|btc)\b/i, tag: 'BTC' },
    { re: /\b(ethereum|ether|\beth\b)\b/i, tag: 'ETH' },
    { re: /\b(solana|\bsol\b)\b/i, tag: 'SOL' },
    { re: /\b(bnb|binance coin)\b/i, tag: 'BNB' },
    { re: /\b(oil|brent|wti|crude|opec)\b/i, tag: 'OIL' },
    { re: /\b(nasdaq|qqq|s&p|s & p|\bspx\b|\bspy\b)\b/i, tag: 'US' },
    { re: /\b(fed|fomc|federal reserve|\bwarsh\b|interest rate|rate cut|rate hike)\b/i, tag: 'Fed' },
    { re: /\b(cpi|inflation|pce)\b/i, tag: 'CPI' },
    { re: /\b(nfp|nonfarm|payroll|jobs report|unemployment)\b/i, tag: 'NFP' },
    { re: /\b(treasury|yield|bond)\b/i, tag: 'UST' },
    { re: /\b(sec\b|securities and exchange)\b/i, tag: 'SEC' },
    { re: /\b(trump|white house|potus)\b/i, tag: 'WH' }
  ];

  var NEWS_FEEDS = [
    { id: 'cnbc', name: 'CNBC', url: 'https://www.cnbc.com/id/100003114/device/rss/rss.html', kind: 'news', direct: true },
    { id: 'cnbc-mkt', name: 'CNBC Markets', url: 'https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=20910258', kind: 'news', direct: true },
    { id: 'bbc', name: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml', kind: 'news' },
    { id: 'coindesk', name: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/', kind: 'news' },
    { id: 'theblock', name: 'The Block', url: 'https://www.theblock.co/rss.xml', kind: 'news' },
    { id: 'cointelegraph', name: 'Cointelegraph', url: 'https://cointelegraph.com/rss', kind: 'news' },
    { id: 'reuters', name: 'Reuters', url: 'https://feeds.reuters.com/reuters/businessNews', kind: 'news' }
  ];
  var GOV_FEEDS = [
    { id: 'fed-mon', name: 'FOMC', url: 'https://www.federalreserve.gov/feeds/press_monetary.xml', kind: 'gov', agency: 'Federal Reserve', importance: 3 },
    { id: 'fed', name: 'Fed', url: 'https://www.federalreserve.gov/feeds/press_all.xml', kind: 'gov', agency: 'Federal Reserve', importance: 2 },
    { id: 'bls', name: 'BLS', url: 'https://www.bls.gov/feed/bls_latest.rss', kind: 'gov', agency: 'BLS', importance: 3 },
    { id: 'treasury', name: 'Treasury', url: 'https://home.treasury.gov/rss.xml', kind: 'gov', agency: 'U.S. Treasury', importance: 2, direct: true },
    { id: 'sec', name: 'SEC', url: 'https://www.sec.gov/news/pressreleases.rss', kind: 'gov', agency: 'SEC', importance: 2 },
    { id: 'wh', name: 'White House', url: 'https://www.whitehouse.gov/news/feed/', kind: 'gov', agency: 'White House', importance: 2 }
  ];
  var TRUTH_RSS = 'https://www.trumpstruth.org/feed?limit=25';

  function stripHtml(s) {
    return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  }
  function tagText(text) {
    var t = text || '', tags = [], i;
    for (i = 0; i < TAG_RULES.length; i++) {
      if (TAG_RULES[i].re.test(t) && tags.indexOf(TAG_RULES[i].tag) < 0) tags.push(TAG_RULES[i].tag);
    }
    return tags;
  }
  function parseDate(v) {
    if (!v) return 0;
    if (typeof v === 'number' && isFinite(v)) return v < 1e12 ? v * 1000 : v;
    var t = Date.parse(v);
    return isFinite(t) ? t : 0;
  }
  function boostGov(item, feed) {
    var t = (item.title || '') + ' ' + (item.summary || '');
    var imp = feed.importance || 2;
    if (/\b(fomc|federal funds|interest rate|rate decision|monetary policy)\b/i.test(t)) imp = Math.max(imp, 3);
    if (/\b(cpi|consumer price|nfp|nonfarm|payroll|employment situation)\b/i.test(t)) imp = Math.max(imp, 3);
    item.importance = imp;
    item.alert = imp >= 3;
    return item;
  }
  function parseRssXml(xml, feed) {
    var doc, items = [], i, it, title, link, date, desc, id;
    try { doc = new DOMParser().parseFromString(xml, 'text/xml'); }
    catch (e) { return []; }
    if (!doc || doc.querySelector('parsererror')) return [];
    var nodes = doc.querySelectorAll('item');
    if (!nodes.length) nodes = doc.querySelectorAll('entry');
    for (i = 0; i < nodes.length; i++) {
      it = nodes[i];
      title = stripHtml((it.querySelector('title') && it.querySelector('title').textContent) || '');
      link = ((it.querySelector('link') && (it.querySelector('link').getAttribute('href') || it.querySelector('link').textContent)) || '').trim();
      date = (it.querySelector('pubDate') && it.querySelector('pubDate').textContent) ||
        (it.querySelector('published') && it.querySelector('published').textContent) ||
        (it.querySelector('updated') && it.querySelector('updated').textContent) ||
        (it.querySelector('dc\\:date') && it.querySelector('dc\\:date').textContent) || '';
      desc = stripHtml((it.querySelector('description') && it.querySelector('description').textContent) ||
        (it.querySelector('summary') && it.querySelector('summary').textContent) ||
        (it.querySelector('content') && it.querySelector('content').textContent) || '');
      if (desc.length > 280) desc = desc.slice(0, 277) + '…';
      id = ((it.querySelector('guid') && it.querySelector('guid').textContent) || link || title || String(i));
      if (!title) continue;
      items.push({
        kind: feed.kind || 'news',
        source: feed.id,
        sourceName: feed.name,
        agency: feed.agency || feed.name,
        id: String(feed.id + ':' + id),
        title: title,
        summary: desc,
        url: link || '',
        ts: parseDate(date),
        tags: tagText(title + ' ' + desc),
        importance: feed.importance || 1
      });
    }
    return items;
  }
  function itemsFromRss2Json(data, feed) {
    var list = (data && data.items) || [], out = [];
    list.forEach(function (it) {
      var title = stripHtml(it.title || '');
      var desc = stripHtml(it.description || it.content || '');
      if (desc.length > 280) desc = desc.slice(0, 277) + '…';
      if (!title) return;
      out.push({
        kind: feed.kind || 'news',
        source: feed.id,
        sourceName: feed.name,
        agency: feed.agency || feed.name,
        id: String(feed.id + ':' + (it.guid || it.link || title)),
        title: title,
        summary: desc,
        url: it.link || it.url || '',
        ts: parseDate(it.pubDate || it.pubdate),
        tags: tagText(title + ' ' + desc),
        importance: feed.importance || 1
      });
    });
    return out;
  }
  async function fetchFeed(feed) {
    var items = [], err = null, used = '';
    if (feed.direct) {
      try {
        var r = await fetch(feed.url, { cache: 'no-store', credentials: 'omit' });
        if (!r.ok) throw new Error('http ' + r.status);
        var text = await r.text();
        items = parseRssXml(text, feed);
        used = 'direct';
      } catch (e) { err = e; }
    }
    if (!items.length) {
      try {
        var data = await getJson(RSS2JSON + encodeURIComponent(feed.url), { name: feed.id });
        if (data && data.status && data.status !== 'ok') throw new Error(data.message || 'rss2json');
        items = itemsFromRss2Json(data, feed);
        used = 'rss2json';
        err = null;
      } catch (e) {
        if (!used) err = e;
      }
    }
    if (feed.kind === 'gov') items = items.map(function (it) { return boostGov(it, feed); });
    if (!items.length) throw (err || new Error('empty'));
    return { items: items, via: used };
  }

  var feedCache = {};
  async function loadOneFeed(feed) {
    var prev = feedCache[feed.id] || { ok: false, cached: false, error: null, ts: 0, items: [], name: feed.name, kind: feed.kind };
    try {
      var got = await fetchFeed(feed);
      feedCache[feed.id] = { ok: true, cached: false, error: null, ts: now(), items: got.items, name: feed.name, kind: feed.kind, via: got.via };
    } catch (e) {
      if (prev.items && prev.items.length) {
        prev.cached = true;
        prev.error = String(e && e.message || e);
        prev.ok = true;
        feedCache[feed.id] = prev;
      } else {
        feedCache[feed.id] = { ok: false, cached: false, error: String(e && e.message || e), ts: now(), items: [], name: feed.name, kind: feed.kind };
      }
    }
    return feedCache[feed.id];
  }
  function mergeFeedKind(kind) {
    var items = [], st = [], id;
    Object.keys(feedCache).forEach(function (id) {
      var row = feedCache[id];
      if (!row || row.kind !== kind) return;
      st.push({ id: id, name: row.name, ok: row.ok, cached: row.cached, error: row.error, n: (row.items || []).length });
      (row.items || []).forEach(function (it) { items.push(it); });
    });
    items.sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); });
    var seen = {};
    items = items.filter(function (it) {
      var k = (it.url || it.title);
      if (seen[k]) return false;
      seen[k] = true;
      return true;
    }).slice(0, 80);
    var anyOk = items.length > 0;
    var anyCached = st.some(function (s) { return s.cached; });
    var err = st.filter(function (s) { return !s.ok; }).map(function (s) { return s.name; }).join(', ');
    return { source: kind, ok: anyOk, cached: anyCached && anyOk, error: anyOk ? (anyCached ? 'cached' : null) : (err || 'unavailable'), ts: now(), items: items, sources: st };
  }

  async function loadNewsAndGov() {
    var feeds = NEWS_FEEDS.concat(GOV_FEEDS);
    await Promise.all(feeds.map(function (f) { return loadOneFeed(f); }));
    last.news = mergeFeedKind('news');
    last.gov = mergeFeedKind('gov');
    last.feedStatus = (last.news.sources || []).concat(last.gov.sources || []);
  }

  function truthItem(it) {
    var title = stripHtml(it.title || it.content || it.text || '');
    var summary = stripHtml(it.content || it.description || it.summary || '');
    if (title.length > 220) title = title.slice(0, 217) + '…';
    if (summary.length > 280) summary = summary.slice(0, 277) + '…';
    var url = it.url || it.link || '';
    var id = it.id || it.guid || url || title;
    return {
      kind: 'truth',
      source: 'truth',
      sourceName: 'Truth Social',
      agency: 'Trump',
      id: 'truth:' + String(id),
      title: title || 'Truth Social',
      summary: summary && summary !== title ? summary : '',
      url: url || 'https://truthsocial.com/@realDonaldTrump',
      ts: parseDate(it.created_at || it.pubDate || it.date),
      tags: tagText(title + ' ' + summary).concat(['WH']).filter(function (x, i, a) { return a.indexOf(x) === i; }),
      importance: 2
    };
  }
  async function loadTruth() {
    try {
      var items = [];
      /* Full CNN archive is ~21MB — too heavy for the browser. Use the public RSS via rss2json. */
      var data = await getJson(RSS2JSON + encodeURIComponent(TRUTH_RSS), { name: 'truth' });
      if (data && data.status && data.status !== 'ok') throw new Error(data.message || 'rss2json');
      (data.items || []).forEach(function (it) { items.push(truthItem(it)); });
      items = items.filter(function (it) { return it.title; }).sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); }).slice(0, 30);
      if (!items.length) throw new Error('empty');
      last.truth = { source: 'truth', ok: true, cached: false, error: null, ts: now(), items: items };
    } catch (e) {
      if (last.truth.items && last.truth.items.length) {
        last.truth.cached = true;
        last.truth.error = String(e && e.message || e);
        last.truth.ok = true;
      } else {
        last.truth = { source: 'truth', ok: false, cached: false, error: String(e && e.message || e), ts: now(), items: [] };
      }
    }
    return last.truth;
  }

    async function tick(which) {
    var jobs = [];
    if (!which || which.poly) jobs.push(loadPolymarket());
    if (!which || which.kalshi) jobs.push(loadKalshi());
    if (!which || which.cal) jobs.push(loadCalendar());
    if (!which || which.liq) jobs.push(loadLiquidations());
    if (!which || which.hl) jobs.push(loadHl());
    if (!which || which.news) jobs.push(loadNewsAndGov());
    if (!which || which.truth) jobs.push(loadTruth());
    await Promise.all(jobs);
    emit();
  }

  var ticks = 0;
  function loop() {
    if (!running) return;
    ticks += 1;
    var which = { poly: true, liq: true, hl: true, kalshi: false, cal: false, news: false, truth: false };
    /* Calendar ~2 min; news/gov/truth ~60s. Kalshi only if a proxy is configured. */
    if (ticks % 6 === 1) which.cal = true;
    if (ticks % 3 === 0) { which.news = true; which.truth = true; }
    if (cfg.kalshiProxy || global.TD_KALSHI_PROXY) which.kalshi = true;
    tick(which).catch(function () { /* */ });
  }

  function start() {
    if (running) return;
    running = true;
    ticks = 0;
    tick({ poly: true, kalshi: true, cal: true, liq: true, hl: true, news: true, truth: true }).catch(function () { /* */ });
    startForceOrder();
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(loop, 20000);
  }

  function stop() {
    running = false;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    stopForceOrder();
  }

  function subscribe(fn) {
    if (typeof fn === 'function' && listeners.indexOf(fn) < 0) listeners.push(fn);
    return function () { listeners = listeners.filter(function (x) { return x !== fn; }); };
  }

  function getState() {
    return {
      polymarket: cloneSnap(last.polymarket),
      kalshi: cloneSnap(last.kalshi),
      calendar: cloneSnap(last.calendar),
      liquidations: Object.assign(cloneSnap(last.liquidations), {
        market: last.liquidations.market || null,
        big: last.liquidations.big || null,
        src: last.liquidations.src || ''
      }),
      hl: cloneSnap(last.hl),
      tweets: cloneSnap(last.tweets),
      news: cloneSnap(last.news),
      gov: Object.assign(cloneSnap(last.gov), { sources: (last.gov && last.gov.sources) || [] }),
      truth: cloneSnap(last.truth),
      feedStatus: (last.feedStatus || []).slice(),
      tape: tape.slice(),
      forceOrder: { ok: forceStatus.ok, state: forceStatus.state, error: forceStatus.error },
      query: polyQuery,
      tz: DISPLAY_TZ
    };
  }

  function configure(opts) {
    if (!opts) return;
    if (Array.isArray(opts.coins)) cfg.coins = opts.coins;
    if (typeof opts.kalshiProxy === 'string') cfg.kalshiProxy = opts.kalshiProxy.replace(/\/$/, '');
  }

  function setQuery(q) {
    polyQuery = String(q || '');
    return loadPolymarket(polyQuery).then(function () { emit(); return last.polymarket; });
  }

  var POLY_CLOB = 'https://clob.polymarket.com/prices-history';
  async function fetchPolyHistory(token, interval) {
    if (!token) return [];
    var qs = new URLSearchParams({
      market: String(token),
      interval: interval || '1w',
      fidelity: '60'
    });
    var data = await getJson(POLY_CLOB + '?' + qs.toString(), { name: 'poly-hist' });
    var hist = (data && data.history) || [];
    return Array.isArray(hist) ? hist : [];
  }

  global.TDInfoData = {
    configure: configure,
    start: start,
    stop: stop,
    subscribe: subscribe,
    getState: getState,
    refresh: function () { return tick({ poly: true, kalshi: true, cal: true, liq: true, hl: true, news: true, truth: true }); },
    setQuery: setQuery,
    fetchTweets: fetchTweets,
    fetchPolyHistory: fetchPolyHistory,
    DISPLAY_TZ: DISPLAY_TZ
  };
})(window);
