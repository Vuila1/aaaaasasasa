"""Canonical CS2 map schema, material catalog, normalization, and 3D convex tessellation.

Coordinate convention (Hammer Z-up):
- pos: [x, y, z] is object center in Hammer units (hu)
- size: [dx, dy, dz] is full width (X), length (Y), height (Z) in Hammer units
- rot: [rx, ry, rz] Euler rotation in degrees (X=roll/pitch, Y=pitch, Z=yaw)
"""

from __future__ import annotations

import copy
import math
import re
from dataclasses import dataclass
from typing import Any, Dict, List, Optional, Sequence, Tuple

Vec2 = Tuple[float, float]
Vec3 = Tuple[float, float, float]


MATERIAL_CATALOG: Dict[str, Dict[str, Any]] = {
    "dev_measuregeneric01": {
        "category": "Dev",
        "vmat": "materials/dev/dev_measuregeneric01.vmat",
        "vmf": "DEV/DEV_MEASUREGENERIC01",
        "color": (0.86, 0.46, 0.14),
        "alpha": 1.0,
        "roughness": 0.75,
        "metallic": 0.0,
    },
    "dev_measuregeneric01b": {
        "category": "Dev",
        "vmat": "materials/dev/dev_measuregeneric01b.vmat",
        "vmf": "DEV/DEV_MEASUREGENERIC01B",
        "color": (0.45, 0.48, 0.52),
        "alpha": 1.0,
        "roughness": 0.78,
        "metallic": 0.0,
    },
    "dev_measurewall01a": {
        "category": "Dev",
        "vmat": "materials/dev/dev_measurewall01a.vmat",
        "vmf": "DEV/DEV_MEASUREWALL01A",
        "color": (0.24, 0.47, 0.72),
        "alpha": 1.0,
        "roughness": 0.75,
        "metallic": 0.0,
    },
    "dev_reflectivity_30": {
        "category": "Dev",
        "vmat": "materials/dev/reflectivity_30.vmat",
        "vmf": "DEV/REFLECTIVITY_30",
        "color": (0.34, 0.36, 0.38),
        "alpha": 1.0,
        "roughness": 0.80,
        "metallic": 0.0,
    },
    "concrete_floor_01": {
        "category": "Concrete",
        "vmat": "materials/concrete/concrete_floor_01.vmat",
        "vmf": "CONCRETE/CONCRETE_FLOOR_01",
        "color": (0.52, 0.53, 0.55),
        "alpha": 1.0,
        "roughness": 0.85,
        "metallic": 0.0,
    },
    "concrete_wall_bunker": {
        "category": "Concrete",
        "vmat": "materials/concrete/concrete_wall_bunker.vmat",
        "vmf": "CONCRETE/CONCRETE_WALL_BUNKER",
        "color": (0.44, 0.46, 0.48),
        "alpha": 1.0,
        "roughness": 0.88,
        "metallic": 0.0,
    },
    "brick_ext_red_01": {
        "category": "Brick",
        "vmat": "materials/brick/brick_ext_red_01.vmat",
        "vmf": "BRICK/BRICK_EXT_RED_01",
        "color": (0.62, 0.27, 0.22),
        "alpha": 1.0,
        "roughness": 0.86,
        "metallic": 0.0,
    },
    "plaster_wall_cream": {
        "category": "Brick",
        "vmat": "materials/plaster/plaster_wall_cream.vmat",
        "vmf": "PLASTER/PLASTER_WALL_CREAM",
        "color": (0.82, 0.77, 0.67),
        "alpha": 1.0,
        "roughness": 0.82,
        "metallic": 0.0,
    },
    "metal_grate_01": {
        "category": "Metal",
        "vmat": "materials/metal/metal_grate_01.vmat",
        "vmf": "METAL/METAL_GRATE_01",
        "color": (0.36, 0.39, 0.42),
        "alpha": 1.0,
        "roughness": 0.45,
        "metallic": 0.75,
    },
    "metal_crate_olive": {
        "category": "Metal",
        "vmat": "materials/metal/metal_crate_olive.vmat",
        "vmf": "METAL/METAL_CRATE_OLIVE",
        "color": (0.33, 0.40, 0.27),
        "alpha": 1.0,
        "roughness": 0.55,
        "metallic": 0.55,
    },
    "metal_trim_dark": {
        "category": "Metal",
        "vmat": "materials/metal/metal_trim_dark.vmat",
        "vmf": "METAL/METAL_TRIM_DARK",
        "color": (0.20, 0.22, 0.25),
        "alpha": 1.0,
        "roughness": 0.40,
        "metallic": 0.80,
    },
    "wood_crate_01": {
        "category": "Wood",
        "vmat": "materials/wood/wood_crate_01.vmat",
        "vmf": "WOOD/WOOD_CRATE_01",
        "color": (0.64, 0.46, 0.26),
        "alpha": 1.0,
        "roughness": 0.80,
        "metallic": 0.0,
    },
    "wood_planks_floor": {
        "category": "Wood",
        "vmat": "materials/wood/wood_planks_floor.vmat",
        "vmf": "WOOD/WOOD_PLANKS_FLOOR",
        "color": (0.55, 0.38, 0.22),
        "alpha": 1.0,
        "roughness": 0.78,
        "metallic": 0.0,
    },
    "sand_dust2_ground": {
        "category": "Nature",
        "vmat": "materials/nature/sand_dust2_ground.vmat",
        "vmf": "NATURE/SAND_DUST2_GROUND",
        "color": (0.79, 0.69, 0.52),
        "alpha": 1.0,
        "roughness": 0.92,
        "metallic": 0.0,
    },
    "sandstone_block": {
        "category": "Nature",
        "vmat": "materials/ sandstone/sandstone_block.vmat".replace(" ", ""),
        "vmf": "SANDSTONE/SANDSTONE_BLOCK",
        "color": (0.74, 0.63, 0.46),
        "alpha": 1.0,
        "roughness": 0.88,
        "metallic": 0.0,
    },
    "cobble_stone_01": {
        "category": "Concrete",
        "vmat": "materials/concrete/cobble_stone_01.vmat",
        "vmf": "CONCRETE/COBBLE_STONE_01",
        "color": (0.46, 0.45, 0.43),
        "alpha": 1.0,
        "roughness": 0.90,
        "metallic": 0.0,
    },
    "tile_floor_white": {
        "category": "Concrete",
        "vmat": "materials/tile/tile_floor_white.vmat",
        "vmf": "TILE/TILE_FLOOR_WHITE",
        "color": (0.85, 0.86, 0.88),
        "alpha": 1.0,
        "roughness": 0.35,
        "metallic": 0.05,
    },
    "asphalt_road": {
        "category": "Concrete",
        "vmat": "materials/concrete/asphalt_road.vmat",
        "vmf": "CONCRETE/ASPHALT_ROAD",
        "color": (0.24, 0.25, 0.27),
        "alpha": 1.0,
        "roughness": 0.92,
        "metallic": 0.0,
    },
    "grass_park_01": {
        "category": "Nature",
        "vmat": "materials/nature/grass_park_01.vmat",
        "vmf": "NATURE/GRASS_PARK_01",
        "color": (0.29, 0.48, 0.24),
        "alpha": 1.0,
        "roughness": 0.94,
        "metallic": 0.0,
    },
    "glass_window_blue": {
        "category": "Special",
        "vmat": "materials/glass/glass_window_blue.vmat",
        "vmf": "GLASS/GLASS_WINDOW_BLUE",
        "color": (0.52, 0.78, 0.92),
        "alpha": 0.42,
        "roughness": 0.12,
        "metallic": 0.10,
    },
    "water_canal": {
        "category": "Special",
        "vmat": "materials/liquids/water_canal.vmat",
        "vmf": "LIQUIDS/WATER_CANAL",
        "color": (0.16, 0.48, 0.62),
        "alpha": 0.65,
        "roughness": 0.15,
        "metallic": 0.05,
    },
    "toolsclip": {
        "category": "Special",
        "vmat": "materials/tools/toolsclip.vmat",
        "vmf": "TOOLS/TOOLSCLIP",
        "color": (0.78, 0.22, 0.22),
        "alpha": 0.35,
        "roughness": 0.80,
        "metallic": 0.0,
    },
    "toolstrigger": {
        "category": "Special",
        "vmat": "materials/tools/toolstrigger.vmat",
        "vmf": "TOOLS/TOOLSTRIGGER",
        "color": (0.95, 0.58, 0.12),
        "alpha": 0.35,
        "roughness": 0.80,
        "metallic": 0.0,
    },
    "toolsskybox": {
        "category": "Special",
        "vmat": "materials/tools/toolsskybox.vmat",
        "vmf": "TOOLS/TOOLSSKYBOX",
        "color": (0.35, 0.72, 0.96),
        "alpha": 0.45,
        "roughness": 0.90,
        "metallic": 0.0,
    },
    "decal_bombsite_a": {
        "category": "Special",
        "vmat": "materials/decals/decal_bombsite_a.vmat",
        "vmf": "DECALS/DECAL_BOMBSITE_A",
        "color": (0.90, 0.25, 0.20),
        "alpha": 1.0,
        "roughness": 0.75,
        "metallic": 0.0,
    },
    "decal_bombsite_b": {
        "category": "Special",
        "vmat": "materials/decals/decal_bombsite_b.vmat",
        "vmf": "DECALS/DECAL_BOMBSITE_B",
        "color": (0.92, 0.62, 0.15),
        "alpha": 1.0,
        "roughness": 0.75,
        "metallic": 0.0,
    },
}

VMF_TO_STUDIO_MATERIAL: Dict[str, str] = {
    info["vmf"].upper(): mat_id for mat_id, info in MATERIAL_CATALOG.items()
}
for _mid in MATERIAL_CATALOG:
    VMF_TO_STUDIO_MATERIAL[_mid.upper()] = _mid


VOLUME_ENTITY_CLASSES = {
    "func_bomb_target",
    "func_buyzone",
    "func_hostage_rescue",
    "trigger_multiple",
    "trigger_hurt",
    "trigger_push",
    "trigger_teleport",
    "func_door",
    "func_ladder",
}

ENTITY_DEFAULTS: Dict[str, Tuple[float, float, float]] = {
    "info_player_terrorist": (32.0, 32.0, 72.0),
    "info_player_counterterrorist": (32.0, 32.0, 72.0),
    "hostage_entity": (32.0, 32.0, 72.0),
    "func_bomb_target": (256.0, 256.0, 128.0),
    "func_buyzone": (384.0, 384.0, 160.0),
    "func_hostage_rescue": (256.0, 256.0, 128.0),
    "light_environment": (24.0, 24.0, 24.0),
    "light_omni2": (24.0, 24.0, 24.0),
    "light_barn": (28.0, 28.0, 28.0),
    "env_sky": (24.0, 24.0, 24.0),
    "env_cubemap_box": (128.0, 128.0, 128.0),
    "env_combined_light_probe_volume": (256.0, 256.0, 192.0),
    "trigger_multiple": (128.0, 128.0, 128.0),
    "trigger_hurt": (128.0, 128.0, 64.0),
    "trigger_push": (128.0, 128.0, 128.0),
    "trigger_teleport": (256.0, 256.0, 64.0),
    "info_teleport_destination": (32.0, 32.0, 72.0),
    "func_door": (16.0, 128.0, 128.0),
    "prop_door_rotating": (12.0, 56.0, 108.0),
    "func_ladder": (8.0, 48.0, 160.0),
    "prop_static": (48.0, 48.0, 48.0),
    "weapon_ak47": (36.0, 16.0, 12.0),
    "weapon_m4a1_silencer": (36.0, 16.0, 12.0),
    "weapon_awp": (44.0, 16.0, 12.0),
}

SUPPORTED_BRUSH_TYPES = {"box", "wedge", "stairs", "arch", "cylinder"}
SUPPORTED_CLIP_TYPES = {"solid", "clip", "trigger", "detail", "skybox", "water"}


@dataclass
class ConvexFace:
    """A single convex polygon face of a ConvexSolid.

    `indices` are ordered COUNTER-CLOCKWISE when viewed from outside,
    so `(v1 - v0) x (v2 - v0)` points along `+normal` (outward).
    """

    indices: List[int]
    normal: Vec3
    u_axis: Vec3
    v_axis: Vec3
    material: str
    uv: Dict[str, float]
    uvs: List[Vec2]


@dataclass
class ConvexSolid:
    """A strictly convex 3D polyhedron with outward-facing CCW polygon faces."""

    brush_id: str
    brush_name: str
    sub_index: int
    vertices: List[Vec3]
    faces: List[ConvexFace]
    material: str
    detail: bool
    clip_type: str


def sanitize_map_name(raw_name: Any, fallback: str = "de_neon_lite") -> str:
    text = str(raw_name or "").strip().lower()
    text = re.sub(r"[^a-z0-9_\-]+", "_", text).strip("_-")
    return text or fallback


def get_material_info(mat_id: Any) -> Dict[str, Any]:
    key = str(mat_id or "dev_measuregeneric01b").strip()
    if key in MATERIAL_CATALOG:
        return MATERIAL_CATALOG[key]
    lower = key.lower()
    if lower in MATERIAL_CATALOG:
        return MATERIAL_CATALOG[lower]
    return MATERIAL_CATALOG["dev_measuregeneric01b"]


def resolve_studio_material(raw_mat: Any) -> str:
    text = str(raw_mat or "").strip()
    if not text:
        return "dev_measuregeneric01b"
    if text in MATERIAL_CATALOG:
        return text
    upper = text.upper().replace("\\", "/")
    if upper.startswith("MATERIALS/"):
        upper = upper[len("MATERIALS/") :]
    if upper.endswith(".VMAT"):
        upper = upper[: -len(".VMAT")]
    if upper in VMF_TO_STUDIO_MATERIAL:
        return VMF_TO_STUDIO_MATERIAL[upper]
    base = upper.split("/")[-1].lower()
    if base in MATERIAL_CATALOG:
        return base
    if "CLIP" in upper:
        return "toolsclip"
    if "TRIGGER" in upper:
        return "toolstrigger"
    if "SKY" in upper:
        return "toolsskybox"
    if "WATER" in upper:
        return "water_canal"
    if "GLASS" in upper:
        return "glass_window_blue"
    if "BRICK" in upper:
        return "brick_ext_red_01"
    if "WOOD" in upper or "CRATE" in upper:
        return "wood_crate_01"
    if "SAND" in upper:
        return "sand_dust2_ground"
    if "METAL" in upper:
        return "metal_crate_olive"
    if "CONCRETE" in upper:
        return "concrete_floor_01"
    return "dev_measuregeneric01b"


def _to_vec3(val: Any, default: Sequence[float]) -> List[float]:
    if isinstance(val, (list, tuple)) and len(val) >= 3:
        try:
            return [float(val[0]), float(val[1]), float(val[2])]
        except (TypeError, ValueError):
            pass
    return [float(default[0]), float(default[1]), float(default[2])]


def normalize_uv(raw_uv: Any) -> Dict[str, float]:
    uv = raw_uv if isinstance(raw_uv, dict) else {}
    try:
        su = float(uv.get("scaleU", 0.25))
    except (TypeError, ValueError):
        su = 0.25
    try:
        sv = float(uv.get("scaleV", 0.25))
    except (TypeError, ValueError):
        sv = 0.25
    if abs(su) < 1e-6:
        su = 0.25
    if abs(sv) < 1e-6:
        sv = 0.25
    return {
        "scaleU": su,
        "scaleV": sv,
        "offsetU": float(uv.get("offsetU", 0.0) or 0.0),
        "offsetV": float(uv.get("offsetV", 0.0) or 0.0),
        "rot": float(uv.get("rot", 0.0) or 0.0),
    }


def normalize_brush(raw: Dict[str, Any], index: int = 1) -> Dict[str, Any]:
    btype = str(raw.get("type", "box") or "box").lower()
    if btype not in SUPPORTED_BRUSH_TYPES:
        btype = "box"

    mat = str(raw.get("material", "dev_measuregeneric01b") or "dev_measuregeneric01b")
    if mat not in MATERIAL_CATALOG:
        mat = resolve_studio_material(mat)

    clip_type = str(raw.get("clipType", "") or "").lower()
    if clip_type not in SUPPORTED_CLIP_TYPES:
        if mat == "toolsclip":
            clip_type = "clip"
        elif mat == "toolstrigger":
            clip_type = "trigger"
        elif mat == "toolsskybox":
            clip_type = "skybox"
        elif mat == "water_canal":
            clip_type = "water"
        elif bool(raw.get("detail", False)):
            clip_type = "detail"
        else:
            clip_type = "solid"

    detail = bool(raw.get("detail", False)) or (clip_type == "detail")
    params_in = raw.get("params") if isinstance(raw.get("params"), dict) else {}
    params = {
        "steps": max(2, min(64, int(params_in.get("steps", 8) or 8))),
        "sides": max(3, min(64, int(params_in.get("sides", 12) or 12))),
        "thickness": max(2.0, float(params_in.get("thickness", 16.0) or 16.0)),
        "archAngle": max(30.0, min(360.0, float(params_in.get("archAngle", 180.0) or 180.0))),
    }

    bid = str(raw.get("id") or f"b_{index}")
    return {
        "id": bid,
        "name": str(raw.get("name") or f"Brush_{index}"),
        "type": btype,
        "pos": _to_vec3(raw.get("pos"), (0.0, 0.0, 0.0)),
        "size": _to_vec3(raw.get("size"), (128.0, 128.0, 128.0)),
        "rot": _to_vec3(raw.get("rot"), (0.0, 0.0, 0.0)),
        "material": mat,
        "uv": normalize_uv(raw.get("uv")),
        "detail": detail,
        "clipType": clip_type,
        "groupId": raw.get("groupId", None),
        "params": params,
    }


def normalize_entity(raw: Dict[str, Any], index: int = 1) -> Dict[str, Any]:
    classname = str(raw.get("classname") or "info_player_terrorist").strip()
    default_sz = ENTITY_DEFAULTS.get(classname, (32.0, 32.0, 32.0))
    props_in = raw.get("properties") if isinstance(raw.get("properties"), dict) else {}
    properties = {str(k): str(v) for k, v in props_in.items()}

    io_list: List[Dict[str, Any]] = []
    raw_io = raw.get("io")
    if isinstance(raw_io, list):
        for item in raw_io:
            if not isinstance(item, dict):
                continue
            try:
                delay = float(item.get("delay", 0.0) or 0.0)
            except (TypeError, ValueError):
                delay = 0.0
            io_list.append(
                {
                    "output": str(item.get("output", "OnTrigger") or "OnTrigger"),
                    "target": str(item.get("target", "") or ""),
                    "input": str(item.get("input", "Trigger") or "Trigger"),
                    "param": str(item.get("param", "") or ""),
                    "delay": delay,
                    "once": bool(item.get("once", False)),
                }
            )

    eid = str(raw.get("id") or f"e_{index}")
    return {
        "id": eid,
        "classname": classname,
        "name": str(raw.get("name") if raw.get("name") is not None else ""),
        "pos": _to_vec3(raw.get("pos"), (0.0, 0.0, 36.0)),
        "rot": _to_vec3(raw.get("rot"), (0.0, 0.0, 0.0)),
        "size": _to_vec3(raw.get("size"), default_sz),
        "properties": properties,
        "io": io_list,
    }


def normalize_map(raw_map: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    data = copy.deepcopy(raw_map) if isinstance(raw_map, dict) else {}
    if "map" in data and isinstance(data["map"], dict) and "brushes" not in data:
        data = copy.deepcopy(data["map"])

    meta_in = data.get("meta") if isinstance(data.get("meta"), dict) else {}
    world_in = data.get("world") if isinstance(data.get("world"), dict) else {}

    try:
        grid_size = max(1, int(meta_in.get("gridSize", 16) or 16))
    except (TypeError, ValueError):
        grid_size = 16

    meta = {
        "name": sanitize_map_name(meta_in.get("name", "de_neon_lite")),
        "author": str(meta_in.get("author", "CS2MapStudio") or "CS2MapStudio"),
        "version": str(meta_in.get("version", "1.0") or "1.0"),
        "gameMode": str(meta_in.get("gameMode", "defusal") or "defusal").lower(),
        "gridSize": grid_size,
    }

    world = {
        "skyname": str(world_in.get("skyname", "sky_csgo_cloudy01") or "sky_csgo_cloudy01"),
        "ambientColor": str(world_in.get("ambientColor", "#8fa4bf") or "#8fa4bf"),
        "sunPitch": float(world_in.get("sunPitch", -55.0) if world_in.get("sunPitch") is not None else -55.0),
        "sunYaw": float(world_in.get("sunYaw", 135.0) if world_in.get("sunYaw") is not None else 135.0),
        "sunColor": str(world_in.get("sunColor", "#fff1d6") or "#fff1d6"),
        "sunIntensity": float(
            world_in.get("sunIntensity", 3.2) if world_in.get("sunIntensity") is not None else 3.2
        ),
        "fogEnabled": bool(world_in.get("fogEnabled", False)),
        "fogDensity": float(
            world_in.get("fogDensity", 0.0002) if world_in.get("fogDensity") is not None else 0.0002
        ),
    }

    raw_brushes = data.get("brushes") if isinstance(data.get("brushes"), list) else []
    raw_entities = data.get("entities") if isinstance(data.get("entities"), list) else []

    brushes = [normalize_brush(b, idx + 1) for idx, b in enumerate(raw_brushes) if isinstance(b, dict)]
    entities = [normalize_entity(e, idx + 1) for idx, e in enumerate(raw_entities) if isinstance(e, dict)]

    return {
        "meta": meta,
        "world": world,
        "brushes": brushes,
        "entities": entities,
    }


# ---------------------------------------------------------------------------
# Vector & 3D Transform Math
# ---------------------------------------------------------------------------


def v_add(a: Vec3, b: Vec3) -> Vec3:
    return (a[0] + b[0], a[1] + b[1], a[2] + b[2])


def v_sub(a: Vec3, b: Vec3) -> Vec3:
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def v_dot(a: Vec3, b: Vec3) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def v_cross(a: Vec3, b: Vec3) -> Vec3:
    return (
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    )


def v_norm(a: Vec3) -> Vec3:
    length = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
    if length < 1e-12:
        return (0.0, 0.0, 1.0)
    return (a[0] / length, a[1] / length, a[2] / length)


def rotate_point_euler(pt: Vec3, rot_deg: Sequence[float]) -> Vec3:
    """Applies Euler rotation [rx, ry, rz] in degrees (Rx then Ry then Rz / Hammer yaw around Z)."""
    rx, ry, rz = float(rot_deg[0]), float(rot_deg[1]), float(rot_deg[2])
    if abs(rx) < 1e-7 and abs(ry) < 1e-7 and abs(rz) < 1e-7:
        return pt
    x, y, z = pt
    if abs(rx) >= 1e-7:
        ar = math.radians(rx)
        ca, sa = math.cos(ar), math.sin(ar)
        y, z = y * ca - z * sa, y * sa + z * ca
    if abs(ry) >= 1e-7:
        br = math.radians(ry)
        cb, sb = math.cos(br), math.sin(br)
        x, z = x * cb + z * sb, -x * sb + z * cb
    if abs(rz) >= 1e-7:
        cr = math.radians(rz)
        cc, sc = math.cos(cr), math.sin(cr)
        x, y = x * cc - y * sc, x * sc + y * cc
    return (x, y, z)


def hammer_texture_axes(normal: Vec3, uv_rot_deg: float = 0.0) -> Tuple[Vec3, Vec3]:
    """Computes Hammer world-aligned U and V projection axes for a face normal."""
    nx, ny, nz = abs(normal[0]), abs(normal[1]), abs(normal[2])
    if nz >= nx and nz >= ny:
        # Floor / ceiling: project onto X / -Y
        u_base: Vec3 = (1.0, 0.0, 0.0)
        v_base: Vec3 = (0.0, -1.0, 0.0)
    elif nx >= ny:
        # East / west wall: project onto Y / -Z
        u_base = (0.0, 1.0, 0.0)
        v_base = (0.0, 0.0, -1.0)
    else:
        # North / south wall: project onto X / -Z
        u_base = (1.0, 0.0, 0.0)
        v_base = (0.0, 0.0, -1.0)

    if abs(uv_rot_deg) > 1e-6:
        rad = math.radians(uv_rot_deg)
        c, s = math.cos(rad), math.sin(rad)
        u_rot = (
            u_base[0] * c - v_base[0] * s,
            u_base[1] * c - v_base[1] * s,
            u_base[2] * c - v_base[2] * s,
        )
        v_rot = (
            u_base[0] * s + v_base[0] * c,
            u_base[1] * s + v_base[1] * c,
            u_base[2] * s + v_base[2] * c,
        )
        return v_norm(u_rot), v_norm(v_rot)

    return u_base, v_base


def project_uv(pt: Vec3, u_axis: Vec3, v_axis: Vec3, uv: Dict[str, float], tex_size: float = 128.0) -> Vec2:
    su = uv.get("scaleU", 0.25) or 0.25
    sv = uv.get("scaleV", 0.25) or 0.25
    ou = uv.get("offsetU", 0.0)
    ov = uv.get("offsetV", 0.0)
    u = (v_dot(pt, u_axis) / su + ou) / tex_size
    v = (v_dot(pt, v_axis) / sv + ov) / tex_size
    return (u, v)


# ---------------------------------------------------------------------------
# Local Convex Sub-Solid Generators
# ---------------------------------------------------------------------------


def _local_box(x0: float, y0: float, z0: float, x1: float, y1: float, z1: float) -> Tuple[List[Vec3], List[List[int]]]:
    verts: List[Vec3] = [
        (x0, y0, z0),  # 0
        (x1, y0, z0),  # 1
        (x1, y1, z0),  # 2
        (x0, y1, z0),  # 3
        (x0, y0, z1),  # 4
        (x1, y0, z1),  # 5
        (x1, y1, z1),  # 6
        (x0, y1, z1),  # 7
    ]
    faces: List[List[int]] = [
        [0, 3, 2, 1],  # -Z bottom
        [4, 5, 6, 7],  # +Z top
        [0, 1, 5, 4],  # -Y south
        [2, 3, 7, 6],  # +Y north
        [0, 4, 7, 3],  # -X west
        [1, 2, 6, 5],  # +X east
    ]
    return verts, faces


def _local_wedge(hx: float, hy: float, hz: float) -> Tuple[List[Vec3], List[List[int]]]:
    """Triangular prism ramp rising from -hx (at -hz) up to +hx (at +hz), extruded along Y [-hy, +hy]."""
    verts: List[Vec3] = [
        (-hx, -hy, -hz),  # 0: bottom-low-south
        (hx, -hy, -hz),   # 1: bottom-high-south
        (hx, hy, -hz),    # 2: bottom-high-north
        (-hx, hy, -hz),   # 3: bottom-low-north
        (hx, -hy, hz),    # 4: top-high-south
        (hx, hy, hz),     # 5: top-high-north
    ]
    faces: List[List[int]] = [
        [0, 3, 2, 1],  # -Z bottom
        [1, 2, 5, 4],  # +X vertical back
        [0, 4, 5, 3],  # sloped top ramp
        [0, 1, 4],     # -Y south triangle
        [3, 5, 2],     # +Y north triangle
    ]
    return verts, faces


def _local_stairs(hx: float, hy: float, hz: float, steps: int) -> List[Tuple[List[Vec3], List[List[int]]]]:
    dx = 2.0 * hx
    dz = 2.0 * hz
    step_dx = dx / float(steps)
    step_dz = dz / float(steps)
    solids: List[Tuple[List[Vec3], List[List[int]]]] = []
    for i in range(steps):
        sx0 = -hx + i * step_dx
        sx1 = -hx + (i + 1) * step_dx
        sz0 = -hz
        sz1 = -hz + (i + 1) * step_dz
        solids.append(_local_box(sx0, -hy, sz0, sx1, hy, sz1))
    return solids


def _local_cylinder(hx: float, hy: float, hz: float, sides: int) -> Tuple[List[Vec3], List[List[int]]]:
    verts: List[Vec3] = []
    for i in range(sides):
        ang = 2.0 * math.pi * float(i) / float(sides)
        verts.append((hx * math.cos(ang), hy * math.sin(ang), -hz))
    for i in range(sides):
        ang = 2.0 * math.pi * float(i) / float(sides)
        verts.append((hx * math.cos(ang), hy * math.sin(ang), hz))

    bottom_face = list(reversed(range(sides)))
    top_face = [sides + i for i in range(sides)]
    faces: List[List[int]] = [bottom_face, top_face]
    for i in range(sides):
        nxt = (i + 1) % sides
        faces.append([i, nxt, sides + nxt, sides + i])
    return verts, faces


def _local_arch(
    hx: float, hy: float, hz: float, sides: int, thickness: float, arch_angle_deg: float
) -> List[Tuple[List[Vec3], List[List[int]]]]:
    """Decomposes an arch in the X-Z plane (extruded along Y) into `sides` convex trapezoidal prisms."""
    segments = max(4, sides)
    angle_span = max(30.0, min(360.0, arch_angle_deg))

    if angle_span <= 180.0:
        # Classic archway resting on z = -hz and peaking at z = +hz
        rx_out = max(4.0, hx)
        rz_out = max(4.0, 2.0 * hz)
        cz = -hz
        start_deg = 90.0 - angle_span * 0.5
    else:
        # Full or >180 tunnel centered at origin
        rx_out = max(4.0, hx)
        rz_out = max(4.0, hz)
        cz = 0.0
        start_deg = 90.0 - angle_span * 0.5

    max_thick = min(rx_out, rz_out) * 0.85
    thick = max(2.0, min(thickness, max_thick))
    rx_in = max(1.0, rx_out - thick)
    rz_in = max(1.0, rz_out - thick)

    solids: List[Tuple[List[Vec3], List[List[int]]]] = []
    step_deg = angle_span / float(segments)
    for k in range(segments):
        a0 = math.radians(start_deg + k * step_deg)
        a1 = math.radians(start_deg + (k + 1) * step_deg)
        c0, s0 = math.cos(a0), math.sin(a0)
        c1, s1 = math.cos(a1), math.sin(a1)

        ox0, oz0 = rx_out * c0, cz + rz_out * s0
        ox1, oz1 = rx_out * c1, cz + rz_out * s1
        ix0, iz0 = rx_in * c0, cz + rz_in * s0
        ix1, iz1 = rx_in * c1, cz + rz_in * s1

        verts: List[Vec3] = [
            (ix0, -hy, iz0),  # 0
            (ox0, -hy, oz0),  # 1
            (ox1, -hy, oz1),  # 2
            (ix1, -hy, iz1),  # 3
            (ix0, hy, iz0),   # 4
            (ox0, hy, oz0),   # 5
            (ox1, hy, oz1),   # 6
            (ix1, hy, iz1),   # 7
        ]
        faces: List[List[int]] = [
            [0, 1, 2, 3],  # -Y front
            [7, 6, 5, 4],  # +Y back
            [1, 5, 6, 2],  # outer arc quad
            [0, 3, 7, 4],  # inner arc quad
            [0, 4, 5, 1],  # start cap
            [3, 2, 6, 7],  # end cap
        ]
        solids.append((verts, faces))
    return solids


def _build_convex_solid(
    brush: Dict[str, Any],
    sub_index: int,
    local_verts: List[Vec3],
    face_index_lists: List[List[int]],
) -> ConvexSolid:
    cx, cy, cz = float(brush["pos"][0]), float(brush["pos"][1]), float(brush["pos"][2])
    rot = brush.get("rot") or [0.0, 0.0, 0.0]
    uv = normalize_uv(brush.get("uv"))
    mat = str(brush.get("material") or "dev_measuregeneric01b")

    world_verts: List[Vec3] = []
    for lv in local_verts:
        rv = rotate_point_euler(lv, rot)
        world_verts.append((rv[0] + cx, rv[1] + cy, rv[2] + cz))

    n_verts = float(len(world_verts))
    centroid: Vec3 = (
        sum(v[0] for v in world_verts) / n_verts,
        sum(v[1] for v in world_verts) / n_verts,
        sum(v[2] for v in world_verts) / n_verts,
    )

    faces: List[ConvexFace] = []
    for raw_idx in face_index_lists:
        if len(raw_idx) < 3:
            continue
        idxs = list(raw_idx)
        p0, p1, p2 = world_verts[idxs[0]], world_verts[idxs[1]], world_verts[idxs[2]]
        raw_n = v_cross(v_sub(p1, p0), v_sub(p2, p0))

        m_len = float(len(idxs))
        f_center: Vec3 = (
            sum(world_verts[i][0] for i in idxs) / m_len,
            sum(world_verts[i][1] for i in idxs) / m_len,
            sum(world_verts[i][2] for i in idxs) / m_len,
        )
        outward_dir = v_sub(f_center, centroid)
        if v_dot(raw_n, outward_dir) < 0.0:
            idxs.reverse()
            p0, p1, p2 = world_verts[idxs[0]], world_verts[idxs[1]], world_verts[idxs[2]]
            raw_n = v_cross(v_sub(p1, p0), v_sub(p2, p0))

        normal = v_norm(raw_n)
        u_axis, v_axis = hammer_texture_axes(normal, uv.get("rot", 0.0))
        uvs = [project_uv(world_verts[i], u_axis, v_axis, uv) for i in idxs]
        faces.append(
            ConvexFace(
                indices=idxs,
                normal=normal,
                u_axis=u_axis,
                v_axis=v_axis,
                material=mat,
                uv=uv,
                uvs=uvs,
            )
        )

    return ConvexSolid(
        brush_id=str(brush.get("id", "b_1")),
        brush_name=str(brush.get("name", "Brush")),
        sub_index=sub_index,
        vertices=world_verts,
        faces=faces,
        material=mat,
        detail=bool(brush.get("detail", False)),
        clip_type=str(brush.get("clipType", "solid")),
    )


def tessellate_brush(raw_brush: Dict[str, Any]) -> List[ConvexSolid]:
    """Converts any canonical brush into 1 or more strictly convex solids in world space."""
    brush = normalize_brush(raw_brush)
    dx = max(0.5, abs(float(brush["size"][0])))
    dy = max(0.5, abs(float(brush["size"][1])))
    dz = max(0.5, abs(float(brush["size"][2])))
    hx, hy, hz = dx * 0.5, dy * 0.5, dz * 0.5

    btype = brush["type"]
    params = brush["params"]

    if btype == "wedge":
        local_solids = [_local_wedge(hx, hy, hz)]
    elif btype == "stairs":
        local_solids = _local_stairs(hx, hy, hz, int(params["steps"]))
    elif btype == "cylinder":
        local_solids = [_local_cylinder(hx, hy, hz, int(params["sides"]))]
    elif btype == "arch":
        local_solids = _local_arch(
            hx, hy, hz, int(params["sides"]), float(params["thickness"]), float(params["archAngle"])
        )
    else:
        local_solids = [_local_box(-hx, -hy, -hz, hx, hy, hz)]

    return [
        _build_convex_solid(brush, idx, lv, lf)
        for idx, (lv, lf) in enumerate(local_solids)
    ]


def make_box_solid(pos: Sequence[float], size: Sequence[float], material: str = "toolstrigger") -> ConvexSolid:
    """Helper to build a single world-space convex box solid (used for volume entities)."""
    dummy = {
        "id": "ent_vol",
        "name": "EntityVolume",
        "type": "box",
        "pos": list(pos),
        "size": list(size),
        "rot": [0.0, 0.0, 0.0],
        "material": material,
        "clipType": "trigger",
    }
    return tessellate_brush(dummy)[0]


def brush_world_aabb(raw_brush: Dict[str, Any]) -> Tuple[Vec3, Vec3]:
    """Computes exact world-space AABB (min_pt, max_pt) of a brush including rotation."""
    solids = tessellate_brush(raw_brush)
    xs = [v[0] for s in solids for v in s.vertices]
    ys = [v[1] for s in solids for v in s.vertices]
    zs = [v[2] for s in solids for v in s.vertices]
    return (min(xs), min(ys), min(zs)), (max(xs), max(ys), max(zs))
