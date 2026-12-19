# What this branch adds

Three tools for finding mountains that play well in Ski-E-O!, added to oofbyte's Ski-E-O Map Creator **1.12.0**.
The maps it builds are the same as 1.12.0's: the tools only help you choose where to make one.

| Tool | Where | What it does |
|---|---|---|
| **Slope angle layer** | "Slope angle" button over the map | Colors the map by how steep the ground is, in the trail colors of the region |
| **Ski-shed** (testing) | "Ski-shed" button, right end of the map | Shows all the ground that skis back to a base camp you put on the map |
| **3D slope view** | Explore in 3D, "Slope" | The same slope colors on the 3D model of the loaded terrain |

This is an unofficial branch, not made or endorsed by oofbyte or by the developers of Ski-E-O!.

## The tools

### Slope angle layer
- Colors the map in 12 bands of steepness: under 2° (left clear), 2–4°, 5–9°, 10–14° and so on up to 45–54°, then
  55° and steeper (where snow may not hold).
- The colors follow the region's trail ratings. **Auto** picks them from where the map is: North America and Oceania
  (green, blue, black), Europe (blue, red, black), France, Spain and Scandinavia (green, blue, red, black), or Japan
  (green, red, black). The **Colors** button under the key picks one by hand.
- The key runs down the left edge of the map, under the zoom buttons, with an opacity slider (0–100%) beside it.
  ✕ hides the key and leaves the colors on the map.
- While you browse, the colors are worked out from elevation tiles as the map needs them (from zoom 10). Over the
  loaded square, they come from the same heights the map will be built from.
- The square's red edge and the real trails and lifts are drawn above the colors, so they stay visible at 100%.

### Ski-shed (testing)
A ski-shed is like a watershed: a watershed is all the land that drains into one river, and a ski-shed is all the
ground that skis back to one base camp.
- Click the map with the tool on (or shift-click at any time) to put a base camp there, up to three. Drag a base to
  move it, right-click it to remove it, or use **Remove all**.
- From each base, the tool works uphill and takes in every spot with a way down to that base. The way down never
  crosses a cliff and never climbs (a rise of about 1° is allowed), and it may cross only so much gentle ground: cat
  tracks, run-outs and the valley floor. Very gentle ground counts double (the skier is poling).
- Each base shows its total area, split into **Gentle**, **Easy**, **Ideal** and **Steep**. With more than one base,
  a combined total is shown too.
- **More Info** explains the idea, and holds the rules: search area (20 km), very gentle (2°), gentle (5°), gentle
  tolerance (300 m), ideal low and high (10° to 35°) and cliffs (45°). The base camp is a circle 250 m in radius.
- Heights come from Mapterhorn's elevation tiles, on a grid of about 25 m. Trees, lifts, snow and avalanche danger
  are not taken into account.

### 3D slope view
- In **Explore in 3D**, a **Slope** surface sits beside Terrain and Topo map. Its key gives the share of the ground in
  each band.
- It shows the real slopes, as on the map and in the game: the Height slider only stretches the view, and the colors
  stay as they are.
- It uses the same colors and opacity as the slope layer on the map.

## Changes to the original code
Everything is in new files. The original files gain six lines, all of them hooks that load the new files:

| File | Lines | Why |
|---|---|---|
| `skieo_creator/api.py` | 2 added at the end (after 2 blank lines) | Import `slopemap` and `skished`, which add their calls to the app's API |
| `web/index.html` | 3 added | Load `slope.js`, `skished.js` and `slope3d.js` |
| `web/viewer3d.js` | 1 changed | Let `slope3d.js` read the 3D view's state (`view: () => R`) |

The README also gains a short note pointing to this page. Map building, installing and the rest of the app are
untouched: taking out those six lines and the new files gives back 1.12.0 exactly.

New files:
- Slope angle layer: `skieo_creator/slopemap.py`, `data/slope_schemes.json`, `web/slope.js`, `web/slope.css`
- Ski-shed: `skieo_creator/skished.py`, `web/skished.js`, `web/skished.css`
- 3D slope view: `web/slope3d.js`, `web/slope3d.css`
- Window tests, in the style of the project's `tests/ui_drive.py`: `tests/ui_drive_slope.py`,
  `tests/ui_drive_skished.py`, `tests/ui_drive_slope3d.py`

The tools download nothing new. They use the Map Creator's own elevation source (Mapterhorn) and its disk cache.

## Using it
Download the exe (Windows 10 and 11) from this fork's
[Releases](https://github.com/auandi-can/Skieo-Map-Creator/releases). It is one file and needs no install. It isn't
signed, so Windows may warn about it: click More info, then Run anyway.

That exe is built by hand, not by GitHub Actions like oofbyte's releases. Each release gives its SHA-256, and
`packaging/verify_exe.py` checks an exe against the source (see the README's "Verify a download").

There is no Mac build. On a Mac, or to build the exe yourself (`packaging\build.bat`), run it from the source: see
[docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

At start, the Map Creator offers to update itself when oofbyte releases a newer version. Saying yes replaces this
build with the official one, which doesn't have these tools.

## Changelog

### 2026-12-18
- **Slope key:** a thin column under the zoom buttons instead of a wide box under the map buttons. The first and last
  rows read "<2°" and "≥55°" (their meaning shows on hover). The opacity slider is vertical and shows a percentage,
  0–100%. A separate **Colors** button opens a menu of the color schemes, each with a strip of its colors.
- **The square's edge and the real trails and lifts** are drawn above the slope colors and the ski-shed's picture.
- **Ski-shed:**
  - The button sits at the right end of the map, with its panel under it.
  - Each base shows Total, Gentle, Easy, Ideal and Steep.
  - The rules moved into a **More Info** window, with an explanation of what a ski-shed is.
  - The rules are renamed and reordered, with new ranges and defaults. The base camp radius is fixed at 250 m.
  - The slope colors in the sheds are on by default.
  - **Remove all** clears every base camp, wherever the map is.

### 2026-12-17
- Moved onto the official 1.12.0, which works with the game's December update. The three tools are unchanged by the
  move.

### 2026-12-16
- 3D slope view: the colors show the real slopes, whatever the Height slider says.

### 2026-12-06 to 12-07
- Slope angle layer with regional trail colors; its key can be hidden.
- Moved into its own files, with a few hook lines in the app's.
- Ski-shed testing tool.
- 3D slope view.

## How this was made
I'm not a programmer. This branch was written with Claude Code, Anthropic's AI coding assistant, working from my
ideas and feedback, and I tried each tool in the app as it was made. Every commit says so with a
`Co-Authored-By: Claude` line.

The Ski-E-O Map Creator is oofbyte's work, under the MIT license (© 2026 oof.png, see [LICENSE](LICENSE)). This
branch only adds to it, and keeps the original files as they were apart from the hook lines above.
