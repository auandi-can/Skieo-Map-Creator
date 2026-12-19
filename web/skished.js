'use strict';
/* Ski-shed (testing): the "Ski-shed" button, at the right end of the map. Switched on, a click on the map puts a base
   camp there (up to three; drag them to move, right-click to remove, or "Remove all" in the panel), and the map shows
   everything that skis back to each base (skieo_creator/skished.py): outside dimmed, inside coloured by slope, each
   shed outlined in its base's colour, red where a cliff cut it. A shift-click puts a base camp at any time. Under the
   button, the panel gives each base's ground by steepness; its "More Info" button opens a window at the bottom right
   of the map with what a ski-shed is, what the numbers mean and the rules (sliders), each change of which works the
   sheds out again.

   Self-contained: one global, SkiShed, which sets itself up when loaded (index.html loads it after app.js) and loads
   its own skished.css. A click that puts a base camp doesn't move the square: it wraps app.js's moveSquare(), which
   skips the move while such a click is under way. Uses app.js's $, S, map, call, esc, toast and fmtElev. */

const SkiShed = (() => {
  const COLORS = ['#ffd600', '#00e1ff', '#ff78dc'];
  const SLIDERS = [
    // key, label, min, max, step, unit, help (the rules' ranges are skished.LIMITS')
    ['size_km', 'Search area', 3, 30, 1, 'km', 'The square round the bases that is searched. A shed that reaches its edge may go further.'],
    ['min_grade_deg', 'Very gentle', 1, 3, 0.5, '°', 'Flatter than this, a skier is poling: it counts double against the gentle tolerance.'],
    ['runout_deg', 'Gentle', 3, 6, 0.5, '°', 'Skiing flatter than this uses up the gentle tolerance: cat tracks, run-outs, the valley floor.'],
    ['runout_m', 'Gentle tolerance', 0, 750, 25, 'm', 'How far, in all, the way back to base may run on gentle ground.'],
    ['good_lo', 'Ideal low', 7, 15, 1, '°', 'Slopes from here up count as Ideal; flatter ones, down to Gentle, as Easy.'],
    ['good_hi', 'Ideal high', 30, 40, 1, '°', 'Slopes from here up to Cliffs count as Steep.'],
    ['cliff_deg', 'Cliffs', 40, 55, 1, '°', 'Ground this steep or steeper is a wall: no skiing on it or across it, so the shed goes round it.'],
  ];
  const st = { on: false, rules: {}, baseM: 250, colors: true, busy: false, again: false };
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
  function deg(v) { return v == null ? '…' : v + '°'; }

  function setup() {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'skished.css';
    document.head.appendChild(css);
    $('app').appendChild(el('<button class="hud-btn solo" id="shedBtn" ' +
      'title="Testing: put a base camp on the map and see everything that skis back to it">Ski-shed</button>'));
    $('app').appendChild(el('<div id="shedPanel" class="hud-pill hidden"></div>'));
    $('app').appendChild(el('<div id="shedInfo" class="hud-pill hidden" aria-label="About ski-sheds"></div>'));
    for (const [k] of SLIDERS) st.rules[k] = null;
    $('shedPanel').innerHTML =
      '<button id="shedClearBtn" class="sh-small hidden" title="Remove every base camp, wherever it is">Remove all</button>' +
      '<div class="sh-hint" id="shedHint">Click the map to put a base camp there (shift-click works any time). ' +
      'Drag it to move it; right-click it to remove it. Up to three.</div>' +
      '<div id="shedStats"></div>' +
      '<button id="shedInfoBtn" class="sh-small" aria-expanded="false">More Info</button>';
    $('shedInfo').innerHTML =
      '<div class="sh-head"><b>Ski-sheds</b><button id="shedInfoClose" title="Close" aria-label="Close">✕</button></div>' +
      '<p>A ski-shed is like a watershed. A watershed is all the land that drains into one river; a ski-shed is all ' +
      'the ground that skis back to one base camp. From each base, the tool works uphill and takes in every spot a ' +
      'skier can ski down from to that base.</p>' +
      '<div class="sh-sec">In a shed</div><ul>' +
      '<li>Ground with a way down to the base that never crosses a cliff and never climbs (a rise of about 1° is let through).</li>' +
      '<li>Gentle stretches on the way, up to the gentle tolerance in all. Very gentle ground counts double.</li>' +
      '<li id="shedBaseNote"></li></ul>' +
      '<div class="sh-sec">Left out</div><ul>' +
      '<li>Cliffs, and ground reached only across one. The outline turns red where a cliff cut the shed.</li>' +
      '<li>Ground that skis to another valley, or needs more gentle skiing than the tolerance to get back.</li>' +
      '<li>Anything outside the search area.</li>' +
      '<li>Trees, lifts, snow and avalanche danger: none of them are looked at.</li></ul>' +
      '<div class="sh-sec">The numbers</div><div class="sh-defs" id="shedDefs"></div>' +
      '<div class="sh-sec">Rules</div>' +
      SLIDERS.map(([k, label, lo, hi, step, unit, help]) =>
        `<div class="sh-rule"><label class="sh-sl" for="sh_${k}"><span>${esc(label)}</span>` +
        `<input type="range" id="sh_${k}" min="${lo}" max="${hi}" step="${step}"><b><output id="sho_${k}"></output>${unit === '°' ? '' : ' '}${unit}</b></label>` +
        `<div class="sh-help">${esc(help)}</div></div>`).join('') +
      '<label class="sh-chk"><input type="checkbox" id="shedColors" checked> Slope colors in the shed</label>' +
      '<button id="shedReset" class="sh-small">Reset rules</button>' +
      '<div class="sh-foot" id="shedFoot"></div>';
    $('shedBtn').onclick = () => toggle(!st.on);
    $('shedInfoBtn').onclick = () => info(!infoOpen());
    $('shedClearBtn').onclick = removeAll;
    $('shedInfoClose').onclick = () => info(false);
    window.addEventListener('resize', placeInfo);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && infoOpen()) info(false); });
    $('shedReset').onclick = async () => { await setRules(null); compute(); };
    $('shedColors').onchange = () => { st.colors = $('shedColors').checked; compute(); };
    for (const [k] of SLIDERS) {
      const i = $('sh_' + k);
      i.oninput = () => { $('sho_' + k).textContent = i.value; };
      i.onchange = () => { st.rules[k] = +i.value; renderDefs(); compute(); };
    }
    renderDefs();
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
    if (r.base_m != null) st.baseM = r.base_m;
    for (const [k] of SLIDERS) {
      if (r[k] == null) continue;
      st.rules[k] = r[k];
      $('sh_' + k).value = r[k];
      $('sho_' + k).textContent = $('sh_' + k).value;
    }
    renderDefs();
  }

  function renderDefs() {             // what the numbers mean, with the rules as they are
    const r = st.rules;
    const row = (name, what) => `<b>${name}</b><span>${what}</span>`;
    $('shedDefs').innerHTML =
      row('Total', 'the whole shed') +
      row('Gentle', `under ${deg(r.runout_deg)} (Very gentle included)`) +
      row('Easy', `${deg(r.runout_deg)} to under ${deg(r.good_lo)}`) +
      row('Ideal', `${deg(r.good_lo)} to under ${deg(r.good_hi)}`) +
      row('Steep', `${deg(r.good_hi)} to under ${deg(r.cliff_deg)}`);
    $('shedBaseNote').textContent = `Reaching any part of a base camp counts: a circle ${Math.round(st.baseM)} m in ` +
      'radius round its marker.';
    $('shedFoot').textContent = 'Each spot counts by how steep its ground is, on a grid of about ' +
      `${last ? Math.round(last.cell_m) : 25} m. Heights: Mapterhorn elevation.`;
  }

  function infoOpen() { return !$('shedInfo').classList.contains('hidden'); }
  function info(open) {
    $('shedInfo').classList.toggle('hidden', !open);
    $('shedInfoBtn').classList.toggle('on', open);
    $('shedInfoBtn').setAttribute('aria-expanded', String(open));
    placeInfo();
  }
  function placeInfo() {              // at the bottom right, under the panel; beside it when there's too little room
    if (!infoOpen()) return;
    const box = $('shedInfo'), below = $('app').getBoundingClientRect().bottom - 24 - ($('shedPanel').getBoundingClientRect().bottom + 8);
    const side = below < 280;
    box.classList.toggle('side', side);
    box.style.maxHeight = side ? '' : Math.floor(below) + 'px';
  }

  function toggle(on) {
    st.on = on;
    $('shedBtn').classList.toggle('on', on);
    $('shedPanel').classList.toggle('hidden', !on);
    if (!on) info(false);
    $('map').classList.toggle('shed-mode', on);
    if (on && st.rules.cliff_deg == null) setRules(null);      // the first time: the rules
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

  function removeAll() {             // also the ones far from where the map is now
    for (const m of markers) map.removeLayer(m);
    markers = [];
    compute();
  }

  async function compute() {
    $('shedClearBtn').classList.toggle('hidden', !markers.length);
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
    renderDefs();
  }

  function km2(v) { return v.toFixed(1) + ' km²'; }
  function renderStats(r) {
    const g = r.rules;
    const tables = r.bases.map((b, i) => {
      const dot = `<i style="background:${COLORS[i]}"></i>`;
      if (b.outside) return `<div class="sh-base"><div class="sh-out">${dot}Base ${i + 1} is outside the search area: make it bigger.</div></div>`;
      const pct = (v) => b.area_km2 > 0 ? `(${Math.round(100 * v / b.area_km2)}%)` : '';
      const row = (name, tip, v, share) => `<span class="sh-name" title="${esc(tip)}">${name}</span>` +
        `<span class="sh-km">${km2(v)}</span><span class="sh-pc">${share ? pct(v) : ''}</span>`;
      return `<div class="sh-base"><div class="sh-tbl">` +
        `<span class="sh-name sh-bt">${dot}Base ${i + 1}</span><span class="sh-el">${fmtElev(b.base_elev)}</span>` +
        row('Total', 'The whole shed', b.area_km2, false) +
        row('Gentle', `Under ${g.runout_deg}° (Very gentle included)`, b.gentle_km2, true) +
        row('Easy', `${g.runout_deg}° to under ${g.good_lo}°`, b.easy_km2, true) +
        row('Ideal', `${g.good_lo}° to under ${g.good_hi}°`, b.ideal_km2, true) +
        row('Steep', `${g.good_hi}° to under ${g.cliff_deg}°`, b.steep_km2, true) +
        '</div>' + (b.at_edge ? '<div class="sh-warn">Reaches the edge of the search area: it may go further.</div>' : '') + '</div>';
    }).join('');
    const all = r.together, both = r.bases.length > 1
      ? '<div class="sh-both sh-tbl"><span class="sh-name sh-bt">All bases</span><span class="sh-el"></span>' +
        `<span class="sh-name" title="Ground in at least one shed">Total</span><span class="sh-km">${km2(all.area_km2)}</span><span></span>` +
        `<span class="sh-name" title="${g.good_lo}° to under ${g.good_hi}°">Ideal</span><span class="sh-km">${km2(all.ideal_km2)}</span>` +
        `<span class="sh-pc">${all.area_km2 > 0 ? `(${Math.round(100 * all.ideal_km2 / all.area_km2)}%)` : ''}</span></div>` : '';
    $('shedStats').innerHTML = tables + both;
    placeInfo();
  }

  function active() { return st.on; }
  function state() {
    return { on: st.on, bases: markers.map((m) => m.getLatLng()), last, busy: st.busy, info: infoOpen(),
      overlay: !!overlay && map.hasLayer(overlay),
      rules: Object.assign({}, st.rules), colors: st.colors };
  }
  return { setup, active, state };
})();

SkiShed.setup();
