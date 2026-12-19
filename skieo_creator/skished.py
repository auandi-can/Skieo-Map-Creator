"""Ski-shed (testing): everything that skis back to a base camp the user puts on the map.

From a base (a disc on the valley floor), the shed grows uphill one cell at a time: a cell joins when a skier can get
from it to a cell already in, downhill, without standing on a cliff cell, with a limited allowance of near-flat travel
(run-outs, cat tracks) on the way. Cliffs and long flats stop it; an open face fans out to its ridges.

Heights: Mapterhorn's tiles (the terrain loader's 'mapterhorn' source, dem_sources.py) at its finest world-wide zoom;
slopes measured on heights smoothed SMOOTH_M, then averaged onto cells of about CELL_M for the search. The area is a
square of web Mercator pixels round the bases, so its picture lies exactly on the map.

Self-contained: besides its own files (web/skished.js, which loads web/skished.css), the app only gains one line in
api.py (importing this module, which adds the page's calls to Api: register()) and one in index.html (the script).
"""
import base64
import collections
import heapq
import io
import math
import threading

import numpy as np
from PIL import Image

from . import dem, net

CELL_M = 25.0                         # the search grid, about
SMOOTH_M = 20.0                       # metres: heights smoothed this much before slopes are measured
Z = 12                                # Mapterhorn's finest zoom everywhere (512 px tiles)
TILE = 512
EARTH = 40075016.686
NB = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]
# slope colours inside the sheds: trail colours by band (North America), the bands of the slope angle layer
BAND_EDGES = np.array([2, 5, 10, 15, 20, 25, 30, 35, 40, 45, 55])
BAND_COLORS = np.array([(0, 0, 0)] + [tuple(int(c[i:i + 2], 16) for i in (0, 2, 4)) for c in (
    'abffc1', '45db59', '288235', '128ce2', '0a5589', '5e707d', '555a5e', '404447', '292a2b', '000000', 'fb17ff')],
    np.uint8)
BAND_ALPHA = 150

_tiles = collections.OrderedDict()   # decoded height tiles kept for the next change of rules or bases
_tiles_lock = threading.Lock()


def _heights(x, y, cancel):
    key = (x, y)
    with _tiles_lock:
        if key in _tiles:
            _tiles.move_to_end(key)
            return _tiles[key]
    from . import dem_sources  # noqa: F401  (registers 'mapterhorn')
    a = dem.SOURCES['mapterhorn'].get_tile(Z, x, y, cancel)          # kept on disk by the terrain loader's cache
    with _tiles_lock:
        _tiles[key] = a
        while len(_tiles) > 48:
            _tiles.popitem(last=False)
    return a

# the rules (the page's names): size_km the search area; min_grade_deg very gentle (poling: counts double), runout_deg
# gentle (uses up the tolerance), runout_m the gentle tolerance; good_lo..good_hi ideal; cliff_deg cliffs; base_m the
# base camp's radius (no slider). The ranges keep very gentle <= gentle < ideal low < ideal high <= cliffs.
DEFAULTS = dict(size_km=20.0, min_grade_deg=2.0, runout_deg=5.0, runout_m=300.0, good_lo=10.0, good_hi=35.0,
                cliff_deg=45.0, base_m=250.0)
LIMITS = dict(size_km=(3.0, 30.0), min_grade_deg=(1.0, 3.0), runout_deg=(3.0, 6.0), runout_m=(0.0, 750.0),
              good_lo=(7.0, 15.0), good_hi=(30.0, 40.0), cliff_deg=(40.0, 55.0), base_m=(30.0, 600.0))
COLORS = [(255, 214, 0), (0, 225, 255), (255, 120, 220)]     # base 1, 2, 3
CLIFF_EDGE = (255, 40, 40)


def _px(lat, lon):
    n = TILE * 2 ** Z
    x = (lon + 180.0) / 360.0 * n
    s = math.sin(math.radians(max(-85.0, min(85.0, lat))))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
    return x, y


def _lat(py):
    n = TILE * 2 ** Z
    return math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * py / n))))


def _lon(px):
    return px / (TILE * 2 ** Z) * 360.0 - 180.0


_area_cache = {}


def terrain(lat, lon, size_m, cancel=net.NEVER):
    """heights and slopes on ~CELL_M cells of a web Mercator square round (lat, lon): dict with h, s (deg), cell (m per
    row), x0, y0, k (pixels per cell at zoom Z) and bounds [[s, w], [n, e]]"""
    px_m = EARTH * math.cos(math.radians(lat)) / (TILE * 2 ** Z)
    k = max(1, int(round(CELL_M / px_m)))
    half = int(math.ceil(size_m / 2 / px_m / k)) * k
    cx, cy = _px(lat, lon)
    x0, y0 = int(cx) - half, int(cy) - half
    x1, y1 = x0 + 2 * half, y0 + 2 * half
    key = (x0, y0, x1, y1, k)
    if key in _area_cache:
        return _area_cache[key]
    m = int(math.ceil(4 * SMOOTH_M / px_m)) + 2                     # a border for the smoothing
    tx0, ty0 = (x0 - m) // TILE, (y0 - m) // TILE
    tx1, ty1 = (x1 + m) // TILE, (y1 + m) // TILE
    mos = np.full(((ty1 - ty0 + 1) * TILE, (tx1 - tx0 + 1) * TILE), np.nan)
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            if not 0 <= ty < 2 ** Z:
                continue
            a = _heights(tx % 2 ** Z, ty, cancel)
            if a is not None:
                mos[(ty - ty0) * TILE:(ty - ty0 + 1) * TILE, (tx - tx0) * TILE:(tx - tx0 + 1) * TILE] = a
    r0, c0 = y0 - m - ty0 * TILE, x0 - m - tx0 * TILE
    hp = mos[r0:r0 + 2 * half + 2 * m, c0:c0 + 2 * half + 2 * m]
    if not np.isfinite(hp).any():
        raise ValueError('No elevation here')
    hp = np.where(np.isfinite(hp), hp, np.nanmin(hp))
    # slope per pixel (ground size per row) of the heights smoothed SMOOTH_M
    rows = y0 - m + np.arange(hp.shape[0]) + 0.5
    lat_r = np.array([_lat(r) for r in rows])
    pxr = EARTH * np.cos(np.radians(lat_r)) / (TILE * 2 ** Z)
    hs = dem.gaussian(hp, SMOOTH_M / px_m)
    gy, gx = np.gradient(hs)
    s = np.degrees(np.arctan(np.hypot(gx, gy) / pxr[:, None]))[m:-m, m:-m]
    h = hp[m:-m, m:-m]
    # onto cells of k x k pixels: mean height, mean slope
    n = h.shape[0] // k
    h = h[:n * k, :n * k].reshape(n, k, n, k).mean(axis=(1, 3))
    s = s[:n * k, :n * k].reshape(n, k, n, k).mean(axis=(1, 3))
    cell = pxr[m:m + n * k].reshape(n, k).mean(axis=1) * k
    t = dict(h=h, s=s, cell=cell, x0=x0, y0=y0, k=k,
             bounds=[[_lat(y0 + n * k), _lon(x0)], [_lat(y0), _lon(x0 + n * k)]])
    _area_cache.clear()
    _area_cache[key] = t
    return t


def to_cell(t, lat, lon):
    px, py = _px(lat, lon)
    return int((py - t['y0']) // t['k']), int((px - t['x0']) // t['k'])


def shed(t, base_rc, r):
    """bool grid: the cells that ski back to the base disc under rules r"""
    h, s, cell = t['h'], t['s'], t['cell']
    H, W = h.shape
    hf, sf = h.ravel(), s.ravel()
    cliff = r['cliff_deg']
    cost = np.full(H * W, np.inf)
    r0, c0 = base_rc
    br = r['base_m'] / cell[min(max(r0, 0), H - 1)]
    heap = []
    for rr in range(max(0, int(r0 - br)), min(H, int(r0 + br) + 2)):
        for cc in range(max(0, int(c0 - br)), min(W, int(c0 + br) + 2)):
            if (rr - r0) ** 2 + (cc - c0) ** 2 <= br * br and sf[rr * W + cc] < cliff:
                cost[rr * W + cc] = 0.0
                heap.append((0.0, rr * W + cc))
    heapq.heapify(heap)
    tmin = math.tan(math.radians(r['min_grade_deg']))
    trun = math.tan(math.radians(r['runout_deg']))
    budget = r['runout_m']
    diag = math.sqrt(2)
    while heap:
        kc, v = heapq.heappop(heap)
        if kc > cost[v]:
            continue
        rv, cv = divmod(v, W)
        hv = hf[v]
        cm = cell[rv]
        for dr, dc in NB:
            rr, cc = rv + dr, cv + dc
            if not (0 <= rr < H and 0 <= cc < W):
                continue
            u = rr * W + cc
            if sf[u] >= cliff:
                continue
            dist = cm * (diag if dr and dc else 1.0)
            g = (hf[u] - hv) / dist                 # grade of skiing u -> v
            if g < -0.02:                           # uphill by more than ~1 deg: can't
                continue
            nk = kc
            if g < trun:
                nk += dist                          # gentle: uses run-out allowance
                if g < tmin:
                    nk += dist                      # near flat: poling, counts double
            if nk <= budget and nk < cost[u]:
                cost[u] = nk
                heapq.heappush(heap, (nk, u))
    return np.isfinite(cost).reshape(H, W)


def _edge(m):
    inner = m.copy()
    inner[1:] &= m[:-1]
    inner[:-1] &= m[1:]
    inner[:, 1:] &= m[:, :-1]
    inner[:, :-1] &= m[:, 1:]
    return m & ~inner


def _grow(m):
    g = m.copy()
    g[1:] |= m[:-1]
    g[:-1] |= m[1:]
    g[:, 1:] |= m[:, :-1]
    g[:, :-1] |= m[:, 1:]
    return g


def stats(t, m, base_rc, r):
    """a shed's ground by how steep it is (each cell's own slope): gentle under r's gentle, easy up to ideal low, ideal
    up to ideal high, steep up to cliffs (no cliff is ever in a shed, so the four make the whole)"""
    h, s, cell = t['h'], t['s'], t['cell']
    a = (cell ** 2 / 1e6)[:, None] * np.ones_like(h)
    gentle, lo, hi = r['runout_deg'], r['good_lo'], r['good_hi']
    r0, c0 = base_rc
    return dict(
        area_km2=float(a[m].sum()),
        gentle_km2=float(a[m & (s < gentle)].sum()),
        easy_km2=float(a[m & (s >= gentle) & (s < lo)].sum()),
        ideal_km2=float(a[m & (s >= lo) & (s < hi)].sum()),
        steep_km2=float(a[m & (s >= hi)].sum()),
        base_elev=float(h[r0, c0]), top_elev=float(h[m].max()) if m.any() else float(h[r0, c0]),
        vertical=float(h[m].max() - h[r0, c0]) if m.any() else 0.0,
        at_edge=bool(m[0].any() or m[-1].any() or m[:, 0].any() or m[:, -1].any()))


def picture(t, sheds, colors=True, scale=3):
    """RGBA PNG data URL: outside every shed dimmed, inside coloured by slope (colors) or clear, each shed's outline in
    its colour, and red where a cliff cut it"""
    s = t['s']
    H, W = s.shape
    img = np.zeros((H, W, 4), np.uint8)
    img[..., 3] = 120                               # dim
    union = np.zeros((H, W), bool)
    for m in sheds:
        union |= m
    img[union, 3] = 0
    if colors:
        band = np.searchsorted(BAND_EDGES, s, side='right')         # 0: under 2 deg, left clear
        tint = union & (band > 0)
        img[tint, :3] = BAND_COLORS[band[tint]]
        img[tint, 3] = BAND_ALPHA
    cliff_next = _grow(s >= t['cliff_deg'])          # an outline cell next to a cliff: cut by the cliff
    for i, m in enumerate(sheds):
        e = _edge(m)
        img[e, :3] = COLORS[i % len(COLORS)]
        img[e, 3] = 255
        ce = e & cliff_next
        img[ce, :3] = CLIFF_EDGE
        img[ce, 3] = 255
    im = Image.fromarray(img, 'RGBA').resize((W * scale, H * scale), Image.NEAREST)
    buf = io.BytesIO()
    im.save(buf, 'PNG', optimize=False)
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')


def rules(params):
    r = dict(DEFAULTS)
    for k, (lo, hi) in LIMITS.items():
        try:
            v = float((params or {}).get(k, r[k]))
        except (TypeError, ValueError):
            continue
        if math.isfinite(v):
            r[k] = min(hi, max(lo, v))
    return r


def run(params):
    """params: bases [[lat, lon], ...] (1-3) and the rules (DEFAULTS' keys). -> dict for the page"""
    bases = [(float(a), float(b)) for a, b in (params.get('bases') or [])][:3]
    if not bases:
        raise ValueError('Put a base camp on the map first')
    r = rules(params)
    lat = sum(b[0] for b in bases) / len(bases)
    lon = sum(b[1] for b in bases) / len(bases)
    t = terrain(lat, lon, r['size_km'] * 1000.0)
    t['cliff_deg'] = r['cliff_deg']
    H, W = t['h'].shape
    out, sheds = [], []
    for la, lo in bases:
        rc = to_cell(t, la, lo)
        if not (0 <= rc[0] < H and 0 <= rc[1] < W):
            out.append(dict(outside=True))
            sheds.append(np.zeros((H, W), bool))
            continue
        m = shed(t, rc, r)
        sheds.append(m)
        out.append(stats(t, m, rc, r))
    union = np.logical_or.reduce(sheds)
    s = t['s']
    a = (t['cell'] ** 2 / 1e6)[:, None] * np.ones_like(s)
    together = dict(ideal_km2=float(a[union & (s >= r['good_lo']) & (s < r['good_hi'])].sum()),
                    area_km2=float(a[union].sum()))
    return dict(image=picture(t, sheds, colors=params.get('colors', True) is not False), bounds=t['bounds'], bases=out,
                together=together, rules=r, cell_m=float(t['cell'].mean()))


# ---------------------------------------------------------------- the page's calls

def register():
    """add the page's calls to the app's API (api.Api), wrapped like its own: {'ok': True, ...} or an error message"""
    from . import api

    def skished_defaults(self):
        return dict(rules=DEFAULTS, limits=LIMITS)

    def skished(self, params):
        try:
            return run(params or {})
        except ValueError as e:
            raise api.UserError(str(e))

    for fn in (skished_defaults, skished):
        setattr(api.Api, fn.__name__, api.Api._safe(fn))


register()
