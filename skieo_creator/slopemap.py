"""Slope angle, coloured in bands: the live map layer (tiles worked out while the map is browsed) and the loaded
terrain's own overlay.

Bands of 5 degrees from 2 (under 2 counts as flat and stays clear) to 55, where snow may not hold. Their colours come in
schemes, one per region's trail colours (data/slope_schemes.json: North America's green, blue, black, Europe's blue,
red, black, ...); the page picks one (by where the map is, or as chosen in the legend) and sets how see-through the
layers are (the legend's slider). The colours are solid.

The slope is measured across about SMOOTH_M of ground (the heights smoothed that much first), whatever the zoom or the
data: a skier feels the slope over tens of metres, not the bumps of 1 m lidar, and the ~30 m worldwide data is noisy on
steep ground (radar speckle, stripes) where finer national data lies next to it. So every zoom shows the same picture,
only larger, tiles from different data match, and the loaded square's overlay lines up with the live layer around it.

Live tiles come from Mapterhorn's elevation tiles, which the app already loads terrain from (`dem_sources.Mapterhorn`):
zoom 12 covers the whole world (Copernicus, ~30 m), zoom 13 to 15 only where it has a country's own model (lidar, 1 to
10 m), so each tile uses the finest one there is. The loaded terrain's overlay is worked out from the 2017 x 2017 grid
the map is built from, whatever the source.

Self-contained: besides its own files (web/slope.js, which loads web/slope.css; data/slope_schemes.json), the app only
gains one line in api.py (importing this module) and one in index.html (the script). Imported, it adds its tile
layers to the local tile server and serves them itself (_serve_tiles), and adds the page's calls and its settings to
the app's API (_add_calls)."""
import base64
import functools
import io
import json
import logging
import math
import threading
import time
from collections import OrderedDict

import numpy as np
from PIL import Image

from . import dem, net, paths, server

log = logging.getLogger(__name__)

SETTING_KEYS = ('slope', 'slope_opacity', 'slope_scheme', 'slope_key_hidden')   # kept with the app's settings (api.py)
SMOOTH_M = 20.0            # metres: the gaussian the heights are smoothed with before the slope is measured


# (lowest degrees, label): the same in every colour scheme; the first band (flat) is always clear
BANDS = [
    (0, '<2°'),
    (2, '2–4°'), (5, '5–9°'), (10, '10–14°'),
    (15, '15–19°'), (20, '20–24°'),
    (25, '25–29°'), (30, '30–34°'), (35, '35–39°'), (40, '40–44°'), (45, '45–54°'),
    (55, '≥55°'),
]
HINTS = {0: 'Flat: left clear', 55: 'Snow may not hold this steep'}     # the keys show them on hover
EDGES = np.array([b[0] for b in BANDS[1:]])


def _load_schemes():
    cfg = json.loads(paths.resource('data', 'slope_schemes.json').read_text(encoding='utf-8'))
    for sc in cfg['schemes']:
        if len(sc['colors']) != len(BANDS) - 1:
            raise ValueError('slope scheme %s: %d colours for %d bands' % (sc['id'], len(sc['colors']), len(BANDS) - 1))
        sc['rgb'] = [(0, 0, 0)] + [tuple(int(c[i:i + 2], 16) for i in (0, 2, 4)) for c in sc['colors']]
    return cfg


CONFIG = _load_schemes()
SCHEMES = {sc['id']: sc for sc in CONFIG['schemes']}
DEFAULT = CONFIG['default']
TILE_VERSION = 4           # up by one when the bands or the tiles change: the tiles kept on disk are made again

URL = 'https://tiles.mapterhorn.com/{z}/{x}/{y}.webp'      # 512 px tiles, Terrarium-encoded heights
SRC = 'mapterhorn'                                          # its tiles share the terrain loader's disk cache
MIN_Z = 10                 # coarser than this, a pixel averages hundreds of metres and every slope comes out too gentle
WORLD_Z = 12               # Mapterhorn's finest zoom everywhere
MAX_Z = 15                 # finest worked out; the map enlarges these when zoomed in further
EARTH = 40075016.686
_missing = set()           # (z, x, y) Mapterhorn doesn't have (finer than WORLD_Z outside national data)
_decoded = OrderedDict()   # (z, x, y) -> heights: the last tiles decoded (a tile is a neighbour of eight others)
DECODED_KEEP = 64
_lock = threading.Lock()


def legend(scheme):
    return [dict(min=lo, color='#%02x%02x%02x' % rgb, label=label, hint=HINTS.get(lo, ''))
            for (lo, label), rgb in zip(BANDS, SCHEMES[scheme]['rgb'])]


def for_page():
    """the schemes and the regions 'Automatic' picks them in"""
    return dict(default=DEFAULT, regions=CONFIG['regions'],
                schemes=[dict(id=sc['id'], name=sc['name'], short=sc.get('short', sc['name']), legend=legend(sc['id']))
                         for sc in CONFIG['schemes']])


def classes(s):
    """slope degrees -> band index (uint8)"""
    return np.searchsorted(EDGES, s, side='right').astype(np.uint8)


def to_image(idx, scheme):
    """band index grid -> palette image in the scheme's colours, the flat band clear"""
    img = Image.fromarray(idx, 'P')
    pal = []
    for rgb in SCHEMES[scheme]['rgb']:
        pal += rgb
    img.putpalette(pal)
    img.info['transparency'] = bytes([0] + [255] * (len(BANDS) - 1))
    return img


def png(img):
    b = io.BytesIO()
    img.save(b, 'PNG', optimize=True)
    return b.getvalue()


CLEAR = png(to_image(np.zeros((256, 256), np.uint8), DEFAULT))


# ---------------------------------------------------------------- the loaded terrain

def slope_deg(d, size_m):
    """degrees, per cell of the metres grid d covering size_m across"""
    d = np.asarray(d, np.float64)
    gy, gx = np.gradient(d, size_m / (d.shape[0] - 1))
    return np.degrees(np.arctan(np.hypot(gx, gy)))


def render(d, size_m, step=2):
    """the loaded terrain's overlay, as a PNG in every scheme ({id: Image}): every `step`th cell of the grid, the
    heights smoothed over SMOOTH_M as the tiles"""
    d = np.asarray(d, np.float64)[::step, ::step]
    d = dem.gaussian(d, SMOOTH_M / (size_m / (d.shape[0] - 1)))
    idx = classes(slope_deg(d, size_m))
    return {sid: to_image(idx, sid) for sid in SCHEMES}


# ---------------------------------------------------------------- live map tiles

def _heights(z, x, y, cancel):
    """metres of one Mapterhorn tile (512 px), or None where it has none"""
    key = (z, x, y)
    with _lock:
        if key in _missing:
            return None
        if key in _decoded:
            _decoded.move_to_end(key)
            return _decoded[key]
    data = dem.cached_get(SRC, URL.format(z=z, x=x, y=y), cancel, timeout=30, retries=1, per_host=8, not_found_ok=True)
    if data is None:
        with _lock:
            _missing.add(key)
        return None
    with Image.open(io.BytesIO(data)) as im:
        a = np.asarray(im.convert('RGB')).astype(np.float64)
    h = a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768
    with _lock:
        _decoded[key] = h
        while len(_decoded) > DECODED_KEEP:
            _decoded.popitem(last=False)
    return h


def _source(z, x, y, cancel):
    """the finest Mapterhorn tile holding display tile (z, x, y): (heights, its zoom, its x, its y)"""
    for zs in range(min(z, MAX_Z), min(z, WORLD_Z) - 1, -1):
        sx, sy = x >> (z - zs), y >> (z - zs)
        h = _heights(zs, sx, sy, cancel)
        if h is not None:
            return h, zs, sx, sy
    return None, 0, 0, 0


def _padded(h, zs, sx, sy, m, cancel):
    """tile h with a border of m pixels from its neighbours at the same zoom (its own edge where one is missing)"""
    n = h.shape[0]
    out = np.pad(h, m, mode='edge')
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            if dx == dy == 0:
                continue
            nb = _heights(zs, (sx + dx) % 2 ** zs, sy + dy, cancel) if 0 <= sy + dy < 2 ** zs else None
            if nb is None:
                continue
            rs = slice(n - m, n) if dy < 0 else slice(0, n) if dy == 0 else slice(0, m)
            cs = slice(n - m, n) if dx < 0 else slice(0, n) if dx == 0 else slice(0, m)
            r0 = 0 if dy < 0 else m if dy == 0 else m + n
            c0 = 0 if dx < 0 else m if dx == 0 else m + n
            out[r0:r0 + (rs.stop - rs.start), c0:c0 + (cs.stop - cs.start)] = nb[rs, cs]
    return out


def tile(z, x, y, scheme=DEFAULT, cancel=net.NEVER):
    """PNG bytes of the slope tile (256 px, web Mercator) z/x/y; a clear tile where there is nothing to show"""
    if z < MIN_Z:
        return CLEAR
    h, zs, sx, sy = _source(z, x, y, cancel)
    if h is None:
        return CLEAR
    n = h.shape[0]
    # ground size of a pixel on each row (web Mercator: the same east-west and north-south, shrinking with cos(lat))
    lat_c = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (sy + 0.5) / 2 ** zs))))
    sigma = SMOOTH_M / (EARTH * math.cos(math.radians(lat_c)) / (n * 2 ** zs))     # pixels
    m = int(math.ceil(4 * sigma)) + 2
    hp = dem.gaussian(_padded(h, zs, sx, sy, m, cancel), sigma)
    rows = (sy * n - m + np.arange(n + 2 * m) + 0.5) / (n * 2 ** zs)
    lat = np.degrees(np.arctan(np.sinh(math.pi * (1 - 2 * rows))))
    px = EARTH * np.cos(np.radians(lat)) / (n * 2 ** zs)
    gy, gx = np.gradient(hp)
    s = np.degrees(np.arctan(np.hypot(gx, gy) / px[:, None]))[m:m + n, m:m + n]
    k = z - zs                                     # the display tile is this many zooms finer than its source
    part = n >> k
    r0, c0 = (y - (sy << k)) * part, (x - (sx << k)) * part
    idx = classes(s[r0:r0 + part, c0:c0 + part])
    return png(to_image(idx, scheme).resize((256, 256), Image.NEAREST))


# ---------------------------------------------------------------- the tile server's layers

def _serve_tiles():
    """one tile layer per colour scheme in the local tile server (server.py): slope-na, slope-eu, ...; the page asks for
    /tile/slope-<scheme>/z/x/y.png. The server's tile() downloads its layers; these are made here instead, so it is
    wrapped: a slope layer's tile is read from or made into its own cache folder (made again when TILE_VERSION goes
    up), every other layer goes to the server's own tile()."""
    for sid in SCHEMES:
        server.LAYERS['slope-' + sid] = dict(render=functools.partial(tile, scheme=sid), max_zoom=MAX_Z,
                                             folder='slope%d-%s' % (TILE_VERSION, sid))
    download = server.tile

    def serve(layer, z, x, y):
        spec = server.LAYERS[layer]
        if 'render' not in spec:
            return download(layer, z, x, y)
        if not (0 <= z <= spec['max_zoom'] and 0 <= x < 2 ** z and 0 <= y < 2 ** z):
            return None
        f = paths.TILES / spec['folder'] / str(z) / str(x) / ('%d.png' % y)
        if f.is_file() and time.time() - f.stat().st_mtime < server.TILE_DAYS * 86400:
            return f.read_bytes()
        stale = f.read_bytes() if f.is_file() else None          # stale beats nothing when offline
        try:
            data = spec['render'](z, x, y, cancel=net.NEVER)
        except (net.Cancelled, net.NetError) as e:
            log.warning('slope tile %s/%d/%d/%d: %s', layer, z, x, y, e)
            return stale
        paths.atomic_write(f, data)
        return data

    server.tile = serve


def _add_calls():
    """the page's calls on the app's API (api.Api), wrapped like its own ({'ok': True, ...} or an error message), and
    the layer's settings among the ones the app keeps"""
    from . import api
    api.SETTING_KEYS = tuple(api.SETTING_KEYS) + tuple(k for k in SETTING_KEYS if k not in api.SETTING_KEYS)

    def slope_init(self):
        """the colour schemes and the layer's saved settings"""
        return dict(config=for_page(), settings={k: self._settings.get(k) for k in SETTING_KEYS})

    def slope_overlay(self):
        """the loaded square's overlay in every scheme (PNG data URLs), with the square it is for"""
        pv = self._preview
        if not pv:
            return dict(loaded=False)
        size_m = pv['size_km'] * 1000.0
        imgs = {}
        for sid, img in render(pv['dem'], size_m).items():
            b = io.BytesIO()
            img.save(b, 'PNG')
            imgs[sid] = 'data:image/png;base64,' + base64.b64encode(b.getvalue()).decode('ascii')
        return dict(loaded=True, lat=pv['lat'], lon=pv['lon'], size_km=pv['size_km'], images=imgs)

    for fn in (slope_init, slope_overlay):
        setattr(api.Api, fn.__name__, api.Api._safe(fn))


_serve_tiles()
_add_calls()
