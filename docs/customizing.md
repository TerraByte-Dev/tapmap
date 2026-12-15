# Customize TapMap

A map is a directed graph. A node is a screen TapMap observed. An edge is a verified tap from one screen to another. A route is a sequence of enabled edges starting at the launch screen. The inspector, planner and exported scripts use the same screen IDs.

## Tailor the explorer to one app

1. Choose an app on a disposable emulator. Give the explorer a concrete goal such as “Explore Reports and its weekly and monthly views.” Higher screen and depth limits take more time and storage. Exploration stops at the first applicable budget, when it runs out of eligible controls, or when you stop it. A run attempts at most three times its screen limit in candidate taps, plus any navigation needed to get back to a source.
2. Give ambiguous destinations useful names. For example, rename “See all” to “Saved devices” and add “previously paired Bluetooth devices” to its notes. The model can match both terms. Without a model, enter the unique screen name exactly.
3. Exclude paths you want the agent to ignore. Select a screenshot to inspect the mapped tap regions, which link to saved observations. **Inspect on emulator** and **Recheck route on emulator** interact with the live device.
4. Approve the map. Inspect the planned route before running or downloading it. Review again after semantic edits. Moving a card or adjusting the viewport has no effect on replay.

## Connect another tool

Use **Export graph as JSON** in the top-right toolbar. It downloads the current view of the graph, including unsaved review text. The export has a versioned format, `tapmap/1`.

| Field | Meaning |
| --- | --- |
| `package`, `start` | Android package and launch screen key |
| `revision`, `approved` | Last stored revision and whether the current data is approved. Unsaved edits set approval to false. |
| `screens[]` | Each record contains `key`, `title`, `depth`, `notes` and `reachable`. Depth records discovery order by level. |
| `edges[]` | Each record contains `from`, `to`, `name`, `enabled` and an observed `selector` with `label`, `role` and `resource`. |

This file is for analysis. Editing it cannot authorize new taps. Screenshots, full text dumps, emulator IDs and model prompts stay out of it. Names, selectors and notes can still include private information.

For example, list the reachable actions in a downloaded graph with the Python standard library.

```python
import json
from pathlib import Path

data = json.loads(Path("settings.json").read_text(encoding="utf-8"))
assert data["format"] == "tapmap/1"
screens = {s["key"]: s for s in data["screens"]}
for edge in data["edges"]:
    source = screens[edge["from"]]
    destination = screens[edge["to"]]
    if edge["enabled"] and source["reachable"]:
        print(source["title"], "→", edge["name"], "→", destination["title"])
```

To run a workflow from another program, launch the Python file generated from the reviewed map, check its exit status and parse stdout as JSON. A failed check stops replay. The script expects an ADB-accessible Android emulator.

```python
import json
import subprocess
import sys

run = subprocess.run(
    [sys.executable, "tapmap-route.py", "--serial", "emulator-5554"],
    check=True, capture_output=True, text=True,
)
result = json.loads(run.stdout)
print(result["screen"], result["steps"], result["text"])
```

## Bring your own planner

Pass a synchronous Python callable as `infer=` to `studio`, `graph.crawl` or `graph.compile_plan`. The stock implementation is [agent.generate](../tapmap/agent.py). The callback runs as trusted local Python code. Only install code you trust. If you add a remote provider, decide which labels, notes and screenshots it can receive before enabling it.

Here is an entire Studio launcher for a single workflow. It visits an explicit set of Android labels and maps a team-specific phrase to a reviewed destination. Save it as `my_studio.py` and run `python my_studio.py` after installing TapMap. Leave the model field nonempty and both model-free options unchecked so the callback runs. This example uses no Ollama service.

```python
from pathlib import Path

import uvicorn
from tapmap.server import studio

allowed = {"Storage", "Battery", "Apps", "See all 14 apps"}


def infer(model, system, data, props, photo=None):
    if "choices" in data:
        return {
            key: "visit" if label in allowed else "skip"
            for key, label in data["choices"].items()
        }
    aliases = {"disk usage": "storage", "power": "battery"}
    query = data["request"].strip().casefold()
    target = aliases.get(query, query)
    matches = [
        key for key, screen in data["destinations"].items()
        if screen["title"].casefold() == target
    ]
    return {"destination": matches[0] if len(matches) == 1 else "NONE"}


if __name__ == "__main__":
    uvicorn.run(studio(Path(".tapmap"), infer=infer), host="127.0.0.1", port=8741)
```

- Exploration calls the planner on up to 20 eligible controls at a time. Return one of `priority`, `visit` or `skip` for every supplied ID. The optional photo is PNG bytes. Keep the existing eligibility checks when adding app-specific rules.
- Destination selection compares up to eight reachable candidates per call. Winners advance until one remains. The planner sees the last four action names, reviewer notes and a short excerpt of visible text. It must return an ID from that batch or `NONE`. Use exact-title mode when you need a globally unique title match.
- `props` describes the required structured response fields. Unrecognized IDs or fields stop planning. The runtime uses the complete observed route and re-resolves controls on the device. The callback never ships inside the exported script.

## Work on the canvas or device support

The UI is plain JavaScript and CSS served locally. Edit [style.css](../tapmap/web/style.css) for colors, [layout.js](../tapmap/web/layout.js) for placement and reachability, and [canvas.js](../tapmap/web/canvas.js) for navigation. No bundler or CDN is required. Card positions are per map and browser origin. **Auto layout** clears manual positions.

The included driver supports Android emulators. A new platform needs an observation and replay implementation, plus its own launch, selector and foreground checks. [Demo](../tests/test_tapmap.py) demonstrates the explorer's device interface. The current script exporter embeds [the Android driver](../tapmap/driver.py). Replace that runtime and test the resulting standalone script before advertising support for another platform.
