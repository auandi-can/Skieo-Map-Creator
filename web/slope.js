'use strict';
/* Slope angle layer: the "Slope angle" button, its map key and two layers in one set of colours
   (skieo_creator/slopemap.py): live tiles while browsing, worked out from elevation tiles as the map asks for them, and
   over the loaded square its own finer overlay, from the heights the map is built from. The colours come in schemes, one
   per region's trail colours (data/slope_schemes.json): 'auto' picks the scheme of where the map is, or one is chosen in
   the key.

   Self-contained: one global, Slope. index.html loads it after app.js; it loads its own slope.css, sets itself up once
   the app's window is ready and the map has its view (skieo_creator/slopemap.py adds the calls it uses), and follows
   the loaded terrain by wrapping two of app.js's functions: showPreview() (terrain loaded: the square's overlay) and
   lockTerrain(true) (the loaded terrain is dropped: the area changed, "Make another"). It uses app.js's $, S (tiles,
   token, preview), map, call, esc and corners, and adds its own elements to the page. */

const Slope = (() => {
  const MIN_ZOOM = 10;               // the tiles start here (coarser, every slope comes out too gentle)
  const st = { on: false, opacity: 0.75, scheme: 'auto', keyHidden: false };
  let cfg = null, tiles = null, overlay = null, shown = '', images = null;

  function pane(name, z) {
    if (!map.getPane(name)) { const p = map.createPane(name); p.style.zIndex = z; p.style.pointerEvents = 'none'; }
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

  function renderScheme() {          // the scheme in use changed (picked, or the map moved to another region)
    const id = scheme();
    $('slopeScheme').options[0].textContent = 'Auto: ' + schemeById(autoScheme()).name;
    if (id === shown) return;
    shown = id;
    $('slopeRows').innerHTML = schemeById(id).legend.map((b) =>
      `<div class="sl-row"><i style="background:${b.color}"></i>${esc(b.label)}</div>`).join('');
    tiles.setUrl(tileUrl(id));
    if (overlay && images) overlay.setUrl(images[id]);
  }
  function note() {
    const n = $('slopeLegend').querySelector('.sl-note');
    if (n) n.classList.toggle('hidden', !st.on || map.getZoom() >= MIN_ZOOM);
  }
  function apply() {
    $('slopeBtn').classList.toggle('on', st.on);
    $('slopeLegend').classList.toggle('hidden', !st.on || st.keyHidden);
    $('slopeKeyBtn').classList.toggle('hidden', !st.on || !st.keyHidden);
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
    if (typeof s.slope_opacity === 'number') st.opacity = Math.min(1, Math.max(0.2, s.slope_opacity));
    if (typeof s.slope_scheme === 'string') st.scheme = s.slope_scheme;
    st.keyHidden = s.slope_key_hidden === true;

    $('mapHud').appendChild(el('<button class="hud-btn solo" id="slopeBtn" ' +
      'title="Colour the map by how steep the ground is">Slope angle</button>'));
    $('app').appendChild(el('<div id="slopeLegend" class="hud-pill hidden" aria-label="Slope angle map key"></div>'));
    $('app').appendChild(el('<button class="hud-btn solo hidden" id="slopeKeyBtn" ' +
      'title="Show the slope angle map key">Map key</button>'));
    $('slopeLegend').innerHTML =
      '<div class="sl-head"><select id="slopeScheme" title="Trail colours: each region colours its trails differently">' +
      '<option value="auto"></option>' +
      cfg.schemes.map((sc) => `<option value="${esc(sc.id)}">${esc(sc.name)}</option>`).join('') + '</select>' +
      '<button id="slopeHide" title="Hide the map key (the slopes stay on the map)" aria-label="Hide the map key">✕</button></div>' +
      '<div id="slopeRows"></div>' +
      '<div class="sl-note hidden">Zoom in to see the slopes</div>' +
      '<label class="sl-op">Opacity <input type="range" id="slopeOp" min="0.2" max="1" step="0.05"></label>';

    tiles = L.tileLayer(tileUrl(scheme()),
      { minZoom: MIN_ZOOM, maxZoom: 18, maxNativeZoom: 15, keepBuffer: 2, opacity: st.opacity, pane: pane('slopeTiles', 405) });

    $('slopeBtn').onclick = () => { st.on = !st.on; apply(); call('set_setting', 'slope', st.on); };
    const sel = $('slopeScheme');
    sel.value = cfg.schemes.some((sc) => sc.id === st.scheme) ? st.scheme : 'auto';
    sel.onchange = () => { st.scheme = sel.value; renderScheme(); call('set_setting', 'slope_scheme', st.scheme); };
    const op = $('slopeOp');
    op.value = st.opacity;
    op.oninput = () => {
      st.opacity = +op.value;
      for (const l of [tiles, overlay]) if (l) l.setOpacity(st.opacity);
    };
    op.onchange = () => call('set_setting', 'slope_opacity', st.opacity);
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
      { opacity: st.opacity, interactive: false, pane: pane('slope', 412) });   // above the live tiles, below trails and lifts
    apply();
  }

  // follow the loaded terrain through app.js's own functions (global function declarations, so they can be wrapped)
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
    return { on: st.on, scheme: st.scheme, shown, opacity: st.opacity, keyHidden: st.keyHidden,
      tiles: !!tiles && map.hasLayer(tiles), loaded: !!overlay && map.hasLayer(overlay),
      tileLayer: tiles ? tiles._url.split('/')[4] : '', tileOpacity: tiles ? tiles.options.opacity : null };
  }

  return { setup, show, clear, state, boot };
})();

Slope.boot();
