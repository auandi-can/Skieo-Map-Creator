"""Drive the real window through the slope angle layer and save a screenshot after every step (dev tool).

usage: python tests/ui_drive_slope.py <out dir>
  On while zoomed out (the "zoom in" note), browsing (live tiles), Jackson Hole loaded (the square's own overlay), the
  square moved, the colour schemes ('Auto' at Chamonix and St Anton, Japan picked), the map key hidden and shown, fully
  opaque, off. Uses ui_drive.py's window, screenshots and helpers; prints the layer's state after each step.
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
    js(win, "moveSquare(S.sq.lat + 0.02, S.sq.lon + 0.02)")
    time.sleep(0.8)
    step(win, 'square moved')
    js(win, "map.setView([45.93, 6.88], 12)")                  # Chamonix: France's green, blue, red, black
    time.sleep(6)
    step(win, 'Chamonix')
    print('auto option', js(win, "document.getElementById('slopeScheme').options[0].textContent"), flush=True)
    shot('s4_chamonix')
    js(win, "map.setView([47.13, 10.27], 12)")                 # St Anton: Europe's blue, red, black
    time.sleep(6)
    step(win, 'St Anton')
    shot('s5_stanton')
    js(win, "var s = document.getElementById('slopeScheme'); s.value = 'jp'; s.onchange();")
    time.sleep(3)
    step(win, 'picked Japan')
    js(win, "var s = document.getElementById('slopeScheme'); s.value = 'auto'; s.onchange();")
    js(win, "map.setView([43.60, -110.85], 13)")
    time.sleep(3)
    js(win, "document.getElementById('slopeHide').click()")
    time.sleep(0.5)
    print('key hidden    ', js(win, "[document.getElementById('slopeLegend').classList.contains('hidden'), "
                                    "document.getElementById('slopeKeyBtn').classList.contains('hidden')]"), flush=True)
    shot('s6_key_hidden')
    js(win, "document.getElementById('slopeKeyBtn').click()")
    js(win, "var o = document.getElementById('slopeOp'); o.value = 1; o.oninput(); o.onchange();")
    time.sleep(1)
    step(win, 'opaque')
    shot('s7_opaque')
    js(win, "document.getElementById('slopeBtn').click()")
    step(win, 'off')
    print('errors', js(win, "JSON.stringify(window.__errs || [])"), flush=True)
    time.sleep(0.5)
    win.destroy()


if __name__ == '__main__':
    ui_drive.drive = drive                 # ui_drive.main() starts the window with its module's drive()
    ui_drive.main()
