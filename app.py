#!/usr/bin/env python3
"""CS2 Map Studio Lite - Zero-dependency Desktop App Runtime, 1-Click Auto-Installer & HTTP Engine."""

from __future__ import annotations

import argparse
import base64
import io
import json
import os
import socket
import sys
import threading
import time
import urllib.parse
import urllib.request
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT_DIR = Path(__file__).resolve().parent
BUNDLE_DIR = Path(getattr(sys, "_MEIPASS", ROOT_DIR)).resolve()
STATIC_DIR = BUNDLE_DIR / "static"

for _p in (str(BUNDLE_DIR), str(ROOT_DIR)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from core.installer import (
    check_existing_instance,
    ensure_safe_stdio,
    generate_ico_bytes,
    get_default_install_dir,
    is_running_from_install_dir,
    open_native_app_window,
    remove_instance_lock,
    run_auto_installer,
    run_system_tray,
    run_uninstaller,
    write_instance_lock,
)

# Immediately guard sys.stdout / sys.stderr when frozen with PyInstaller --noconsole
ensure_safe_stdio()

from core.compiler import compile_map, detect_cs2_paths
from core.exporters import (
    export_addon_zip,
    export_gltf,
    export_obj,
    export_overview_txt,
    export_practice_cfg,
    export_radar_png,
    export_vmap,
    export_vmf,
)
from core.importers import import_vmf
from core.schema import normalize_map
from core.templates import get_template, list_template_ids, list_templates_summary
from core.validator import validate_map

MIME_TYPES: Dict[str, str] = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".txt": "text/plain; charset=utf-8",
}


def _safe_write_line(stream: Any, text: str) -> None:
    """Safely writes log output even if sys.stdout / sys.stderr is None under --noconsole."""
    target = stream
    if target is None:
        ensure_safe_stdio()
        target = sys.stderr or sys.stdout
    if target is not None and hasattr(target, "write"):
        try:
            target.write(text + "\n")
            if hasattr(target, "flush"):
                target.flush()
        except Exception:
            pass


class StudioHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = sys.platform != "win32"
    daemon_threads = True

    def server_bind(self) -> None:
        if sys.platform == "win32":
            excl_opt = getattr(socket, "SO_EXCLUSIVEADDRUSE", -5)
            self.socket.setsockopt(socket.SOL_SOCKET, excl_opt, 1)
        super().server_bind()


def _extract_map_from_payload(payload: Any) -> Dict[str, Any]:
    if isinstance(payload, dict):
        if isinstance(payload.get("map"), dict):
            return payload["map"]
        return payload
    return {}


class StudioRequestHandler(BaseHTTPRequestHandler):
    server_version = "CS2MapStudioLite/1.0"

    def log_message(self, fmt: str, *args: Any) -> None:
        if getattr(self.server, "quiet_logs", False):
            return
        try:
            msg = fmt % args if args else str(fmt)
        except Exception:
            msg = str(fmt)
        stream = sys.stderr
        if stream is not None and hasattr(stream, "write"):
            try:
                stream.write(f"[CS2Studio] {self.address_string()} - {msg}\n")
                if hasattr(stream, "flush"):
                    stream.flush()
            except Exception:
                pass

    def _send_json(self, status: int, data: Dict[str, Any]) -> None:
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(raw)

    def _send_bytes(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def _read_json_body(self) -> Tuple[Optional[Dict[str, Any]], Optional[str]]:
        length_str = self.headers.get("Content-Length", "0")
        try:
            length = int(length_str)
        except ValueError:
            return None, "Invalid Content-Length header"
        if length <= 0:
            return {}, None
        if length > 64 * 1024 * 1024:
            return None, "Payload exceeds 64 MB limit"
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
            if not isinstance(parsed, dict):
                return None, "JSON request body must be an object"
            return parsed, None
        except Exception as exc:
            return None, f"Invalid JSON payload: {exc}"

    def _serve_static_file(self, rel_path: str) -> None:
        clean_rel = rel_path.lstrip("/").replace("\\", "/")
        candidate = (STATIC_DIR / clean_rel).resolve()
        static_root = STATIC_DIR.resolve()
        try:
            candidate.relative_to(static_root)
        except ValueError:
            self._send_json(403, {"ok": False, "error": "Forbidden path"})
            return

        if not candidate.is_file():
            self._send_json(404, {"ok": False, "error": f"Static file not found: {clean_rel}"})
            return

        mime = MIME_TYPES.get(candidate.suffix.lower(), "application/octet-stream")
        self._send_bytes(200, candidate.read_bytes(), mime)

    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        route = urllib.parse.unquote(parsed.path)

        if route in ("/", "/index.html"):
            index_file = STATIC_DIR / "index.html"
            if index_file.is_file():
                self._send_bytes(200, index_file.read_bytes(), MIME_TYPES[".html"])
            else:
                fallback = (
                    b"<!DOCTYPE html><html><head><meta charset='utf-8'>"
                    b"<title>CS2 Map Studio Lite</title></head>"
                    b"<body><h1>CS2 Map Studio Lite API Active</h1></body></html>"
                )
                self._send_bytes(200, fallback, MIME_TYPES[".html"])
            return

        if route == "/favicon.ico":
            fav = STATIC_DIR / "favicon.ico"
            if fav.is_file():
                self._send_bytes(200, fav.read_bytes(), MIME_TYPES[".ico"])
            else:
                self._send_bytes(200, generate_ico_bytes(), MIME_TYPES[".ico"])
            return

        if route.startswith("/static/"):
            self._serve_static_file(route[len("/static/") :])
            return

        if route.startswith("/css/") or route.startswith("/js/"):
            self._serve_static_file(route.lstrip("/"))
            return

        if route == "/api/health":
            cs2 = detect_cs2_paths()
            tids = list_template_ids()
            self._send_json(
                200,
                {
                    "ok": True,
                    "app": "CS2MapStudioLite",
                    "status": "healthy",
                    "service": "CS2 Map Studio Lite",
                    "version": "1.0.0",
                    "cs2": cs2,
                    "cs2Detected": cs2["installed"],
                    "templateCount": len(tids),
                    "templates": tids,
                },
            )
            return

        if route == "/api/templates":
            self._send_json(200, {"ok": True, "templates": list_templates_summary()})
            return

        if route.startswith("/api/templates/"):
            tid = route[len("/api/templates/") :].strip("/")
            tpl = get_template(tid)
            if tpl is None:
                self._send_json(404, {"ok": False, "error": f"Unknown template '{tid}'"})
                return
            self._send_json(
                200,
                {
                    "ok": True,
                    "id": tid,
                    "name": tpl["meta"]["name"],
                    "map": tpl,
                    "template": tpl,
                },
            )
            return

        self._send_json(404, {"ok": False, "error": f"Unknown GET endpoint: {route}"})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        route = urllib.parse.unquote(parsed.path).rstrip("/")

        body, err = self._read_json_body()
        if err is not None or body is None:
            self._send_json(400, {"ok": False, "error": err or "Bad request"})
            return

        try:
            if route == "/api/validate":
                map_data = _extract_map_from_payload(body)
                result = validate_map(map_data)
                self._send_json(200, result)
                return

            if route == "/api/export":
                map_data = normalize_map(_extract_map_from_payload(body))
                name = map_data["meta"]["name"]
                fmt = str(body.get("format", "vmap") or "vmap").strip().lower()
                extra_files: Dict[str, str] = {}

                if fmt == "vmap":
                    filename = f"{name}.vmap"
                    content = export_vmap(map_data)
                elif fmt == "vmf":
                    filename = f"{name}.vmf"
                    content = export_vmf(map_data)
                elif fmt == "obj":
                    filename = f"{name}.obj"
                    content, mtl_text = export_obj(map_data)
                    extra_files[f"{name}.mtl"] = mtl_text
                elif fmt == "gltf":
                    filename = f"{name}.gltf"
                    content = export_gltf(map_data)
                elif fmt == "cfg":
                    filename = f"{name}_practice.cfg"
                    content = export_practice_cfg(map_data)
                elif fmt in ("overview_txt", "overview"):
                    filename = f"{name}.txt"
                    content = export_overview_txt(map_data)
                elif fmt in ("json", "cs2map"):
                    filename = f"{name}.cs2map.json"
                    content = json.dumps(map_data, indent=2)
                else:
                    self._send_json(400, {"ok": False, "error": f"Unsupported export format '{fmt}'"})
                    return

                resp: Dict[str, Any] = {
                    "ok": True,
                    "format": fmt,
                    "filename": filename,
                    "content": content,
                    "extraFiles": extra_files,
                }
                if fmt == "obj":
                    resp["mtlFilename"] = f"{name}.mtl"
                    resp["mtl"] = extra_files[f"{name}.mtl"]
                self._send_json(200, resp)
                return

            if route == "/api/export/radar":
                map_data = normalize_map(_extract_map_from_payload(body))
                name = map_data["meta"]["name"]
                try:
                    size = int(body.get("size", 1024) or 1024)
                except (TypeError, ValueError):
                    size = 1024
                png_bytes, overview_txt, meta = export_radar_png(map_data, size=size)
                png_b64 = base64.b64encode(png_bytes).decode("ascii")
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "filename": f"{name}_radar.png",
                        "overviewFilename": f"{name}.txt",
                        "pngBase64": png_b64,
                        "dataUrl": f"data:image/png;base64,{png_b64}",
                        "overviewTxt": overview_txt,
                        "meta": meta,
                    },
                )
                return

            if route == "/api/export/addon-zip":
                map_data = normalize_map(_extract_map_from_payload(body))
                name = map_data["meta"]["name"]
                zip_bytes = export_addon_zip(map_data)
                with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
                    file_list = zf.namelist()
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "filename": f"{name}_cs2_addon.zip",
                        "zipBase64": base64.b64encode(zip_bytes).decode("ascii"),
                        "files": file_list,
                        "sizeBytes": len(zip_bytes),
                    },
                )
                return

            if route == "/api/import/vmf":
                vmf_text = body.get("content")
                if vmf_text is None:
                    vmf_text = body.get("vmf")
                if not isinstance(vmf_text, str) or not vmf_text.strip():
                    self._send_json(400, {"ok": False, "error": "Missing non-empty 'content' VMF text"})
                    return
                map_name = str(body.get("name") or "imported_map")
                imported = import_vmf(vmf_text, name=map_name)
                self._send_json(200, {"ok": True, "map": imported})
                return

            if route == "/api/compile":
                map_data = _extract_map_from_payload(body)
                dry_run = bool(body.get("dryRun", True))
                launch_game = bool(body.get("launchGame", False))
                result = compile_map(map_data, dry_run=dry_run, launch_game=launch_game)
                self._send_json(200, result)
                return

            self._send_json(404, {"ok": False, "error": f"Unknown POST endpoint: {route}"})
        except Exception as exc:
            self._send_json(500, {"ok": False, "error": str(exc)})


def _is_tcp_port_occupied(host: str, port: int) -> bool:
    if port <= 0:
        return False
    probe_host = "127.0.0.1" if host in ("", "0.0.0.0") else host
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.settimeout(0.2)
        return probe.connect_ex((probe_host, port)) == 0


def create_server(host: str = "127.0.0.1", port: int = 18765, quiet: bool = False) -> StudioHTTPServer:
    if port != 0 and _is_tcp_port_occupied(host, port):
        raise OSError(f"Port {port} on {host} is already in use by another process")
    srv = StudioHTTPServer((host, port), StudioRequestHandler)
    srv.quiet_logs = quiet  # type: ignore[attr-defined]
    return srv


def _load_cli_map(input_path: Optional[str], template_id: Optional[str]) -> Dict[str, Any]:
    if input_path:
        p = Path(input_path)
        raw_text = p.read_text(encoding="utf-8")
        if p.suffix.lower() == ".vmf":
            return import_vmf(raw_text, name=p.stem)
        return normalize_map(json.loads(raw_text))

    tid = template_id or "de_competitive_5v5"
    tpl = get_template(tid)
    if tpl is None:
        raise ValueError(f"Unknown template '{tid}'. Available: {', '.join(list_template_ids())}")
    return tpl


def _run_cli_export(map_data: Dict[str, Any], out_path: Path, fmt: str) -> None:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    fmt_clean = fmt.strip().lower()
    if fmt_clean == "vmap":
        out_path.write_text(export_vmap(map_data), encoding="utf-8")
    elif fmt_clean == "vmf":
        out_path.write_text(export_vmf(map_data), encoding="utf-8")
    elif fmt_clean == "obj":
        obj_txt, mtl_txt = export_obj(map_data)
        out_path.write_text(obj_txt, encoding="utf-8")
        out_path.with_suffix(".mtl").write_text(mtl_txt, encoding="utf-8")
    elif fmt_clean == "gltf":
        out_path.write_text(export_gltf(map_data), encoding="utf-8")
    elif fmt_clean == "cfg":
        out_path.write_text(export_practice_cfg(map_data), encoding="utf-8")
    elif fmt_clean in ("overview_txt", "overview"):
        out_path.write_text(export_overview_txt(map_data), encoding="utf-8")
    elif fmt_clean in ("radar", "png"):
        png_bytes, ov_txt, _ = export_radar_png(map_data, size=1024)
        out_path.write_bytes(png_bytes)
        out_path.with_suffix(".txt").write_text(ov_txt, encoding="utf-8")
    elif fmt_clean in ("zip", "addon-zip", "addon"):
        out_path.write_bytes(export_addon_zip(map_data))
    elif fmt_clean in ("json", "cs2map"):
        out_path.write_text(json.dumps(normalize_map(map_data), indent=2), encoding="utf-8")
    else:
        raise ValueError(f"Unsupported --format '{fmt}'")


def build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="CS2MapStudio",
        description="CS2 Map Studio Lite - 1-Click Source 2 Desktop Studio",
    )
    parser.add_argument("--host", default="127.0.0.1", help="HTTP bind address (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=18765, help="HTTP port (default: 18765)")
    parser.add_argument("--no-browser", action="store_true", help="Do not open desktop app window on startup")
    parser.add_argument("--installed-run", action="store_true", help="Run installed desktop app + system tray mode")
    parser.add_argument("--install", action="store_true", help="Run 1-click auto-installer immediately")
    parser.add_argument("--uninstall", action="store_true", help="Uninstall CS2 Map Studio Lite")
    parser.add_argument("--template", help=f"Template ID ({', '.join(list_template_ids())})")
    parser.add_argument("--input", help="Input .json/.cs2map.json or .vmf file for export")
    parser.add_argument("--validate", metavar="JSON_PATH", help="Validate a map JSON/VMF file (or 'template') and exit")
    parser.add_argument("--export", metavar="OUT_PATH", help="Export map to output file path and exit")
    parser.add_argument(
        "--format",
        default="vmap",
        help="Export format for --export: vmap, vmf, obj, gltf, cfg, overview_txt, radar, zip, json",
    )
    return parser


def _verify_self_health(host: str, port: int) -> bool:
    check_host = "127.0.0.1" if host in ("", "0.0.0.0") else host
    url = f"http://{check_host}:{port}/api/health"
    for _ in range(8):
        try:
            with urllib.request.urlopen(url, timeout=0.4) as resp:
                if resp.status == 200:
                    data = json.loads(resp.read().decode("utf-8"))
                    return bool(data.get("ok") is True and data.get("app") == "CS2MapStudioLite")
        except Exception:
            time.sleep(0.03)
    return False


def _run_installed_desktop_app(host: str, preferred_port: int, no_browser: bool, template: Optional[str]) -> int:
    install_dir = get_default_install_dir()
    existing_url = check_existing_instance(install_dir)
    if existing_url:
        if not no_browser and os.environ.get("CS2STUDIO_NO_LAUNCH") != "1":
            open_native_app_window(existing_url)
        return 0

    candidate_ports = list(range(preferred_port, preferred_port + 21)) + [0]
    srv: Optional[StudioHTTPServer] = None
    server_thread: Optional[threading.Thread] = None

    for cand_port in candidate_ports:
        try:
            cand_srv = create_server(host, cand_port)
        except OSError:
            continue
        th = threading.Thread(target=cand_srv.serve_forever, daemon=True)
        th.start()
        bound_port = cand_srv.server_address[1]
        if _verify_self_health(host, bound_port):
            srv = cand_srv
            server_thread = th
            break
        try:
            cand_srv.shutdown()
            cand_srv.server_close()
        except Exception:
            pass

    if srv is None or server_thread is None:
        return 1

    actual_port = srv.server_address[1]
    url = f"http://{host}:{actual_port}"
    url_open = f"{url}/?template={urllib.parse.quote(template)}" if template else url

    write_instance_lock(install_dir, actual_port)

    if not no_browser and os.environ.get("CS2STUDIO_NO_LAUNCH") != "1":
        threading.Timer(0.20, lambda: open_native_app_window(url_open)).start()

    cleaned = {"done": False}

    def _cleanup() -> None:
        if cleaned["done"]:
            return
        cleaned["done"] = True
        remove_instance_lock(install_dir, expected_pid=os.getpid())
        try:
            srv.shutdown()
            srv.server_close()
        except Exception:
            pass

    try:
        run_system_tray(url_open, install_dir, on_quit=_cleanup)
    finally:
        _cleanup()
    return 0


def main(argv: Optional[List[str]] = None) -> int:
    ensure_safe_stdio()
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    # Ignore positional .cs2map file path if opened via file association before parsing flags
    filtered_argv: List[str] = []
    project_arg: Optional[str] = None
    i = 0
    while i < len(raw_argv):
        tok = raw_argv[i]
        if not tok.startswith("-") and tok.lower().endswith((".cs2map", ".json")) and Path(tok).is_file():
            project_arg = tok
            i += 1
            continue
        filtered_argv.append(tok)
        i += 1

    parser = build_arg_parser()
    args = parser.parse_args(filtered_argv)

    if args.uninstall:
        run_uninstaller()
        return 0

    if args.install:
        run_auto_installer()
        return 0

    if args.validate:
        if args.validate.lower() == "template" or (args.template and not Path(args.validate).exists()):
            target_map = _load_cli_map(None, args.template or args.validate)
        else:
            target_map = _load_cli_map(args.validate, args.template)
        res = validate_map(target_map)
        _safe_write_line(sys.stdout, json.dumps(res, indent=2))
        return 0 if res["valid"] else 1

    if args.export:
        target_map = _load_cli_map(args.input or project_arg, args.template)
        out_file = Path(args.export)
        fmt = args.format
        if fmt == "vmap" and out_file.suffix.lower().lstrip(".") in (
            "vmf",
            "obj",
            "gltf",
            "cfg",
            "png",
            "zip",
            "json",
        ):
            fmt = out_file.suffix.lower().lstrip(".")
        _run_cli_export(target_map, out_file, fmt)
        _safe_write_line(sys.stdout, f"[CS2MapStudio] Exported '{target_map['meta']['name']}' ({fmt}) -> {out_file}")
        return 0

    explicit_server_flags = any(
        flag in filtered_argv for flag in ("--port", "--host", "--no-browser", "--template")
    )

    # 1-Click Auto-Installer Mode when double-clicking standalone CS2MapStudio_Setup.exe outside install_dir
    if getattr(sys, "frozen", False) and not args.installed_run and not explicit_server_flags:
        if not is_running_from_install_dir():
            run_auto_installer()
            return 0
        return _run_installed_desktop_app(args.host, args.port, args.no_browser, args.template)

    if args.installed_run:
        return _run_installed_desktop_app(args.host, args.port, args.no_browser, args.template)

    # Standard Server Mode (used by python app.py & automated HTTP QA tests)
    srv = create_server(args.host, args.port)
    actual_port = srv.server_address[1]
    url = f"http://{args.host}:{actual_port}"
    url_open = f"{url}/?template={urllib.parse.quote(args.template)}" if args.template else url

    cs2 = detect_cs2_paths()
    _safe_write_line(sys.stdout, "============================================================")
    _safe_write_line(sys.stdout, "  CS2 Map Studio Lite // Zero-Dependency WebGL2 CAD Studio  ")
    _safe_write_line(sys.stdout, f"  Listening on : {url}")
    _safe_write_line(
        sys.stdout,
        f"  CS2 Compiler : {'FOUND (' + str(cs2['resourceCompiler']) + ')' if cs2['installed'] else 'Offline / Template Mode'}",
    )
    _safe_write_line(sys.stdout, "============================================================")

    if not args.no_browser and os.environ.get("CS2STUDIO_NO_LAUNCH") != "1":
        threading.Timer(0.30, lambda: open_native_app_window(url_open)).start()

    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        _safe_write_line(sys.stdout, "[CS2MapStudio] Shutting down...")
    finally:
        srv.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
