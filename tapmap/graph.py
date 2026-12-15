"""Store observations, review only observed transitions and compile a checked path."""

from collections import defaultdict, deque
from pathlib import Path
import json
import os

from . import agent, driver
from .driver import Stop


def save(folder, graph):
    tmp = folder / "map.tmp"
    tmp.write_text(json.dumps(graph, indent=2, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, folder / "map.json")


def read(folder):
    return json.loads((folder / "map.json").read_text(encoding="utf-8"))


def paths(graph):
    routes = {graph["start"]: []}
    adjacency = defaultdict(list)
    for edge in graph["edges"]:
        if edge["enabled"]:
            adjacency[edge["from"]].append(edge)
    queue = deque(routes)
    while queue:
        here = queue.popleft()
        for edge in adjacency[here]:
            if edge["to"] not in routes:
                routes[edge["to"]] = routes[here] + [edge]
                queue.append(edge["to"])
    return routes


def restore(device, graph, key):
    state = device.launch()
    if state["key"] != graph["start"]:
        raise Stop("Launch screen changed during exploration")
    for edge in paths(graph)[key]:
        state = device.follow(state, edge["selector"])
        if state["key"] != edge["to"]:
            raise Stop("Could not restore " + edge["name"])
    return state


def return_tab(device, previous, tapped, current):
    """Reverse a verified tab switch when relaunch would remember the new tab."""
    if tapped not in current.get("tabs", []):
        return current
    options = [
        c["selector"]
        for c in current["controls"]
        if agent.candidate(c) and c["selector"] in previous.get("tabs", [])
    ]
    if len(options) != 1:
        return current
    observed = device.observe()
    if observed["key"] != current["key"]:
        raise Stop("Tab changed before returning")
    restored = device.follow(observed, options[0])
    if restored["key"] != previous["key"]:
        raise Stop("Could not return to previous tab")
    return restored


def crawl(
    device,
    folder,
    goal,
    model,
    vision=False,
    limit=6,
    depth=2,
    report=print,
    cancelled=lambda: False,
    *,
    infer=None,
):
    if limit < 2 or depth < 1:
        raise Stop("Choose a screen limit of at least 2 and a depth of at least 1")
    if folder.exists():
        raise Stop("Choose a new map name. That workspace already exists.")
    report("Opening " + device.package)
    state = device.launch()
    folder.mkdir(parents=True, exist_ok=False)
    graph = dict(
        package=device.package,
        goal=goal,
        model=model,
        vision=vision,
        start=state["key"],
        screens={},
        edges=[],
        approved=False,
        revision=0,
        skipped=[],
        complete=False,
    )
    screens = graph["screens"]
    queue = deque()

    def record(s, title, level):
        item = dict(**s, title=title[:64], notes="", depth=level)
        (folder / (s["key"] + ".png")).write_bytes(device.screenshot())
        screens[s["key"]] = item
        if level < depth:
            queue.append(s["key"])

    record(state, device.package.split(".")[-1].title(), 0)
    save(folder, graph)
    attempts = 0
    while queue and len(screens) < limit and attempts < limit * 3 and not cancelled():
        key = queue.popleft()
        screen = screens[key]
        report("Choosing routes from " + screen["title"])
        photo = (folder / (key + ".png")).read_bytes() if vision else None
        candidates = agent.explore(
            screen, photo, goal, model, vision, infer=infer, cancelled=cancelled
        )
        for choice in candidates:
            if cancelled() or len(screens) >= limit or attempts >= limit * 3:
                break
            attempts += 1
            name = choice["selector"]["label"]
            report(f"Inspecting {name} · {len(screens)}/{limit} screens")
            try:
                # Always re-observe after the model runs. A plan cannot refer to
                # a stale coordinate or a control that has since been replaced.
                if state is not None and state["key"] == key:
                    state = device.observe()
                if state is None or state["key"] != key:
                    state = restore(device, graph, key)
                if cancelled():
                    break
                nxt = device.follow(state, choice["selector"])
                state = nxt
                if nxt["key"] == key:
                    raise Stop("No distinct destination")
                if nxt["key"] not in screens:
                    record(nxt, name, screen["depth"] + 1)
                graph["edges"].append(
                    {
                        "name": name,
                        "selector": choice["selector"],
                        "to": nxt["key"],
                        "enabled": True,
                        "from": key,
                    }
                )
                if not cancelled():
                    state = return_tab(device, screen, choice["selector"], nxt)
            except Stop as e:
                state = None
                graph["skipped"].append(dict(name=name, reason=str(e)))
            save(folder, graph)
    graph["complete"] = not cancelled()
    save(folder, graph)
    report(f"Captured {len(screens)} screens and {len(graph['edges'])} routes")
    return graph


def remaining(graph, key):
    seen = [e["selector"] for e in graph["edges"] if e["from"] == key]
    return {
        str(idx): c["selector"]["label"]
        for idx, c in enumerate(graph["screens"][key]["controls"])
        if agent.candidate(c) and c["selector"] not in seen
    }


def extend(device, folder, graph, key, index, recheck=False):
    if key not in paths(graph):
        raise Stop("The source is unreachable")
    if recheck:
        if not index.isdecimal() or int(index) >= len(graph["edges"]):
            raise Stop("Unknown route")
        edge = graph["edges"][int(index)]
        selector = edge["selector"]
        if (
            not edge["enabled"]
            or edge["from"] != key
            or not any(
                c["selector"] == selector and agent.candidate(c)
                for c in graph["screens"][key]["controls"]
            )
        ):
            raise Stop("Choose an enabled navigation route")
    else:
        if index not in remaining(graph, key):
            raise Stop("Choose an unexplored control")
        selector = graph["screens"][key]["controls"][int(index)]["selector"]
    state = restore(device, graph, key)
    nxt = device.follow(state, selector)
    target = nxt["key"]
    if target == key:
        raise Stop("No distinct destination observed")
    label = selector["label"]
    if target not in graph["screens"]:
        (folder / (target + ".png")).write_bytes(device.screenshot())
        graph["screens"][target] = dict(
            **nxt, title=label[:64], notes="", depth=len(paths(graph)[key]) + 1
        )
    variants = [
        e for e in graph["edges"] if e["from"] == key and e["selector"] == selector
    ]
    for edge in variants:
        edge["enabled"] = edge["to"] == target
    if not any(e["enabled"] for e in variants):
        graph["edges"].append(
            dict(
                name=label, enabled=True, selector=selector, to=target, **{"from": key}
            )
        )
    graph.update(approved=False, revision=graph["revision"] + 1)
    save(folder, graph)
    return target


def review(graph, changes):
    """Edits to semantic names, hints and exclusions never replace observed selectors."""
    if changes.revision != graph["revision"]:
        raise Stop("Map changed in another tab. Reload before saving.")
    if set(changes.screens) != set(graph["screens"]) or len(changes.edges) != len(
        graph["edges"]
    ):
        raise Stop("Review does not match this map")
    for key, values in changes.screens.items():
        graph["screens"][key].update(title=values.title, notes=values.notes)
    for edge, values in zip(graph["edges"], changes.edges):
        edge.update(name=values.name, enabled=values.enabled)
    enabled = [
        (e["from"], json.dumps(e["selector"], sort_keys=True))
        for e in graph["edges"]
        if e["enabled"]
    ]
    if len(set(enabled)) != len(enabled):
        raise Stop(
            "Select only one destination per control. Disable the older route first."
        )
    if changes.approve and len(paths(graph)) < 2:
        raise Stop("Approve at least one reachable transition")
    graph.update(approved=changes.approve, revision=graph["revision"] + 1)
    return graph


def compile_plan(graph, prompt, model, *, infer=None):
    if not graph["approved"]:
        raise Stop("Review and approve the map before generating a script")
    routes = paths(graph)
    keys = list(routes)
    options = {}
    for i, k in enumerate(keys):
        screen = graph["screens"][k]
        options[f"S{i}"] = dict(
            title=screen["title"],
            notes=screen["notes"],
            route=[a["name"] for a in routes[k]],
            visible=screen["texts"][:8],
        )
    chosen = agent.choose(prompt, options, model, infer=infer)
    end = keys[int(chosen[1:])]
    return dict(
        package=graph["package"],
        start=graph["start"],
        steps=routes[end],
        end=end,
        title=graph["screens"][end]["title"],
        revision=graph["revision"],
    )


def script(plan):
    # Only data varies. Model output never becomes a Python expression.
    runtime = Path(driver.__file__).read_text(encoding="utf-8")
    return (
        runtime + "\n\nif __name__ == '__main__':\n    run_plan(" + ascii(plan) + ")\n"
    )
