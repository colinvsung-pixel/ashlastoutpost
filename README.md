# Ashfall: Last Outpost

*The world ended. Your outpost doesn't have to.*

### [▶ Play online](https://colinvsung-pixel.github.io/ashlastoutpost/)

A post-apocalyptic base-building survival strategy game that runs in the browser. Build up your outpost by day, then hold the fence against the horde every night.

Everything — buildings, zombies, effects, music and sound — is drawn and synthesized in code. There are no image or audio files.

![Blood Moon night](screenshots/blood-moon-swarm.png)

## Features

- **Base building**: farms, lumber yards, foundries, shelters, barracks, a clinic, warehouses and a workshop for research, upgraded up to Command Center level 15.
- **Night defense**: Barricades, Watchtowers, Sniper Nests, Flame Bunkers, Mortar Pits and Tesla Coils, each with its own weapon and animation.
- **Night abilities**: 🔥 Flare Strike, 🧱 Emergency Repair, 📢 Rally and ✈️ Air Strike (keys 1–4) can turn a losing night into a win.
- **Special nights**: 🏃 Runner, 🦍 Brute and 🌫️ Fog nights, plus a 🩸 Blood Moon every 10th night.
- **Daytime events**: traders, refugees, raiders, radio signals, supply drops and a lockpicking mini-game with prizes to choose from.
- **World map**: send your hero squad to raid zombie nests, supply caches and Abominations.
- **Heroes, troops and research**.
- **A goal**: survive until night 30 and beat the Final Horde, then keep going in endless mode. Your best night is recorded.
- **Saves**: auto-save, 3 save slots, and export/import to a file.

## Play

**Online:** <https://colinvsung-pixel.github.io/ashlastoutpost/>. Works in any modern browser on PC, Mac or phone. Your progress is saved in that browser; use ⬇ Export save / ⬆ Import save in the menu to move it to another device.

**Locally:** the game needs to be served over HTTP.

- Windows: double-click `start-ashfall.bat` (requires Python). It opens the game in your browser. Keep the window open while you play.
- Any system with Python:

  ```
  python -m http.server 8123
  ```

  Then open <http://localhost:8123>.

## Controls

| Action | Control |
|---|---|
| Build / select | Tap or click a tile or building |
| World map | 🗺️ World button |
| Night abilities | Ability bar or keys **1–4** |
| Lockpick mini-game | **Set pin** button or **Space** |
| Pause | ⏸ button or **P** |

## Screenshots

| | |
|---|---|
| ![Night abilities](screenshots/night-abilities.png) | ![Tesla Coil](screenshots/tesla-coil.png) |
| ![Fog night](screenshots/fog-night.png) | ![Daytime event](screenshots/day-events.png) |
| ![Lockpick mini-game](screenshots/crate-minigame.png) | ![Zombies](screenshots/zombie-sprites.png) |

## Project layout

| File | What it does |
|---|---|
| `index.html`, `style.css` | Page and interface styling |
| `js/data.js` | Balance tables: buildings, towers, troops, heroes, night types, abilities |
| `js/game.js` | Simulation: economy, jobs, nights, saves |
| `js/events.js` | Daytime events and crate prizes |
| `js/render.js` | Base and world map drawing, night battle |
| `js/towers.js` | Tower targeting, weapons and effects |
| `js/sprites.js` | Procedural zombie sprites |
| `js/buildings.js` | Building art |
| `js/ui.js` | Panels, HUD, mini-game |
| `js/audio.js` | Synthesized sound effects and music |
| `js/main.js` | Startup and main loop |

## License

Released under the GNU General Public License v3.0. See [LICENSE](LICENSE).
