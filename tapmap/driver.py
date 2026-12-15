"""The self-contained replay runtime. Keep dependencies in the standard library."""

import argparse
import hashlib
import json
import re
import subprocess
import time
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path


class Stop(RuntimeError):
    """A precondition could not be verified."""


def parse(xml, package):
    """Turn the accessibility tree into a state and unambiguous tap candidates."""
    root = ET.fromstring(
        xml[xml.index(b"<hierarchy") : xml.rindex(b"</hierarchy>") + 12]
    )
    nodes = [n for n in root.iter("node") if n.get("package") == package]
    if not nodes or root[0].get("package") != package:
        raise Stop("Unexpected foreground app or system dialog")
    texts, controls, selected, lines, tabs = [], [], [], [], []
    for n in nodes:
        a = n.attrib
        if a.get("password") == "true":
            raise Stop("Password field on screen")
        title = (a.get("text") or a.get("content-desc") or "").strip()
        if title:
            lines.append(title)
            if title[:200] not in texts:
                texts.append(title[:200])
        if a.get("selected") == "true" and title:
            selected.append(title)
            if a.get("clickable") != "true":
                tabs.append(
                    dict(
                        label=title,
                        resource=a.get("resource-id", ""),
                        role=a.get("class", ""),
                    )
                )
        if a.get("clickable") != "true" or a.get("enabled") != "true":
            continue
        bounds = list(map(int, re.findall(r"-?\d+", a.get("bounds", ""))))
        if len(bounds) != 4 or bounds[2] <= bounds[0] or bounds[3] <= bounds[1]:
            continue
        children = list(n.iter("node"))
        labels = [c.get("text") or c.get("content-desc") for c in children]
        rid = a.get("resource-id", "")
        label = next((s.strip() for s in labels if s and s.strip()), "")
        if not label and rid:
            label = rid.split("/")[-1].replace("_", " ")
        if not label:
            continue
        selector = dict(label=label[:160], resource=rid, role=a.get("class", ""))
        changes = any(
            c.get("checkable") == "true"
            or c.get("class", "").endswith(
                ("EditText", "SeekBar", "Switch", "CheckBox")
            )
            for c in children
        )
        controls.append(dict(selector=selector, bounds=bounds, changes=changes))
    counts = Counter(tuple(c["selector"].values()) for c in controls)
    for c in controls:
        c["unique"] = counts[tuple(c["selector"].values())] == 1
    key = state_key(package, texts, controls, selected)
    return dict(key=key, texts=texts, controls=controls, lines=lines, tabs=tabs)


def state_key(package, texts, controls, selected):
    """Rows can change order as data loads. Preserve duplicate counts and roles."""

    def normalize(s):
        return re.sub(r"\d+", "#", s.casefold())

    items = [c["selector"] for c in controls]
    labels = {i["label"] for i in items}
    anchors = [normalize(t) for t in texts if t not in labels][:3]
    identity = [
        package,
        sorted(map(normalize, selected)),
        anchors,
        sorted((normalize(i["label"]), i["resource"], i["role"]) for i in items),
    ]
    return hashlib.sha256(
        json.dumps(identity, ensure_ascii=False).encode()
    ).hexdigest()[:16]


class Device:
    def __init__(self, serial, package):
        if not re.fullmatch(r"emulator-\d+", serial):
            raise Stop("Select a local emulator serial, such as emulator-5554")
        if not re.fullmatch(r"[A-Za-z][\w]*(?:\.[A-Za-z][\w]*)+", package, re.ASCII):
            raise Stop("Invalid package name")
        self.serial, self.package = serial, package
        if self.shell("getprop", "ro.kernel.qemu").strip() != "1":
            raise Stop("This device is not an Android emulator")
        activity = (
            self.shell(
                "cmd",
                "package",
                "resolve-activity",
                "--brief",
                "-a",
                "android.intent.action.MAIN",
                "-c",
                "android.intent.category.LAUNCHER",
                package,
            )
            .strip()
            .splitlines()
        )
        if not activity or not re.fullmatch(
            re.escape(package) + r"/[\w.$]+", activity[-1]
        ):
            raise Stop("No launcher activity found for " + package)
        self.activity = activity[-1]

    def adb(self, *args):
        result = subprocess.run(
            ["adb", "-s", self.serial, *args], capture_output=True, timeout=25
        )
        if result.returncode:
            raise Stop(result.stderr.decode(errors="replace")[:240] or "ADB failed")
        return result.stdout

    def shell(self, *args):
        return self.adb("shell", *args).decode(errors="replace")

    def launch(self):
        self.shell(
            "am",
            "start",
            "-W",
            "-S",
            "-n",
            self.activity,
            "-a",
            "android.intent.action.MAIN",
            "-c",
            "android.intent.category.LAUNCHER",
        )
        return self.observe()

    def observe(self):
        for attempt in range(3):
            time.sleep(0.32)
            xml = self.adb("exec-out", "uiautomator", "dump", "/dev/tty")
            # A transient Android snackbar can both add a button and cover the
            # intended target. Wait for it to leave without touching it.
            if b":id/snackbar_" in xml:
                if attempt == 2:
                    raise Stop("A notification bar still covers the screen")
                time.sleep(2)
                continue
            try:
                return parse(xml, self.package)
            except (ValueError, ET.ParseError, IndexError):
                if attempt == 2:
                    raise Stop(
                        "No readable Android UI hierarchy. Check the lock screen."
                    ) from None

    def screenshot(self):
        self.foreground()
        data = self.adb("exec-out", "screencap", "-p")
        if not data.startswith(b"\x89PNG"):
            raise Stop("Screen capture failed")
        return data

    def foreground(self):
        match = re.search(
            r"mCurrentFocus=.*?\s([\w.]+)/", self.shell("dumpsys", "window")
        )
        if not match or match.group(1) != self.package:
            raise Stop("Foreground changed or a dialog is covering the target")

    def follow(self, state, selector):
        matches = [c for c in state["controls"] if c["selector"] == selector]
        if len(matches) != 1 or matches[0]["changes"]:
            raise Stop("Missing, ambiguous or editable control: " + selector["label"])
        self.foreground()
        x1, y1, x2, y2 = matches[0]["bounds"]
        self.shell("input", "tap", str((x1 + x2) // 2), str((y1 + y2) // 2))
        return self.observe()


def replay(device, plan, capture=None):
    state = device.launch()
    # Some apps restore the last tab and populate it asynchronously.
    if state["key"] not in (plan["start"], plan["end"]):
        state = device.observe()
    if state["key"] not in (plan["start"], plan["end"]):
        raise Stop("The launch screen has changed. Remap before replay.")
    log = []
    already_there = state["key"] == plan["end"]
    for step in [] if already_there else plan["steps"]:
        if step["from"] != state["key"]:
            raise Stop("Unexpected source screen")
        state = device.follow(state, step["selector"])
        if state["key"] != step["to"]:
            raise Stop("Screen changed after " + step["name"] + ". No further taps.")
        log.append(step["name"])
    if state["key"] != plan["end"]:
        raise Stop("Final screen did not match")
    device.foreground()
    if capture:
        with Path(capture).open("xb") as f:
            f.write(device.screenshot())
    return dict(
        screen=plan["title"],
        verified=True,
        already_there=already_there,
        steps=log,
        text=state.get("lines", state["texts"]),
    )


def run_plan(plan):
    cli = argparse.ArgumentParser(
        description="Run a TapMap route and print the final screen as JSON"
    )
    cli.add_argument("--serial", required=True)
    cli.add_argument("--capture", help="New PNG path for the verified final screen")
    args = cli.parse_args()
    try:
        result = replay(Device(args.serial, plan["package"]), plan, args.capture)
        print(json.dumps(result, ensure_ascii=True, indent=2))
    except (Stop, OSError, subprocess.SubprocessError) as exc:
        cli.exit(1, f"Stopped: {exc}\n")
