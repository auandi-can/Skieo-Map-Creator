"""Drive the real window through the slope view of the 3D terrain and save a screenshot after every step (dev tool).

usage: python tests/ui_drive_slope3d.py <out dir>
  Revelstoke loaded, the 3D view opened, Slope on (its key), the Height slider at 1, then 3 (the colours and the
  key stay as they are: real slopes), Terrain (the key goes), Slope again, closed and opened again (back on Terrain). Uses ui_drive.py's
  window, screenshots and helpers; prints the view's state and the key's numbers after each step.
  Set LOCALAPPDATA to a scratch folder to keep the test away from a creator that is running for real.
"""
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.argv = [sys.argv[0], sys.argv[1] if len(sys.argv) > 1 else 'ui_shots_slope3d', 'slope3d']
import ui_drive  # noqa: E402
from ui_drive import js, shot, wait_js  # noqa: E402

STATE = ("JSON.stringify(Object.assign(slope3d.state(), { map: (function (R) { return R && Object.keys(R.tex)"
         ".find(function (k) { return R.tex[k] && R.tex[k] === R.mesh.material.map; }); })(terrain3d.view()) }))")
KEY = ("JSON.stringify(Array.from(document.querySelectorAll('#v3dSlopeKey .s3-n')).map(function (e) { return e.textContent; }))")


def step(win, name):
    print('%-14s->' % name, js(win, STATE), flush=True)
    if js(win, "slope3d.state().key"):
        print('   key (share per band)', js(win, KEY), flush=True)


def height(win, v):
    js(win, "var i = document.getElementById('v3dExag'); i.value = %s; i.dispatchEvent(new Event('input'));" % v)
    time.sleep(1)


def drive(win):
    wait_js(win, "document.getElementById('ver').textContent.length > 0", 60)
    js(win, "window.__errs = []; window.addEventListener('error', function (e) { window.__errs.push(String(e.message)); });"
            "window.addEventListener('unhandledrejection', function (e) { window.__errs.push(String(e.reason)); });")
    wait_js(win, "slope3d.state().ready", 30)
    js(win, "document.getElementById('q').value = 'Revelstoke Mountain Resort'; doSearch();")
    wait_js(win, "document.querySelectorAll('.row[data-i]').length > 0", 30)
    js(win, "pickResult(0)")
    time.sleep(2)
    for _ in range(3):                     # the button may still be busy just after the pick
        wait_js(win, "!document.getElementById('loadBtn').disabled", 30)
        js(win, "document.getElementById('loadBtn').click()")
        if wait_js(win, "!!S.preview", 200):
            break
        print('no terrain yet; errors', js(win, "JSON.stringify(window.__errs)"),
              js(win, "document.getElementById('jobBox') && document.getElementById('jobBox').textContent"), flush=True)
        shot('d0_not_loaded')
    time.sleep(2)
    js(win, "document.getElementById('photo').click()")
    wait_js(win, "!!terrain3d.view() && document.getElementById('v3dLoading').classList.contains('hidden')", 90)
    time.sleep(2)
    step(win, '3D open')
    shot('d1_terrain')
    print('slope drawn in %s ms' % js(win, "(function () { var t = performance.now(); "
                                           "document.getElementById('v3dSlopeBtn').click(); return Math.round(performance.now() - t); })()"),
          flush=True)
    time.sleep(1.5)
    step(win, 'slope 1.5x')
    shot('d2_slope_15')
    before = js(win, KEY), js(win, "slope3d.state().drawn")
    height(win, 1)
    step(win, 'slope 1x')
    shot('d3_slope_1')
    height(win, 3)
    step(win, 'slope 3x')
    shot('d4_slope_3')
    after = js(win, KEY), js(win, "slope3d.state().drawn")
    print('slider left the key and the colours alone:', before == after, before[1], after[1], flush=True)
    js(win, "document.querySelector('[data-tex=\"terrain\"]').click()")
    time.sleep(1)
    step(win, 'terrain')
    shot('d5_terrain_3')
    js(win, "document.getElementById('v3dSlopeBtn').click()")
    time.sleep(1)
    step(win, 'slope again')
    js(win, "document.getElementById('v3dClose').click()")
    time.sleep(1)
    js(win, "document.getElementById('photo').click()")
    wait_js(win, "!!terrain3d.view() && document.getElementById('v3dLoading').classList.contains('hidden')", 90)
    time.sleep(2)
    step(win, 'reopened')
    js(win, "document.getElementById('v3dSlopeBtn').click()")
    time.sleep(1.5)
    step(win, 'slope, reopen')
    shot('d6_reopened_slope')
    js(win, "document.getElementById('v3dClose').click()")
    print('errors', js(win, "JSON.stringify(window.__errs || [])"), flush=True)
    time.sleep(0.5)
    win.destroy()


if __name__ == '__main__':
    ui_drive.drive = drive                 # ui_drive.main() starts the window with its module's drive()
    ui_drive.main()
