"""Single-user studio for local emulator startup, exploration, review and replay."""

import io
import os
import re
import shutil
import subprocess
import threading
import uuid
from datetime import datetime, timezone
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from PIL import Image
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import agent, graph
from .driver import Device, Stop, replay


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Launch(Input):
    avd: str
    headless: bool = False


def emulator_binary():
    if path := shutil.which("emulator"):
        return path
    roots = [
        os.environ.get("ANDROID_HOME"),
        os.environ.get("ANDROID_SDK_ROOT"),
        Path.home() / "AppData/Local/Android/Sdk",
        Path.home() / "Android/Sdk",
        Path.home() / "Library/Android/sdk",
    ]
    for root in roots:
        if root:
            path = (
                Path(root)
                / "emulator"
                / ("emulator.exe" if os.name == "nt" else "emulator")
            )
            if path.is_file():
                return str(path)
    return None


class Capture(Input):
    serial: str
    package: str
    goal: str = Field(min_length=1, max_length=500)
    model: str = Field(default=agent.DEFAULT_MODEL, max_length=96)
    vision: bool = True
    limit: int = Field(default=8, ge=2)
    depth: int = Field(default=2, ge=1)


class ScreenEdit(Input):
    title: str = Field(min_length=1, max_length=64)
    notes: str = Field(max_length=400)


class EdgeEdit(Input):
    name: str = Field(min_length=1, max_length=160)
    enabled: bool


class Review(Input):
    revision: int
    approve: bool
    screens: dict[str, ScreenEdit]
    edges: list[EdgeEdit]


class Task(Input):
    prompt: str = Field(min_length=1, max_length=500)
    model: str = Field(default=agent.DEFAULT_MODEL, max_length=96)


class Extension(Input):
    serial: str
    revision: int
    key: str
    index: str
    recheck: bool = False


class Run(Input):
    serial: str
    revision: int
    token: str


def new_id():
    return datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S-") + uuid.uuid4().hex[:5]


def folder(root, name):
    if (
        not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", name)
        or (root / name).resolve().parent != root.resolve()
    ):
        raise Stop("Invalid map name")
    return root / name


def studio(root, *, infer=None):
    root.mkdir(exist_ok=True, parents=True)
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    app.add_middleware(
        TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"]
    )
    lock = threading.Lock()
    stop = threading.Event()
    status = dict(active=False, message="", name=None, error="")
    compiled = {}

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.method != "GET" and request.headers.get("X-TapMap") != "studio":
            return PlainTextResponse("Use the local studio", status_code=403)
        response = await call_next(request)
        response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
            "frame-ancestors 'none'; object-src 'none'; base-uri 'none'"
        )
        return response

    def error(request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=409)

    for kind in (Stop, OSError, subprocess.SubprocessError):
        app.add_exception_handler(kind, error)

    @app.get("/api/devices")
    def devices():
        result = subprocess.run(
            ["adb", "devices"], text=True, capture_output=True, timeout=8, check=True
        )
        candidates = re.findall(r"^(emulator-\d+)\s+device\b", result.stdout, re.M)
        return [
            s
            for s in candidates
            if subprocess.run(
                ["adb", "-s", s, "shell", "getprop", "sys.boot_completed"],
                text=True,
                capture_output=True,
                timeout=8,
            ).stdout.strip()
            == "1"
        ]

    @app.get("/api/packages")
    def packages(serial: str):
        if serial not in devices():
            raise Stop("Select a running local emulator")
        result = subprocess.run(
            [
                "adb",
                "-s",
                serial,
                "shell",
                "cmd",
                "package",
                "query-activities",
                "--components",
                "-a",
                "android.intent.action.MAIN",
                "-c",
                "android.intent.category.LAUNCHER",
            ],
            text=True,
            capture_output=True,
            timeout=15,
            check=True,
        )
        return sorted(
            set(
                re.findall(
                    r"^([A-Za-z]\w*(?:\.[A-Za-z]\w*)+)/", result.stdout, re.M | re.ASCII
                )
            )
        )

    @app.get("/api/avds")
    def avds():
        binary = emulator_binary()
        if not binary:
            return []
        result = subprocess.run(
            [binary, "-list-avds"],
            text=True,
            capture_output=True,
            timeout=15,
            check=True,
        )
        return [
            s
            for s in result.stdout.splitlines()
            if re.fullmatch(r"[A-Za-z0-9_][\w.-]*", s)
        ]

    @app.post("/api/launch")
    def launch(req: Launch):
        with lock:
            if req.avd not in avds():
                raise Stop("Select an existing Android virtual device")
            flags = ["-no-window"] if req.headless else []
            subprocess.Popen(
                [
                    emulator_binary(),
                    "-avd",
                    req.avd,
                    *flags,
                    "-no-snapshot",
                    "-no-boot-anim",
                    "-no-audio",
                    "-camera-back",
                    "none",
                    "-camera-front",
                    "none",
                ],
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
        return {"avd": req.avd}

    @app.get("/api/state")
    def info():
        maps = sorted(
            root.glob("*/map.json"), key=lambda p: p.stat().st_mtime, reverse=True
        )
        names = [m.parent.name for m in maps]
        labels = {}
        for path in maps:
            key = path.parent.name
            if re.fullmatch(r"\d{8}-\d{6}-[a-f0-9]{5}", key):
                try:
                    labels[key] = (
                        graph.read(path.parent)["package"].split(".")[-1]
                        + " · "
                        + key[:15]
                    )
                except (KeyError, ValueError, OSError):
                    pass
        return dict(**status, maps=names, labels=labels)

    @app.post("/api/map")
    def capture(req: Capture):
        if not lock.acquire(blocking=False):
            raise Stop("Device busy")
        name = new_id()
        stop.clear()
        status.update(
            active=True, message="Connecting to emulator", error="", name=name
        )

        def worker():
            try:
                graph.crawl(
                    Device(req.serial, req.package),
                    root / name,
                    req.goal,
                    req.model,
                    req.vision,
                    req.limit,
                    req.depth,
                    lambda s: status.update(message=s),
                    stop.is_set,
                    infer=infer,
                )
            except Exception as e:
                status.update(error=str(e))
            finally:
                status.update(active=False)
                lock.release()

        threading.Thread(target=worker, daemon=True).start()
        return {"name": name}

    @app.post("/api/stop")
    def cancel():
        stop.set()
        return {"stopping": True}

    @app.get("/api/maps/{name}")
    def get_map(name: str):
        return graph.read(folder(root, name))

    @app.get("/api/maps/{name}/more/{key}")
    def choices(name: str, key: str):
        data = get_map(name)
        return graph.remaining(data, key) if key in graph.paths(data) else {}

    @app.post("/api/maps/{name}/extend")
    def extend(name: str, req: Extension):
        if not lock.acquire(blocking=False):
            raise Stop("Device busy")
        try:
            data = get_map(name)
            if req.revision != data["revision"]:
                raise Stop("Map changed. Reload and try again.")
            device = Device(req.serial, data["package"])
            target = graph.extend(
                device, folder(root, name), data, req.key, req.index, req.recheck
            )
            compiled.pop(name, None)
            return {"map": data, "target": target}
        finally:
            lock.release()

    @app.get("/api/maps/{name}/screen/{key}")
    def photo(name: str, key: str, thumbnail: bool = False):
        if not re.fullmatch("[a-f0-9]{16}", key):
            raise HTTPException(404)
        path = folder(root, name) / (key + ".png")
        if not path.is_file():
            raise HTTPException(404)
        if not thumbnail:
            return FileResponse(path, media_type="image/png")
        # Avoid decoding a full device-sized bitmap per card in the browser.
        with Image.open(path) as image:
            image.thumbnail((224, 224))
            buf = io.BytesIO()
            image.save(buf, format="PNG")
        return Response(buf.getvalue(), media_type="image/png")

    @app.post("/api/maps/{name}/review")
    def review(name: str, req: Review):
        if not lock.acquire(blocking=False):
            raise Stop("Finish the current device operation first")
        try:
            data = graph.review(get_map(name), req)
            graph.save(folder(root, name), data)
            compiled.pop(name, None)
            return data
        finally:
            lock.release()

    @app.post("/api/maps/{name}/generate")
    def generate(name: str, req: Task):
        data = get_map(name)
        plan = graph.compile_plan(data, req.prompt, req.model, infer=infer)
        token = uuid.uuid4().hex
        with lock:
            if get_map(name)["revision"] != plan["revision"]:
                raise Stop("Map changed. Regenerate the script.")
            compiled[name] = (token, plan)
        return dict(plan=plan, token=token, code=graph.script(plan))

    @app.post("/api/maps/{name}/run")
    def run(name: str, req: Run):
        if not lock.acquire(blocking=False):
            raise Stop("Device busy")
        try:
            data = get_map(name)
            if name not in compiled or compiled[name][0] != req.token:
                raise Stop("Generate the script again")
            plan = compiled[name][1]
            if (
                not data["approved"]
                or data["revision"] != plan["revision"]
                or req.revision != plan["revision"]
            ):
                raise Stop("Review changed. Regenerate the script.")
            return replay(Device(req.serial, data["package"]), plan)
        finally:
            lock.release()

    app.mount("/", StaticFiles(directory=Path(__file__).parent / "web", html=True))
    return app
