"""Comprehensive CS2 Map Linter & Gameplay / Geometry Validator."""

from __future__ import annotations

from typing import Any, Dict, List, Optional, Tuple

from .schema import Vec3, brush_world_aabb, normalize_map

MAX_WORLD_COORD = 32768.0
PLAYER_HULL_SIZE = (32.0, 32.0, 72.0)
OVERLAP_EPS = 0.5
SPECIAL_IO_TARGETS = {"!self", "!activator", "!caller", "!player", "!pvsplayer"}


def _aabb_overlaps(
    min_a: Vec3,
    max_a: Vec3,
    min_b: Vec3,
    max_b: Vec3,
    eps: float = OVERLAP_EPS,
) -> bool:
    return (
        min_a[0] < max_b[0] - eps
        and max_a[0] > min_b[0] + eps
        and min_a[1] < max_b[1] - eps
        and max_a[1] > min_b[1] + eps
        and min_a[2] < max_b[2] - eps
        and max_a[2] > min_b[2] + eps
    )


def _issue(
    severity: str,
    code: str,
    message: str,
    target_id: Optional[str] = None,
) -> Dict[str, Any]:
    return {
        "severity": severity,
        "code": code,
        "message": message,
        "targetId": target_id,
    }


def validate_map(raw_map: Dict[str, Any]) -> Dict[str, Any]:
    """Lints a CS2 map JSON structure for geometry, spawns, objectives, lighting, and I/O."""
    m = normalize_map(raw_map)
    brushes = m["brushes"]
    entities = m["entities"]
    game_mode = m["meta"].get("gameMode", "defusal")

    issues: List[Dict[str, Any]] = []
    seen_ids: Dict[str, str] = {}

    if not brushes:
        issues.append(
            _issue(
                "error",
                "EMPTY_GEOMETRY",
                "Map has 0 brushes. Add at least a floor and walls before compiling.",
                None,
            )
        )

    # Precompute brush AABBs & check brush geometry integrity
    solid_aabbs: List[Tuple[Dict[str, Any], Vec3, Vec3]] = []
    all_min = [float("inf"), float("inf"), float("inf")]
    all_max = [float("-inf"), float("-inf"), float("-inf")]

    solid_count = 0
    detail_count = 0

    for raw_idx, raw_b in enumerate((raw_map or {}).get("brushes", []) if isinstance(raw_map, dict) else []):
        if isinstance(raw_b, dict) and isinstance(raw_b.get("size"), (list, tuple)) and len(raw_b["size"]) >= 3:
            try:
                sx, sy, sz = float(raw_b["size"][0]), float(raw_b["size"][1]), float(raw_b["size"][2])
                if sx <= 0.0 or sy <= 0.0 or sz <= 0.0:
                    bid = str(raw_b.get("id") or f"b_{raw_idx + 1}")
                    issues.append(
                        _issue(
                            "error",
                            "ZERO_VOLUME_BRUSH",
                            f"Brush '{raw_b.get('name', bid)}' has non-positive size [{sx}, {sy}, {sz}].",
                            bid,
                        )
                    )
            except (TypeError, ValueError):
                pass

    for b in brushes:
        bid = b["id"]
        if bid in seen_ids:
            issues.append(
                _issue(
                    "error",
                    "DUPLICATE_ID",
                    f"Duplicate object ID '{bid}' shared by '{b['name']}' and '{seen_ids[bid]}'.",
                    bid,
                )
            )
        else:
            seen_ids[bid] = b["name"]

        if b["detail"] or b["clipType"] == "detail":
            detail_count += 1
        if b["clipType"] == "solid":
            solid_count += 1

        sx, sy, sz = b["size"]
        if min(sx, sy, sz) < 1.0:
            issues.append(
                _issue(
                    "warning",
                    "MICRO_BRUSH",
                    f"Brush '{b['name']}' is thinner than 1 Hammer unit ({sx}x{sy}x{sz} hu).",
                    bid,
                )
            )

        b_min, b_max = brush_world_aabb(b)
        for axis in range(3):
            all_min[axis] = min(all_min[axis], b_min[axis])
            all_max[axis] = max(all_max[axis], b_max[axis])

        if (
            abs(b_min[0]) > MAX_WORLD_COORD
            or abs(b_max[0]) > MAX_WORLD_COORD
            or abs(b_min[1]) > MAX_WORLD_COORD
            or abs(b_max[1]) > MAX_WORLD_COORD
            or abs(b_min[2]) > MAX_WORLD_COORD
            or abs(b_max[2]) > MAX_WORLD_COORD
        ):
            issues.append(
                _issue(
                    "error",
                    "OUT_OF_BOUNDS",
                    f"Brush '{b['name']}' exceeds Source 2 +/-{int(MAX_WORLD_COORD)} hu world bounds.",
                    bid,
                )
            )

        if b["clipType"] in ("solid", "clip"):
            solid_aabbs.append((b, b_min, b_max))

    # Entity categorization & duplicate ID checks
    t_spawns: List[Dict[str, Any]] = []
    ct_spawns: List[Dict[str, Any]] = []
    bombsites: List[Dict[str, Any]] = []
    buyzones: List[Dict[str, Any]] = []
    hostages: List[Dict[str, Any]] = []
    rescue_zones: List[Dict[str, Any]] = []
    lights: List[Dict[str, Any]] = []
    cubemaps: List[Dict[str, Any]] = []
    named_entities: set[str] = set()
    io_count = 0

    for e in entities:
        eid = e["id"]
        label = e["name"] or e["classname"]
        if eid in seen_ids:
            issues.append(
                _issue(
                    "error",
                    "DUPLICATE_ID",
                    f"Duplicate object ID '{eid}' shared by '{label}' and '{seen_ids[eid]}'.",
                    eid,
                )
            )
        else:
            seen_ids[eid] = label

        if e["name"]:
            named_entities.add(e["name"])

        ex, ey, ez = e["pos"]
        hsx, hsy, hsz = e["size"][0] * 0.5, e["size"][1] * 0.5, e["size"][2] * 0.5
        all_min[0] = min(all_min[0], ex - hsx)
        all_min[1] = min(all_min[1], ey - hsy)
        all_min[2] = min(all_min[2], ez - hsz)
        all_max[0] = max(all_max[0], ex + hsx)
        all_max[1] = max(all_max[1], ey + hsy)
        all_max[2] = max(all_max[2], ez + hsz)

        if abs(ex) > MAX_WORLD_COORD or abs(ey) > MAX_WORLD_COORD or abs(ez) > MAX_WORLD_COORD:
            issues.append(
                _issue(
                    "error",
                    "ENTITY_OUT_OF_BOUNDS",
                    f"Entity '{label}' ({e['classname']}) is outside +/-{int(MAX_WORLD_COORD)} hu bounds.",
                    eid,
                )
            )

        cls = e["classname"]
        if cls == "info_player_terrorist":
            t_spawns.append(e)
        elif cls == "info_player_counterterrorist":
            ct_spawns.append(e)
        elif cls == "func_bomb_target":
            bombsites.append(e)
        elif cls == "func_buyzone":
            buyzones.append(e)
        elif cls == "hostage_entity":
            hostages.append(e)
        elif cls == "func_hostage_rescue":
            rescue_zones.append(e)
        elif cls in ("light_environment", "light_omni2", "light_barn"):
            lights.append(e)
        elif cls in ("env_cubemap_box", "env_combined_light_probe_volume"):
            cubemaps.append(e)

        io_count += len(e.get("io") or [])

    # Spawn presence rules
    if game_mode in ("defusal", "wingman", "hostage", "aim"):
        if len(t_spawns) == 0:
            issues.append(
                _issue(
                    "error",
                    "MISSING_T_SPAWN",
                    f"Mode '{game_mode}' requires at least 1 Terrorist spawn (info_player_terrorist).",
                    None,
                )
            )
        if len(ct_spawns) == 0:
            issues.append(
                _issue(
                    "error",
                    "MISSING_CT_SPAWN",
                    f"Mode '{game_mode}' requires at least 1 Counter-Terrorist spawn (info_player_counterterrorist).",
                    None,
                )
            )
    else:
        if len(t_spawns) + len(ct_spawns) == 0:
            issues.append(
                _issue(
                    "error",
                    "MISSING_PLAYER_SPAWNS",
                    "Map has no player spawn points (info_player_terrorist / info_player_counterterrorist).",
                    None,
                )
            )

    if game_mode == "defusal":
        if 0 < len(t_spawns) < 5:
            issues.append(
                _issue(
                    "warning",
                    "LOW_T_SPAWNS",
                    f"5v5 Defusal recommends >= 5 Terrorist spawns (currently {len(t_spawns)}).",
                    t_spawns[0]["id"],
                )
            )
        if 0 < len(ct_spawns) < 5:
            issues.append(
                _issue(
                    "warning",
                    "LOW_CT_SPAWNS",
                    f"5v5 Defusal recommends >= 5 Counter-Terrorist spawns (currently {len(ct_spawns)}).",
                    ct_spawns[0]["id"],
                )
            )
    elif game_mode == "wingman":
        if 0 < len(t_spawns) < 2:
            issues.append(
                _issue(
                    "warning",
                    "LOW_T_SPAWNS",
                    f"2v2 Wingman requires >= 2 Terrorist spawns (currently {len(t_spawns)}).",
                    t_spawns[0]["id"],
                )
            )
        if 0 < len(ct_spawns) < 2:
            issues.append(
                _issue(
                    "warning",
                    "LOW_CT_SPAWNS",
                    f"2v2 Wingman requires >= 2 Counter-Terrorist spawns (currently {len(ct_spawns)}).",
                    ct_spawns[0]["id"],
                )
            )

    # Spawn hull clearance (32x32x72) & floor distance checks
    all_spawns = t_spawns + ct_spawns
    spawn_hulls: List[Tuple[Dict[str, Any], Vec3, Vec3]] = []
    for sp in all_spawns:
        px, py, pz = sp["pos"]
        hx, hy, hz = PLAYER_HULL_SIZE[0] * 0.5, PLAYER_HULL_SIZE[1] * 0.5, PLAYER_HULL_SIZE[2] * 0.5
        s_min: Vec3 = (px - hx, py - hy, pz - hz)
        s_max: Vec3 = (px + hx, py + hy, pz + hz)
        spawn_hulls.append((sp, s_min, s_max))

        sp_label = sp["name"] or sp["id"]
        blocked_by: Optional[str] = None
        floor_top: Optional[float] = None

        for b, b_min, b_max in solid_aabbs:
            # Skip non-blocking detail decals
            if b["material"] in ("decal_bombsite_a", "decal_bombsite_b") and b["size"][2] <= 4.0:
                continue
            if _aabb_overlaps(s_min, s_max, b_min, b_max, eps=OVERLAP_EPS):
                blocked_by = b["name"]
                break
            # Check if brush lies horizontally underneath spawn center
            if b_min[0] - 4.0 <= px <= b_max[0] + 4.0 and b_min[1] - 4.0 <= py <= b_max[1] + 4.0:
                if b_max[2] <= s_min[2] + 1.0:
                    if floor_top is None or b_max[2] > floor_top:
                        floor_top = b_max[2]

        if blocked_by is not None:
            issues.append(
                _issue(
                    "error",
                    "SPAWN_BLOCKED",
                    f"Spawn '{sp_label}' (32x32x72 hull) intersects solid brush '{blocked_by}'.",
                    sp["id"],
                )
            )
        elif brushes:
            if floor_top is None:
                issues.append(
                    _issue(
                        "warning",
                        "SPAWN_OVER_VOID",
                        f"Spawn '{sp_label}' has no solid floor directly underneath it.",
                        sp["id"],
                    )
                )
            elif (s_min[2] - floor_top) > 64.0:
                drop = round(s_min[2] - floor_top, 1)
                issues.append(
                    _issue(
                        "warning",
                        "SPAWN_FLOATING",
                        f"Spawn '{sp_label}' floats {drop} hu above floor (> 64 hu drop).",
                        sp["id"],
                    )
                )

    # Spawn-to-spawn overlap check
    for i in range(len(spawn_hulls)):
        sp_a, min_a, max_a = spawn_hulls[i]
        for j in range(i + 1, len(spawn_hulls)):
            sp_b, min_b, max_b = spawn_hulls[j]
            if _aabb_overlaps(min_a, max_a, min_b, max_b, eps=OVERLAP_EPS):
                issues.append(
                    _issue(
                        "error",
                        "SPAWN_OVERLAP",
                        f"Spawn '{sp_a['name'] or sp_a['id']}' overlaps spawn '{sp_b['name'] or sp_b['id']}'.",
                        sp_a["id"],
                    )
                )
                break

    # Game-mode objective rules
    if game_mode in ("defusal", "wingman"):
        if len(bombsites) == 0:
            issues.append(
                _issue(
                    "error",
                    "MISSING_BOMBSITE",
                    f"Mode '{game_mode}' requires at least 1 func_bomb_target bombsite volume.",
                    None,
                )
            )
        elif game_mode == "defusal" and len(bombsites) < 2:
            issues.append(
                _issue(
                    "info",
                    "SINGLE_BOMBSITE",
                    "Standard 5v5 Defusal usually features 2 bombsites (Bombsite A & Bombsite B).",
                    bombsites[0]["id"],
                )
            )
        if len(buyzones) == 0:
            issues.append(
                _issue(
                    "warning",
                    "MISSING_BUYZONE",
                    f"Mode '{game_mode}' has no func_buyzone volumes; players may not be able to buy equipment.",
                    None,
                )
            )
        elif len(buyzones) < 2:
            issues.append(
                _issue(
                    "warning",
                    "SINGLE_BUYZONE",
                    "Only 1 func_buyzone placed; ensure both T (team 2) and CT (team 3) have buyzones.",
                    buyzones[0]["id"],
                )
            )
    elif game_mode == "hostage":
        if not hostages or not rescue_zones:
            issues.append(
                _issue(
                    "error",
                    "MISSING_HOSTAGE_OBJECTIVE",
                    "Hostage mode requires at least 1 hostage_entity and 1 func_hostage_rescue zone.",
                    None,
                )
            )

    # Lighting & Cubemap suggestions
    if len(lights) == 0:
        issues.append(
            _issue(
                "warning",
                "MISSING_LIGHTING",
                "No light entities (light_environment / light_omni2) placed; map may compile fullbright or dark.",
                None,
            )
        )
    if len(cubemaps) == 0 and brushes:
        issues.append(
            _issue(
                "info",
                "SUGGEST_CUBEMAP",
                "Consider adding an env_cubemap_box for accurate Source 2 PBR specular reflections.",
                None,
            )
        )

    # Entity I/O & Teleport target wiring checks
    for e in entities:
        label = e["name"] or e["classname"]
        for conn in e.get("io") or []:
            target = str(conn.get("target", "")).strip()
            if not target:
                issues.append(
                    _issue(
                        "error",
                        "EMPTY_IO_TARGET",
                        f"Entity '{label}' has an '{conn.get('output')}' I/O output with an empty target name.",
                        e["id"],
                    )
                )
            elif target not in named_entities and target.lower() not in SPECIAL_IO_TARGETS:
                issues.append(
                    _issue(
                        "error",
                        "BROKEN_IO_TARGET",
                        f"Entity '{label}' I/O output '{conn.get('output')}' references missing target '{target}'.",
                        e["id"],
                    )
                )

        if e["classname"] == "trigger_teleport":
            dest = str(e.get("properties", {}).get("target", "")).strip()
            if dest and dest not in named_entities:
                issues.append(
                    _issue(
                        "warning",
                        "BROKEN_TELEPORT_TARGET",
                        f"trigger_teleport '{label}' destination '{dest}' does not match any named entity.",
                        e["id"],
                    )
                )

    if all_min[0] == float("inf"):
        bounds_min = [0.0, 0.0, 0.0]
        bounds_max = [0.0, 0.0, 0.0]
    else:
        bounds_min = [round(all_min[0], 2), round(all_min[1], 2), round(all_min[2], 2)]
        bounds_max = [round(all_max[0], 2), round(all_max[1], 2), round(all_max[2], 2)]

    dims = [
        round(bounds_max[0] - bounds_min[0], 2),
        round(bounds_max[1] - bounds_min[1], 2),
        round(bounds_max[2] - bounds_min[2], 2),
    ]

    error_count = sum(1 for item in issues if item["severity"] == "error")
    warning_count = sum(1 for item in issues if item["severity"] == "warning")
    info_count = sum(1 for item in issues if item["severity"] == "info")

    return {
        "ok": True,
        "valid": error_count == 0,
        "stats": {
            "brushCount": len(brushes),
            "solidBrushCount": solid_count,
            "detailBrushCount": detail_count,
            "entityCount": len(entities),
            "tSpawns": len(t_spawns),
            "ctSpawns": len(ct_spawns),
            "bombsites": len(bombsites),
            "buyzones": len(buyzones),
            "lights": len(lights),
            "cubemaps": len(cubemaps),
            "ioConnections": io_count,
            "boundsMin": bounds_min,
            "boundsMax": bounds_max,
            "dimensions": dims,
            "errorCount": error_count,
            "warningCount": warning_count,
            "infoCount": info_count,
        },
        "issues": issues,
    }
