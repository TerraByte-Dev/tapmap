<!-- Hero: CRT wordmark — see docs/assets/README.md for the image-gen prompt. -->
<p align="center">
  <img src="docs/assets/tapmap-wordmark.png" alt="TapMap" width="680" />
</p>

<p align="center">
  <strong>Turn an Android app into a map you can automate.</strong><br/>
  A local agent drives an Android emulator, maps the app's screens, and turns the routes you approve into deterministic Python scripts.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-74EBC4.svg"></a>
  <img alt="Python 3.10+" src="https://img.shields.io/badge/Python-3.10%2B-74EBC4">
  <img alt="Android emulator via ADB" src="https://img.shields.io/badge/Android%20emulator-ADB-74EBC4">
  <img alt="Local model via Ollama" src="https://img.shields.io/badge/model-local%20Ollama-74EBC4">
  <img alt="Replay with no model" src="https://img.shields.io/badge/replay-no%20model%20needed-74EBC4">
</p>

<p align="center">
  <a href="#run-locally">Run locally</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#navigate-the-canvas">Canvas</a> ·
  <a href="#use-the-cli">CLI</a> ·
  <a href="#what-is-deterministic">Deterministic?</a> ·
  <a href="#development">Development</a> ·
  <a href="https://discord.gg/MXBYHMpWk8">Discord</a>
</p>

<p align="center">
  <sub>brought to you by</sub><br/>
  <a href="https://github.com/TerraByte-Dev"><img src="docs/assets/terrabyte-logo.png" alt="TerraByte Solutions LLC" width="84" /></a>
</p>

---

Watch a local agent explore an app on an emulator. Follow its taps across a dark, zoomable canvas of real screenshots. Review the routes, then describe what you need. TapMap writes a standalone Python script that retraces the route and returns the visible text as JSON. **Replay needs only Python and ADB.** No model, API key or running Studio is required.

<p align="center">
  <img src="docs/assets/screenshots/studio-review.png" alt="TapMap Studio showing the path from Android Settings through Apps to All apps" width="100%" />
  <br/><sub><b>Review</b> — a real map of Android 15 Settings: 11 screens captured on an emulator, the stale Apps route excluded and the repaired path to All apps highlighted.</sub>
</p>

> Show me the installed applications.

On the test device, TapMap selected **Settings → Apps → See all 14 apps**. The generated script finds each control again by its Android label, role and resource ID. It verifies the screen after each tap and stops if the app changes unexpectedly.

**Android only, emulators only.** The explorer works on one app at a time on a local Android emulator. It does not drive iOS or physical phones.

[Customize the planner and export the graph](docs/customizing.md) · [Android emulator checks](docs/emulator-checks.md) · [MIT license](LICENSE)

## Run locally

Use Python 3.10+, [Android SDK Platform Tools](https://developer.android.com/tools/adb) with `adb` on PATH, and a [virtual device](https://developer.android.com/studio/run/managing-avds) created in Android Studio. The first test used a Pixel 5 profile with the Android 15 / API 35 AOSP x86_64 image.

> [!WARNING]
> **Use a disposable emulator with test data.** Mapping restarts the app and taps controls before review. The filters reject many obvious mutations but cannot guarantee that a button is harmless. Avoid real accounts, payment methods and sensitive data. Only map apps you have permission to automate.

Install [Ollama](https://ollama.com/) and start it locally for model-assisted exploration and natural language prompts. To try TapMap without a model, skip the pull command and use the structural exploration and exact-title options in Studio.

```sh
git clone https://github.com/TerraByte-Dev/tapmap.git
cd tapmap
python -m pip install .
ollama pull qwen3.5:2b
python -m tapmap studio
```

Open [the studio](http://127.0.0.1:8741). It binds to loopback. Run it from the same directory each time to reopen your maps.

1. **Map.** Start an emulator from the toolbar or pick a running device. Choose **New map** and pick a launchable package or enter its name. Try `com.android.settings`, a limit of 8 screens and a depth of 2. The model ranks navigation choices using the accessibility tree and, optionally, a screenshot. A bounded explorer verifies taps in the emulator. Stop the run to keep a partial map.
2. **Review.** Select a screen. Enlarge the screenshot, rename a vague destination, add context, or disable a route. For a missed path, open **Explore a missed control**, check the label and choose **Inspect on emulator**. This performs a real tap. Save your draft or approve the map.
3. **Generate.** Ask to see information on one reachable screen. For example, try “Show how much disk space my photos use” if Storage is mapped. Inspect the proposed route and Python source. **Run on emulator** and **Download .py** are separate actions.
4. **Replay.** Run the download with the serial shown by `adb devices`. Pass an optional unused PNG path to save the final screenshot.

```sh
python tapmap-route.py --serial emulator-5554 --capture result.png
```

## Screenshots

<p align="center">
  <img src="docs/assets/screenshots/studio-generate.png" alt="Generate tab showing the planned route Settings, Apps with recents, See all 14 apps" width="100%" />
  <br/><sub><b>Generate script</b> — the same approved map resolves “All apps” to a two-tap route (Settings → Apps → See all 14 apps), ready to run on the emulator or download as Python. Captured with the model-free exact-title option.</sub>
</p>

## Navigate the canvas

| Action | How |
| --- | --- |
| Explore | Drag empty space to pan. Use the wheel or pinch to zoom. Drag a card to move it. Press **H** for the hand or **V** for selection. |
| Find a screen | Press **/** to search titles, notes and visible text. Use the arrow keys and Enter to jump to a result. |
| Trace a route | Select a card to highlight its path. Open its screenshot and choose a highlighted control to inspect the saved destination offline. |
| Get your bearings | Click or drag the minimap. Press **F** to fit the map or **0** for 100% zoom. Hide the inspector for more space. |
| Rearrange | Dragged positions stay in this browser. **Auto layout** restores automatic placement. Layout changes preserve approval. |
| Integrate | Download the current graph as JSON. [See the format and a custom planner example](docs/customizing.md). |

Choose your own screen and depth budgets. Start small. A larger crawl can take many model calls, device restarts and screenshots. The map updates as screens are captured.

Mapped an app? [Come show me the map in the Discord](https://discord.gg/MXBYHMpWk8).

## Use the CLI

```sh
python -m tapmap map com.android.settings --name settings --serial emulator-5554 --goal "Find Storage and Apps" --limit 8
python -m tapmap studio
# Review and approve settings in the browser, then use a second terminal.
python -m tapmap generate settings "Show installed applications" --out applications.py
python applications.py --serial emulator-5554
```

The `--root` flag before the subcommand changes the workspace. Use `--tree-only` on `map` to omit images from the model request. With `--no-model`, mapping follows eligible controls in UI order and generation expects an exact, unique screen title. The studio exposes these options too.

Other programs, including your own agents, can call a generated script, check its exit status and parse stdout as JSON. [See the example](docs/customizing.md#connect-another-tool).

## What is deterministic?

The agent can propose only IDs from the current list of candidates. After review, a prompt resolves to a reachable screen ID. A breadth-first search finds a shortest approved route. A fixed Python runtime and the route data become the downloaded script. The planner has no shell or ADB access.

During replay, each tap uses the current element bounds. TapMap compares the package, screen text anchors, selected state and collection of control labels, roles and IDs. It tolerates reordered controls and stops when a selector is ambiguous or the expected screen changes. The route stays fixed. The app and its output can change.

## Scope and local data

- This first version supports launching one app, tapping visible navigation controls, reading the final screen and capturing a PNG. It does not crawl off-screen lists, fill forms, or automate purchases. Apps with inaccessible custom controls, changing data, permission dialogs or multiple packages may stop early.
- Only local Android emulator serials are supported. Use one operator per emulator. Avoid touching the emulator during a run. Force-stopping the app on launch can discard unsaved state.
- The workspace under `.tapmap/` contains screenshots, observed labels and notes. Keep it private. Use a locally installed model. The planner sends data to Ollama on `127.0.0.1:11434`. Do not choose a hosted model for private material.
- Editing screen names, notes or routes invalidates its studio approval. A downloaded file keeps its original route. Review, regenerate and replace old copies after changes.
- If a destination changes, select it and use **Recheck route on emulator**. TapMap keeps the old path excluded and lets you inspect new controls. If the launch screen changes, create a new map. A screen match verifies navigation only.

## Architecture

The studio is a loopback-only FastAPI server with a plain JavaScript frontend. Exploration, review and routing share one graph of screens and verified taps. The exported script carries its own copy of the replay runtime, so it runs with the standard library alone.

- `tapmap/driver.py` — ADB, Android UI hierarchy parsing, screen checks and the entire exported runtime
- `tapmap/agent.py` — local Ollama planning and control eligibility
- `tapmap/graph.py` — exploration, persistence, approval and routing
- `tapmap/server.py`, `tapmap/web/` — loopback-only API and browser studio
- `tapmap/cli.py` — terminal entry points

## Development

```sh
python -m pip install -e ".[test]"
python -m unittest discover -s tests -v
```

The Python tests use synthetic Android trees and a simulated device. Optional layout tests use Node.js 22 or later. The browser check uses a temporary map and Chromium.

```sh
node --test tests/test_layout.mjs
python -m pip install playwright
python -m playwright install chromium
python -m tests.browser_smoke
```

The Studio frontend runs directly from the checkout. Reload the browser after changing JavaScript or CSS. See [the emulator checks](docs/emulator-checks.md) for the real-device workflow and known limitations. Contributions that improve control identification should include a small synthetic fixture without personal data.

## License

[MIT](LICENSE).

---

<p align="center">
  <a href="https://github.com/TerraByte-Dev"><img src="docs/assets/terrabyte-logo.png" alt="TerraByte Solutions LLC" width="64" /></a><br/>
  <sub>An open-source project by <strong>TerraByte Solutions LLC</strong></sub>
</p>
