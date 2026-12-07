/* Slope angle in the 3D view: a "Slope" button next to Terrain and Topo map. It drapes the slope colours (the slope
   angle layer's bands and scheme, slope.js / skieo_creator/slopemap.py) over the terrain, measured on the model as it
   is drawn: stretched by the Height slider, so the colours change with it. Its key shows how much ground is in each
   band at the real height (1x) and at the height shown. The flat band stays clear: the terrain shows through.

   Self-contained: index.html loads it after viewer3d.js, it loads its own slope3d.css and adds its own button and key.
   It reads the open view through viewer3d.js's window.terrain3d.view() (heights, mesh, textures; its texture goes in
   the view's textures, so closing the view frees it), and wraps window.terrain3d.open to start each view afresh.
   Uses app.js's call and esc, and slope.js's Slope (the scheme in use, the opacity) when it is there. */

const $ = (id) => document.getElementById(id);
const SMOOTH_M = 20;          // as slopemap.SMOOTH_M: the heights are smoothed this much before the slope is measured
const MAX_TEX = 2048;

let cfg = null;               // slope_init's config: schemes (with legends), regions, default
let grad = null;              // { view, g }: g = the steepness (rise over run, real heights) per height sample of view
let canvas = null, small = null, pending = 0;

function el(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstChild;
}

function view() { return window.terrain3d && window.terrain3d.view ? window.terrain3d.view() : null; }
function exag() { const R = view(); return R ? R.exag : 1; }
function scheme() {
  const id = typeof Slope !== 'undefined' && Slope.state().shown;
  return cfg.schemes.find((s) => s.id === id) || cfg.schemes.find((s) => s.id === cfg.default) || cfg.schemes[0];
}
function opacity() { return typeof Slope !== 'undefined' ? Slope.state().opacity : 0.75; }
function on() { return $('v3dSlopeBtn').classList.contains('on'); }

function blur(a, n, sigma) {
  /* separable gaussian, edges clamped: as dem.gaussian, close enough */
  const rad = Math.max(1, Math.ceil(sigma * 3)), k = new Float32Array(rad * 2 + 1);
  let sum = 0;
  for (let i = -rad; i <= rad; i++) { k[i + rad] = Math.exp(-i * i / (2 * sigma * sigma)); sum += k[i + rad]; }
  for (let i = 0; i < k.length; i++) k[i] /= sum;
  const tmp = new Float32Array(n * n), out = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let v = 0;
      for (let i = -rad; i <= rad; i++) v += k[i + rad] * a[r * n + Math.min(n - 1, Math.max(0, c + i))];
      tmp[r * n + c] = v;
    }
  }
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      let v = 0;
      for (let i = -rad; i <= rad; i++) v += k[i + rad] * tmp[Math.min(n - 1, Math.max(0, r + i)) * n + c];
      out[r * n + c] = v;
    }
  }
  return out;
}

function gradient(R) {
  /* rise over run per sample, from the view's heights (real metres), as slopemap.slope_deg */
  if (grad && grad.view === R) return grad.g;
  const d = R.data, n = d.n, step = d.size_m / (n - 1), scale = (d.hmax - d.hmin) / 65535;
  let h = new Float32Array(n * n);
  for (let k = 0; k < h.length; k++) h[k] = R.heights[k] * scale;
  if (SMOOTH_M / step > 0.3) h = blur(h, n, SMOOTH_M / step);
  const g = new Float32Array(n * n);
  for (let r = 0; r < n; r++) {
    const r0 = Math.max(0, r - 1), r1 = Math.min(n - 1, r + 1);
    for (let c = 0; c < n; c++) {
      const c0 = Math.max(0, c - 1), c1 = Math.min(n - 1, c + 1);
      const gx = (h[r * n + c1] - h[r * n + c0]) / ((c1 - c0) * step);
      const gy = (h[r1 * n + c] - h[r0 * n + c]) / ((r1 - r0) * step);
      g[r * n + c] = Math.hypot(gx, gy);
    }
  }
  grad = { view: R, g };
  return g;
}

function bands(g, e, legend) {
  /* band index per sample at height e (steepness e * g), and the share of ground in each band */
  const t = legend.slice(1).map((b) => Math.tan(b.min * Math.PI / 180) / e);
  const idx = new Uint8Array(g.length), count = new Float64Array(legend.length);
  for (let k = 0; k < g.length; k++) {
    let b = 0;
    while (b < t.length && g[k] >= t[b]) b++;
    idx[k] = b;
    count[b]++;
  }
  return { idx, share: Array.from(count, (c) => c / g.length) };
}

function draw() {
  /* the slope texture at the current height: the terrain colours, the bands over them */
  const R = view();
  if (!R) return null;
  const sc = scheme(), n = R.data.n, e = R.exag;
  const { idx } = bands(gradient(R), e, sc.legend);
  if (!small || small.width !== n) { small = document.createElement('canvas'); small.width = small.height = n; }
  const sctx = small.getContext('2d'), img = sctx.createImageData(n, n), px = img.data;
  const rgb = sc.legend.map((b) => [1, 3, 5].map((i) => parseInt(b.color.slice(i, i + 2), 16)));
  for (let k = 0; k < idx.length; k++) {
    const b = idx[k];
    if (!b) continue;                     // flat: clear
    px[k * 4] = rgb[b][0]; px[k * 4 + 1] = rgb[b][1]; px[k * 4 + 2] = rgb[b][2]; px[k * 4 + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);
  const base = R.tex.terrain && R.tex.terrain.image;
  const w = Math.min(MAX_TEX, Math.max(n, base ? base.width : n));
  if (!canvas || canvas.width !== w) { canvas = document.createElement('canvas'); canvas.width = canvas.height = w; }
  const ctx = canvas.getContext('2d');
  ctx.globalAlpha = 1;
  ctx.imageSmoothingEnabled = true;
  if (base) ctx.drawImage(base, 0, 0, w, w); else { ctx.fillStyle = '#d8d2c4'; ctx.fillRect(0, 0, w, w); }
  ctx.globalAlpha = opacity();
  ctx.imageSmoothingEnabled = false;      // crisp band edges, as the map's overlay
  ctx.drawImage(small, 0, 0, w, w);
  ctx.globalAlpha = 1;
  if (!R.tex.slope) {
    const T = R.tex.terrain.constructor;  // three's Texture: this file needs no import of three of its own
    const t = new T(canvas);
    t.colorSpace = R.tex.terrain.colorSpace;
    t.anisotropy = R.tex.terrain.anisotropy;
    R.tex.slope = t;                      // the view's own: close() frees it
  } else if (R.tex.slope.image !== canvas) {
    R.tex.slope.image = canvas;
  }
  R.tex.slope.needsUpdate = true;
  return R.tex.slope;
}

function pct(v) { return v < 0.005 ? '–' : Math.round(v * 100) + '%'; }
function key() {
  const R = view();
  if (!R || !on()) return;
  const sc = scheme(), e = R.exag, g = gradient(R);
  const real = bands(g, 1, sc.legend).share, now = e === 1 ? real : bands(g, e, sc.legend).share;
  const ex = e.toFixed(1) + '×';
  $('v3dSlopeKey').innerHTML =
    `<div class="s3-head"><b>Slope angle</b><span>${esc(sc.name)}</span></div>` +
    `<div class="s3-grid"><span></span><span class="s3-col">real</span><span class="s3-col">at ${ex}</span>` +
    sc.legend.map((b, i) => `<span class="s3-band"><i style="background:${i ? b.color : 'transparent'}"></i>${esc(b.label)}</span>` +
      `<span class="s3-n">${pct(real[i])}</span><span class="s3-n${Math.abs(now[i] - real[i]) >= 0.01 ? ' s3-ch' : ''}">${pct(now[i])}</span>`).join('') +
    `</div><div class="s3-note">${e === 1 ? 'Shown at the real height.' : `Measured on the model as drawn, ${ex} as high as real.`} ` +
    'The Height slider only changes this view: the map you make keeps the real heights.</div>';
}

function show() {
  const R = view();
  if (!R || R.topoLoading) return;
  const t = draw();
  if (!t) return;
  R.mesh.material.map = t;
  R.mesh.material.needsUpdate = true;
  document.querySelectorAll('[data-tex]').forEach((x) => x.classList.toggle('on', x.dataset.tex === 'slope'));
}

function onHeight() {
  if (!on() || pending) return;
  pending = requestAnimationFrame(() => {     // at most once a frame while the slider moves
    pending = 0;
    const R = view();
    if (!R || !on()) return;
    draw();
    key();
  });
}

async function boot() {
  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = 'slope3d.css';
  document.head.appendChild(css);
  const group = document.querySelector('.v3d-bar [role="group"]');
  if (!group || !window.terrain3d || !window.terrain3d.view) return;
  group.appendChild(el('<button class="hud-btn" data-tex="slope" id="v3dSlopeBtn" ' +
    'title="Colour the terrain by how steep it is, as stretched by the Height slider">Slope</button>'));
  $('v3d').appendChild(el('<div id="v3dSlopeKey" class="hud-pill hidden" aria-label="Slope angle key"></div>'));
  // the key shows while the Slope button is on: viewer3d.js switches it off (Terrain, Topo map, a new view)
  new MutationObserver(() => {
    $('v3dSlopeKey').classList.toggle('hidden', !on());
    if (on()) key();
  }).observe($('v3dSlopeBtn'), { attributes: true, attributeFilter: ['class'] });
  $('v3dSlopeBtn').onclick = () => { if (cfg) show(); };
  $('v3dExag').addEventListener('input', onHeight);
  const open = window.terrain3d.open;
  window.terrain3d.open = function () { grad = null; $('v3dSlopeBtn').classList.remove('on'); return open.apply(this, arguments); };
  await new Promise((ok) => {
    if (window.pywebview && window.pywebview.api) ok(); else window.addEventListener('pywebviewready', ok, { once: true });
  });
  const r = await call('slope_init');        // skieo_creator/slopemap.py
  if (r.ok) cfg = r.config;
  else $('v3dSlopeBtn').remove();
}

// read-only view for tests
window.slope3d = { state: () => ({ on: on(), ready: !!cfg, exag: exag(), key: !$('v3dSlopeKey').classList.contains('hidden') }) };

boot();
