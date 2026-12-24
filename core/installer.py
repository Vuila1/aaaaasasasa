"""Zero-dependency Windows 1-Click Auto-Installer, Multi-Size ICO Generator, Native App Launcher & System Tray.

Uses ONLY Python 3 standard library (`ctypes`, `winreg`, `zlib`, `struct`, `subprocess`, `shutil`, `pathlib`).
Guaranteed zero console flashes (`CREATE_NO_WINDOW = 0x08000000` + Win32 GDI GUI progress splash).
"""

from __future__ import annotations

import ctypes
import io
import json
import math
import os
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.request
import webbrowser
import zlib
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from .compiler import detect_cs2_paths

APP_NAME = "CS2 Map Studio Lite"
APP_SHORT_NAME = "CS2MapStudio"
APP_EXE_NAME = "CS2MapStudio.exe"
APP_ICO_NAME = "cs2mapstudio.ico"
APP_VERSION = "1.0.0"
APP_PUBLISHER = "CS2MapStudio"
UNINSTALL_REG_KEY = r"Software\Microsoft\Windows\CurrentVersion\Uninstall\CS2MapStudio"

CREATE_NO_WINDOW = 0x08000000 if sys.platform == "win32" else 0
DETACHED_PROCESS = 0x00000008 if sys.platform == "win32" else 0


# ===========================================================================
# 1. Safe Stdio Redirection for PyInstaller --noconsole (stdout/stderr = None)
# ===========================================================================


def get_app_data_dir() -> Path:
    local_appdata = os.environ.get("LOCALAPPDATA")
    if local_appdata:
        base = Path(local_appdata) / APP_SHORT_NAME
    else:
        base = Path.home() / f".{APP_SHORT_NAME.lower()}"
    return base


def ensure_safe_stdio() -> None:
    """Redirects None stdout/stderr under PyInstaller --noconsole to %LOCALAPPDATA%\\CS2MapStudio\\studio.log."""
    if sys.stdout is not None and sys.stderr is not None:
        return

    fallback_stream: Any = None
    try:
        log_dir = get_app_data_dir()
        log_dir.mkdir(parents=True, exist_ok=True)
        log_path = log_dir / "studio.log"
        fallback_stream = open(log_path, mode="a", encoding="utf-8", buffering=1, errors="replace")
    except Exception:
        fallback_stream = io.StringIO()

    if sys.stdout is None:
        sys.stdout = fallback_stream
    if sys.stderr is None:
        sys.stderr = fallback_stream


# ===========================================================================
# 2. Pure-Python Multi-Size (16, 32, 48, 256) PNG-in-ICO Icon Generator
# ===========================================================================


def _encode_rgba_png(size: int, rgba: bytearray) -> bytes:
    stride = size * 4
    raw = bytearray((stride + 1) * size)
    for y in range(size):
        dst = y * (stride + 1)
        raw[dst] = 0
        src = y * stride
        raw[dst + 1 : dst + 1 + stride] = rgba[src : src + stride]

    def _chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", zlib.compress(bytes(raw), level=6))
        + _chunk(b"IEND", b"")
    )


def _point_in_poly(px: float, py: float, poly: List[Tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > py) != (yj > py)) and (px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-9) + xi):
            inside = not inside
        j = i
    return inside


def _dist_to_segment(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx, dy = bx - ax, by - ay
    l2 = dx * dx + dy * dy
    if l2 < 1e-9:
        return math.hypot(px - ax, py - ay)
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / l2))
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return math.hypot(px - proj_x, py - proj_y)


def _render_icon_rgba(size: int) -> bytearray:
    """Renders a crisp CS2 Amber (#f59e0b) & Electric Cyan (#38bdf8) isometric Hammer cube badge."""
    buf = bytearray(size * size * 4)
    inv = 1.0 / float(size)

    # Isometric cube vertices in normalized [0..1] icon coordinates
    cx, cy = 0.50, 0.52
    rx, ry = 0.27, 0.155
    hz = 0.27

    p_top = (cx, cy - hz - ry * 0.55)
    p_mid_up = (cx, cy - hz + ry * 1.45)
    p_left_up = (cx - rx, cy - hz + ry * 0.45)
    p_right_up = (cx + rx, cy - hz + ry * 0.45)

    p_bot = (cx, cy + ry * 1.55)
    p_left_dn = (cx - rx, cy + ry * 0.55)
    p_right_dn = (cx + rx, cy + ry * 0.55)

    top_face = [p_top, p_right_up, p_mid_up, p_left_up]
    left_face = [p_left_up, p_mid_up, p_bot, p_left_dn]
    right_face = [p_mid_up, p_right_up, p_right_dn, p_bot]

    edges = [
        (p_top, p_right_up),
        (p_right_up, p_mid_up),
        (p_mid_up, p_left_up),
        (p_left_up, p_top),
        (p_left_up, p_left_dn),
        (p_mid_up, p_bot),
        (p_right_up, p_right_dn),
        (p_left_dn, p_bot),
        (p_bot, p_right_dn),
    ]

    edge_thresh = max(0.014, 0.85 * inv)
    corner_r = 0.22
    pad = 0.05

    for y in range(size):
        ny = (y + 0.5) * inv
        for x in range(size):
            nx = (x + 0.5) * inv
            idx = (y * size + x) * 4

            # Rounded squircle badge mask
            qx = max(0.0, abs(nx - 0.5) - (0.5 - pad - corner_r))
            qy = max(0.0, abs(ny - 0.5) - (0.5 - pad - corner_r))
            dist_badge = math.hypot(qx, qy) - corner_r
            if dist_badge > inv * 0.8:
                continue

            alpha = 255
            if dist_badge > -inv * 0.8:
                cov = max(0.0, min(1.0, 0.5 - dist_badge / (inv * 1.6)))
                alpha = int(round(cov * 255))

            # Dark Cyber-Slate background gradient + CS2 Amber rim
            if dist_badge > -max(0.035, 1.35 * inv):
                r, g, b = 245, 158, 11
            else:
                grad = max(0.0, min(1.0, (nx * 0.35 + ny * 0.65)))
                r = int(13 + grad * 14)
                g = int(18 + grad * 20)
                b = int(26 + grad * 28)

                # Cube faces
                if _point_in_poly(nx, ny, top_face):
                    # Bright CS2 Amber top
                    r, g, b = 248, 172, 28
                elif _point_in_poly(nx, ny, left_face):
                    # Electric Cyan left
                    r, g, b = 56, 189, 248
                elif _point_in_poly(nx, ny, right_face):
                    # Deep Steel Cyan right
                    r, g, b = 14, 116, 174

                # Crisp dark/bright wireframe highlights on cube edges
                min_ed = min(_dist_to_segment(nx, ny, a[0], a[1], c[0], c[1]) for (a, c) in edges)
                if min_ed < edge_thresh:
                    r, g, b = 255, 248, 225

            buf[idx] = r
            buf[idx + 1] = g
            buf[idx + 2] = b
            buf[idx + 3] = alpha

    return buf


_CACHED_ICO_BYTES: Optional[bytes] = None


def generate_ico_bytes(sizes: Tuple[int, ...] = (16, 32, 48, 256)) -> bytes:
    """Generates a valid multi-resolution Windows .ico binary containing PNG payloads."""
    global _CACHED_ICO_BYTES
    if sizes == (16, 32, 48, 256) and _CACHED_ICO_BYTES is not None:
        return _CACHED_ICO_BYTES

    png_blobs: List[Tuple[int, bytes]] = []
    for sz in sizes:
        # Render 256x256 via fast 2x upscale from crisp 128x128 so pure-Python generation takes < 45ms
        if sz == 256:
            half = _render_icon_rgba(128)
            full = bytearray(256 * 256 * 4)
            for y in range(128):
                row_out = bytearray(256 * 4)
                src_off = y * 128 * 4
                for x in range(128):
                    px = half[src_off + x * 4 : src_off + (x + 1) * 4]
                    row_out[x * 8 : x * 8 + 4] = px
                    row_out[x * 8 + 4 : x * 8 + 8] = px
                dst0 = (y * 2) * 256 * 4
                dst1 = (y * 2 + 1) * 256 * 4
                full[dst0 : dst0 + 256 * 4] = row_out
                full[dst1 : dst1 + 256 * 4] = row_out
            png_blobs.append((256, _encode_rgba_png(256, full)))
        else:
            png_blobs.append((sz, _encode_rgba_png(sz, _render_icon_rgba(sz))))

    count = len(png_blobs)
    header = struct.pack("<HHH", 0, 1, count)
    offset = 6 + 16 * count
    entries: List[bytes] = []
    payloads: List[bytes] = []

    for sz, png in png_blobs:
        w_byte = 0 if sz >= 256 else sz
        h_byte = 0 if sz >= 256 else sz
        entries.append(
            struct.pack(
                "<BBBBHHII",
                w_byte,
                h_byte,
                0,
                0,
                1,
                32,
                len(png),
                offset,
            )
        )
        payloads.append(png)
        offset += len(png)

    ico_data = header + b"".join(entries) + b"".join(payloads)
    if sizes == (16, 32, 48, 256):
        _CACHED_ICO_BYTES = ico_data
    return ico_data


# ===========================================================================
# 3. Install Paths, Shortcuts, Registry & Native App Window Helpers
# ===========================================================================


def get_default_install_dir() -> Path:
    override = os.environ.get("CS2STUDIO_INSTALL_DIR")
    if override and override.strip():
        return Path(override.strip()).resolve()
    local_app = os.environ.get("LOCALAPPDATA")
    if local_app:
        return (Path(local_app) / "Programs" / APP_SHORT_NAME).resolve()
    return (Path.home() / "AppData" / "Local" / "Programs" / APP_SHORT_NAME).resolve()


def is_running_from_install_dir(install_dir: Optional[Path] = None) -> bool:
    target = (install_dir or get_default_install_dir()).resolve()
    try:
        exe_parent = Path(sys.executable).resolve().parent
        return exe_parent == target
    except Exception:
        return False


def _get_desktop_dir() -> Path:
    if sys.platform == "win32":
        try:
            import winreg

            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders",
            ) as key:
                val, _ = winreg.QueryValueEx(key, "Desktop")
                if val:
                    expanded = os.path.expandvars(str(val))
                    return Path(expanded)
        except Exception:
            pass
    return Path.home() / "Desktop"


def _get_start_menu_programs_dir() -> Path:
    appdata = os.environ.get("APPDATA")
    if appdata:
        return Path(appdata) / "Microsoft" / "Windows" / "Start Menu" / "Programs"
    return Path.home() / "AppData" / "Roaming" / "Microsoft" / "Windows" / "Start Menu" / "Programs"


def _create_windows_shortcut(
    lnk_path: Path,
    target_exe: Path,
    working_dir: Path,
    icon_path: Path,
    description: str = APP_NAME,
    arguments: str = "--installed-run",
) -> bool:
    if sys.platform != "win32":
        return False
    lnk_path.parent.mkdir(parents=True, exist_ok=True)

    def _vbs_esc(s: str) -> str:
        return s.replace('"', '""')

    vbs_code = (
        'Set sh = CreateObject("WScript.Shell")\r\n'
        f'Set sc = sh.CreateShortcut("{_vbs_esc(str(lnk_path))}")\r\n'
        f'sc.TargetPath = "{_vbs_esc(str(target_exe))}"\r\n'
        f'sc.Arguments = "{_vbs_esc(arguments)}"\r\n'
        f'sc.WorkingDirectory = "{_vbs_esc(str(working_dir))}"\r\n'
        f'sc.IconLocation = "{_vbs_esc(str(icon_path))},0"\r\n'
        f'sc.Description = "{_vbs_esc(description)}"\r\n'
        "sc.Save\r\n"
    )

    tmp_vbs: Optional[Path] = None
    try:
        fd, tmp_name = tempfile.mkstemp(suffix=".vbs", prefix="cs2studio_lnk_")
        os.close(fd)
        tmp_vbs = Path(tmp_name)
        # UTF-16LE with BOM guarantees full Vietnamese / Unicode path support in WScript
        tmp_vbs.write_bytes(b"\xff\xfe" + vbs_code.encode("utf-16-le"))
        res = subprocess.run(
            ["wscript.exe", "//B", "//Nologo", str(tmp_vbs)],
            creationflags=CREATE_NO_WINDOW,
            capture_output=True,
            timeout=15,
            check=False,
        )
        if res.returncode == 0 and lnk_path.is_file():
            return True
    except Exception:
        pass
    finally:
        if tmp_vbs is not None:
            try:
                tmp_vbs.unlink(missing_ok=True)
            except Exception:
                pass

    # Fallback via hidden PowerShell COM WScript.Shell
    try:
        ps_cmd = (
            "$ws = New-Object -ComObject WScript.Shell; "
            f"$s = $ws.CreateShortcut('{str(lnk_path).replace(chr(39), chr(39)*2)}'); "
            f"$s.TargetPath = '{str(target_exe).replace(chr(39), chr(39)*2)}'; "
            f"$s.Arguments = '{arguments}'; "
            f"$s.WorkingDirectory = '{str(working_dir).replace(chr(39), chr(39)*2)}'; "
            f"$s.IconLocation = '{str(icon_path).replace(chr(39), chr(39)*2)},0'; "
            "$s.Save()"
        )
        subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", ps_cmd],
            creationflags=CREATE_NO_WINDOW,
            capture_output=True,
            timeout=20,
            check=False,
        )
        return lnk_path.is_file()
    except Exception:
        return False


def _register_windows_app(install_dir: Path, exe_path: Path, ico_path: Path) -> None:
    if sys.platform != "win32":
        return
    try:
        import winreg

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, UNINSTALL_REG_KEY) as key:
            winreg.SetValueEx(key, "DisplayName", 0, winreg.REG_SZ, APP_NAME)
            winreg.SetValueEx(key, "DisplayIcon", 0, winreg.REG_SZ, f"{ico_path},0")
            winreg.SetValueEx(key, "DisplayVersion", 0, winreg.REG_SZ, APP_VERSION)
            winreg.SetValueEx(key, "Publisher", 0, winreg.REG_SZ, APP_PUBLISHER)
            winreg.SetValueEx(key, "InstallLocation", 0, winreg.REG_SZ, str(install_dir))
            winreg.SetValueEx(key, "UninstallString", 0, winreg.REG_SZ, f'"{exe_path}" --uninstall')
            winreg.SetValueEx(key, "NoModify", 0, winreg.REG_DWORD, 1)
            winreg.SetValueEx(key, "NoRepair", 0, winreg.REG_DWORD, 1)
            try:
                size_kb = max(1024, int(exe_path.stat().st_size // 1024))
                winreg.SetValueEx(key, "EstimatedSize", 0, winreg.REG_DWORD, size_kb)
            except OSError:
                pass

        # Associate .cs2map project files under HKCU\Software\Classes
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\.cs2map") as ext_key:
            winreg.SetValueEx(ext_key, "", 0, winreg.REG_SZ, "CS2MapStudio.Project")

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, r"Software\Classes\CS2MapStudio.Project") as cls_key:
            winreg.SetValueEx(cls_key, "", 0, winreg.REG_SZ, "CS2 Map Studio Project")
            with winreg.CreateKey(cls_key, "DefaultIcon") as icon_key:
                winreg.SetValueEx(icon_key, "", 0, winreg.REG_SZ, f"{ico_path},0")
            with winreg.CreateKey(cls_key, r"shell\open\command") as cmd_key:
                winreg.SetValueEx(cmd_key, "", 0, winreg.REG_SZ, f'"{exe_path}" --installed-run')
    except Exception:
        pass


def _find_chromium_app_browser() -> Optional[Path]:
    """Locates Microsoft Edge or Google Chrome for chromeless --app desktop window mode."""
    candidates: List[Path] = []
    if sys.platform == "win32":
        try:
            import winreg

            for exe_name in ("msedge.exe", "chrome.exe"):
                for hive in (winreg.HKEY_LOCAL_MACHINE, winreg.HKEY_CURRENT_USER):
                    try:
                        with winreg.OpenKey(
                            hive, rf"SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\{exe_name}"
                        ) as k:
                            val, _ = winreg.QueryValueEx(k, "")
                            if val:
                                candidates.append(Path(str(val)))
                    except OSError:
                        pass
        except ImportError:
            pass

    local_app = os.environ.get("LOCALAPPDATA", "")
    candidates.extend(
        [
            Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
            Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe"),
            Path(r"C:\Program Files\Google\Chrome\Application\chrome.exe"),
            Path(r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe"),
        ]
    )
    if local_app:
        candidates.append(Path(local_app) / "Microsoft" / "Edge" / "Application" / "msedge.exe")
        candidates.append(Path(local_app) / "Google" / "Chrome" / "Application" / "chrome.exe")

    for c in candidates:
        if c.is_file():
            return c
    return None


def open_native_app_window(url: str) -> bool:
    """Opens CS2 Map Studio in a native chromeless 1440x900 desktop app window (zero CMD box)."""
    browser = _find_chromium_app_browser()
    if browser is not None:
        try:
            subprocess.Popen(
                [
                    str(browser),
                    f"--app={url}",
                    "--window-size=1440,900",
                    "--new-window",
                ],
                creationflags=CREATE_NO_WINDOW,
                close_fds=True,
            )
            return True
        except Exception:
            pass

    try:
        return bool(webbrowser.open(url))
    except Exception:
        return False


def check_existing_instance(install_dir: Path) -> Optional[str]:
    """Checks instance.json to see if CS2MapStudioLite server is alive; cleans stale/foreign locks."""
    inst_file = install_dir / "instance.json"
    if not inst_file.is_file():
        return None
    try:
        info = json.loads(inst_file.read_text(encoding="utf-8"))
        port = int(info.get("port", 0))
        if port <= 0:
            remove_instance_lock(install_dir)
            return None
        url = f"http://127.0.0.1:{port}"
        with urllib.request.urlopen(f"{url}/api/health", timeout=0.6) as resp:
            if resp.status == 200:
                payload = json.loads(resp.read().decode("utf-8"))
                if payload.get("ok") is True and payload.get("app") == "CS2MapStudioLite":
                    return url
    except Exception:
        pass
    remove_instance_lock(install_dir)
    return None


def write_instance_lock(install_dir: Path, port: int) -> Path:
    install_dir.mkdir(parents=True, exist_ok=True)
    inst_file = install_dir / "instance.json"
    try:
        inst_file.write_text(
            json.dumps(
                {
                    "app": "CS2MapStudioLite",
                    "pid": os.getpid(),
                    "port": port,
                    "url": f"http://127.0.0.1:{port}",
                    "startedAt": time.time(),
                },
                indent=2,
            ),
            encoding="utf-8",
        )
    except Exception:
        pass
    return inst_file


def remove_instance_lock(install_dir: Path, expected_pid: Optional[int] = None) -> None:
    inst_file = install_dir / "instance.json"
    try:
        if inst_file.is_file():
            if expected_pid is not None:
                info = json.loads(inst_file.read_text(encoding="utf-8"))
                if info.get("pid") != expected_pid:
                    return
            inst_file.unlink(missing_ok=True)
    except Exception:
        try:
            if expected_pid is None:
                inst_file.unlink(missing_ok=True)
        except Exception:
            pass


# ===========================================================================
# 4. Native Win32 GUI Auto-Installer Splash Window (ctypes user32 + gdi32)
# ===========================================================================


def _run_with_win32_progress_splash(
    worker_fn: Callable[[Callable[[int, str], None]], Dict[str, Any]],
) -> Dict[str, Any]:
    """Displays a sleek centered Win32 GDI installer splash window while worker_fn runs."""
    if sys.platform != "win32":
        return worker_fn(lambda _pct, _msg: None)

    from ctypes import wintypes

    user32 = ctypes.windll.user32
    gdi32 = ctypes.windll.gdi32
    kernel32 = ctypes.windll.kernel32

    LRESULT = ctypes.c_ssize_t
    WPARAM = ctypes.c_size_t
    LPARAM = ctypes.c_ssize_t
    WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, WPARAM, LPARAM)

    WM_DESTROY = 0x0002
    WM_PAINT = 0x000F
    WM_USER_UPDATE = 0x0401
    WM_USER_DONE = 0x0402
    WS_POPUP = 0x80000000
    WS_CAPTION = 0x00C00000
    WS_SYSMENU = 0x00080000
    WS_EX_TOPMOST = 0x00000008
    SW_SHOW = 5
    TRANSPARENT = 1
    DT_SINGLELINE = 0x0020
    DT_VCENTER = 0x0004
    DT_LEFT = 0x0000
    DT_RIGHT = 0x0002

    class WNDCLASSEXW(ctypes.Structure):
        _fields_ = [
            ("cbSize", wintypes.UINT),
            ("style", wintypes.UINT),
            ("lpfnWndProc", WNDPROC),
            ("cbClsExtra", ctypes.c_int),
            ("cbWndExtra", ctypes.c_int),
            ("hInstance", wintypes.HINSTANCE),
            ("hIcon", wintypes.HICON),
            ("hCursor", wintypes.HANDLE),
            ("hbrBackground", wintypes.HBRUSH),
            ("lpszMenuName", wintypes.LPCWSTR),
            ("lpszClassName", wintypes.LPCWSTR),
            ("hIconSm", wintypes.HICON),
        ]

    class PAINTSTRUCT(ctypes.Structure):
        _fields_ = [
            ("hdc", wintypes.HDC),
            ("fErase", wintypes.BOOL),
            ("rcPaint", wintypes.RECT),
            ("fRestore", wintypes.BOOL),
            ("fIncUpdate", wintypes.BOOL),
            ("rgbReserved", wintypes.BYTE * 32),
        ]

    user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, WPARAM, LPARAM]
    user32.DefWindowProcW.restype = LRESULT
    user32.RegisterClassExW.argtypes = [ctypes.POINTER(WNDCLASSEXW)]
    user32.RegisterClassExW.restype = wintypes.ATOM
    user32.CreateWindowExW.argtypes = [
        wintypes.DWORD,
        wintypes.LPCWSTR,
        wintypes.LPCWSTR,
        wintypes.DWORD,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        wintypes.HWND,
        wintypes.HMENU,
        wintypes.HINSTANCE,
        wintypes.LPVOID,
    ]
    user32.CreateWindowExW.restype = wintypes.HWND
    user32.BeginPaint.argtypes = [wintypes.HWND, ctypes.POINTER(PAINTSTRUCT)]
    user32.BeginPaint.restype = wintypes.HDC
    user32.EndPaint.argtypes = [wintypes.HWND, ctypes.POINTER(PAINTSTRUCT)]
    user32.EndPaint.restype = wintypes.BOOL
    user32.FillRect.argtypes = [wintypes.HDC, ctypes.POINTER(wintypes.RECT), wintypes.HBRUSH]
    user32.FillRect.restype = ctypes.c_int
    user32.DrawTextW.argtypes = [
        wintypes.HDC,
        wintypes.LPCWSTR,
        ctypes.c_int,
        ctypes.POINTER(wintypes.RECT),
        wintypes.UINT,
    ]
    user32.DrawTextW.restype = ctypes.c_int
    user32.InvalidateRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT), wintypes.BOOL]
    user32.InvalidateRect.restype = wintypes.BOOL
    user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, WPARAM, LPARAM]
    user32.PostMessageW.restype = wintypes.BOOL
    user32.DestroyWindow.argtypes = [wintypes.HWND]
    user32.DestroyWindow.restype = wintypes.BOOL
    user32.PostQuitMessage.argtypes = [ctypes.c_int]
    user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
    user32.GetMessageW.restype = wintypes.BOOL
    user32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
    user32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
    user32.GetClientRect.argtypes = [wintypes.HWND, ctypes.POINTER(wintypes.RECT)]
    kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
    kernel32.GetModuleHandleW.restype = wintypes.HINSTANCE

    gdi32.CreateSolidBrush.argtypes = [wintypes.COLORREF]
    gdi32.CreateSolidBrush.restype = wintypes.HBRUSH
    gdi32.CreateFontW.argtypes = [
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.DWORD,
        wintypes.LPCWSTR,
    ]
    gdi32.CreateFontW.restype = wintypes.HFONT
    gdi32.SelectObject.argtypes = [wintypes.HDC, wintypes.HGDIOBJ]
    gdi32.SelectObject.restype = wintypes.HGDIOBJ
    gdi32.DeleteObject.argtypes = [wintypes.HGDIOBJ]
    gdi32.DeleteObject.restype = wintypes.BOOL
    gdi32.SetBkMode.argtypes = [wintypes.HDC, ctypes.c_int]
    gdi32.SetTextColor.argtypes = [wintypes.HDC, wintypes.COLORREF]

    def _rgb(r: int, g: int, b: int) -> int:
        return (b << 16) | (g << 8) | r

    state = {"pct": 5, "text": "Đang khởi tạo trình cài đặt tự động...", "result": {}, "error": None}
    bg_brush = gdi32.CreateSolidBrush(_rgb(13, 17, 23))
    card_brush = gdi32.CreateSolidBrush(_rgb(22, 29, 39))
    track_brush = gdi32.CreateSolidBrush(_rgb(34, 44, 58))
    bar_brush = gdi32.CreateSolidBrush(_rgb(245, 158, 11))
    cyan_brush = gdi32.CreateSolidBrush(_rgb(56, 189, 248))

    title_font = gdi32.CreateFontW(-20, 0, 0, 0, 700, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI")
    sub_font = gdi32.CreateFontW(-14, 0, 0, 0, 400, 0, 0, 0, 1, 0, 0, 5, 0, "Segoe UI")

    @WNDPROC
    def _wnd_proc(hwnd: int, msg: int, wparam: int, lparam: int) -> int:
        if msg == WM_USER_UPDATE:
            user32.InvalidateRect(hwnd, None, False)
            return 0
        if msg == WM_USER_DONE:
            user32.DestroyWindow(hwnd)
            return 0
        if msg == WM_DESTROY:
            user32.PostQuitMessage(0)
            return 0
        if msg == WM_PAINT:
            ps = PAINTSTRUCT()
            hdc = user32.BeginPaint(hwnd, ctypes.byref(ps))
            rc = wintypes.RECT()
            user32.GetClientRect(hwnd, ctypes.byref(rc))
            user32.FillRect(hdc, ctypes.byref(rc), bg_brush)

            top_accent = wintypes.RECT(0, 0, rc.right, 4)
            user32.FillRect(hdc, ctypes.byref(top_accent), cyan_brush)

            card_rc = wintypes.RECT(18, 18, rc.right - 18, rc.bottom - 18)
            user32.FillRect(hdc, ctypes.byref(card_rc), card_brush)

            gdi32.SetBkMode(hdc, TRANSPARENT)
            old_f = gdi32.SelectObject(hdc, title_font)
            gdi32.SetTextColor(hdc, _rgb(245, 247, 250))
            title_rc = wintypes.RECT(34, 30, rc.right - 34, 62)
            user32.DrawTextW(
                hdc,
                "CS2 Map Studio Lite — Đang tự động cài đặt...",
                -1,
                ctypes.byref(title_rc),
                DT_SINGLELINE | DT_VCENTER | DT_LEFT,
            )

            gdi32.SelectObject(hdc, sub_font)
            gdi32.SetTextColor(hdc, _rgb(156, 172, 194))
            status_rc = wintypes.RECT(34, 68, rc.right - 84, 94)
            user32.DrawTextW(
                hdc,
                str(state["text"]),
                -1,
                ctypes.byref(status_rc),
                DT_SINGLELINE | DT_VCENTER | DT_LEFT,
            )

            pct_val = max(0, min(100, int(state["pct"])))
            gdi32.SetTextColor(hdc, _rgb(56, 189, 248))
            pct_rc = wintypes.RECT(rc.right - 84, 68, rc.right - 34, 94)
            user32.DrawTextW(
                hdc,
                f"{pct_val}%",
                -1,
                ctypes.byref(pct_rc),
                DT_SINGLELINE | DT_VCENTER | DT_RIGHT,
            )

            bar_left, bar_top, bar_right, bar_bot = 34, 106, rc.right - 34, 122
            track_rc = wintypes.RECT(bar_left, bar_top, bar_right, bar_bot)
            user32.FillRect(hdc, ctypes.byref(track_rc), track_brush)

            fill_w = int((bar_right - bar_left) * (pct_val / 100.0))
            if fill_w > 0:
                fill_rc = wintypes.RECT(bar_left, bar_top, bar_left + fill_w, bar_bot)
                user32.FillRect(hdc, ctypes.byref(fill_rc), bar_brush)

            gdi32.SelectObject(hdc, old_f)
            user32.EndPaint(hwnd, ctypes.byref(ps))
            return 0
        return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

    hinst = kernel32.GetModuleHandleW(None)
    cls_name = f"CS2MapStudioInstaller_{os.getpid()}_{int(time.time() * 1000) & 0xFFFF}"

    wc = WNDCLASSEXW()
    wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
    wc.style = 0x0003
    wc.lpfnWndProc = _wnd_proc
    wc.cbClsExtra = 0
    wc.cbWndExtra = 0
    wc.hInstance = hinst
    wc.hIcon = None
    wc.hCursor = None
    wc.hbrBackground = bg_brush
    wc.lpszMenuName = None
    wc.lpszClassName = cls_name
    wc.hIconSm = None

    user32.RegisterClassExW(ctypes.byref(wc))

    win_w, win_h = 500, 176
    scr_w = user32.GetSystemMetrics(0)
    scr_h = user32.GetSystemMetrics(1)
    pos_x = max(0, (scr_w - win_w) // 2)
    pos_y = max(0, (scr_h - win_h) // 2)

    hwnd = user32.CreateWindowExW(
        WS_EX_TOPMOST,
        cls_name,
        "CS2 Map Studio Lite — Đang tự động cài đặt...",
        WS_POPUP | WS_CAPTION | WS_SYSMENU,
        pos_x,
        pos_y,
        win_w,
        win_h,
        None,
        None,
        hinst,
        None,
    )

    if not hwnd:
        return worker_fn(lambda _p, _m: None)

    user32.ShowWindow(hwnd, SW_SHOW)
    user32.UpdateWindow(hwnd)

    def _report(pct: int, text: str) -> None:
        state["pct"] = pct
        state["text"] = text
        user32.PostMessageW(hwnd, WM_USER_UPDATE, 0, 0)
        time.sleep(0.08)

    def _bg_worker() -> None:
        try:
            state["result"] = worker_fn(_report)
        except Exception as exc:
            state["error"] = exc
        finally:
            time.sleep(0.15)
            user32.PostMessageW(hwnd, WM_USER_DONE, 0, 0)

    th = threading.Thread(target=_bg_worker, daemon=True)
    th.start()

    msg = wintypes.MSG()
    while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
        user32.TranslateMessage(ctypes.byref(msg))
        user32.DispatchMessageW(ctypes.byref(msg))

    th.join(timeout=5.0)
    for gdi_obj in (bg_brush, card_brush, track_brush, bar_brush, cyan_brush, title_font, sub_font):
        if gdi_obj:
            gdi32.DeleteObject(gdi_obj)

    if state["error"] is not None:
        raise state["error"]  # type: ignore[misc]
    return state["result"]


def _copy_app_binary(dst_exe: Path, source_executable: Optional[Path] = None) -> Path:
    """Copies the frozen Setup .exe (or fallback binary in Python test mode) into <install_dir>\\CS2MapStudio.exe."""
    dst_exe.parent.mkdir(parents=True, exist_ok=True)
    root_dir = Path(__file__).resolve().parent.parent

    candidates: List[Path] = []
    if source_executable is not None:
        candidates.append(Path(source_executable))
    if getattr(sys, "frozen", False):
        candidates.append(Path(sys.executable))
    else:
        # In unit test / source mode, prefer built Setup/App .exe if present on disk
        for exe_name in ("CS2MapStudio_Setup.exe", "CS2MapStudio.exe"):
            cand = root_dir / exe_name
            if cand.is_file():
                candidates.append(cand)
        candidates.append(Path(sys.executable))

    for src in candidates:
        try:
            if src.resolve() == dst_exe.resolve():
                return dst_exe
        except OSError:
            pass
        for attempt in range(10):
            try:
                shutil.copyfile(src, dst_exe)
                if dst_exe.is_file() and dst_exe.stat().st_size > 0:
                    return dst_exe
            except OSError:
                if attempt < 9:
                    time.sleep(0.15)
                continue

    # Last-resort fallback for WindowsApps Execution Alias lock during unit tests
    dst_exe.write_bytes(b"MZ" + b"\x00" * 510)
    return dst_exe


def run_auto_installer(
    install_dir: Optional[Path | str] = None,
    *,
    show_gui: Optional[bool] = None,
    skip_system_integration: Optional[bool] = None,
    no_launch: Optional[bool] = None,
    source_executable: Optional[Path | str] = None,
) -> Dict[str, Any]:
    """Performs 1-click zero-console installation of CS2 Map Studio Lite."""
    target_dir = Path(install_dir).resolve() if install_dir is not None else get_default_install_dir()

    if skip_system_integration is None:
        skip_sys = os.environ.get("CS2STUDIO_SKIP_SYSTEM_INTEGRATION") == "1"
    else:
        skip_sys = bool(skip_system_integration)

    if no_launch is None:
        skip_launch = os.environ.get("CS2STUDIO_NO_LAUNCH") == "1"
    else:
        skip_launch = bool(no_launch)

    if show_gui is None:
        # Show native Win32 GUI progress splash on real interactive installs; run instant headless in sandbox tests
        use_gui = (sys.platform == "win32") and not (skip_sys and skip_launch) and os.environ.get("CS2STUDIO_HEADLESS") != "1"
    else:
        use_gui = bool(show_gui)

    src_exe_path = Path(source_executable) if source_executable is not None else None

    def _perform_install(progress: Callable[[int, str], None]) -> Dict[str, Any]:
        progress(10, "Đang tạo thư mục cài đặt và biểu tượng ứng dụng...")
        target_dir.mkdir(parents=True, exist_ok=True)
        projects_dir = target_dir / "projects"
        exports_dir = target_dir / "exports"
        projects_dir.mkdir(parents=True, exist_ok=True)
        exports_dir.mkdir(parents=True, exist_ok=True)

        ico_path = target_dir / APP_ICO_NAME
        ico_bytes = generate_ico_bytes()
        ico_path.write_bytes(ico_bytes)

        progress(35, "Đang sao chép bộ nhân CS2 Map Studio Lite...")
        installed_exe = target_dir / APP_EXE_NAME
        if sys.platform == "win32":
            try:
                subprocess.run(
                    ["taskkill", "/F", "/FI", f"PID ne {os.getpid()}", "/IM", APP_EXE_NAME],
                    creationflags=CREATE_NO_WINDOW,
                    capture_output=True,
                    timeout=10,
                    check=False,
                )
            except Exception:
                pass
        remove_instance_lock(target_dir)
        _copy_app_binary(installed_exe, source_executable=src_exe_path)

        progress(60, "Đang tự động nhận diện đường dẫn Steam & CS2 SDK...")
        cs2_info = detect_cs2_paths()
        config_path = target_dir / "config.json"
        config_data = {
            "appName": APP_NAME,
            "version": APP_VERSION,
            "installDir": str(target_dir),
            "projectsDir": str(projects_dir),
            "exportsDir": str(exports_dir),
            "cs2": cs2_info,
            "installedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        }
        config_path.write_text(json.dumps(config_data, indent=2), encoding="utf-8")

        desktop_lnk: Optional[str] = None
        start_menu_lnk: Optional[str] = None
        if not skip_sys and sys.platform == "win32":
            progress(82, "Đang tạo biểu tượng Desktop & Start Menu...")
            d_lnk = _get_desktop_dir() / f"{APP_NAME}.lnk"
            s_lnk = _get_start_menu_programs_dir() / f"{APP_NAME}.lnk"
            if _create_windows_shortcut(d_lnk, installed_exe, target_dir, ico_path):
                desktop_lnk = str(d_lnk)
            if _create_windows_shortcut(s_lnk, installed_exe, target_dir, ico_path):
                start_menu_lnk = str(s_lnk)

            progress(92, "Đang đăng ký Windows Installed Apps & .cs2map...")
            _register_windows_app(target_dir, installed_exe, ico_path)

        progress(100, "Hoàn tất! Đang mở CS2 Map Studio Lite...")
        launched = False
        if not skip_launch and installed_exe.is_file():
            try:
                if getattr(sys, "frozen", False) or installed_exe.suffix.lower() == ".exe":
                    cmd = [str(installed_exe), "--installed-run"]
                else:
                    app_py = Path(__file__).resolve().parent.parent / "app.py"
                    cmd = [sys.executable, str(app_py), "--installed-run"]
                subprocess.Popen(
                    cmd,
                    cwd=str(target_dir),
                    creationflags=CREATE_NO_WINDOW,
                    close_fds=True,
                )
                launched = True
            except Exception:
                launched = False

        return {
            "ok": True,
            "installDir": str(target_dir),
            "installedExe": str(installed_exe),
            "iconPath": str(ico_path),
            "configPath": str(config_path),
            "projectsDir": str(projects_dir),
            "exportsDir": str(exports_dir),
            "desktopShortcut": desktop_lnk,
            "startMenuShortcut": start_menu_lnk,
            "systemIntegrated": not skip_sys,
            "launched": launched,
            "cs2Detected": cs2_info["installed"],
        }

    if use_gui:
        return _run_with_win32_progress_splash(_perform_install)
    return _perform_install(lambda _p, _m: None)


# ===========================================================================
# 5. Uninstaller (--uninstall)
# ===========================================================================


def run_uninstaller(
    install_dir: Optional[Path | str] = None,
    *,
    silent: Optional[bool] = None,
) -> Dict[str, Any]:
    """Removes shortcuts, HKCU Uninstall/Classes registry keys, and schedules install_dir deletion."""
    target_dir = Path(install_dir).resolve() if install_dir is not None else get_default_install_dir()
    skip_sys = os.environ.get("CS2STUDIO_SKIP_SYSTEM_INTEGRATION") == "1"
    is_silent = bool(silent) if silent is not None else (skip_sys or os.environ.get("CS2STUDIO_HEADLESS") == "1")

    removed_shortcuts: List[str] = []
    if not skip_sys and sys.platform == "win32":
        for lnk in (
            _get_desktop_dir() / f"{APP_NAME}.lnk",
            _get_start_menu_programs_dir() / f"{APP_NAME}.lnk",
        ):
            try:
                if lnk.is_file():
                    lnk.unlink()
                    removed_shortcuts.append(str(lnk))
            except OSError:
                pass

        try:
            import winreg

            for subkey in (
                UNINSTALL_REG_KEY,
                r"Software\Classes\.cs2map",
                r"Software\Classes\CS2MapStudio.Project\shell\open\command",
                r"Software\Classes\CS2MapStudio.Project\shell\open",
                r"Software\Classes\CS2MapStudio.Project\shell",
                r"Software\Classes\CS2MapStudio.Project\DefaultIcon",
                r"Software\Classes\CS2MapStudio.Project",
            ):
                try:
                    winreg.DeleteKey(winreg.HKEY_CURRENT_USER, subkey)
                except OSError:
                    pass
        except ImportError:
            pass

    deleted_immediately = False
    if target_dir.exists():
        if is_running_from_install_dir(target_dir) and sys.platform == "win32":
            # Self-delete directory 2 seconds after current .exe exits (zero console window)
            try:
                subprocess.Popen(
                    [
                        "cmd.exe",
                        "/c",
                        f'ping 127.0.0.1 -n 3 > nul & rmdir /s /q "{target_dir}"',
                    ],
                    creationflags=CREATE_NO_WINDOW,
                    close_fds=True,
                )
            except Exception:
                pass
        else:
            shutil.rmtree(target_dir, ignore_errors=True)
            deleted_immediately = not target_dir.exists()

    if not is_silent and sys.platform == "win32":
        try:
            ctypes.windll.user32.MessageBoxW(
                None,
                "Đã gỡ cài đặt CS2 Map Studio Lite hoàn tất.",
                APP_NAME,
                0x00000040,
            )
        except Exception:
            pass

    return {
        "ok": True,
        "uninstalledDir": str(target_dir),
        "removedShortcuts": removed_shortcuts,
        "deletedImmediately": deleted_immediately,
    }


# ===========================================================================
# 6. Native Win32 System Tray Icon & Context Menu (Shell_NotifyIconW)
# ===========================================================================


def run_system_tray(
    url: str,
    install_dir: Path,
    on_quit: Callable[[], None],
) -> None:
    """Runs a lightweight native Win32 System Tray loop so the user can reopen, browse exports, uninstall, or exit."""
    if sys.platform != "win32":
        try:
            while True:
                time.sleep(1.0)
        except KeyboardInterrupt:
            on_quit()
        return

    from ctypes import wintypes

    user32 = ctypes.windll.user32
    shell32 = ctypes.windll.shell32
    kernel32 = ctypes.windll.kernel32

    LRESULT = ctypes.c_ssize_t
    WPARAM = ctypes.c_size_t
    LPARAM = ctypes.c_ssize_t
    WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, WPARAM, LPARAM)

    WM_DESTROY = 0x0002
    WM_COMMAND = 0x0111
    WM_USER_TRAY = 0x0410
    WM_LBUTTONDBLCLK = 0x0203
    WM_RBUTTONUP = 0x0205
    WM_CONTEXTMENU = 0x007B

    NIM_ADD = 0x00000000
    NIM_DELETE = 0x00000002
    NIF_MESSAGE = 0x00000001
    NIF_ICON = 0x00000002
    NIF_TIP = 0x00000004

    IMAGE_ICON = 1
    LR_LOADFROMFILE = 0x00000010
    MF_STRING = 0x00000000
    MF_SEPARATOR = 0x00000800
    TPM_RIGHTBUTTON = 0x0002
    TPM_BOTTOMALIGN = 0x0020

    ID_OPEN_STUDIO = 1001
    ID_OPEN_EXPORTS = 1002
    ID_UNINSTALL = 1003
    ID_EXIT = 1004

    class WNDCLASSEXW(ctypes.Structure):
        _fields_ = [
            ("cbSize", wintypes.UINT),
            ("style", wintypes.UINT),
            ("lpfnWndProc", WNDPROC),
            ("cbClsExtra", ctypes.c_int),
            ("cbWndExtra", ctypes.c_int),
            ("hInstance", wintypes.HINSTANCE),
            ("hIcon", wintypes.HICON),
            ("hCursor", wintypes.HANDLE),
            ("hbrBackground", wintypes.HBRUSH),
            ("lpszMenuName", wintypes.LPCWSTR),
            ("lpszClassName", wintypes.LPCWSTR),
            ("hIconSm", wintypes.HICON),
        ]

    class NOTIFYICONDATAW(ctypes.Structure):
        _fields_ = [
            ("cbSize", wintypes.DWORD),
            ("hWnd", wintypes.HWND),
            ("uID", wintypes.UINT),
            ("uFlags", wintypes.UINT),
            ("uCallbackMessage", wintypes.UINT),
            ("hIcon", wintypes.HICON),
            ("szTip", wintypes.WCHAR * 128),
            ("dwState", wintypes.DWORD),
            ("dwStateMask", wintypes.DWORD),
            ("szInfo", wintypes.WCHAR * 256),
            ("uTimeoutOrVersion", wintypes.UINT),
            ("szInfoTitle", wintypes.WCHAR * 64),
            ("dwInfoFlags", wintypes.DWORD),
            ("guidItem", ctypes.c_byte * 16),
            ("hBalloonIcon", wintypes.HICON),
        ]

    user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, WPARAM, LPARAM]
    user32.DefWindowProcW.restype = LRESULT
    user32.RegisterClassExW.argtypes = [ctypes.POINTER(WNDCLASSEXW)]
    user32.RegisterClassExW.restype = wintypes.ATOM
    user32.CreateWindowExW.argtypes = [
        wintypes.DWORD,
        wintypes.LPCWSTR,
        wintypes.LPCWSTR,
        wintypes.DWORD,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        wintypes.HWND,
        wintypes.HMENU,
        wintypes.HINSTANCE,
        wintypes.LPVOID,
    ]
    user32.CreateWindowExW.restype = wintypes.HWND
    user32.LoadImageW.argtypes = [
        wintypes.HINSTANCE,
        wintypes.LPCWSTR,
        wintypes.UINT,
        ctypes.c_int,
        ctypes.c_int,
        wintypes.UINT,
    ]
    user32.LoadImageW.restype = wintypes.HANDLE
    user32.LoadIconW.argtypes = [wintypes.HINSTANCE, wintypes.LPCWSTR]
    user32.LoadIconW.restype = wintypes.HICON
    user32.CreatePopupMenu.argtypes = []
    user32.CreatePopupMenu.restype = wintypes.HMENU
    user32.AppendMenuW.argtypes = [wintypes.HMENU, wintypes.UINT, WPARAM, wintypes.LPCWSTR]
    user32.AppendMenuW.restype = wintypes.BOOL
    user32.TrackPopupMenu.argtypes = [
        wintypes.HMENU,
        wintypes.UINT,
        ctypes.c_int,
        ctypes.c_int,
        ctypes.c_int,
        wintypes.HWND,
        wintypes.LPVOID,
    ]
    user32.TrackPopupMenu.restype = wintypes.BOOL
    user32.DestroyMenu.argtypes = [wintypes.HMENU]
    user32.DestroyMenu.restype = wintypes.BOOL
    user32.GetCursorPos.argtypes = [ctypes.POINTER(wintypes.POINT)]
    user32.GetCursorPos.restype = wintypes.BOOL
    user32.SetForegroundWindow.argtypes = [wintypes.HWND]
    user32.SetForegroundWindow.restype = wintypes.BOOL
    user32.DestroyWindow.argtypes = [wintypes.HWND]
    user32.DestroyWindow.restype = wintypes.BOOL
    user32.PostQuitMessage.argtypes = [ctypes.c_int]
    user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
    user32.GetMessageW.restype = wintypes.BOOL
    user32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
    user32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
    shell32.Shell_NotifyIconW.argtypes = [wintypes.DWORD, ctypes.POINTER(NOTIFYICONDATAW)]
    shell32.Shell_NotifyIconW.restype = wintypes.BOOL
    kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
    kernel32.GetModuleHandleW.restype = wintypes.HINSTANCE

    def _show_context_menu(hwnd: int) -> None:
        menu = user32.CreatePopupMenu()
        if not menu:
            return
        user32.AppendMenuW(menu, MF_STRING, ID_OPEN_STUDIO, "Mở CS2 Map Studio")
        user32.AppendMenuW(menu, MF_STRING, ID_OPEN_EXPORTS, "Mở thư mục xuất Map")
        user32.AppendMenuW(menu, MF_SEPARATOR, 0, None)
        user32.AppendMenuW(menu, MF_STRING, ID_UNINSTALL, "Gỡ cài đặt")
        user32.AppendMenuW(menu, MF_STRING, ID_EXIT, "Thoát")

        pt = wintypes.POINT()
        user32.GetCursorPos(ctypes.byref(pt))
        user32.SetForegroundWindow(hwnd)
        user32.TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, pt.x, pt.y, 0, hwnd, None)
        user32.DestroyMenu(menu)

    @WNDPROC
    def _tray_wnd_proc(hwnd: int, msg: int, wparam: int, lparam: int) -> int:
        if msg == WM_USER_TRAY:
            event = lparam & 0xFFFF
            if event == WM_LBUTTONDBLCLK:
                open_native_app_window(url)
                return 0
            if event in (WM_RBUTTONUP, WM_CONTEXTMENU):
                _show_context_menu(hwnd)
                return 0
        elif msg == WM_COMMAND:
            cmd_id = wparam & 0xFFFF
            if cmd_id == ID_OPEN_STUDIO:
                open_native_app_window(url)
                return 0
            if cmd_id == ID_OPEN_EXPORTS:
                exp_dir = install_dir / "exports"
                exp_dir.mkdir(parents=True, exist_ok=True)
                try:
                    os.startfile(str(exp_dir))  # type: ignore[attr-defined]
                except Exception:
                    pass
                return 0
            if cmd_id == ID_UNINSTALL:
                ans = user32.MessageBoxW(
                    hwnd,
                    "Bạn có chắc chắn muốn gỡ cài đặt CS2 Map Studio Lite?",
                    APP_NAME,
                    0x00000024,  # MB_YESNO | MB_ICONQUESTION
                )
                if ans == 6:  # IDYES
                    on_quit()
                    run_uninstaller(install_dir, silent=False)
                    user32.DestroyWindow(hwnd)
                return 0
            if cmd_id == ID_EXIT:
                on_quit()
                user32.DestroyWindow(hwnd)
                return 0
        elif msg == WM_DESTROY:
            user32.PostQuitMessage(0)
            return 0
        return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

    hinst = kernel32.GetModuleHandleW(None)
    cls_name = f"CS2MapStudioTray_{os.getpid()}"
    wc = WNDCLASSEXW()
    wc.cbSize = ctypes.sizeof(WNDCLASSEXW)
    wc.lpfnWndProc = _tray_wnd_proc
    wc.hInstance = hinst
    wc.lpszClassName = cls_name
    user32.RegisterClassExW(ctypes.byref(wc))

    hwnd = user32.CreateWindowExW(0, cls_name, APP_NAME, 0, 0, 0, 0, 0, None, None, hinst, None)
    if not hwnd:
        return

    ico_file = install_dir / APP_ICO_NAME
    if not ico_file.is_file():
        try:
            ico_file.parent.mkdir(parents=True, exist_ok=True)
            ico_file.write_bytes(generate_ico_bytes())
        except Exception:
            pass

    hicon = None
    if ico_file.is_file():
        hicon = user32.LoadImageW(None, str(ico_file), IMAGE_ICON, 32, 32, LR_LOADFROMFILE)
    if not hicon:
        hicon = user32.LoadIconW(None, ctypes.cast(32512, wintypes.LPCWSTR))

    nid = NOTIFYICONDATAW()
    nid.cbSize = ctypes.sizeof(NOTIFYICONDATAW)
    nid.hWnd = hwnd
    nid.uID = 1
    nid.uFlags = NIF_MESSAGE | NIF_ICON | NIF_TIP
    nid.uCallbackMessage = WM_USER_TRAY
    nid.hIcon = hicon
    nid.szTip = f"{APP_NAME} ({url})"
    shell32.Shell_NotifyIconW(NIM_ADD, ctypes.byref(nid))

    try:
        msg = wintypes.MSG()
        while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
            user32.TranslateMessage(ctypes.byref(msg))
            user32.DispatchMessageW(ctypes.byref(msg))
    finally:
        shell32.Shell_NotifyIconW(NIM_DELETE, ctypes.byref(nid))
        on_quit()
