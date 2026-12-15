# TapMap — contributor guide

Read [README.md](README.md) for the user workflow. Keep these notes current as the implementation changes.

## What this is

TapMap maps one Android app on a test emulator. A reviewer edits screen names, annotates destinations and authorizes routes. Users prompt a local model to choose a goal. The resulting Python script must replay without a model, the studio, or any Python dependencies beyond the standard library.

## How to run it

```
python -m pip install -e ".[test]"
python -m unittest discover -s tests -v
node --test tests/test_layout.mjs
python -m tapmap studio
```

## Layout

| Path | Holds |
|------|-------|
| `tapmap/driver.py` | ADB, Android UI hierarchy parsing, screen checks and the entire exported runtime |
| `tapmap/agent.py` | Local Ollama planning and control eligibility |
| `tapmap/graph.py` | Exploration, persistence, approval and routing |
| `tapmap/server.py`, `tapmap/web/` | Loopback-only API and browser studio |
| `tapmap/cli.py` | Terminal entry points |
| `tests/` | Synthetic replay, planner, layout and browser tests |
| `docs/` | Emulator smoke checks and studio preview |

## Decisions

Append-only. One line each: what was decided, and the fact that would have to change to undo it.

- 2026-12-15 — Restrict planning to known controls and observed edges. A model response must never be interpreted as executable code.
- 2026-12-15 — Compare control collections independent of row order because Android Storage reorders categories after loading.
- 2026-12-15 — Store card positions separately in browser storage. Only semantic edits and new observations invalidate approval.
- 2026-12-15 — Keep the Python inference callback separate from replay. It receives bounded groups of observed choices and returns classifications or a destination ID.

## Conventions

- Use disposable emulators. Keep screenshots, maps, exported scripts and local state out of source control.
- Exercise changes with synthetic tests and, for device interactions, the checks in [docs/emulator-checks.md](docs/emulator-checks.md).
- Test downloaded scripts with `python -I -S` to catch accidental dependencies.
