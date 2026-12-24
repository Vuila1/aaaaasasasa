"""Hammer .vmf parser & 3D convex plane-intersection importer into canonical map JSON."""

from __future__ import annotations

import json
import math
import re
from typing import Any, Dict, List, Optional, Tuple

from .schema import (
    Vec3,
    normalize_map,
    resolve_studio_material,
    sanitize_map_name,
    v_cross,
    v_dot,
    v_norm,
    v_sub,
)

_PLANE_RE = re.compile(
    r"\(\s*([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s+"
    r"([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s+"
    r"([+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)\s*\)"
)
_AXIS_RE = re.compile(
    r"\[\s*([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s+([+-]?\d+(?:\.\d+)?)\s*\]\s*([+-]?\d+(?:\.\d+)?)"
)


class VMFNode:
    """Represents a parsed KeyValues / VMF block containing ordered properties and child blocks."""

    def __init__(self, name: str) -> None:
        self.name = name.lower()
        self.props: Dict[str, str] = {}
        self.multi_props: List[Tuple[str, str]] = []
        self.children: List["VMFNode"] = []

    def get_children(self, child_name: str) -> List["VMFNode"]:
        target = child_name.lower()
        return [c for c in self.children if c.name == target]

    def get_child(self, child_name: str) -> Optional["VMFNode"]:
        target = child_name.lower()
        for c in self.children:
            if c.name == target:
                return c
        return None


def _tokenize_vmf(text: str) -> List[Tuple[str, str]]:
    """Tokenizes VMF text into ('STR', val), ('QUOTED', val), ('LBRACE', '{'), ('RBRACE', '}')."""
    tokens: List[Tuple[str, str]] = []
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch in " \t\r\n":
            i += 1
            continue
        if ch == "/" and i + 1 < n and text[i + 1] == "/":
            nl = text.find("\n", i + 2)
            if nl == -1:
                break
            i = nl + 1
            continue
        if ch == "{":
            tokens.append(("LBRACE", "{"))
            i += 1
            continue
        if ch == "}":
            tokens.append(("RBRACE", "}"))
            i += 1
            continue
        if ch == '"':
            j = i + 1
            buf: List[str] = []
            while j < n:
                cj = text[j]
                if cj == "\\" and j + 1 < n and text[j + 1] in ('"', "\\"):
                    buf.append(text[j + 1])
                    j += 2
                    continue
                if cj == '"':
                    j += 1
                    break
                buf.append(cj)
                j += 1
            tokens.append(("QUOTED", "".join(buf)))
            i = j
            continue
        # Unquoted identifier
        j = i
        while j < n and text[j] not in ' \t\r\n{}"':
            j += 1
        tokens.append(("STR", text[i:j]))
        i = j
    return tokens


def _parse_vmf_tree(text: str) -> VMFNode:
    tokens = _tokenize_vmf(text)
    root = VMFNode("root")
    stack: List[VMFNode] = [root]
    i = 0
    total = len(tokens)

    while i < total:
        tk_type, tk_val = tokens[i]
        if tk_type == "RBRACE":
            if len(stack) > 1:
                stack.pop()
            i += 1
            continue
        if tk_type in ("STR", "QUOTED"):
            if i + 1 < total and tokens[i + 1][0] == "LBRACE":
                node = VMFNode(tk_val)
                stack[-1].children.append(node)
                stack.append(node)
                i += 2
                continue
            if i + 1 < total and tokens[i + 1][0] in ("QUOTED", "STR"):
                val = tokens[i + 1][1]
                stack[-1].props[tk_val] = val
                stack[-1].multi_props.append((tk_val, val))
                i += 2
                continue
        i += 1
    return root


def _parse_plane_triplet(plane_str: str) -> Optional[Tuple[Vec3, Vec3, Vec3]]:
    matches = _PLANE_RE.findall(plane_str or "")
    if len(matches) < 3:
        return None
    pts: List[Vec3] = []
    for m in matches[:3]:
        pts.append((float(m[0]), float(m[1]), float(m[2])))
    return (pts[0], pts[1], pts[2])


def _reconstruct_solid_vertices(sides: List[VMFNode]) -> Tuple[List[Vec3], List[Vec3]]:
    """Reconstructs exact 3D convex vertices from Hammer side planes via 3-plane half-space intersections."""
    planes: List[Tuple[Vec3, float]] = []
    fallback_pts: List[Vec3] = []

    for side in sides:
        triplet = _parse_plane_triplet(side.props.get("plane", ""))
        if not triplet:
            continue
        p1, p2, p3 = triplet
        fallback_pts.extend([p1, p2, p3])
        # Hammer clockwise plane convention: outward normal = normalize((P1 - P2) x (P3 - P2))
        raw_n = v_cross(v_sub(p1, p2), v_sub(p3, p2))
        len_sq = raw_n[0] ** 2 + raw_n[1] ** 2 + raw_n[2] ** 2
        if len_sq < 1e-10:
            continue
        n = v_norm(raw_n)
        d = v_dot(n, p1)
        planes.append((n, d))

    def _intersect_halfspaces(plane_list: List[Tuple[Vec3, float]]) -> List[Vec3]:
        m_cnt = len(plane_list)
        verts: List[Vec3] = []
        eps = 0.25
        for i in range(m_cnt - 2):
            n1, d1 = plane_list[i]
            for j in range(i + 1, m_cnt - 1):
                n2, d2 = plane_list[j]
                c23_partial = None
                for k in range(j + 1, m_cnt):
                    n3, d3 = plane_list[k]
                    c23 = v_cross(n2, n3)
                    det = v_dot(n1, c23)
                    if abs(det) < 1e-6:
                        continue
                    c31 = v_cross(n3, n1)
                    c12 = v_cross(n1, n2)
                    x = (d1 * c23[0] + d2 * c31[0] + d3 * c12[0]) / det
                    y = (d1 * c23[1] + d2 * c31[1] + d3 * c12[1]) / det
                    z = (d1 * c23[2] + d2 * c31[2] + d3 * c12[2]) / det

                    inside = True
                    for nm, dm in plane_list:
                        if (nm[0] * x + nm[1] * y + nm[2] * z) > dm + eps:
                            inside = False
                            break
                    if not inside:
                        continue

                    # Deduplicate close vertices
                    dup = False
                    for vx, vy, vz in verts:
                        if abs(vx - x) < 0.1 and abs(vy - y) < 0.1 and abs(vz - z) < 0.1:
                            dup = True
                            break
                    if not dup:
                        verts.append((x, y, z))
        return verts

    if len(planes) >= 4:
        verts = _intersect_halfspaces(planes)
        if len(verts) < 4:
            # Try flipped half-spaces if an external VMF wrote CCW planes instead of CW
            flipped = [((-n[0], -n[1], -n[2]), -d) for (n, d) in planes]
            verts = _intersect_halfspaces(flipped)
            if len(verts) >= 4:
                return verts, [p[0] for p in flipped]
        if len(verts) >= 4:
            return verts, [p[0] for p in planes]

    return fallback_pts, [p[0] for p in planes]


def _extract_uv_from_side(side: VMFNode) -> Dict[str, float]:
    uv = {"scaleU": 0.25, "scaleV": 0.25, "offsetU": 0.0, "offsetV": 0.0, "rot": 0.0}
    um = _AXIS_RE.search(side.props.get("uaxis", ""))
    vm = _AXIS_RE.search(side.props.get("vaxis", ""))
    if um:
        uv["offsetU"] = float(um.group(4))
        uv["scaleU"] = float(um.group(5)) or 0.25
    if vm:
        uv["offsetV"] = float(vm.group(4))
        uv["scaleV"] = float(vm.group(5)) or 0.25
    if "rotation" in side.props:
        try:
            uv["rot"] = float(side.props["rotation"])
        except ValueError:
            pass
    return uv


def _classify_solid_geometry(
    verts: List[Vec3], normals: List[Vec3], sides: List[VMFNode], idx: int
) -> Dict[str, Any]:
    xs = [v[0] for v in verts] or [0.0]
    ys = [v[1] for v in verts] or [0.0]
    zs = [v[2] for v in verts] or [0.0]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    min_z, max_z = min(zs), max(zs)

    pos = [
        round((min_x + max_x) * 0.5, 2),
        round((min_y + max_y) * 0.5, 2),
        round((min_z + max_z) * 0.5, 2),
    ]
    size = [
        max(1.0, round(max_x - min_x, 2)),
        max(1.0, round(max_y - min_y, 2)),
        max(1.0, round(max_z - min_z, 2)),
    ]

    # Pick dominant material (preferring non-nodraw face)
    raw_mats = [s.props.get("material", "") for s in sides if s.props.get("material")]
    chosen_raw = raw_mats[0] if raw_mats else "DEV/DEV_MEASUREGENERIC01B"
    for rm in raw_mats:
        if "NODRAW" not in rm.upper():
            chosen_raw = rm
            break
    mat_id = resolve_studio_material(chosen_raw)
    uv = _extract_uv_from_side(sides[0]) if sides else {"scaleU": 0.25, "scaleV": 0.25, "offsetU": 0.0, "offsetV": 0.0, "rot": 0.0}

    btype = "box"
    rot = [0.0, 0.0, 0.0]
    params = {"steps": 8, "sides": 12, "thickness": 16.0, "archAngle": 180.0}

    if len(normals) == 5 and len(verts) == 6:
        # 5-face triangular prism -> wedge; inspect sloped normal (0 < nz < 0.99)
        btype = "wedge"
        for nx, ny, nz in normals:
            if 0.05 < nz < 0.98 and (abs(nx) > 0.05 or abs(ny) > 0.05):
                # Canonical unrotated wedge has sloped normal in (-X, +Z) direction
                yaw = math.degrees(math.atan2(-ny, -nx))
                snapped_yaw = round(yaw / 90.0) * 90.0
                if abs(snapped_yaw) in (90.0, 270.0):
                    # Swap X/Y extents back to local unrotated size before Z rotation
                    size = [size[1], size[0], size[2]]
                rot = [0.0, 0.0, float(snapped_yaw % 360.0 if snapped_yaw != -90.0 else -90.0)]
                break
    elif len(normals) >= 8:
        z_caps = sum(1 for (_, _, nz) in normals if abs(nz) > 0.98)
        if z_caps == 2:
            btype = "cylinder"
            params["sides"] = len(normals) - 2

    return {
        "id": f"b_{idx}",
        "name": f"Imported_Brush_{idx}",
        "type": btype,
        "pos": pos,
        "size": size,
        "rot": rot,
        "material": mat_id,
        "uv": uv,
        "detail": False,
        "clipType": "solid",
        "groupId": None,
        "params": params,
    }


def _parse_vec3_str(raw: str, fallback: Tuple[float, float, float] = (0.0, 0.0, 0.0)) -> List[float]:
    parts = str(raw or "").strip().split()
    if len(parts) >= 3:
        try:
            return [round(float(parts[0]), 2), round(float(parts[1]), 2), round(float(parts[2]), 2)]
        except ValueError:
            pass
    return [fallback[0], fallback[1], fallback[2]]


def import_vmf(vmf_text: str, name: str = "imported_map") -> Dict[str, Any]:
    """Parses a Valve Hammer .vmf text document into the canonical CS2 Map Studio Lite JSON schema."""
    tree = _parse_vmf_tree(vmf_text or "")

    meta: Dict[str, Any] = {
        "name": sanitize_map_name(name, "imported_map"),
        "author": "CS2MapStudio",
        "version": "1.0",
        "gameMode": "defusal",
        "gridSize": 16,
    }
    world_cfg: Dict[str, Any] = {
        "skyname": "sky_csgo_cloudy01",
        "ambientColor": "#8fa4bf",
        "sunPitch": -55.0,
        "sunYaw": 135.0,
        "sunColor": "#fff1d6",
        "sunIntensity": 3.2,
        "fogEnabled": False,
        "fogDensity": 0.0002,
    }

    viewsettings = tree.get_child("viewsettings")
    if viewsettings and "nGridSpacing" in viewsettings.props:
        try:
            meta["gridSize"] = max(1, int(float(viewsettings.props["nGridSpacing"])))
        except ValueError:
            pass

    brushes: List[Dict[str, Any]] = []
    seen_studio_brush_ids: set[str] = set()

    world_node = tree.get_child("world")
    if world_node:
        if world_node.props.get("skyname"):
            world_cfg["skyname"] = world_node.props["skyname"]
        if world_node.props.get("author"):
            meta["author"] = world_node.props["author"]

        w_editor = world_node.get_child("editor")
        if w_editor and w_editor.props.get("comments", "").startswith("CS2STUDIO_WORLD:"):
            raw_json = w_editor.props["comments"][len("CS2STUDIO_WORLD:") :]
            try:
                saved = json.loads(raw_json.replace("'", '"'))
                if isinstance(saved.get("meta"), dict):
                    saved_meta = dict(saved["meta"])
                    if name and name != "imported_map":
                        saved_meta["name"] = sanitize_map_name(name)
                    meta.update(saved_meta)
                if isinstance(saved.get("world"), dict):
                    world_cfg.update(saved["world"])
            except Exception:
                pass

        for solid_node in world_node.get_children("solid"):
            sides = solid_node.get_children("side")
            if not sides:
                continue

            # Always reconstruct 3D geometry from plane equations first
            verts, normals = _reconstruct_solid_vertices(sides)
            geom_brush = _classify_solid_geometry(verts, normals, sides, len(brushes) + 1)

            s_editor = solid_node.get_child("editor")
            comment = s_editor.props.get("comments", "") if s_editor else ""
            if comment.startswith("CS2STUDIO_BRUSH:"):
                payload_txt = comment[len("CS2STUDIO_BRUSH:") :]
                try:
                    tag = json.loads(payload_txt.replace("'", '"'))
                    bid = str(tag.get("id", ""))
                    if bid:
                        if bid in seen_studio_brush_ids:
                            # Multi-solid parametric brush (stairs / arch) already merged
                            continue
                        seen_studio_brush_ids.add(bid)
                        brushes.append(tag)
                        continue
                except Exception:
                    pass

            brushes.append(geom_brush)

    entities: List[Dict[str, Any]] = []
    for ent_node in tree.get_children("entity"):
        classname = ent_node.props.get("classname", "").strip()
        if not classname:
            continue

        child_solids = ent_node.get_children("solid")
        if classname == "func_detail" and child_solids:
            for s_node in child_solids:
                sides = s_node.get_children("side")
                if not sides:
                    continue
                verts, normals = _reconstruct_solid_vertices(sides)
                gb = _classify_solid_geometry(verts, normals, sides, len(brushes) + 1)
                gb["detail"] = True
                gb["clipType"] = "detail"
                brushes.append(gb)
            continue

        eid = f"e_{len(entities) + 1}"
        ent_name = ent_node.props.get("targetname", "")
        pos = _parse_vec3_str(ent_node.props.get("origin", ""), (0.0, 0.0, 36.0))
        ang = _parse_vec3_str(ent_node.props.get("angles", ""), (0.0, 0.0, 0.0))
        # VMF angles are "pitch yaw roll" -> canonical [rx, ry, rz]
        rot = [ang[0], ang[2], ang[1]]
        size: Optional[List[float]] = None

        if child_solids:
            all_v: List[Vec3] = []
            for s_node in child_solids:
                v_list, _ = _reconstruct_solid_vertices(s_node.get_children("side"))
                all_v.extend(v_list)
            if all_v:
                xs = [v[0] for v in all_v]
                ys = [v[1] for v in all_v]
                zs = [v[2] for v in all_v]
                pos = [
                    round((min(xs) + max(xs)) * 0.5, 2),
                    round((min(ys) + max(ys)) * 0.5, 2),
                    round((min(zs) + max(zs)) * 0.5, 2),
                ]
                size = [
                    max(1.0, round(max(xs) - min(xs), 2)),
                    max(1.0, round(max(ys) - min(ys), 2)),
                    max(1.0, round(max(zs) - min(zs), 2)),
                ]

        e_editor = ent_node.get_child("editor")
        e_comment = e_editor.props.get("comments", "") if e_editor else ""
        if e_comment.startswith("CS2STUDIO_ENT:"):
            try:
                etag = json.loads(e_comment[len("CS2STUDIO_ENT:") :].replace("'", '"'))
                if etag.get("id"):
                    eid = str(etag["id"])
                if isinstance(etag.get("rot"), list) and len(etag["rot"]) == 3:
                    rot = [float(x) for x in etag["rot"]]
                if size is None and isinstance(etag.get("size"), list) and len(etag["size"]) == 3:
                    size = [float(x) for x in etag["size"]]
            except Exception:
                pass

        reserved = {"id", "classname", "targetname", "origin", "angles"}
        props = {k: v for k, v in ent_node.props.items() if k not in reserved}

        io_list: List[Dict[str, Any]] = []
        conn_node = ent_node.get_child("connections")
        if conn_node:
            for out_name, raw_spec in conn_node.multi_props:
                sep = "\x1b" if "\x1b" in raw_spec else ","
                parts = raw_spec.split(sep)
                target = parts[0].strip() if len(parts) > 0 else ""
                inp = parts[1].strip() if len(parts) > 1 else "Trigger"
                param = parts[2].strip() if len(parts) > 2 else ""
                try:
                    delay = float(parts[3]) if len(parts) > 3 and parts[3].strip() else 0.0
                except ValueError:
                    delay = 0.0
                once = (parts[4].strip() == "1") if len(parts) > 4 else False
                io_list.append(
                    {
                        "output": out_name,
                        "target": target,
                        "input": inp,
                        "param": param,
                        "delay": delay,
                        "once": once,
                    }
                )

        ent_dict: Dict[str, Any] = {
            "id": eid,
            "classname": classname,
            "name": ent_name,
            "pos": pos,
            "rot": rot,
            "properties": props,
            "io": io_list,
        }
        if size is not None:
            ent_dict["size"] = size
        entities.append(ent_dict)

    return normalize_map(
        {
            "meta": meta,
            "world": world_cfg,
            "brushes": brushes,
            "entities": entities,
        }
    )
