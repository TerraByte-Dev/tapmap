# tapcartographer — CLAUDE.md

> **Project canon.** Read this first; `AGENTS.md` beside it only points back here.
> Scaffolded 2026-12-15 by `New-Project.ps1`. Every `TBD` below is a placeholder written on
> purpose — it is wrong until you replace it, so it can never be mistaken for a fact.

## What this is

TBD — one paragraph. What it does, who it is for, and what "done" looks like.

## Where it sits

- **Room:** `02-activeDevelopment/` — pre-ship. Its row in the portfolio index reads `building`.
- **Graduation:** it moves to `06-library/` exactly once, when it ships something real, via
  `04-utilities/Graduate.ps1 -Name tapcartographer`. Nothing moves back.
- **Next action is not in this file.** Keep it wherever you already track next-actions — an
  issue tracker, a `BLIP.md`, a TODO at the top of the code. A second hand-kept next-action
  field would be a second source of truth, and the stale one is the one someone reads.

## How to run it

```
TBD — the exact commands, from a fresh clone.
```

## Layout

| Path | Holds |
|------|-------|
| `docs/` | design notes and decisions; `origin.md` if this came from a brainstorm note |
| `BLIP.md` | *(optional)* per-project state — status, horizon, task queue, session log. Written by the RADAR tool if you use it; delete this row if you don't. |

Add a row per top-level folder as they appear. A layout table nobody can trust is worse than none.

## Decisions

Append-only. One line each: what was decided, and the fact that would have to change to undo it.

- 2026-12-15 — born via `New-Project.ps1`. Git repo and first commit exist before any code does.

## Conventions

- **A remote before the second commit.** A repo that lives only on this disk is not backed up.
- Track the program and the checks that prove it works; ignore its inputs and outputs.
  **Tests are never gitignored.** Full rules: `03-resources/project-git-hygiene.md` in the
  portfolio.
- Every excluded path in `.gitignore` carries a comment saying what it holds and how to
  regenerate it.
- Close a session clean: `git status --porcelain -uall` returns nothing, and it is pushed.
