'use strict';
/* Slope angle layer: the "Slope angle" button, its map key and two layers in one set of colours
   (skieo_creator/slopemap.py): live tiles while browsing, worked out from elevation tiles as the map asks for them, and
   over the loaded square its own finer overlay, from the heights the map is built from. The colours come in schemes, one
   per region's trail colours (data/slope_schemes.json): 'auto' picks the scheme of where the map is, or one is chosen
   with the Colors button under the key.

   Self-contained: one global, Slope. index.html loads it after app.js; it loads its own slope.css, sets itself up once
   the app's window is ready and the map has its view (skieo_creator/slopemap.py adds the calls it uses), and follows
   the loaded terrain by wrapping two of app.js's functions: showPreview() (terrain loaded: the square's overlay) and
   lockTerrain(true) (the loaded terrain is dropped: the area changed, "Make another"). The square's red edge and the
   real trails and lifts stay above the slope colours (and the ski-shed's picture): a copy of the edge, drawn over them,
   follows app.js's square through its setLatLngs(), and the trails' lines move to a pane over them once app.js's
   showOsm() has drawn them. It uses app.js's $, S (tiles, token, preview), map, square, osmLayer, call, esc and
   corners, and adds its own elements to the page. */

const Slope = (() => {
  const MIN_ZOOM = 10;               // the tiles start here (coarser, every slope comes out too gentle)
  const st = { on: false, opacity: 0.75, scheme: 'auto', keyHidden: false };
  let cfg = null, tiles = null, overlay = null, shown = '', images = null, squareEdge = null;

  function pane(name, z, events) {   // events: its lines take the mouse (their tooltips)
    if (!map.getPane(name)) { const p = map.createPane(name); p.style.zIndex = z; if (!events) p.style.pointerEvents = 'none'; }
    return name;
  }
  function inPolygon(lon, lat, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[j];
      if ((y1 > lat) !== (y2 > lat) && lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1) inside = !inside;
    }
    return inside;
  }
  function autoScheme() {
    const c = map.getCenter().wrap();
    const r = cfg.regions.find((g) => inPolygon(c.lng, c.lat, g.polygon));
    return r ? r.scheme : cfg.default;
  }
  function scheme() { return cfg.schemes.some((sc) => sc.id === st.scheme) ? st.scheme : autoScheme(); }
  function schemeById(id) { return cfg.schemes.find((sc) => sc.id === id) || cfg.schemes[0]; }
  function tileUrl(id) { return `${S.tiles}/tile/slope-${id}/{z}/{x}/{y}.png?t=${encodeURIComponent(S.token)}`; }

  function picked() { return cfg.schemes.some((sc) => sc.id === st.scheme) ? st.scheme : 'auto'; }

  function strip(sc) {               // a scheme's colours in a row, for the Colors menu
    return '<span class="sl-strip">' + sc.legend.slice(1).map((b) => `<i style="background:${b.color}"></i>`).join('') + '</span>';
  }
  function renderMenu() {
    const p = picked(), auto = schemeById(autoScheme());
    const item = (id, name, sub, sc) => `<button role="menuitemradio" data-s="${esc(id)}" aria-checked="${p === id}"` +
      ` class="${p === id ? 'on' : ''}">${strip(sc)}<span class="sl-name">${esc(name)}</span>` +
      (sub ? `<span class="sl-sub">${esc(sub)}</span>` : '') + '</button>';
    $('slopeMenu').innerHTML = item('auto', 'Auto', 'Here: ' + auto.name, auto) +
      cfg.schemes.map((sc) => item(sc.id, sc.name, '', sc)).join('');
  }
  function menu(open) {
    $('slopeMenu').classList.toggle('hidden', !open);
    $('slopeColors').classList.toggle('open', open);
    $('slopeColors').setAttribute('aria-expanded', String(open));
    if (open) renderMenu();
  }
  function menuOpen() { return !$('slopeMenu').classList.contains('hidden'); }

  function renderScheme() {          // the scheme in use changed (picked, or the map moved to another region)
    const id = scheme(), p = picked();
    $('slopeColorsNow').textContent = p === 'auto' ? 'Auto' : schemeById(p).short;
    if (menuOpen()) renderMenu();
    if (id === shown) return;
    shown = id;
    $('slopeRows').innerHTML = schemeById(id).legend.map((b) =>
      `<div class="sl-row"${b.hint ? ` title="${esc(b.hint)}"` : ''}><i style="background:${b.color}"></i>${esc(b.label)}</div>`).join('');
    tiles.setUrl(tileUrl(id));
    if (overlay && images) overlay.setUrl(images[id]);
  }
  function note() {
    const n = $('slopeLegend').querySelector('.sl-note');
    if (n) n.classList.toggle('hidden', !st.on || map.getZoom() >= MIN_ZOOM);
  }
  function showOpacity() { $('slopeOpOut').textContent = Math.round(st.opacity * 100) + '%'; }
  function apply() {
    $('slopeBtn').classList.toggle('on', st.on);
    $('slopeDock').classList.toggle('hidden', !st.on);
    $('slopeLegend').classList.toggle('hidden', st.keyHidden);
    $('slopeColorsWrap').classList.toggle('hidden', st.keyHidden);
    $('slopeKeyBtn').classList.toggle('hidden', !st.keyHidden);
    if (!st.on || st.keyHidden) menu(false);
    for (const l of [tiles, overlay]) {
      if (l) { if (st.on) l.addTo(map); else map.removeLayer(l); }
    }
    note();
  }

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  }

  function setup(config, settings) {
    if (!config) return;
    cfg = config;
    const s = settings || {};
    st.on = s.slope === true;
    if (typeof s.slope_opacity === 'number') st.opacity = Math.min(1, Math.max(0, s.slope_opacity));
    if (typeof s.slope_scheme === 'string') st.scheme = s.slope_scheme;
    st.keyHidden = s.slope_key_hidden === true;

    $('mapHud').appendChild(el('<button class="hud-btn solo" id="slopeBtn" ' +
      'title="Colour the map by how steep the ground is">Slope angle</button>'));
    // down the map's left edge, under the zoom buttons: the key (its opacity beside it), the Colors button under it
    $('app').appendChild(el('<div id="slopeDock" class="hidden"></div>'));
    $('slopeDock').innerHTML =
      '<div id="slopeLegend" class="hud-pill" aria-label="Slope angle map key">' +
        '<div id="slopeRows"></div>' +
        '<div class="sl-side">' +
          '<button id="slopeHide" title="Hide the map key (the slopes stay on the map)" aria-label="Hide the map key">✕</button>' +
          '<input type="range" id="slopeOp" min="0" max="100" step="1" aria-label="Opacity" title="Opacity">' +
          '<span id="slopeOpOut"></span>' +
        '</div>' +
        '<div class="sl-note hidden">Zoom in to see the slopes</div>' +
      '</div>' +
      '<div id="slopeColorsWrap">' +
        '<button class="hud-btn solo" id="slopeColors" aria-haspopup="menu" aria-expanded="false">' +
          'Colors<span id="slopeColorsNow"></span></button>' +
        '<div id="slopeMenu" class="hud-pill hidden" role="menu" aria-label="Colors"></div>' +
      '</div>' +
      '<button class="hud-btn solo hidden" id="slopeKeyBtn" title="Show the slope angle map key">Map key</button>';

    tiles = L.tileLayer(tileUrl(scheme()),
      { minZoom: MIN_ZOOM, maxZoom: 18, maxNativeZoom: 15, keepBuffer: 2, opacity: st.opacity, pane: pane('slopeTiles', 405) });

    $('slopeBtn').onclick = () => { st.on = !st.on; apply(); call('set_setting', 'slope', st.on); };
    $('slopeColors').onclick = () => menu(!menuOpen());
    $('slopeMenu').onclick = (e) => {
      const b = e.target.closest('button[data-s]');
      if (!b) return;
      st.scheme = b.dataset.s;
      menu(false);
      renderScheme();
      call('set_setting', 'slope_scheme', st.scheme);
    };
    document.addEventListener('pointerdown', (e) => { if (menuOpen() && !$('slopeColorsWrap').contains(e.target)) menu(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuOpen()) menu(false); });
    const op = $('slopeOp');
    op.value = Math.round(st.opacity * 100);
    op.oninput = () => {
      st.opacity = op.value / 100;
      for (const l of [tiles, overlay]) if (l) l.setOpacity(st.opacity);
      showOpacity();
    };
    op.onchange = () => call('set_setting', 'slope_opacity', st.opacity);
    showOpacity();
    const keyHidden = (hidden) => { st.keyHidden = hidden; apply(); call('set_setting', 'slope_key_hidden', hidden); };
    $('slopeHide').onclick = () => keyHidden(true);
    $('slopeKeyBtn').onclick = () => keyHidden(false);
    map.on('zoomend', note);
    map.on('moveend', renderScheme);
    renderScheme();
    apply();
  }

  function clear() {
    if (overlay) { map.removeLayer(overlay); overlay = null; }
    images = null;
    if (cfg) apply();
  }

  async function show(p) {            // the loaded terrain p (app.js showPreview's): its overlay, worked out in Python
    clear();
    if (!cfg) return;
    const r = await call('slope_overlay');
    if (!r.ok || !r.loaded || S.preview !== p) return;     // dropped or loaded again meanwhile
    images = r.images;
    const c = corners(r.lat, r.lon, r.size_km);
    overlay = L.imageOverlay(images[scheme()], [[c[2][0], c[0][1]], [c[0][0], c[1][1]]],
      { opacity: st.opacity, interactive: false, pane: pane('slope', 412) });   // above the live tiles, below the square's edge
    apply();
  }

  // follow the loaded terrain through app.js's own functions (global function declarations, so they can be wrapped)
  // the square's edge over every coloured layer (the slope tiles 405, the overlay 412, the ski-shed 414): a copy, stroke
  // only, in a pane of its own, moved with app.js's square whenever its corners change
  function squareOnTop() {
    if (typeof square === 'undefined') return;
    const o = square.options;
    const edge = L.polygon(square.getLatLngs(), { color: o.color, weight: o.weight, opacity: o.opacity, fill: false,
      interactive: false, pane: pane('squareEdge', 420), renderer: L.svg({ pane: 'squareEdge' }) }).addTo(map);
    const setLatLngs = square.setLatLngs;
    square.setLatLngs = function (ll) { const r = setLatLngs.apply(this, arguments); edge.setLatLngs(ll); return r; };
    squareEdge = edge;
  }

  // the real trails and lifts over the colours too, under the square's edge: app.js's showOsm() draws them in the map's
  // own vector layer (pane 400, under every coloured one); once drawn, they move to a pane of their own, tooltips and all
  const lifted = new WeakSet();
  function trailsOnTop() {
    const showOsm = window.showOsm;
    if (typeof showOsm !== 'function') return;
    const renderer = L.svg({ pane: pane('trailsTop', 418, true) });
    window.showOsm = function () {
      const r = showOsm.apply(this, arguments);
      const g = typeof osmLayer !== 'undefined' ? osmLayer : null;
      if (g && !lifted.has(g) && map.hasLayer(g)) {
        g.removeFrom(map);
        g.eachLayer((l) => { l.options.pane = 'trailsTop'; l.options.renderer = renderer; });
        lifted.add(g);
        g.addTo(map);
      }
      return r;
    };
  }

  function follow() {
    const showPreview = window.showPreview, lockTerrain = window.lockTerrain;
    window.showPreview = function (p) { const r = showPreview.apply(this, arguments); show(p); return r; };
    window.lockTerrain = function (lock) { const r = lockTerrain.apply(this, arguments); if (lock) clear(); return r; };
  }

  async function boot() {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'slope.css';
    document.head.appendChild(css);
    follow();
    squareOnTop();
    trailsOnTop();
    const ready = () => new Promise((ok) => {
      if (window.pywebview && window.pywebview.api) ok(); else window.addEventListener('pywebviewready', ok, { once: true });
    });
    await ready();
    const r = await call('slope_init');
    if (!r.ok) return;
    map.whenReady(() => setup(r.config, r.settings));     // after app.js's start() gives the map its view
  }

  // read-only view for tests (tests/ui_drive_slope.py)
  function state() {
    return { on: st.on, scheme: st.scheme, shown, opacity: st.opacity, keyHidden: st.keyHidden, menu: !!cfg && menuOpen(),
      tiles: !!tiles && map.hasLayer(tiles), loaded: !!overlay && map.hasLayer(overlay),
      tileLayer: tiles ? tiles._url.split('/')[4] : '', tileOpacity: tiles ? tiles.options.opacity : null,
      edge: edgeCheck(), trails: trailsCheck() };
  }
  function trailsCheck() {           // the trails and lifts drawn, and how many of their lines are in the pane on top
    const g = typeof osmLayer !== 'undefined' ? osmLayer : null;
    if (!g) return null;
    return { lines: g.getLayers().length, onTop: map.getPane('trailsTop').querySelectorAll('path').length,
      above: +map.getPane('trailsTop').style.zIndex > 414 };
  }
  function edgeCheck() {             // the copy drawn over the slope colours, on the square
    if (!squareEdge || !squareEdge._path || !square._path) return null;
    const a = squareEdge._path.getBoundingClientRect(), b = square._path.getBoundingClientRect();
    return { above: +map.getPane('squareEdge').style.zIndex > 414,
      onSquare: Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top), Math.abs(a.width - b.width), Math.abs(a.height - b.height)) < 1.5 };
  }

  return { setup, show, clear, state, boot };
})();

Slope.boot();
