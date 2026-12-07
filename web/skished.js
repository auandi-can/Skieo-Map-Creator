'use strict';
/* Ski-shed (testing): the "Ski-shed" button. Switched on, a click on the map puts a base camp there (up to three; drag
   them to move, right-click to remove), and the map shows everything that skis back to each base
   (skieo_creator/skished.py): outside dimmed, inside coloured by slope, each shed outlined in its base's colour, red
   where a cliff cut it. A shift-click puts a base camp at any time. The panel's sliders change the rules; each change
   works the sheds out again.

   Self-contained: one global, SkiShed, which sets itself up when loaded (index.html loads it after app.js) and loads
   its own skished.css. A click that puts a base camp doesn't move the square: it wraps app.js's moveSquare(), which
   skips the move while such a click is under way. With the slope angle layer on (slope.js), the sheds start without
   their own slope colours. Uses app.js's $, S, map, call, esc, toast and fmtElev. */

const SkiShed = (() => {
  const COLORS = ['#ffd600', '#00e1ff', '#ff78dc'];
  const SLIDERS = [
    // key, label, min, max, step, unit, help
    ['size_km', 'Area searched', 4, 20, 1, 'km', 'How big a square round the bases is searched. A shed that reaches its edge may go further.'],
    ['cliff_deg', 'Cliff from', 30, 60, 1, '°', 'Ground this steep or steeper stops a skier: the shed goes round it.'],
    ['runout_m', 'Flat run-out allowed', 0, 3000, 50, 'm', 'How far a way back to base may run on gentle ground (cat tracks, run-outs). Near-flat ground counts double.'],
    ['runout_deg', 'Gentle below', 2, 15, 0.5, '°', 'Skiing at less than this grade uses up the run-out allowance.'],
    ['min_grade_deg', 'Near-flat below', 0, 6, 0.5, '°', 'Less than this, a skier is poling: it counts double against the run-out allowance.'],
    ['base_m', 'Base camp radius', 30, 600, 10, 'm', 'The base camp is a disc this wide on the valley floor.'],
    ['good_lo', 'Good terrain from', 0, 30, 1, '°', 'Slopes from here...'],
    ['good_hi', 'Good terrain up to', 15, 60, 1, '°', '...to under here count as good terrain in the numbers.'],
  ];
  const st = { on: false, rules: {}, colors: true, busy: false, again: false };
  let markers = [], overlay = null, last = null;

  function el(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  }
  function pane() {
    if (!map.getPane('skished')) { const p = map.createPane('skished'); p.style.zIndex = 414; p.style.pointerEvents = 'none'; }
    return 'skished';
  }

  function setup() {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'skished.css';
    document.head.appendChild(css);
    $('mapHud').appendChild(el('<button class="hud-btn solo" id="shedBtn" ' +
      'title="Testing: put a base camp on the map and see everything that skis back to it">Ski-shed</button>'));
    $('app').appendChild(el('<div id="shedPanel" class="hud-pill hidden"></div>'));
    for (const [k, , lo, hi, step] of SLIDERS) st.rules[k] = null;
    $('shedPanel').innerHTML =
      '<div class="sh-head"><b>Ski-shed</b><span class="sh-tag">testing</span>' +
      '<button id="shedClose" title="Close">✕</button></div>' +
      '<div class="sh-hint" id="shedHint">Click the map (or shift-click, any time) to put a base camp there. Drag it to move it; right-click it to remove it. Up to three.</div>' +
      '<div id="shedStats"></div>' +
      '<label class="sh-chk" title="Colour the ground inside the sheds by how steep it is (the trail colours)">' +
      '<input type="checkbox" id="shedColors" checked> Slope colours in the sheds</label>' +
      '<details id="shedRules"><summary>Rules</summary>' +
      SLIDERS.map(([k, label, lo, hi, step, unit, help]) =>
        `<label class="sh-sl" title="${esc(help)}"><span>${esc(label)}</span>` +
        `<input type="range" id="sh_${k}" min="${lo}" max="${hi}" step="${step}"><output id="sho_${k}"></output><i>${unit}</i></label>`).join('') +
      '<button id="shedReset" class="sh-small">Reset rules</button></details>';
    $('shedBtn').onclick = () => toggle(!st.on);
    $('shedClose').onclick = () => toggle(false);
    $('shedReset').onclick = async () => { await setRules(null); compute(); };
    $('shedColors').onchange = () => { st.colors = $('shedColors').checked; compute(); };
    for (const [k] of SLIDERS) {
      const i = $('sh_' + k);
      i.oninput = () => { $('sho_' + k).textContent = i.value; };
      i.onchange = () => { st.rules[k] = +i.value; compute(); };
    }
    // a click on the map in ski-shed mode, or a shift-click any time, is a base camp: seen before Leaflet hands it to
    // app.js's click handler, whose moveSquare() then does nothing (the wrapper below)
    let baseClick = false, dragged = false;
    map.getContainer().addEventListener('click', (e) => {
      dragged = !!S.justDragged;
      baseClick = !dragged && (st.on || e.shiftKey);
      setTimeout(() => { baseClick = false; }, 0);
    }, true);
    const moveSquare = window.moveSquare;
    window.moveSquare = function () { if (!baseClick) return moveSquare.apply(this, arguments); };
    map.on('click', (e) => {
      if (!baseClick) return;
      if (!st.on) toggle(true);
      if (markers.length >= 3) { toast('Three base camps at most: drag one, or right-click it to remove it.'); return; }
      addBase(e.latlng);
      compute();
    });
  }

  async function setRules(r) {
    if (!r) { const d = await call('skished_defaults'); r = d.ok ? d.rules : {}; }
    for (const [k] of SLIDERS) {
      if (r[k] == null) continue;
      st.rules[k] = r[k];
      $('sh_' + k).value = r[k];
      $('sho_' + k).textContent = $('sh_' + k).value;
    }
  }

  function toggle(on) {
    st.on = on;
    $('shedBtn').classList.toggle('on', on);
    $('shedPanel').classList.toggle('hidden', !on);
    $('map').classList.toggle('shed-mode', on);
    if (on && st.rules.cliff_deg == null) {       // the first time: the rules, and the colours unless the slope layer shows them
      setRules(null);
      st.colors = !(typeof Slope !== 'undefined' && Slope.state().on);
      $('shedColors').checked = st.colors;
    }
    for (const m of markers) { if (on) m.addTo(map); else map.removeLayer(m); }
    if (overlay) { if (on) overlay.addTo(map); else map.removeLayer(overlay); }
  }

  function icon(i) {
    return L.divIcon({ className: '', iconSize: [22, 22], iconAnchor: [11, 11],
      html: `<div class="shed-base" style="background:${COLORS[i]}">${i + 1}</div>` });
  }
  function addBase(ll) {
    const m = L.marker(ll, { draggable: true, icon: icon(markers.length), zIndexOffset: 600, title: 'Base camp: drag to move, right-click to remove' });
    m.on('dragend', compute);
    m.on('contextmenu', () => {
      const i = markers.indexOf(m);
      map.removeLayer(m);
      markers.splice(i, 1);
      markers.forEach((mk, j) => mk.setIcon(icon(j)));
      compute();
    });
    m.addTo(map);
    markers.push(m);
  }

  async function compute() {
    if (st.busy) { st.again = true; return; }
    if (!markers.length) {
      if (overlay) { map.removeLayer(overlay); overlay = null; }
      $('shedStats').innerHTML = '';
      $('shedHint').classList.remove('hidden');
      return;
    }
    st.busy = true;
    $('shedPanel').classList.add('working');
    $('shedStats').insertAdjacentHTML('afterbegin', '<div class="sh-working">Working out the ski-sheds…</div>');
    const params = Object.assign({}, st.rules, { colors: st.colors, bases: markers.map((m) => [m.getLatLng().lat, m.getLatLng().lng]) });
    for (const k of Object.keys(params)) if (params[k] == null) delete params[k];
    const r = await call('skished', params);
    st.busy = false;
    $('shedPanel').classList.remove('working');
    if (st.again) { st.again = false; compute(); return; }
    if (!r.ok) { $('shedStats').innerHTML = `<div class="sh-err">${esc(r.error)}</div>`; return; }
    last = r;
    if (overlay) map.removeLayer(overlay);
    overlay = L.imageOverlay(r.image, r.bounds, { interactive: false, pane: pane() });
    if (st.on) overlay.addTo(map);
    $('shedHint').classList.add('hidden');
    renderStats(r);
  }

  function km2(v) { return v.toFixed(1); }
  function renderStats(r) {
    const rows = r.bases.map((b, i) => {
      if (b.outside) return `<div class="sh-base"><i style="background:${COLORS[i]}"></i>Base ${i + 1} is outside the area searched: make the area bigger.</div>`;
      const share = (v) => b.good_km2 > 0 ? Math.round(100 * v / b.good_km2) + '%' : '-';
      return `<div class="sh-base"><div class="sh-bt"><i style="background:${COLORS[i]}"></i>Base ${i + 1}` +
        `<span>${fmtElev(b.base_elev)}</span></div>` +
        `<div class="sh-grid">` +
        `<b>${km2(b.good_km2)} km²</b><span>good terrain (${r.rules.good_lo}° to under ${r.rules.good_hi}°)</span>` +
        `<b>${fmtElev(b.vertical)}</b><span>vertical, to ${fmtElev(b.top_elev)}</span>` +
        `<b>${km2(b.green_km2)} / ${km2(b.blue_km2)} / ${km2(b.black_km2)}</b><span>km² under 15° / 15–24° / 25°+ (${share(b.green_km2)} / ${share(b.blue_km2)} / ${share(b.black_km2)})</span>` +
        `<b>${km2(b.flat_km2)} km²</b><span>flatter than ${r.rules.good_lo}°</span>` +
        `<b>${Math.round(100 * b.cliff_rim)}%</b><span>of its edge is cliff (red)</span>` +
        `</div>` + (b.at_edge ? '<div class="sh-warn">Reaches the edge of the area searched: it may go further.</div>' : '') + '</div>';
    }).join('');
    const both = r.bases.length > 1
      ? `<div class="sh-both">All bases together: <b>${km2(r.together.good_km2)} km²</b> good terrain</div>` : '';
    $('shedStats').innerHTML = rows + both + `<div class="sh-foot">Grid ${Math.round(r.cell_m)} m · Mapterhorn elevation</div>`;
  }

  function active() { return st.on; }
  function state() { return { on: st.on, bases: markers.map((m) => m.getLatLng()), last, busy: st.busy }; }
  return { setup, active, state };
})();

SkiShed.setup();
