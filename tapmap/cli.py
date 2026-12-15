import argparse
import subprocess
from pathlib import Path

from . import agent, graph
from .driver import Device, Stop
from .server import folder, new_id, studio


def main():
    parser = argparse.ArgumentParser(prog="tapmap")
    parser.add_argument(
        "--root", type=Path, default=Path(".tapmap"), help="Local map directory"
    )
    commands = parser.add_subparsers(dest="cmd", required=True)
    serve = commands.add_parser("studio", help="Start the local review workspace")
    serve.add_argument("--port", type=int, default=8741)
    capture = commands.add_parser(
        "map", help="Explore a launchable app on a disposable emulator"
    )
    capture.add_argument("package")
    capture.add_argument("--serial", required=True)
    capture.add_argument(
        "--goal", default="Explore the main read-only navigation screens"
    )
    capture.add_argument("--limit", type=int, default=8)
    capture.add_argument("--depth", type=int, default=2)
    capture.add_argument(
        "--tree-only", action="store_true", help="Omit screenshots from model input"
    )
    capture.add_argument("--name", default=new_id())
    generate = commands.add_parser(
        "generate", help="Compile a reviewed map to a standalone script"
    )
    generate.add_argument("name")
    generate.add_argument("prompt")
    generate.add_argument("--out", required=True, type=Path)
    for cmd in [generate, capture]:
        cmd.add_argument(
            "--model", default=agent.DEFAULT_MODEL, help="Local Ollama model"
        )
        cmd.add_argument(
            "--no-model",
            action="store_true",
            help="Structural traversal or exact title matching",
        )
    args = parser.parse_args()
    try:
        if args.cmd == "studio":
            import uvicorn

            uvicorn.run(studio(args.root), host="127.0.0.1", port=args.port)
            return
        model = "" if args.no_model else args.model
        path = folder(args.root, args.name)
        if args.cmd == "map":
            graph.crawl(
                Device(args.serial, args.package),
                path,
                args.goal,
                model,
                not args.tree_only,
                args.limit,
                args.depth,
            )
            print("Review", args.name, "with tapmap studio")
        else:
            plan = graph.compile_plan(graph.read(path), args.prompt, model)
            with args.out.open("x", encoding="utf-8") as f:
                f.write(graph.script(plan))
            print("Wrote", args.out, "→", plan["title"])
    except (Stop, OSError, subprocess.SubprocessError) as exc:
        parser.exit(1, f"Stopped: {exc}\n")
