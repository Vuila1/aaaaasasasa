#!/usr/bin/env python3
"""Build zero-console 1-click auto-installer executable CS2MapStudio_Setup.exe via PyInstaller."""

from __future__ import annotations

import argparse
import json
import os
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SETUP_NAME = "CS2MapStudio_Setup"
EXE_NAME = f"{SETUP_NAME}.exe" if os.name == "nt" else SETUP_NAME
LEGACY_EXE_NAME = "CS2MapStudio.exe"
IMAGE_SUBSYSTEM_WINDOWS_GUI = 2

EXCLUDED_MODULES = [
    "tkinter",
    "_tkinter",
    "tcl",
    "unittest",
    "test",
    "pydoc",
    "pydoc_data",
    "sqlite3",
    "_sqlite3",
    "idlelib",
    "turtle",
    "turtledemo",
    "ensurepip",
    "venv",
    "lib2to3",
    "numpy",
    "scipy",
    "pandas",
    "PIL",
    "matplotlib",
    "pytest",
    "setuptools",
    "pip",
    "wheel",
]

REQUIRED_PATHS = [
    "app.py",
    "core/__init__.py",
    "core/installer.py",
    "core/schema.py",
    "core/templates.py",
    "core/validator.py",
    "core/exporters.py",
    "core/importers.py",
    "core/compiler.py",
    "static/index.html",
    "static/css/studio.css",
    "static/js/materials.js",
    "static/js/tools.js",
    "static/js/viewport3d.js",
    "static/js/viewport2d.js",
    "static/js/app.js",
]


def verify_source_tree() -> None:
    missing = [rel for rel in REQUIRED_PATHS if not (ROOT / rel).exists()]
    if missing:
        raise FileNotFoundError(
            f"Missing required project files before PyInstaller build: {', '.join(missing)}"
        )
    app_src = (ROOT / "app.py").read_text(encoding="utf-8", errors="replace")
    if "_MEIPASS" not in app_src:
        raise RuntimeError(
            "app.py does not reference sys._MEIPASS; frozen single-file static resolution would fail."
        )
    if "ensure_safe_stdio" not in app_src:
        raise RuntimeError(
            "app.py does not call ensure_safe_stdio(); --noconsole mode would fail on None stdout/stderr."
        )


def clean_build_artifacts(remove_legacy_exe: bool = True) -> None:
    build_dir = ROOT / "build"
    if build_dir.exists():
        shutil.rmtree(build_dir, ignore_errors=True)
    for spec_name in (f"{SETUP_NAME}.spec", "CS2MapStudio.spec"):
        stray_spec = ROOT / spec_name
        if stray_spec.exists():
            stray_spec.unlink()
    if remove_legacy_exe:
        legacy_exe = ROOT / LEGACY_EXE_NAME
        if legacy_exe.exists():
            legacy_exe.unlink()


def read_pe_subsystem(exe_path: Path) -> int:
    data = exe_path.read_bytes()
    if len(data) < 0x100 or data[:2] != b"MZ":
        raise RuntimeError(f"{exe_path.name} is not a valid Win32 PE executable (missing MZ header)")
    e_lfanew = struct.unpack_from("<I", data, 0x3C)[0]
    if data[e_lfanew : e_lfanew + 4] != b"PE\x00\x00":
        raise RuntimeError(f"{exe_path.name} is missing PE\\0\\0 signature at 0x{e_lfanew:X}")
    opt_offset = e_lfanew + 4 + 20
    magic = struct.unpack_from("<H", data, opt_offset)[0]
    if magic not in (0x10B, 0x20B):
        raise RuntimeError(f"{exe_path.name} has unexpected PE OptionalHeader Magic 0x{magic:X}")
    subsystem = struct.unpack_from("<H", data, opt_offset + 68)[0]
    return int(subsystem)


def verify_gui_subsystem(exe_path: Path) -> None:
    if os.name != "nt":
        return
    subsystem = read_pe_subsystem(exe_path)
    if subsystem != IMAGE_SUBSYSTEM_WINDOWS_GUI:
        raise RuntimeError(
            f"{exe_path.name} PE Subsystem is {subsystem}, expected {IMAGE_SUBSYSTEM_WINDOWS_GUI} (WINDOWS_GUI)"
        )
    print(f"[verify] {exe_path.name} PE Subsystem == {subsystem} (IMAGE_SUBSYSTEM_WINDOWS_GUI: zero console window)")


def generate_build_icon() -> Path:
    if str(ROOT) not in sys.path:
        sys.path.insert(0, str(ROOT))
    from core.installer import generate_ico_bytes

    ico_bytes = generate_ico_bytes()
    if len(ico_bytes) < 64 or ico_bytes[:4] != b"\x00\x00\x01\x00":
        raise RuntimeError("generate_ico_bytes() did not return valid Win32 ICO bytes")

    ico_path = ROOT / "build" / "cs2mapstudio.ico"
    ico_path.parent.mkdir(parents=True, exist_ok=True)
    ico_path.write_bytes(ico_bytes)
    print(f"[icon] Generated multi-size custom icon {ico_path} ({len(ico_bytes):,} bytes)")
    return ico_path


def find_free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


def terminate_process_tree(proc: subprocess.Popen[bytes]) -> None:
    if proc.poll() is None:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(proc.pid)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=False,
            )
        else:
            proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait(timeout=3)
    for stream in (proc.stdout, proc.stderr):
        if stream is not None:
            try:
                stream.close()
            except Exception:
                pass


def smoke_test_executable(exe_path: Path, port: int | None = None) -> None:
    verify_gui_subsystem(exe_path)
    test_port = port or find_free_port()

    with tempfile.TemporaryDirectory(
        prefix="cs2_setup_src_", ignore_cleanup_errors=True
    ) as setup_src_dir, tempfile.TemporaryDirectory(
        prefix="cs2_inst_test_", ignore_cleanup_errors=True
    ) as target_inst_dir:
        setup_dir_path = Path(setup_src_dir)
        install_dir_path = Path(target_inst_dir) / "CS2MapStudio"

        isolated_setup = setup_dir_path / exe_path.name
        shutil.copy2(exe_path, isolated_setup)

        # Phase 1: Double-click simulation (0 CLI args) -> 1-click sandbox auto-install
        print(f"[smoke] Testing 1-click auto-installer {isolated_setup.name} -> {install_dir_path}...")
        env = os.environ.copy()
        env["CS2STUDIO_INSTALL_DIR"] = str(install_dir_path)
        env["CS2STUDIO_SKIP_SYSTEM_INTEGRATION"] = "1"
        env["CS2STUDIO_NO_LAUNCH"] = "1"

        install_res = subprocess.run(
            [str(isolated_setup)],
            cwd=str(setup_dir_path),
            env=env,
            timeout=30,
            capture_output=True,
        )
        if install_res.returncode != 0:
            raise RuntimeError(
                f"Auto-installer exited with code {install_res.returncode}.\n"
                f"STDOUT: {install_res.stdout.decode('utf-8', 'replace')}\n"
                f"STDERR: {install_res.stderr.decode('utf-8', 'replace')}"
            )

        installed_exe = install_dir_path / "CS2MapStudio.exe"
        installed_ico = install_dir_path / "cs2mapstudio.ico"
        installed_cfg = install_dir_path / "config.json"

        for expected in (installed_exe, installed_ico, installed_cfg, install_dir_path / "projects", install_dir_path / "exports"):
            if not expected.exists():
                raise FileNotFoundError(f"Auto-installer failed to create expected path: {expected}")

        verify_gui_subsystem(installed_exe)
        if installed_ico.read_bytes()[:4] != b"\x00\x00\x01\x00":
            raise RuntimeError("Installed cs2mapstudio.ico has invalid ICO header")
        cfg_data = json.loads(installed_cfg.read_text(encoding="utf-8"))
        if not isinstance(cfg_data, dict):
            raise RuntimeError("Installed config.json is not a valid JSON object")
        print("[smoke] Auto-install verified: CS2MapStudio.exe (GUI subsystem), cs2mapstudio.ico, config.json, projects/, exports/ created.")

        # Phase 2: Boot installed CS2MapStudio.exe under GUI subsystem (None stdout/stderr) and verify HTTP endpoints
        cmd = [str(installed_exe), "--port", str(test_port), "--no-browser"]
        print(
            f"[smoke] Launching installed {installed_exe} (GUI subsystem, zero external files) on port {test_port}..."
        )

        creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        proc = subprocess.Popen(
            cmd,
            cwd=str(install_dir_path),
            env=env,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            creationflags=creationflags,
        )
        try:
            base_url = f"http://127.0.0.1:{test_port}"
            deadline = time.time() + 20.0
            health_body = None
            last_err: Exception | None = None

            while time.time() < deadline:
                if proc.poll() is not None:
                    out, err = proc.communicate(timeout=3)
                    raise RuntimeError(
                        f"{installed_exe.name} exited prematurely with code {proc.returncode}.\n"
                        f"STDOUT:\n{out.decode('utf-8', 'replace')}\n"
                        f"STDERR:\n{err.decode('utf-8', 'replace')}"
                    )
                try:
                    with urllib.request.urlopen(f"{base_url}/api/health", timeout=1.5) as resp:
                        if resp.status == 200:
                            health_body = resp.read().decode("utf-8", "replace")
                            break
                except Exception as exc:
                    last_err = exc
                    time.sleep(0.25)

            if health_body is None:
                raise RuntimeError(f"Timed out waiting for {base_url}/api/health ({last_err})")

            health_json = json.loads(health_body)
            if health_json.get("app") != "CS2MapStudioLite":
                raise RuntimeError(f"/api/health returned unexpected app identity: {health_body}")

            for route, marker in [
                ("/", "<title>CS2 Map Studio Lite"),
                ("/static/css/studio.css", "viewport"),
                ("/static/js/app.js", "CS2"),
                ("/api/templates/de_competitive_5v5", "de_competitive_5v5"),
            ]:
                with urllib.request.urlopen(f"{base_url}{route}", timeout=3.0) as resp:
                    body = resp.read().decode("utf-8", "replace")
                    if resp.status != 200:
                        raise RuntimeError(f"GET {route} returned HTTP {resp.status}")
                    if marker and marker not in body:
                        raise RuntimeError(f"GET {route} missing expected marker '{marker}'")

            with urllib.request.urlopen(f"{base_url}/favicon.ico", timeout=3.0) as ico_resp:
                ico_payload = ico_resp.read()
                if ico_resp.status != 200 or len(ico_payload) < 64:
                    raise RuntimeError("GET /favicon.ico did not return valid icon bytes")

            print(
                "[smoke] OK: /api/health, /, /favicon.ico, /static/css/studio.css, /static/js/app.js, /api/templates/de_competitive_5v5 all 200 OK under GUI subsystem."
            )
        finally:
            terminate_process_tree(proc)
            time.sleep(0.25)


def build_executable(run_smoke: bool = True, smoke_port: int | None = None) -> Path:
    verify_source_tree()
    clean_build_artifacts(remove_legacy_exe=True)

    exe_path = ROOT / EXE_NAME
    if exe_path.exists():
        exe_path.unlink()

    ico_path = generate_build_icon()
    sep = os.pathsep
    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onefile",
        "--noconsole",
        "--windowed",
        f"--icon={ico_path}",
        "--name",
        SETUP_NAME,
        "--distpath",
        str(ROOT),
        "--workpath",
        str(ROOT / "build" / "pyinstaller_work"),
        "--specpath",
        str(ROOT / "build" / "pyinstaller_spec"),
        "--add-data",
        f"{ROOT / 'static'}{sep}static",
        "--add-data",
        f"{ROOT / 'core'}{sep}core",
    ]
    for mod in EXCLUDED_MODULES:
        cmd.extend(["--exclude-module", mod])
    cmd.append(str(ROOT / "app.py"))

    print(f"[build] Running PyInstaller --onefile --noconsole --windowed build for {EXE_NAME}...")
    try:
        subprocess.run(cmd, cwd=str(ROOT), check=True)
    finally:
        clean_build_artifacts(remove_legacy_exe=True)

    if not exe_path.exists():
        raise FileNotFoundError(f"Expected output binary not found: {exe_path}")

    size_bytes = exe_path.stat().st_size
    size_mb = size_bytes / (1024 * 1024)
    print(f"[build] Built {exe_path} ({size_mb:.2f} MB / {size_bytes:,} bytes)")
    if size_mb >= 50.0:
        raise RuntimeError(f"Executable exceeds 50 MB budget ({size_mb:.2f} MB)")

    verify_gui_subsystem(exe_path)

    if run_smoke:
        smoke_test_executable(exe_path, port=smoke_port)

    return exe_path


def main() -> int:
    parser = argparse.ArgumentParser(description="Build standalone 1-click CS2MapStudio_Setup.exe")
    parser.add_argument("--no-smoke", action="store_true", help="Skip isolated smoke test after build")
    parser.add_argument("--smoke-only", action="store_true", help="Only smoke-test existing CS2MapStudio_Setup.exe")
    parser.add_argument("--smoke-port", type=int, default=0, help="Specific port for smoke test")
    args = parser.parse_args()

    exe_path = ROOT / EXE_NAME
    if args.smoke_only:
        if not exe_path.exists():
            raise FileNotFoundError(f"{exe_path} does not exist")
        smoke_test_executable(exe_path, port=args.smoke_port or None)
        return 0

    build_executable(run_smoke=not args.no_smoke, smoke_port=args.smoke_port or None)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
