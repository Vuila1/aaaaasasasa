#!/usr/bin/env python3
"""End-to-end unit, installer & HTTP contract test suite for CS2 Map Studio Lite.

Uses only the Python 3 standard library (`unittest`, `urllib.request`, `subprocess`,
`zipfile`, `base64`, `struct`, `json`, `tempfile`) against an ephemeral localhost port.
"""

from __future__ import annotations

import base64
import http.server
import io
import json
import os
from pathlib import Path
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.parse
import urllib.request
import zipfile

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

APP_PATH = ROOT_DIR / "app.py"

PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"
EXPECTED_TEMPLATES = {
    "de_competitive_5v5",
    "de_wingman_2v2",
    "aim_duel_1v1",
    "surf_ramp_arena",
    "ze_holdout_bunker",
}


def _find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def _extract_map_payload(data: dict) -> dict:
    """Unwrap canonical `{meta, world, brushes, entities}` map dict from response."""
    if isinstance(data, dict):
        if {"meta", "world", "brushes", "entities"}.issubset(data.keys()):
            return data
        for key in ("map", "template", "data"):
            nested = data.get(key)
            if isinstance(nested, dict) and {"meta", "world", "brushes", "entities"}.issubset(
                nested.keys()
            ):
                return nested
    raise AssertionError(f"Response does not contain canonical map schema: keys={list(data)}")


class CS2MapStudioIntegrationTests(unittest.TestCase):
    """Verifies shared schema contract, auto-installer, and all HTTP endpoints."""

    proc: subprocess.Popen | None = None
    base_url: str = ""
    template_5v5: dict = {}

    @classmethod
    def setUpClass(cls) -> None:
        if not APP_PATH.is_file():
            raise RuntimeError(f"Missing backend entrypoint: {APP_PATH}")

        port = _find_free_port()
        cls.base_url = f"http://127.0.0.1:{port}"
        cls.proc = subprocess.Popen(
            [
                sys.executable,
                "-B",
                str(APP_PATH),
                "--host",
                "127.0.0.1",
                "--port",
                str(port),
                "--no-browser",
            ],
            cwd=str(ROOT_DIR),
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
        )

        deadline = time.time() + 10.0
        last_err: Exception | None = None
        while time.time() < deadline:
            if cls.proc.poll() is not None:
                out, err = cls.proc.communicate(timeout=2)
                raise RuntimeError(
                    f"app.py exited prematurely (code {cls.proc.returncode}).\n"
                    f"STDOUT:\n{out}\nSTDERR:\n{err}"
                )
            try:
                status, body, _ = cls._raw_request("GET", "/api/health")
                if status == 200 and body:
                    break
            except Exception as exc:  # noqa: BLE001
                last_err = exc
                time.sleep(0.1)
        else:
            cls.tearDownClass()
            raise RuntimeError(f"Timed out waiting for {cls.base_url}/api/health: {last_err}")

        status, data = cls._json_request("GET", "/api/templates/de_competitive_5v5")
        if status != 200:
            raise RuntimeError(f"Failed to fetch de_competitive_5v5 template: HTTP {status}")
        cls.template_5v5 = _extract_map_payload(data)

    @classmethod
    def tearDownClass(cls) -> None:
        if cls.proc is not None:
            if cls.proc.poll() is None:
                cls.proc.terminate()
                try:
                    cls.proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    cls.proc.kill()
                    cls.proc.wait(timeout=2)
            if cls.proc.stdout:
                cls.proc.stdout.close()
            if cls.proc.stderr:
                cls.proc.stderr.close()
            cls.proc = None

    @classmethod
    def _raw_request(
        cls, method: str, path: str, payload: dict | None = None
    ) -> tuple[int, bytes, dict]:
        body_bytes = None
        headers = {"Accept": "*/*"}
        if payload is not None:
            body_bytes = json.dumps(payload).encode("utf-8")
            headers["Content-Type"] = "application/json; charset=utf-8"
        req = urllib.request.Request(
            f"{cls.base_url}{path}",
            data=body_bytes,
            headers=headers,
            method=method,
        )
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                return resp.status, resp.read(), dict(resp.headers.items())
        except urllib.error.HTTPError as err:
            return err.code, err.read(), dict(err.headers.items())

    @classmethod
    def _json_request(
        cls, method: str, path: str, payload: dict | None = None
    ) -> tuple[int, dict]:
        status, raw, _ = cls._raw_request(method, path, payload)
        parsed = json.loads(raw.decode("utf-8"))
        return status, parsed

    def test_01_root_and_health(self) -> None:
        status, html_bytes, headers = self._raw_request("GET", "/")
        self.assertEqual(status, 200)
        html_text = html_bytes.decode("utf-8", errors="replace")
        self.assertIn("<!DOCTYPE HTML", html_text.upper())
        self.assertIn("viewport-3d", html_text)
        content_type = headers.get("Content-Type", headers.get("content-type", ""))
        self.assertIn("text/html", content_type.lower())

        h_status, health = self._json_request("GET", "/api/health")
        self.assertEqual(h_status, 200)
        self.assertTrue(health.get("ok", True))
        self.assertEqual(health.get("app"), "CS2MapStudioLite")

    def test_02_templates_and_z_up_schema(self) -> None:
        status, data = self._json_request("GET", "/api/templates")
        self.assertEqual(status, 200)
        items = data.get("templates", data) if isinstance(data, dict) else data
        self.assertIsInstance(items, list)
        template_ids = {
            (item["id"] if isinstance(item, dict) else str(item)) for item in items
        }
        self.assertTrue(
            EXPECTED_TEMPLATES.issubset(template_ids),
            f"Missing expected templates: {EXPECTED_TEMPLATES - template_ids}",
        )

        m = self.template_5v5
        for key in ("meta", "world", "brushes", "entities"):
            self.assertIn(key, m)

        self.assertGreater(len(m["brushes"]), 5, "Expected rich 5v5 architectural brushwork")
        self.assertGreaterEqual(len(m["entities"]), 10, "Expected T/CT spawns, sites & lighting")

        for brush in m["brushes"]:
            self.assertIn("id", brush)
            self.assertIn("type", brush)
            self.assertEqual(len(brush["pos"]), 3, f"Brush {brush.get('id')} pos must be [x,y,z]")
            self.assertEqual(
                len(brush["size"]), 3, f"Brush {brush.get('id')} size must be [dx,dy,dz]"
            )
            for dim in brush["size"]:
                self.assertGreater(float(dim), 0.0, "Brush full size [dx,dy,dz] must be positive")

        classnames = {e.get("classname") for e in m["entities"]}
        self.assertIn("info_player_terrorist", classnames)
        self.assertIn("info_player_counterterrorist", classnames)
        self.assertIn("func_bomb_target", classnames)
        for ent in m["entities"]:
            self.assertEqual(len(ent["pos"]), 3)
            self.assertEqual(len(ent["size"]), 3)

    def test_03_validate_valid_and_empty_map(self) -> None:
        status, valid_res = self._json_request(
            "POST", "/api/validate", {"map": self.template_5v5}
        )
        self.assertEqual(status, 200)
        self.assertTrue(valid_res.get("ok", True))
        errors = [
            iss for iss in valid_res.get("issues", []) if iss.get("severity") == "error"
        ]
        self.assertTrue(
            valid_res.get("valid"),
            f"de_competitive_5v5 should pass validation without errors, got: {errors}",
        )
        self.assertEqual(len(errors), 0)

        empty_map = {
            "meta": {
                "name": "de_empty_check",
                "author": "UnitTest",
                "version": "1.0",
                "gameMode": "defusal",
                "gridSize": 16,
            },
            "world": {"skyname": "sky_csgo_cloudy01"},
            "brushes": [],
            "entities": [],
        }
        e_status, empty_res = self._json_request("POST", "/api/validate", {"map": empty_map})
        self.assertEqual(e_status, 200)
        self.assertFalse(empty_res.get("valid"), "Empty defusal map must fail validation")
        issues = empty_res.get("issues", [])
        self.assertGreater(len(issues), 0)

        combined_text = " ".join(
            f"{i.get('code', '')} {i.get('message', '')}".lower() for i in issues
        )
        self.assertTrue(
            "spawn" in combined_text or "terrorist" in combined_text or "player" in combined_text,
            f"Expected missing spawn diagnostic in: {issues}",
        )
        self.assertTrue(
            "light" in combined_text or "sun" in combined_text,
            f"Expected missing light diagnostic in: {issues}",
        )

    def test_04_export_all_text_and_gltf_formats(self) -> None:
        formats = ["vmap", "vmf", "obj", "gltf", "cfg", "overview_txt"]
        for fmt in formats:
            with self.subTest(format=fmt):
                status, res = self._json_request(
                    "POST", "/api/export", {"map": self.template_5v5, "format": fmt}
                )
                self.assertEqual(status, 200, f"Export {fmt} failed with HTTP {status}")
                self.assertTrue(res.get("ok"), f"Export {fmt} returned ok=False: {res}")
                content = res.get("content", "")
                self.assertIsInstance(content, str)
                self.assertGreater(len(content), 32, f"Export {fmt} returned empty/stub output")

                if fmt == "vmap":
                    self.assertIn("keyvalues2", content.lower())
                    self.assertIn("CMapWorld", content)
                elif fmt == "vmf":
                    self.assertIn("world", content)
                    self.assertIn("solid", content)
                    self.assertIn("plane", content)
                    self.assertIn("entity", content)
                elif fmt == "obj":
                    self.assertIn("mtllib", content)
                    self.assertRegex(content, r"(?m)^v\s+")
                    self.assertRegex(content, r"(?m)^f\s+")
                elif fmt == "gltf":
                    gltf = json.loads(content)
                    self.assertEqual(gltf.get("asset", {}).get("version"), "2.0")
                    self.assertGreater(len(gltf.get("meshes", [])), 0)
                    self.assertGreater(len(gltf.get("buffers", [])), 0)
                elif fmt == "cfg":
                    self.assertIn("sv_cheats", content)
                elif fmt == "overview_txt":
                    self.assertIn("pos_x", content)
                    self.assertIn("pos_y", content)
                    self.assertIn("scale", content)

    def test_05_export_radar_png_and_overview(self) -> None:
        status, res = self._json_request(
            "POST", "/api/export/radar", {"map": self.template_5v5, "size": 512}
        )
        self.assertEqual(status, 200)
        self.assertTrue(res.get("ok"))

        png_bytes = base64.b64decode(res["pngBase64"])
        self.assertTrue(
            png_bytes.startswith(PNG_SIGNATURE),
            "Decoded radar image does not start with PNG magic header",
        )
        chunk_type = png_bytes[12:16]
        self.assertEqual(chunk_type, b"IHDR")
        width, height = struct.unpack(">II", png_bytes[16:24])
        self.assertEqual((width, height), (512, 512))

        overview_txt = res.get("overviewTxt", "")
        self.assertIn("pos_x", overview_txt)
        self.assertIn("pos_y", overview_txt)
        self.assertIn("scale", overview_txt)

    def test_06_export_addon_zip_bundle(self) -> None:
        status, res = self._json_request(
            "POST", "/api/export/addon-zip", {"map": self.template_5v5}
        )
        self.assertEqual(status, 200)
        self.assertTrue(res.get("ok"))

        zip_bytes = base64.b64decode(res["zipBase64"])
        with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
            names = zf.namelist()
            self.assertGreaterEqual(len(names), 5)
            self.assertTrue(any(n.endswith(".vmap") for n in names), f"Missing .vmap in {names}")
            self.assertTrue(any(n.endswith(".vmf") for n in names), f"Missing .vmf in {names}")
            self.assertTrue(
                any(n.endswith("_radar.png") for n in names), f"Missing _radar.png in {names}"
            )
            self.assertTrue(any(n.endswith(".txt") for n in names), f"Missing .txt in {names}")
            self.assertTrue(any(n.endswith(".cfg") for n in names), f"Missing .cfg in {names}")

            for entry in names:
                data = zf.read(entry)
                self.assertGreater(len(data), 0, f"Archive entry {entry} is empty")

    def test_07_vmf_round_trip_import(self) -> None:
        exp_status, exp_res = self._json_request(
            "POST", "/api/export", {"map": self.template_5v5, "format": "vmf"}
        )
        self.assertEqual(exp_status, 200)
        vmf_text = exp_res["content"]

        imp_status, imp_res = self._json_request(
            "POST",
            "/api/import/vmf",
            {"content": vmf_text, "name": "de_roundtrip_5v5"},
        )
        self.assertEqual(imp_status, 200)
        self.assertTrue(imp_res.get("ok"))

        imported_map = _extract_map_payload(imp_res)
        orig_brushes = self.template_5v5["brushes"]
        orig_entities = self.template_5v5["entities"]

        self.assertGreaterEqual(
            len(imported_map["brushes"]),
            len(orig_brushes),
            "VMF round-trip lost brush solids",
        )
        self.assertGreaterEqual(
            len(imported_map["entities"]),
            len(orig_entities),
            "VMF round-trip lost map entities",
        )

        imp_classes = {e.get("classname") for e in imported_map["entities"]}
        self.assertIn("info_player_terrorist", imp_classes)
        self.assertIn("info_player_counterterrorist", imp_classes)
        self.assertIn("func_bomb_target", imp_classes)

    def test_08_compile_dry_run(self) -> None:
        status, res = self._json_request(
            "POST",
            "/api/compile",
            {"map": self.template_5v5, "dryRun": True},
        )
        self.assertEqual(status, 200)
        self.assertTrue(res.get("ok"), f"Dry-run compile failed: {res}")
        serialized = json.dumps(res).lower()
        self.assertIn("resourcecompiler", serialized)

    def test_09_installer_ico_header_and_png_frames(self) -> None:
        from core import installer

        ico_bytes = installer.generate_ico_bytes()
        self.assertIsInstance(ico_bytes, (bytes, bytearray))
        self.assertGreater(len(ico_bytes), 256)

        reserved, ico_type, count = struct.unpack("<HHH", ico_bytes[:6])
        self.assertEqual(reserved, 0, "ICO reserved field must be 0")
        self.assertEqual(ico_type, 1, "ICO type field must be 1 (icon)")
        self.assertGreaterEqual(count, 4, "Expected multi-size ICO (16, 32, 48, 256)")

        seen_sizes: set[int] = set()
        for idx in range(count):
            entry_off = 6 + idx * 16
            w_raw, h_raw, _, _, _, _, size_bytes, data_off = struct.unpack(
                "<BBBBHHII", ico_bytes[entry_off : entry_off + 16]
            )
            width = 256 if w_raw == 0 else w_raw
            height = 256 if h_raw == 0 else h_raw
            self.assertEqual(width, height)
            seen_sizes.add(width)
            frame = ico_bytes[data_off : data_off + size_bytes]
            self.assertEqual(len(frame), size_bytes)
            self.assertTrue(
                frame.startswith(PNG_SIGNATURE),
                f"ICO frame {width}x{height} is not valid PNG-in-ICO",
            )

        self.assertTrue({16, 32, 48, 256}.issubset(seen_sizes), f"Sizes found: {seen_sizes}")

    def test_10_installer_sandbox_auto_install(self) -> None:
        from core import installer

        with tempfile.TemporaryDirectory(prefix="cs2studio_sandbox_") as tmp_dir:
            install_dir = Path(tmp_dir) / "CS2MapStudio"
            fake_exe = Path(tmp_dir) / "FakeSetupSource.exe"
            fake_exe.write_bytes(b"MZ_FAKE_SETUP_BINARY_PAYLOAD")

            env_keys = (
                "CS2STUDIO_INSTALL_DIR",
                "CS2STUDIO_SKIP_SYSTEM_INTEGRATION",
                "CS2STUDIO_NO_LAUNCH",
            )
            saved_env = {k: os.environ.get(k) for k in env_keys}
            os.environ["CS2STUDIO_INSTALL_DIR"] = str(install_dir)
            os.environ["CS2STUDIO_SKIP_SYSTEM_INTEGRATION"] = "1"
            os.environ["CS2STUDIO_NO_LAUNCH"] = "1"
            try:
                fn = getattr(installer, "run_auto_installer", None) or getattr(
                    installer, "install_application", None
                )
                self.assertIsNotNone(
                    fn, "core.installer must expose run_auto_installer"
                )
                # Support common optional kwargs gracefully across implementations
                import inspect

                sig = inspect.signature(fn)
                kwargs: dict = {}
                if "install_dir" in sig.parameters:
                    kwargs["install_dir"] = install_dir
                if "source_exe" in sig.parameters:
                    kwargs["source_exe"] = fake_exe
                if "show_gui" in sig.parameters:
                    kwargs["show_gui"] = False
                if "headless" in sig.parameters:
                    kwargs["headless"] = True
                fn(**kwargs)
            finally:
                for k, old_val in saved_env.items():
                    if old_val is None:
                        os.environ.pop(k, None)
                    else:
                        os.environ[k] = old_val

            self.assertTrue(install_dir.is_dir(), "Install directory was not created")
            ico_path = install_dir / "cs2mapstudio.ico"
            cfg_path = install_dir / "config.json"
            exe_path = install_dir / "CS2MapStudio.exe"
            self.assertTrue(exe_path.is_file(), f"Missing installed exe at {exe_path}")
            self.assertTrue(ico_path.is_file(), f"Missing installed icon at {ico_path}")
            self.assertTrue(cfg_path.is_file(), f"Missing config.json at {cfg_path}")
            cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
            self.assertIsInstance(cfg, dict)
            self.assertTrue((install_dir / "projects").is_dir())
            self.assertTrue((install_dir / "exports").is_dir())

    def test_11_noconsole_null_stdio_http_handler_safety(self) -> None:
        """Simulates PyInstaller `--noconsole` (`sys.stdout = None`, `sys.stderr = None`)."""
        port = _find_free_port()
        with tempfile.TemporaryDirectory(prefix="cs2studio_log_") as tmp_appdata:
            driver = (
                "import os, sys, runpy\n"
                f"os.environ['LOCALAPPDATA'] = {tmp_appdata!r}\n"
                "sys.stdout = None\n"
                "sys.stderr = None\n"
                f"sys.argv = [{str(APP_PATH)!r}, '--host', '127.0.0.1', '--port', '{port}', '--no-browser']\n"
                f"runpy.run_path({str(APP_PATH)!r}, run_name='__main__')\n"
            )
            sub = subprocess.Popen(
                [sys.executable, "-B", "-c", driver],
                cwd=str(ROOT_DIR),
                stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE,
                text=True,
            )
            try:
                url_health = f"http://127.0.0.1:{port}/api/health"
                url_root = f"http://127.0.0.1:{port}/"
                deadline = time.time() + 8.0
                healthy = False
                while time.time() < deadline:
                    if sub.poll() is not None:
                        _, err_out = sub.communicate(timeout=2)
                        self.fail(
                            f"app.py crashed when sys.stdout/stderr were None "
                            f"(exit {sub.returncode}): {err_out}"
                        )
                    try:
                        with urllib.request.urlopen(url_health, timeout=3) as resp:
                            if resp.status == 200:
                                healthy = True
                                break
                    except Exception:  # noqa: BLE001
                        time.sleep(0.1)
                self.assertTrue(healthy, "Server did not come up under stdout=None / stderr=None")

                with urllib.request.urlopen(url_root, timeout=5) as root_resp:
                    self.assertEqual(root_resp.status, 200)
                    self.assertIn(b"viewport-3d", root_resp.read())
            finally:
                if sub.poll() is None:
                    sub.terminate()
                    try:
                        sub.wait(timeout=4)
                    except subprocess.TimeoutExpired:
                        sub.kill()
                        sub.wait(timeout=2)
                if sub.stderr:
                    sub.stderr.close()

    def test_12_windows_port_collision_and_identity_guard(self) -> None:
        """Prevents SO_REUSEADDR port hijacking and rejects non-CS2MapStudio /api/health."""
        import app as studio_app
        from core import installer

        class _ForeignViewerHandler(http.server.BaseHTTPRequestHandler):
            def log_message(self, format: str, *args: object) -> None:  # noqa: A002
                return

            def do_GET(self) -> None:  # noqa: N802
                payload = json.dumps({"ok": True, "cache_exists": True}).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

        foreign_srv = http.server.HTTPServer(("127.0.0.1", 0), _ForeignViewerHandler)
        occupied_port = int(foreign_srv.server_address[1])
        foreign_thread = threading.Thread(target=foreign_srv.serve_forever, daemon=True)
        foreign_thread.start()
        try:
            # 1. Must refuse binding an already-listening port (no SO_REUSEADDR hijack)
            with self.assertRaises(OSError):
                dup_srv = studio_app.create_server("127.0.0.1", occupied_port, quiet=True)
                dup_srv.server_close()

            # 2. Must reject foreign /api/health lacking app == "CS2MapStudioLite" and purge stale lock
            with tempfile.TemporaryDirectory(prefix="cs2studio_lock_") as tmp_dir:
                inst_dir = Path(tmp_dir)
                lock_file = inst_dir / "instance.json"
                lock_file.write_text(
                    json.dumps(
                        {
                            "pid": 999999,
                            "port": occupied_port,
                            "url": f"http://127.0.0.1:{occupied_port}",
                        }
                    ),
                    encoding="utf-8",
                )
                found = installer.check_existing_instance(inst_dir)
                self.assertIsNone(
                    found,
                    "check_existing_instance must return None for foreign /api/health service",
                )
                self.assertFalse(
                    lock_file.exists(),
                    "Stale/foreign instance.json lock must be cleaned up automatically",
                )

                # 3. Genuine CS2MapStudioLite server must be accepted
                real_port = int(urllib.parse.urlparse(self.base_url).port or 0)
                lock_file.write_text(
                    json.dumps(
                        {
                            "pid": os.getpid(),
                            "port": real_port,
                            "url": self.base_url,
                        }
                    ),
                    encoding="utf-8",
                )
                accepted = installer.check_existing_instance(inst_dir)
                self.assertEqual(accepted, f"http://127.0.0.1:{real_port}")
        finally:
            foreign_srv.shutdown()
            foreign_srv.server_close()
            foreign_thread.join(timeout=3)


if __name__ == "__main__":
    unittest.main(verbosity=2)
