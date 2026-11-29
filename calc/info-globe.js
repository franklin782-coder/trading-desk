(function (global) {
  var THREE_SRC = 'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.min.js';
  var GLOBE_SRC = 'https://cdn.jsdelivr.net/npm/globe.gl@2.33.2/dist/globe.gl.min.js';
  var EARTH = 'https://cdn.jsdelivr.net/npm/three-globe@2.31.1/example/img/earth-night.jpg';
  var TZ = 'Asia/Almaty';

  var CITIES = [
    { name: 'Sydney', tz: 'Australia/Sydney', start: '10:00', end: '16:00', lat: -33.87, lng: 151.21, color: '#4ea2ff' },
    { name: 'Tokyo', tz: 'Asia/Tokyo', start: '09:00', end: '15:00', lat: 35.68, lng: 139.69, color: '#00ff9c' },
    { name: 'Hong Kong', tz: 'Asia/Hong_Kong', start: '09:30', end: '16:00', lat: 22.32, lng: 114.17, color: '#00ff9c' },
    { name: 'Singapore', tz: 'Asia/Singapore', start: '09:00', end: '17:00', lat: 1.35, lng: 103.82, color: '#00ff9c' },
    { name: 'Frankfurt', tz: 'Europe/Berlin', start: '09:00', end: '17:30', lat: 50.11, lng: 8.68, color: '#b18cff' },
    { name: 'London', tz: 'Europe/London', start: '08:00', end: '16:30', lat: 51.51, lng: -0.13, color: '#b18cff' },
    { name: 'New York', tz: 'America/New_York', start: '09:30', end: '16:00', lat: 40.71, lng: -74.01, color: '#4ea2ff' },
    { name: 'Chicago', tz: 'America/Chicago', start: '08:30', end: '15:00', lat: 41.88, lng: -87.63, color: '#4ea2ff' },
    { name: 'Almaty', tz: 'Asia/Almaty', start: '09:00', end: '17:00', lat: 43.24, lng: 76.95, color: '#00ff9c' }
  ];

  var world = null;
  var host = null;
  var running = false;
  var ro = null;
  var tickTimer = 0;
  var libWait = null;

  function loadScript(src) {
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
  function ensureLibs() {
    if (global.Globe && global.THREE) return Promise.resolve();
    if (libWait) return libWait;
    libWait = loadScript(THREE_SRC).then(function () { return loadScript(GLOBE_SRC); });
    return libWait;
  }

  function hmToMin(s) {
    var p = String(s || '').split(':');
    return (+p[0]) * 60 + (+p[1] || 0);
  }
  function localParts(tz) {
    var parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hourCycle: 'h23',
      weekday: 'short', hour: '2-digit', minute: '2-digit'
    }).formatToParts(new Date());
    var map = {};
    parts.forEach(function (p) { if (p.type !== 'literal') map[p.type] = p.value; });
    return map;
  }
  function isOpen(city) {
    var p = localParts(city.tz);
    var wd = (p.weekday || '').slice(0, 3);
    if (wd === 'Sat' || wd === 'Sun') return false;
    var now = (+p.hour) * 60 + (+p.minute);
    var a = hmToMin(city.start), b = hmToMin(city.end);
    return now >= a && now < b;
  }
  function decorate() {
    return CITIES.map(function (c) {
      var open = isOpen(c);
      return Object.assign({}, c, {
        open: open,
        label: c.name + (open ? ' · open' : ' · closed')
      });
    });
  }

  function sizeToHost() {
    if (!world || !host) return;
    var w = host.clientWidth || 0;
    var h = host.clientHeight || 0;
    if (w < 40 || h < 40) return;
    world.width(w);
    world.height(h);
    try {
      var r = world.renderer && world.renderer();
      if (r && r.setPixelRatio) r.setPixelRatio(Math.min(1.25, window.devicePixelRatio || 1));
    } catch (e) { /* */ }
  }

  function applyData() {
    if (!world) return;
    var cities = decorate();
    world.pointsData(cities)
      .pointColor(function (d) { return d.open ? d.color : '#3a3a48'; })
      .pointAltitude(function (d) { return d.open ? 0.06 : 0.02; })
      .pointRadius(function (d) { return d.open ? 0.7 : 0.42; });
    world.labelsData(cities)
      .labelText(function (d) { return d.label; })
      .labelColor(function (d) { return d.open ? d.color : '#6a6a80'; })
      .labelSize(1.85)
      .labelDotRadius(0.22)
      .labelAltitude(0.018)
      .labelResolution(2);
    var open = cities.filter(function (c) { return c.open; });
    var arcs = [];
    if (open.length >= 2) {
      for (var i = 0; i < open.length - 1; i++) {
        arcs.push({ startLat: open[i].lat, startLng: open[i].lng, endLat: open[i + 1].lat, endLng: open[i + 1].lng });
      }
    }
    world.arcsData(arcs)
      .arcColor(function () { return ['#4ea2ff', '#b18cff']; })
      .arcAltitude(0.12)
      .arcStroke(0.4)
      .arcDashLength(0.4)
      .arcDashGap(0.3)
      .arcDashAnimateTime(3500);
    var cap = host && host.closest && host.closest('.info-globe-body') && host.closest('.info-globe-body').querySelector('.globe-caption');
    if (cap) {
      var names = open.map(function (c) { return c.name; });
      cap.textContent = (names.length ? ('Open now: ' + names.join(', ')) : 'All listed cash sessions are closed') +
        ' · hours in each city’s local time · clock ' + TZ;
    }
  }

  function createWorld() {
    if (world || !host || !global.Globe) return;
    host.innerHTML = '';
    world = global.Globe()(host)
      .globeImageUrl(EARTH)
      .backgroundColor('rgba(11,11,15,0)')
      .atmosphereColor('#4ea2ff')
      .atmosphereAltitude(0.18)
      .showGlobe(true)
      .showAtmosphere(true);
    try {
      world.controls().autoRotate = true;
      world.controls().autoRotateSpeed = 0.45;
      world.controls().enableZoom = false;
    } catch (e) { /* */ }
    applyData();
    sizeToHost();
    try { world.pointOfView({ lat: 28, lng: 40, altitude: 1.55 }, 0); } catch (e) { /* */ }
  }

  function start(el) {
    if (!el) return;
    host = el;
    running = true;
    if (!el.getAttribute('data-wait')) {
      el.setAttribute('data-wait', '1');
      el.innerHTML = '<div class="globe-wait">Loading 3D globe…</div>';
    }
    ensureLibs().then(function () {
      if (!running || host !== el) return;
      createWorld();
      sizeToHost();
      if (ro) try { ro.disconnect(); } catch (e) { /* */ }
      if (typeof ResizeObserver === 'function') {
        var scheduled = 0;
        ro = new ResizeObserver(function () {
          if (scheduled) return;
          scheduled = requestAnimationFrame(function () { scheduled = 0; sizeToHost(); });
        });
        ro.observe(el);
      }
      if (tickTimer) clearInterval(tickTimer);
      tickTimer = setInterval(applyData, 30000);
      applyData();
    }).catch(function (err) {
      if (host === el) el.innerHTML = '<div class="globe-wait">Globe failed to load</div>';
      console.error(err);
    });
  }

  function stop() {
    running = false;
    if (tickTimer) { clearInterval(tickTimer); tickTimer = 0; }
    if (ro) { try { ro.disconnect(); } catch (e) { /* */ } ro = null; }
    if (world) {
      try {
        var r = world.renderer && world.renderer();
        if (r) {
          r.dispose && r.dispose();
          if (r.forceContextLoss) r.forceContextLoss();
          if (r.domElement && r.domElement.parentNode) r.domElement.parentNode.removeChild(r.domElement);
        }
        var ctrls = world.controls && world.controls();
        if (ctrls && ctrls.dispose) ctrls.dispose();
      } catch (e) { /* */ }
      world = null;
    }
    if (host) { host.innerHTML = ''; host = null; }
  }

  function sessions() {
    var cities = decorate();
    var open = cities.filter(function (c) { return c.open; });
    return { cities: cities, open: open };
  }

  global.TDInfoGlobe = { start: start, stop: stop, sessions: sessions, cities: CITIES };
})(window);
