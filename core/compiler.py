"""Steam CS2 resourcecompiler.exe auto-discovery & build pipeline bridge."""

from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional

from .exporters import export_practice_cfg, export_radar_png, export_vmap, export_vmf
from .schema import normalize_map
from .validator import validate_map

CS2_FOLDER_NAME = "Counter-Strike Global Offensive"


def _candidate_steam_roots() -> List[Path]:
    candidates: List[Path] = []

    env_cs2 = os.environ.get("CS2_INSTALL_DIR") or os.environ.get("CS2_DIR")
    if env_cs2:
        candidates.append(Path(env_cs2))

    # Windows Registry lookup (safe fallback on non-Windows)
    try:
        import winreg  # type: ignore

        reg_queries = [
            (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\WOW6432Node\Valve\Steam", "InstallPath"),
            (winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Valve\Steam", "InstallPath"),
        ]
        for hive, subkey, val_name in reg_queries:
            try:
                with winreg.OpenKey(hive, subkey) as key:
                    val, _ = winreg.QueryValueEx(key, val_name)
                    if val:
                        candidates.append(Path(str(val)))
            except OSError:
                pass
    except ImportError:
        pass

    # Common Windows & Linux Steam roots across drives
    common_paths = [
        r"C:\Program Files (x86)\Steam",
        r"C:\Program Files\Steam",
        r"D:\Steam",
        r"D:\SteamLibrary",
        r"E:\Steam",
        r"E:\SteamLibrary",
        r"F:\SteamLibrary",
        str(Path.home() / ".steam" / "steam"),
        str(Path.home() / ".local" / "share" / "Steam"),
    ]
    for cp in common_paths:
        candidates.append(Path(cp))

    # Parse libraryfolders.vdf from any discovered Steam root
    expanded: List[Path] = []
    seen: set[str] = set()

    def _add(p: Path) -> None:
        key = str(p).lower()
        if key not in seen:
            seen.add(key)
            expanded.append(p)

    for base in candidates:
        _add(base)
        vdf = base / "steamapps" / "libraryfolders.vdf"
        if vdf.is_file():
            try:
                txt = vdf.read_text(encoding="utf-8", errors="ignore")
                for match in re.finditer(r'"path"\s+"([^"]+)"', txt):
                    lib_path = Path(match.group(1).replace("\\\\", "\\"))
                    _add(lib_path)
            except OSError:
                pass

    return expanded


def detect_cs2_paths() -> Dict[str, Any]:
    """Detects installed CS2 root, resourcecompiler.exe, cs2.exe, and addon directories."""
    for root in _candidate_steam_roots():
        cs2_dirs = [
            root if root.name.lower() == CS2_FOLDER_NAME.lower() else root / "steamapps" / "common" / CS2_FOLDER_NAME,
            root / "common" / CS2_FOLDER_NAME,
        ]
        for cs2_dir in cs2_dirs:
            rc_exe = cs2_dir / "game" / "bin" / "win64" / "resourcecompiler.exe"
            cs2_exe = cs2_dir / "game" / "bin" / "win64" / "cs2.exe"
            if rc_exe.is_file() or cs2_exe.is_file():
                return {
                    "installed": rc_exe.is_file(),
                    "cs2Root": str(cs2_dir),
                    "resourceCompiler": str(rc_exe) if rc_exe.is_file() else None,
                    "cs2Exe": str(cs2_exe) if cs2_exe.is_file() else None,
                    "contentAddonsDir": str(cs2_dir / "content" / "csgo_addons"),
                    "gameAddonsDir": str(cs2_dir / "game" / "csgo_addons"),
                }

    return {
        "installed": False,
        "cs2Root": None,
        "resourceCompiler": None,
        "cs2Exe": None,
        "contentAddonsDir": None,
        "gameAddonsDir": None,
    }


def compile_map(
    raw_map: Dict[str, Any],
    dry_run: bool = True,
    launch_game: bool = False,
    staging_root: Optional[Path] = None,
) -> Dict[str, Any]:
    """Generates exact Source 2 resourcecompiler commands and optionally compiles/launches CS2."""
    m = normalize_map(raw_map)
    map_name = m["meta"]["name"]
    validation = validate_map(m)
    cs2 = detect_cs2_paths()

    default_cs2_root = cs2["cs2Root"] or r"C:\Program Files (x86)\Steam\steamapps\common\Counter-Strike Global Offensive"
    rc_path = cs2["resourceCompiler"] or str(Path(default_cs2_root) / "game" / "bin" / "win64" / "resourcecompiler.exe")
    cs2_exe_path = cs2["cs2Exe"] or str(Path(default_cs2_root) / "game" / "bin" / "win64" / "cs2.exe")
    content_vmap = str(Path(default_cs2_root) / "content" / "csgo_addons" / map_name / "maps" / f"{map_name}.vmap")

    compile_cmd = f'"{rc_path}" -i "{content_vmap}" -world -phys -vis -nav'
    launch_cmd = f'"{cs2_exe_path}" -tools -addon {map_name} -insecure +sv_cheats 1 +map {map_name}'

    logs: List[str] = [
        f"[CS2MapStudio] Target addon: {map_name} (mode: {m['meta']['gameMode']})",
        f"[CS2MapStudio] Validation: {'PASS' if validation['valid'] else 'ERRORS FOUND'} "
        f"({validation['stats']['errorCount']} errors, {validation['stats']['warningCount']} warnings)",
        f"[CS2MapStudio] CS2 installation detected: {'YES (' + str(cs2['cs2Root']) + ')' if cs2['installed'] else 'NO (using template paths)'}",
        f"[CS2MapStudio] Compile command: {compile_cmd}",
        f"[CS2MapStudio] Launch command:  {launch_cmd}",
    ]

    if dry_run:
        return {
            "ok": True,
            "dryRun": True,
            "executed": False,
            "cs2Detected": cs2["installed"],
            "cs2": cs2,
            "mapName": map_name,
            "vmapPath": content_vmap,
            "compileCommand": compile_cmd,
            "launchCommand": launch_cmd,
            "validation": validation,
            "logs": logs,
        }

    # Live staging & optional execution
    if cs2["installed"] and cs2["cs2Root"] and staging_root is None:
        base_root = Path(cs2["cs2Root"])
    else:
        base_root = staging_root or (Path.cwd() / "exports" / map_name)

    vmap_file = base_root / "content" / "csgo_addons" / map_name / "maps" / f"{map_name}.vmap"
    vmf_file = base_root / "content" / "csgo_addons" / map_name / "maps" / f"{map_name}.vmf"
    overviews_dir = base_root / "game" / "csgo_addons" / map_name / "resource" / "overviews"
    cfg_dir = base_root / "game" / "csgo_addons" / map_name / "cfg"

    vmap_file.parent.mkdir(parents=True, exist_ok=True)
    overviews_dir.mkdir(parents=True, exist_ok=True)
    cfg_dir.mkdir(parents=True, exist_ok=True)

    vmap_file.write_text(export_vmap(m), encoding="utf-8")
    vmf_file.write_text(export_vmf(m), encoding="utf-8")
    png_bytes, overview_txt, _ = export_radar_png(m, size=1024)
    (overviews_dir / f"{map_name}_radar.png").write_bytes(png_bytes)
    (overviews_dir / f"{map_name}.txt").write_text(overview_txt, encoding="utf-8")
    (cfg_dir / f"{map_name}_practice.cfg").write_text(export_practice_cfg(m), encoding="utf-8")

    staged_files = [
        str(vmap_file),
        str(vmf_file),
        str(overviews_dir / f"{map_name}_radar.png"),
        str(overviews_dir / f"{map_name}.txt"),
        str(cfg_dir / f"{map_name}_practice.cfg"),
    ]
    logs.append(f"[CS2MapStudio] Staged {len(staged_files)} addon files under {base_root}")

    if not cs2["installed"] or not cs2["resourceCompiler"]:
        logs.append(
            "[CS2MapStudio] resourcecompiler.exe is not installed on this host; addon files were staged cleanly for offline transfer."
        )
        return {
            "ok": True,
            "dryRun": False,
            "executed": False,
            "cs2Detected": False,
            "cs2": cs2,
            "mapName": map_name,
            "stagedRoot": str(base_root),
            "stagedFiles": staged_files,
            "compileCommand": compile_cmd,
            "launchCommand": launch_cmd,
            "validation": validation,
            "logs": logs,
        }

    rc_args = [
        cs2["resourceCompiler"],
        "-i",
        str(vmap_file),
        "-world",
        "-phys",
        "-vis",
        "-nav",
    ]
    try:
        proc = subprocess.run(rc_args, capture_output=True, text=True, timeout=300, check=False)
        rc_code = proc.returncode
        if proc.stdout:
            logs.extend(proc.stdout.strip().splitlines()[-40:])
        if proc.stderr:
            logs.extend(proc.stderr.strip().splitlines()[-20:])
    except Exception as exc:
        rc_code = -1
        logs.append(f"[CS2MapStudio] resourcecompiler error: {exc}")

    launched = False
    if launch_game and rc_code == 0 and cs2.get("cs2Exe"):
        try:
            subprocess.Popen(
                [
                    cs2["cs2Exe"],
                    "-tools",
                    "-addon",
                    map_name,
                    "-insecure",
                    "+sv_cheats",
                    "1",
                    "+map",
                    map_name,
                ]
            )
            launched = True
            logs.append("[CS2MapStudio] Launched CS2 Tools Mode.")
        except Exception as exc:
            logs.append(f"[CS2MapStudio] Failed to launch cs2.exe: {exc}")

    return {
        "ok": rc_code == 0,
        "dryRun": False,
        "executed": True,
        "returnCode": rc_code,
        "launchedGame": launched,
        "cs2Detected": True,
        "cs2": cs2,
        "mapName": map_name,
        "stagedRoot": str(base_root),
        "stagedFiles": staged_files,
        "compileCommand": compile_cmd,
        "launchCommand": launch_cmd,
        "validation": validation,
        "logs": logs,
    }
