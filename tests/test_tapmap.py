"""Offline regression tests. No emulator or model server required."""

import tempfile
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from fastapi.testclient import TestClient

from tapmap import agent, graph
from tapmap.driver import Device, Stop, parse, replay
from tapmap.server import studio


def state(title="Home", labels=("Reports",), pos=12, package="demo.sample"):
    children = "".join(
        f'<node text="{label}" package="{package}" enabled="true" clickable="true" '
        f'class="android.widget.Button" bounds="[{pos},10][180,70]"/>'
        for label in labels
    )
    xml = (
        f'<hierarchy><node text="{title}" package="{package}">{children}'
        f"</node></hierarchy>UI hierarchy dumped to /dev/tty"
    )
    return parse(xml.encode(), "demo.sample")


class Demo:
    package = "demo.sample"

    def __init__(self):
        self.home = state()
        self.reports = state("Reports", ("Weekly",))
        self.weekly = state("Weekly", ("Send", "Save", "Delete"))
        self.taps = []

    def launch(self):
        self.current = self.home
        return self.current

    def observe(self):
        return self.current

    def screenshot(self):
        return b"mock"

    def follow(self, source, selector):
        self.taps.append(selector["label"])
        self.current = {"Reports": self.reports, "Weekly": self.weekly}[
            selector["label"]
        ]
        return self.current

    def foreground(self):
        pass


class Workflow(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.device = Demo()
        self.map = graph.crawl(
            self.device, self.root / "demo", "Explore", "", report=lambda _: None
        )
        self.client = TestClient(studio(self.root))
        self.addCleanup(self.client.close)
        self.review = dict(
            revision=0,
            approve=True,
            screens={
                k: dict(title=s["title"], notes="")
                for k, s in self.map["screens"].items()
            },
            edges=[dict(name=e["name"], enabled=True) for e in self.map["edges"]],
        )

    def post(self, operation, body):
        return self.client.post(
            "/api/maps/demo/" + operation, json=body, headers={"X-TapMap": "studio"}
        )

    def test_discovery_depth_and_model_boundaries(self):
        self.assertEqual(self.device.taps, ["Reports", "Weekly"])
        self.assertEqual(len(self.map["screens"]), 3)
        self.assertFalse(self.map["approved"])
        with patch.object(agent, "generate", return_value={"controls": ["C99"]}):
            with self.assertRaises(Stop):
                agent.explore(self.device.home, None, "go", "test", False)
        self.assertEqual(agent.explore(self.device.weekly, None, "", "", False), [])
        with self.assertRaises(Stop):
            graph.compile_plan(self.map, "Weekly", "")

    @patch("tapmap.driver.time.sleep")
    def test_snackbar_is_never_taken_as_a_navigation_target(self, sleep):
        dev = Mock(package="demo.sample")
        snackbar = b'<hierarchy><node package="demo.sample" resource-id="demo.sample:id/snackbar_text"/></hierarchy>'
        stable = b'<hierarchy><node package="demo.sample" text="Home"/></hierarchy>'
        dev.adb.side_effect = [snackbar, stable]
        self.assertEqual(Device.observe(dev)["texts"], ["Home"])
        dev.adb.side_effect = [snackbar] * 3
        with self.assertRaises(Stop):
            Device.observe(dev)

    def test_review_cannot_forge_targets(self):
        self.assertEqual(
            self.client.post("/api/maps/demo/review", json=self.review).status_code, 403
        )
        self.review["edges"][0]["selector"] = {"label": "Pay"}
        self.assertEqual(self.post("review", self.review).status_code, 422)

    def test_recheck_keeps_old_route_excluded_and_requires_fresh_review(self):
        self.map["approved"] = True
        self.device.reports = state("Reports", ("All weeks",))
        key = graph.extend(
            self.device, self.root / "demo", self.map, self.map["start"], "0", True
        )
        self.assertFalse(self.map["approved"])
        self.assertNotIn(self.device.weekly["key"], graph.paths(self.map))
        self.assertIn(key, graph.paths(self.map))
        self.assertFalse(self.map["edges"][0]["enabled"])
        self.review["revision"] = 1
        self.review["edges"].append(dict(name="Updated reports", enabled=True))
        self.review["screens"][key] = dict(title="Updated reports", notes="")
        self.assertEqual(self.post("review", self.review).status_code, 409)
        self.review["edges"][0]["enabled"] = False
        self.assertEqual(self.post("review", self.review).status_code, 200)
        self.assertEqual(
            self.post("generate", dict(prompt="Weekly", model="")).status_code, 409
        )

    def test_planner_considers_each_control_and_skips_vetoed_targets(self):
        s = state(labels=("Apps", "Battery", "Storage", "Delete"))
        with patch.object(
            agent,
            "generate",
            return_value={"C0": "visit", "C1": "skip", "C2": "priority"},
        ):
            picks = agent.explore(s, None, "Storage and Battery", "test", False)
        self.assertEqual([c["selector"]["label"] for c in picks], ["Storage", "Apps"])

    def test_restore_selected_tab_only_when_both_directions_match(self):
        first = state("Clock", ("Timer",))
        second = state("Timer", ("Clock",))
        tap = first["controls"][0]["selector"]
        back = second["controls"][0]["selector"]
        dev = Mock()
        dev.observe.return_value = second
        dev.follow.return_value = first
        self.assertIs(graph.return_tab(dev, first, tap, second), second)
        dev.follow.assert_not_called()
        first["tabs"], second["tabs"] = [back], [tap]
        self.assertIs(graph.return_tab(dev, first, tap, second), first)
        dev.follow.assert_called_once_with(second, back)

    def test_already_at_destination_sends_no_taps(self):
        self.map["approved"] = True
        plan = graph.compile_plan(self.map, "Weekly", "")
        device = Demo()
        device.home = device.weekly
        result = replay(device, plan)
        self.assertTrue(result["already_there"])
        self.assertEqual(device.taps, [])

    @patch("tapmap.server.emulator_binary", return_value="/sdk/emulator")
    @patch("tapmap.server.subprocess.run")
    @patch("tapmap.server.subprocess.Popen")
    def test_launch_only_lists_configured_avds(self, launch, listing, binary):
        listing.return_value.stdout = "Android_Test\n"

        def start(avd):
            return self.client.post(
                "/api/launch",
                headers={"X-TapMap": "studio"},
                json={"avd": avd, "headless": True},
            )

        self.assertEqual(start("Unknown").status_code, 409)
        launch.assert_not_called()
        self.assertEqual(start("Android_Test").status_code, 200)
        self.assertIn("-no-window", launch.call_args.args[0])

    def test_exclusion_removes_destination_and_revision_protects_changes(self):
        self.review["edges"][1]["enabled"] = False
        self.assertEqual(self.post("review", self.review).status_code, 200)
        self.assertEqual(self.post("review", self.review).status_code, 409)
        self.assertEqual(
            self.post("generate", dict(prompt="Weekly", model="")).status_code, 409
        )

    def test_approved_script_is_standalone_and_checked(self):
        self.review["screens"][self.device.weekly["key"]]["title"] = "Recap"
        self.review["screens"][self.device.weekly["key"]]["notes"] = "Seven days"
        self.review["edges"][0]["name"] = "View 'reports' \\ safely"
        self.assertEqual(self.post("review", self.review).status_code, 200)
        with patch.object(
            agent, "generate", return_value={"destination": "S2"}
        ) as model:
            result = self.post(
                "generate", dict(prompt="Show the last week", model="test")
            ).json()
            self.assertIn("Seven days", str(model.call_args))
        self.assertNotIn("ollama", result["code"].lower())
        scope = {"__name__": "export"}
        exec(compile(result["code"], "route.py", "exec"), scope)
        receipt = scope["replay"](Demo(), result["plan"])
        self.assertEqual(receipt["screen"], "Recap")
        self.assertEqual(receipt["steps"], ["View 'reports' \\ safely", "Weekly"])
        self.review.update(revision=1, approve=False)
        self.assertEqual(self.post("review", self.review).status_code, 200)
        self.assertEqual(
            self.post(
                "run", dict(revision=1, serial="emulator-5554", token=result["token"])
            ).status_code,
            409,
        )

    def test_changed_screen_stops_before_next_tap(self):
        self.map["approved"] = True
        plan = graph.compile_plan(self.map, "Weekly", "")
        dev = Demo()
        dev.reports = state("Unexpected")
        with self.assertRaises(Stop):
            replay(dev, plan)
        self.assertEqual(dev.taps, ["Reports"])

    def test_missed_control_requires_fresh_approval(self):
        partial = graph.crawl(
            self.device, self.root / "short", "", "", limit=2, report=lambda _: None
        )
        partial["approved"] = True
        key = graph.extend(
            self.device, self.root / "short", partial, self.device.reports["key"], "0"
        )
        self.assertEqual(key, self.device.weekly["key"])
        self.assertFalse(partial["approved"])
        with self.assertRaises(Stop):
            graph.extend(self.device, self.root / "short", partial, key, "1")

    def test_moved_control_is_resolved_again_and_duplicates_stop(self):
        moved = state(pos=80)
        self.assertEqual(moved["key"], self.device.home["key"])
        dev = Mock()
        selector = self.device.home["controls"][0]["selector"]
        Device.follow(dev, moved, selector)
        dev.shell.assert_called_once_with("input", "tap", "130", "40")
        ambiguous = state(labels=("Reports", "Reports"))
        with self.assertRaises(Stop):
            Device.follow(dev, ambiguous, selector)
        self.assertEqual(dev.shell.call_count, 1)
        self.assertEqual(ambiguous["lines"], ["Home", "Reports", "Reports"])

    def test_row_order_is_irrelevant_but_missing_controls_change_state(self):
        a = state("Storage", ("Images", "Videos", "Apps"))
        b = state("Storage", ("Apps", "Images", "Videos"))
        c = state("Storage", ("Images", "Videos"))
        self.assertEqual(a["key"], b["key"])
        self.assertNotEqual(a["key"], c["key"])
        self.assertNotEqual(
            a["key"], state("Archive", ("Apps", "Images", "Videos"))["key"]
        )

    def test_device_and_foreground_boundary(self):
        with self.assertRaises(Stop):
            Device("physical", "demo.sample")
        with self.assertRaises(Stop):
            Device("emulator-5554", "invalid; whoami")
        with self.assertRaises(Stop):
            state(package="different.app")
        bad = b'<hierarchy><node package="demo.sample" password="true"/></hierarchy>'
        with self.assertRaises(Stop):
            parse(bad, "demo.sample")


if __name__ == "__main__":
    unittest.main()
