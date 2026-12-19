"""Drive the real window through the slope angle layer and save a screenshot after every step (dev tool).

usage: python tests/ui_drive_slope.py <out dir>
  On while zoomed out (the "zoom in" note), browsing (live tiles), Jackson Hole loaded (the square's own overlay) and
  its real trails and lifts (drawn over the colours), the square moved, the Colors menu ('Auto' at Chamonix and St
  Anton, Japan picked, a click on the map closing it), the opacity at 0, 42 and 100 %, the map key hidden and shown,
  off. Uses ui_drive.py's window, screenshots and helpers; prints the layer's state after each step.
  Set LOCALAPPDATA to a scratch folder to keep the test away from a creator that is running for real.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.argv = [sys.argv[0], sys.argv[1] if len(sys.argv) > 1 else 'ui_shots_slope', 'slope']
import ui_drive  # noqa: E402
from ui_drive import js, shot, wait_js  # noqa: E402

STATE = "JSON.stringify(Slope.state())"
BUTTON = "document.getElementById('slopeColors').innerText.replace(/\\n/g, ' / ')"     # "Colors / Auto"


def step(win, name):
    print('%-14s->' % name, js(win, STATE), flush=True)


def drive(win):
    wait_js(win, "document.getElementById('ver').textContent.length > 0", 60)
    js(win, "window.__errs = []; window.addEventListener('error', function (e) { window.__errs.push(String(e.message)); });")
    time.sleep(3)
    js(win, "map.setView([43.59, -110.86], 8)")
    js(win, "document.getElementById('slopeBtn').click()")
    time.sleep(1)
    step(win, 'on, zoomed out')
    print('zoom note shown', js(win, "!document.querySelector('#slopeLegend .sl-note').classList.contains('hidden')"), flush=True)
    shot('s1_far')
    js(win, "map.setView([43.60, -110.87], 12)")
    time.sleep(6)
    step(win, 'browsing')
    shot('s2_browse')
    js(win, "document.getElementById('q').value = 'Jackson Hole Mountain Resort'; doSearch();")
    wait_js(win, "document.querySelectorAll('.row[data-i]').length > 0", 30)
    js(win, "pickResult(0)")
    time.sleep(2)
    js(win, "document.getElementById('loadBtn').click()")
    wait_js(win, "!!S.preview", 300)
    time.sleep(3)
    step(win, 'loaded')
    shot('s3_loaded')
    js(win, "(function (i) { i.checked = true; i.dispatchEvent(new Event('change')); })(document.getElementById('osm'))")
    time.sleep(1.5)
    wait_js(win, "!!S.osm || !(S.job && S.job.state === 'running')", 400)
    time.sleep(2.5)
    print('trails        ', js(win, "JSON.stringify(Slope.state().trails)"), flush=True)
    print('trail tooltip ', js(win, "(function () { var p = map.getPane('trailsTop').querySelector('path.leaflet-interactive'), "
                                    "b = p.getBoundingClientRect(), o = { bubbles: true, clientX: b.left + b.width / 2, "
                                    "clientY: b.top + b.height / 2 }; p.dispatchEvent(new MouseEvent('mouseover', o)); "
                                    "p.dispatchEvent(new MouseEvent('mousemove', o)); var t = document.querySelector("
                                    "'.leaflet-tooltip-pane .leaflet-tooltip:not(.sq-label)'); return JSON.stringify([getComputedStyle(p)"
                                    ".pointerEvents, t ? t.textContent : null]); })()"), flush=True)
    js(win, "map.getPane('trailsTop').querySelector('path.leaflet-interactive').dispatchEvent(new MouseEvent('mouseout', "
            "{ bubbles: true })); 0")
    js(win, "map.setView([43.595, -110.845], 14); 0")                         # a close look: lifts and trails on top
    time.sleep(4)
    shot('s3b_trails')
    js(win, "(function (i) { i.checked = false; i.dispatchEvent(new Event('change')); })(document.getElementById('osm'))")
    js(win, "map.fitBounds(square.getBounds()); 0")
    time.sleep(1)
    js(win, "moveSquare(S.sq.lat + 0.02, S.sq.lon + 0.02)")
    time.sleep(0.8)
    step(win, 'square moved')
    js(win, "map.setView([45.93, 6.88], 12)")                  # Chamonix: France's green, blue, red, black
    time.sleep(6)
    step(win, 'Chamonix')
    print('colors button ', js(win, BUTTON), flush=True)
    js(win, "document.getElementById('slopeColors').click()")
    time.sleep(0.5)
    print('menu          ', js(win, "JSON.stringify([...document.querySelectorAll('#slopeMenu button')].map("
                                    "(b) => (b.classList.contains('on') ? '* ' : '') + b.innerText.replace(/\\n/g, ' / ')))"),
          flush=True)
    shot('s4_chamonix_menu')
    js(win, "document.getElementById('map').dispatchEvent(new PointerEvent('pointerdown', {bubbles: true}))")
    print('menu closed by a click on the map', js(win, "!Slope.state().menu"), flush=True)
    js(win, "map.setView([47.13, 10.27], 12)")                 # St Anton: Europe's blue, red, black
    time.sleep(6)
    step(win, 'St Anton')
    shot('s5_stanton')
    js(win, "document.getElementById('slopeColors').click(); document.querySelector('#slopeMenu [data-s=jp]').click()")
    time.sleep(3)
    step(win, 'picked Japan')
    print('colors button ', js(win, BUTTON), flush=True)
    shot('s5b_japan')
    js(win, "document.getElementById('slopeColors').click(); document.querySelector('#slopeMenu [data-s=auto]').click()")
    js(win, "map.setView([43.60, -110.85], 13)")
    time.sleep(3)
    print('colors button ', js(win, BUTTON), flush=True)
    print('key size      ', js(win, "JSON.stringify(['slopeLegend', 'slopeColors'].map((id) => { "
                                    "const r = document.getElementById(id).getBoundingClientRect(); "
                                    "return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]; }))"),
          flush=True)
    js(win, "var o = document.getElementById('slopeOp'); o.value = 0; o.oninput();")
    print('opacity 0     ', js(win, "document.getElementById('slopeOpOut').textContent"), js(win, STATE), flush=True)
    js(win, "var o = document.getElementById('slopeOp'); o.value = 42; o.oninput(); o.onchange();")
    print('opacity 42    ', js(win, "document.getElementById('slopeOpOut').textContent"), flush=True)
    time.sleep(1)
    shot('s5c_opacity42')
    js(win, "document.getElementById('slopeHide').click()")
    time.sleep(0.5)
    print('key hidden    ', js(win, "[document.getElementById('slopeLegend').classList.contains('hidden'), "
                                    "document.getElementById('slopeKeyBtn').classList.contains('hidden')]"), flush=True)
    shot('s6_key_hidden')
    js(win, "document.getElementById('slopeKeyBtn').click()")
    js(win, "var o = document.getElementById('slopeOp'); o.value = 100; o.oninput(); o.onchange();")
    time.sleep(1)
    step(win, 'opaque')
    print('opacity 100   ', js(win, "document.getElementById('slopeOpOut').textContent"), flush=True)
    shot('s7_opaque')
    js(win, "document.getElementById('slopeBtn').click()")
    step(win, 'off')
    print('errors', js(win, "JSON.stringify(window.__errs || [])"), flush=True)
    time.sleep(0.5)
    win.destroy()


if __name__ == '__main__':
    ui_drive.drive = drive                 # ui_drive.main() starts the window with its module's drive()
    ui_drive.main()
