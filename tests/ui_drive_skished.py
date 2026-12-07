"""Drive the real window through the ski-shed test tool and save a screenshot after every step (dev tool).

usage: python tests/ui_drive_skished.py <out dir>
  Whistler: a shift-click at Whistler Village (the tool off: it switches on), a second at Creekside, the cliff
  rule raised to 45 deg, the run-out allowance cut to 200 m, the first base dragged up the valley, the second removed,
  off. Uses ui_drive.py's window, screenshots and helpers; prints the tool's numbers after each step.
  Set LOCALAPPDATA to a scratch folder to keep the test away from a creator that is running for real.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.argv = [sys.argv[0], sys.argv[1] if len(sys.argv) > 1 else 'ui_shots_skished', 'skished']
import ui_drive  # noqa: E402
from ui_drive import js, shot, wait_js  # noqa: E402

STATE = ("JSON.stringify((function (s) { return { on: s.on, bases: s.bases.length, busy: s.busy, "
         "good: s.last && s.last.bases.map(function (b) { return b.good_km2 && +b.good_km2.toFixed(1); }), "
         "vert: s.last && s.last.bases.map(function (b) { return Math.round(b.vertical); }), "
         "together: s.last && +s.last.together.good_km2.toFixed(1) }; })(SkiShed.state()))")


def settle(win):
    time.sleep(0.3)
    wait_js(win, "!SkiShed.state().busy", 120)
    time.sleep(0.8)


def step(win, name):
    print('%-16s->' % name, js(win, STATE), flush=True)


def click(win, lat, lon, shift=False):
    """a real click (pointer and mouse events through Leaflet, box zoom and all) on the map at lat, lon"""
    js(win, "var p = map.latLngToContainerPoint([%s, %s]), r = map.getContainer().getBoundingClientRect(),"
            " o = { bubbles: true, cancelable: true, clientX: r.left + p.x, clientY: r.top + p.y, shiftKey: %s, button: 0 },"
            " t = document.elementFromPoint(o.clientX, o.clientY);"
            " ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'].forEach(function (n) {"
            " t.dispatchEvent(n.indexOf('pointer') === 0 ? new PointerEvent(n, o) : new MouseEvent(n, o)); }); 0"
            % (lat, lon, 'true' if shift else 'false'))


def slider(win, key, value):
    js(win, "var i = document.getElementById('sh_%s'); i.value = %s; i.oninput(); i.onchange();" % (key, value))
    settle(win)


def drive(win):
    wait_js(win, "document.getElementById('ver').textContent.length > 0", 60)
    js(win, "window.__errs = []; window.addEventListener('error', function (e) { window.__errs.push(String(e.message)); });")
    time.sleep(3)
    js(win, "map.setView([50.09, -122.93], 12.5)")
    time.sleep(3)
    step(win, 'off at start')
    sq = js(win, "JSON.stringify([S.sq.lat, S.sq.lon])")
    # a shift-click at Whistler Village, the tool still off: it switches the tool on and puts the base there; the
    # square stays put
    click(win, 50.1135, -122.9545, shift=True)
    settle(win)
    step(win, 'shift-click')
    print('square kept   ', js(win, "JSON.stringify([S.sq.lat, S.sq.lon])") == sq, flush=True)
    shot('k1_shift')
    js(win, "document.getElementById('shedBtn').click()")                         # off and on again: bases kept
    js(win, "document.getElementById('shedBtn').click()")
    time.sleep(0.5)
    step(win, 'village')
    print('square kept   ', js(win, "JSON.stringify([S.sq.lat, S.sq.lon])") == sq, flush=True)
    shot('k2_village')
    click(win, 50.0935, -122.988)                                                 # Creekside: a plain click, tool on
    settle(win)
    step(win, '+ creekside')
    print('square kept   ', js(win, "JSON.stringify([S.sq.lat, S.sq.lon])") == sq, flush=True)
    shot('k3_two')
    slider(win, 'cliff_deg', 45)
    step(win, 'cliff 45')
    shot('k4_cliff45')
    slider(win, 'runout_m', 200)
    step(win, 'run-out 200')
    shot('k5_runout200')
    js(win, "document.getElementById('shedReset').click()")
    time.sleep(0.5)
    settle(win)
    step(win, 'rules reset')
    js(win, "var m = Object.values(map._layers).filter(function (l) { return l instanceof L.Marker && l.options.title "
            "&& l.options.title.indexOf('Base camp') === 0; })[0]; m.setLatLng([50.098, -122.935]); m.fire('dragend');")
    settle(win)
    step(win, 'base 1 dragged')
    shot('k6_dragged')
    js(win, "var m = Object.values(map._layers).filter(function (l) { return l instanceof L.Marker && l.options.title "
            "&& l.options.title.indexOf('Base camp') === 0; }); m[m.length - 1].fire('contextmenu');")
    settle(win)
    step(win, 'one removed')
    js(win, "var c = document.getElementById('shedColors'); c.checked = false; c.onchange();")
    settle(win)
    shot('k7_no_colours')
    js(win, "var c = document.getElementById('shedColors'); c.checked = true; c.onchange();")
    settle(win)
    js(win, "document.getElementById('shedBtn').click()")
    time.sleep(0.5)
    step(win, 'off')
    click(win, 50.10, -122.90)                                                    # tool off: a click moves the square
    time.sleep(1)
    print('square moved  ', js(win, "JSON.stringify([+S.sq.lat.toFixed(3), +S.sq.lon.toFixed(3)])"),
          'bases', js(win, "SkiShed.state().bases.length"), flush=True)
    shot('k8_off')
    print('errors', js(win, "JSON.stringify(window.__errs || [])"), flush=True)
    time.sleep(0.5)
    win.destroy()


if __name__ == '__main__':
    ui_drive.drive = drive                 # ui_drive.main() starts the window with its module's drive()
    ui_drive.main()
