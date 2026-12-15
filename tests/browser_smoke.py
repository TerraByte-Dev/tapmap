"""Optional Chromium smoke test. Run from the checkout with Playwright installed."""

import io
import json
from pathlib import Path
import socket
import tempfile
import threading
import time

from PIL import Image
from playwright.sync_api import sync_playwright
import uvicorn

from tapmap import graph
from tapmap.server import studio
from tests.test_tapmap import Demo


def run(page, url):
    errors = []
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.set_default_timeout(6000)
    page.goto(url, wait_until="networkidle")
    assert page.locator(".node").count() == 3
    assert page.locator("#links path").count() == 2
    assert page.locator("#generate").is_disabled()
    start = page.locator(".node.launch")
    box = start.bounding_box()
    x, y = box["x"] + 30, box["y"] + 78
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 40, y + 20, steps=5)
    page.mouse.up()
    assert abs(start.bounding_box()["x"] - box["x"] - 40) < 1
    moved = start.evaluate("el => el.style.transform")
    page.reload(wait_until="networkidle")
    assert start.evaluate("el => el.style.transform") == moved
    page.click("#arrange")
    assert start.evaluate("el => el.style.transform") != moved
    page.mouse.move(45, 220)
    page.mouse.down()
    page.mouse.move(100, 240, steps=3)
    page.mouse.up()
    assert abs(start.bounding_box()["x"] - box["x"] - 55) < 1
    page.mouse.wheel(0, 200)
    page.wait_for_function(
        "() => document.querySelector('#percent').textContent !== '125%'"
    )
    page.keyboard.press("f")
    assert abs(start.bounding_box()["x"] - box["x"]) < 1
    page.click("#zoom")
    page.click("#targets button")
    assert page.input_value("#title") == "Reports"
    page.keyboard.press("/")
    page.fill("#query", "weekly")
    page.keyboard.press("Enter")
    assert page.input_value("#title") == "Weekly"
    assert page.locator("#links .traced").count() == 2
    page.fill("#title", "Recap")
    page.fill("#notes", "Last seven days")
    page.uncheck("#incoming input[type=checkbox]")
    assert page.locator(".node.excluded").count() == 1
    page.check("#incoming input[type=checkbox]")
    with page.expect_download() as export:
        page.click("#exportMap")
    data = json.loads(export.value.path().read_text(encoding="utf8"))
    assert data["format"] == "tapmap/1" and not data["approved"]
    assert data["screens"][-1]["title"] == "Recap"
    assert "texts" not in data["screens"][-1]
    page.click("#approve")
    page.check("#exact")
    page.fill("#prompt", "Recap")
    page.click("#generate")
    with page.expect_download() as script:
        page.click("#download")
    source = script.value.path().read_text(encoding="utf8")
    compile(source, "test_route.py", "exec")
    assert "Recap" in source
    assert page.locator("#links .traced").count() == 2
    page.click("#togglePanel")
    assert page.locator("#inspector").is_hidden()
    page.click("#togglePanel")
    page.click("#reviewTab")
    page.fill("#notes", "Updated after approval")
    assert page.locator("#generate").is_disabled()
    assert page.locator("#output").is_hidden()
    page.click("#save")
    page.wait_for_function(
        "() => document.querySelector('#badge').textContent==='Needs review'"
    )
    page.set_viewport_size({"width": 390, "height": 844})
    page.click("#fit")
    assert page.evaluate("document.body.scrollWidth <= innerWidth")
    assert not errors, errors


def main():
    with tempfile.TemporaryDirectory() as folder, socket.socket() as sock:
        root = Path(folder)
        device = Demo()
        png = io.BytesIO()
        Image.new("RGB", (240, 480), "#42505c").save(png, format="PNG")
        device.screenshot = png.getvalue
        graph.crawl(device, root / "sample", "Explore", "")
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(studio(root), log_level="error"))
        worker = threading.Thread(
            target=server.run, kwargs={"sockets": [sock]}, daemon=True
        )
        worker.start()
        try:
            for _ in range(100):
                if server.started:
                    break
                time.sleep(0.05)
            assert server.started
            with sync_playwright() as p:
                browser = p.chromium.launch()
                page = browser.new_page(viewport={"width": 1440, "height": 940})
                # Keep the test entirely independent of the local Android SDK.
                page.route("**/api/devices", lambda route: route.fulfill(json=[]))
                run(page, f"http://127.0.0.1:{port}")
                browser.close()
                print("Studio smoke test passed")
        finally:
            server.should_exit = True
            worker.join(5)


if __name__ == "__main__":
    main()
