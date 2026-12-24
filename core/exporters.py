"""Multi-format CS2 map exporters: Source 2 .vmap, Hammer .vmf, .obj/.mtl, glTF 2.0, Tactical Radar .png, .cfg, and Addon .zip."""

from __future__ import annotations

import base64
import io
import json
import math
import struct
import uuid
import zipfile
import zlib
from typing import Any, Dict, List, Sequence, Tuple

from .schema import (
    MATERIAL_CATALOG,
    VOLUME_ENTITY_CLASSES,
    ConvexSolid,
    Vec2,
    Vec3,
    brush_world_aabb,
    get_material_info,
    make_box_solid,
    normalize_map,
    sanitize_map_name,
    tessellate_brush,
    v_cross,
    v_dot,
    v_sub,
)

STUDIO_UUID_NS = uuid.UUID("6ba7b811-9dad-11d1-80b4-00c04fd430c8")


def _det_uuid(seed: str) -> str:
    return str(uuid.uuid5(STUDIO_UUID_NS, seed))


def _fmt_num(val: float) -> str:
    if abs(val) < 1e-7:
        return "0"
    rounded = round(val, 4)
    if abs(rounded - round(rounded)) < 1e-6:
        return str(int(round(rounded)))
    return f"{rounded:.4f}".rstrip("0").rstrip(".")


def _escape_kv(text: Any) -> str:
    return str(text).replace("\\", "/").replace('"', "'").replace("\r", " ").replace("\n", " ")


def _hex_to_rgb255(hex_color: str, fallback: Tuple[int, int, int] = (255, 241, 214)) -> Tuple[int, int, int]:
    s = str(hex_color or "").strip().lstrip("#")
    if len(s) == 6:
        try:
            return (int(s[0:2], 16), int(s[2:4], 16), int(s[4:6], 16))
        except ValueError:
            pass
    return fallback


# ===========================================================================
# 1. Source 2 DMX KeyValues2 ASCII .vmap Exporter
# ===========================================================================


def _build_half_edge_mesh_dmx(
    solid: ConvexSolid,
    seed_prefix: str,
    indent: str = "\t\t\t\t",
) -> str:
    """Builds an authentic Source 2 CMapMesh + CDmePolygonMesh DMX KeyValues2 block."""
    mat_info = get_material_info(solid.material)
    vmat_path = mat_info["vmat"]

    # Build directed half-edges around every CCW face
    num_verts = len(solid.vertices)
    vertex_edge_indices = [-1] * num_verts
    edge_vertex_indices: List[int] = []
    edge_next_indices: List[int] = []
    edge_face_indices: List[int] = []
    edge_vertex_data_indices: List[int] = []
    face_edge_indices: List[int] = []

    vdata_positions: List[Vec3] = []
    vdata_normals: List[Vec3] = []
    vdata_uvs: List[Vec2] = []

    directed_map: Dict[Tuple[int, int], int] = {}

    for f_idx, face in enumerate(solid.faces):
        f_verts = face.indices
        m = len(f_verts)
        first_he = len(edge_vertex_indices)
        face_edge_indices.append(first_he)

        for k in range(m):
            u = f_verts[k]
            v = f_verts[(k + 1) % m]
            he_idx = first_he + k
            next_he = first_he + ((k + 1) % m)

            # Destination vertex of half-edge u -> v in Source 2 CDmePolygonMesh
            edge_vertex_indices.append(v)
            edge_next_indices.append(next_he)
            edge_face_indices.append(f_idx)
            if vertex_edge_indices[u] == -1:
                vertex_edge_indices[u] = he_idx

            vd_idx = len(vdata_positions)
            vdata_positions.append(solid.vertices[u])
            vdata_normals.append(face.normal)
            vdata_uvs.append(face.uvs[k])
            edge_vertex_data_indices.append(vd_idx)

            directed_map[(u, v)] = he_idx

    num_he = len(edge_vertex_indices)
    edge_opposite_indices = [-1] * num_he
    edge_data_indices = [0] * (num_he // 2 + 1)
    he_to_undirected = [0] * num_he
    undirected_counter = 0
    visited_he: set[int] = set()

    for (u, v), he_idx in directed_map.items():
        opp = directed_map.get((v, u), -1)
        edge_opposite_indices[he_idx] = opp
        if he_idx not in visited_he:
            he_to_undirected[he_idx] = undirected_counter
            visited_he.add(he_idx)
            if opp >= 0:
                he_to_undirected[opp] = undirected_counter
                visited_he.add(opp)
            undirected_counter += 1

    edge_data_indices = he_to_undirected
    num_faces = len(solid.faces)

    pos_lines = ",\n".join(
        f'{indent}\t\t\t"{_fmt_num(p[0])} {_fmt_num(p[1])} {_fmt_num(p[2])}"' for p in solid.vertices
    )
    vd_pos_lines = ",\n".join(
        f'{indent}\t\t\t"{_fmt_num(p[0])} {_fmt_num(p[1])} {_fmt_num(p[2])}"' for p in vdata_positions
    )
    vd_norm_lines = ",\n".join(
        f'{indent}\t\t\t"{_fmt_num(n[0])} {_fmt_num(n[1])} {_fmt_num(n[2])}"' for n in vdata_normals
    )
    vd_uv_lines = ",\n".join(
        f'{indent}\t\t\t"{_fmt_num(uv[0])} {_fmt_num(uv[1])}"' for uv in vdata_uvs
    )

    def _int_arr(vals: Sequence[int]) -> str:
        return ", ".join(f'"{x}"' for x in vals)

    mesh_uuid = _det_uuid(f"{seed_prefix}:cmapmesh")
    poly_uuid = _det_uuid(f"{seed_prefix}:polydme")
    vstream_uuid = _det_uuid(f"{seed_prefix}:vstream")
    vdstream_uuid = _det_uuid(f"{seed_prefix}:vdstream")
    estream_uuid = _det_uuid(f"{seed_prefix}:estream")
    fstream_uuid = _det_uuid(f"{seed_prefix}:fstream")

    return f"""{indent}"CMapMesh"
{indent}{{
{indent}\t"id" "elementid" "{mesh_uuid}"
{indent}\t"name" "string" "{_escape_kv(solid.brush_name)}"
{indent}\t"origin" "vector3" "0 0 0"
{indent}\t"angles" "qangle" "0 0 0"
{indent}\t"scales" "vector3" "1 1 1"
{indent}\t"nodeID" "int" "{abs(hash(seed_prefix)) % 900000 + 100}"
{indent}\t"disableShadows" "bool" "0"
{indent}\t"bakelighting" "bool" "1"
{indent}\t"meshData" "CDmePolygonMesh"
{indent}\t{{
{indent}\t\t"id" "elementid" "{poly_uuid}"
{indent}\t\t"name" "string" "meshData"
{indent}\t\t"vertexEdgeIndices" "int_array" [ {_int_arr(vertex_edge_indices)} ]
{indent}\t\t"vertexDataIndices" "int_array" [ {_int_arr(range(num_verts))} ]
{indent}\t\t"edgeVertexIndices" "int_array" [ {_int_arr(edge_vertex_indices)} ]
{indent}\t\t"edgeOppositeIndices" "int_array" [ {_int_arr(edge_opposite_indices)} ]
{indent}\t\t"edgeNextIndices" "int_array" [ {_int_arr(edge_next_indices)} ]
{indent}\t\t"edgeFaceIndices" "int_array" [ {_int_arr(edge_face_indices)} ]
{indent}\t\t"edgeDataIndices" "int_array" [ {_int_arr(edge_data_indices)} ]
{indent}\t\t"edgeVertexDataIndices" "int_array" [ {_int_arr(edge_vertex_data_indices)} ]
{indent}\t\t"faceEdgeIndices" "int_array" [ {_int_arr(face_edge_indices)} ]
{indent}\t\t"faceDataIndices" "int_array" [ {_int_arr(range(num_faces))} ]
{indent}\t\t"materials" "string_array" [ "{vmat_path}" ]
{indent}\t\t"vertexData" "CDmePolygonMeshDataStream"
{indent}\t\t{{
{indent}\t\t\t"id" "elementid" "{vstream_uuid}"
{indent}\t\t\t"standardVertexData" "CDmeVertexData"
{indent}\t\t\t{{
{indent}\t\t\t\t"id" "elementid" "{_det_uuid(seed_prefix + ':vd0')}"
{indent}\t\t\t\t"vertexFormat" "string_array" [ "position$0" ]
{indent}\t\t\t\t"jointCount" "int" "0"
{indent}\t\t\t\t"flipVCoordinates" "bool" "0"
{indent}\t\t\t\t"position$0" "vector3_array"
{indent}\t\t\t\t[
{pos_lines}
{indent}\t\t\t\t]
{indent}\t\t\t\t"position$0Indices" "int_array" [ {_int_arr(range(num_verts))} ]
{indent}\t\t\t}}
{indent}\t\t}}
{indent}\t\t"faceVertexData" "CDmePolygonMeshDataStream"
{indent}\t\t{{
{indent}\t\t\t"id" "elementid" "{vdstream_uuid}"
{indent}\t\t\t"standardVertexData" "CDmeVertexData"
{indent}\t\t\t{{
{indent}\t\t\t\t"id" "elementid" "{_det_uuid(seed_prefix + ':fvd0')}"
{indent}\t\t\t\t"vertexFormat" "string_array" [ "position$0", "normal$0", "texcoord$0" ]
{indent}\t\t\t\t"jointCount" "int" "0"
{indent}\t\t\t\t"flipVCoordinates" "bool" "0"
{indent}\t\t\t\t"position$0" "vector3_array"
{indent}\t\t\t\t[
{vd_pos_lines}
{indent}\t\t\t\t]
{indent}\t\t\t\t"position$0Indices" "int_array" [ {_int_arr(range(len(vdata_positions)))} ]
{indent}\t\t\t\t"normal$0" "vector3_array"
{indent}\t\t\t\t[
{vd_norm_lines}
{indent}\t\t\t\t]
{indent}\t\t\t\t"normal$0Indices" "int_array" [ {_int_arr(range(len(vdata_normals)))} ]
{indent}\t\t\t\t"texcoord$0" "vector2_array"
{indent}\t\t\t\t[
{vd_uv_lines}
{indent}\t\t\t\t]
{indent}\t\t\t\t"texcoord$0Indices" "int_array" [ {_int_arr(range(len(vdata_uvs)))} ]
{indent}\t\t\t}}
{indent}\t\t}}
{indent}\t\t"edgeData" "CDmePolygonMeshDataStream"
{indent}\t\t{{
{indent}\t\t\t"id" "elementid" "{estream_uuid}"
{indent}\t\t}}
{indent}\t\t"faceData" "CDmePolygonMeshDataStream"
{indent}\t\t{{
{indent}\t\t\t"id" "elementid" "{fstream_uuid}"
{indent}\t\t\t"standardVertexData" "CDmeVertexData"
{indent}\t\t\t{{
{indent}\t\t\t\t"id" "elementid" "{_det_uuid(seed_prefix + ':fd0')}"
{indent}\t\t\t\t"vertexFormat" "string_array" [ "materialindex$0" ]
{indent}\t\t\t\t"materialindex$0" "int_array" [ {_int_arr([0] * num_faces)} ]
{indent}\t\t\t\t"materialindex$0Indices" "int_array" [ {_int_arr(range(num_faces))} ]
{indent}\t\t\t}}
{indent}\t\t}}
{indent}\t}}
{indent}}}"""


def _build_entity_dmx(ent: Dict[str, Any], map_name: str, idx: int, indent: str = "\t\t\t\t") -> str:
    seed = f"{map_name}:ent:{ent['id']}:{idx}"
    ent_uuid = _det_uuid(seed)
    props_uuid = _det_uuid(seed + ":props")
    px, py, pz = ent["pos"]
    rx, ry, rz = ent["rot"]

    kv_lines = [
        f'{indent}\t\t"id" "elementid" "{props_uuid}"',
        f'{indent}\t\t"classname" "string" "{_escape_kv(ent["classname"])}"',
    ]
    if ent.get("name"):
        kv_lines.append(f'{indent}\t\t"targetname" "string" "{_escape_kv(ent["name"])}"')
    for k, v in (ent.get("properties") or {}).items():
        if k in ("id", "classname", "targetname"):
            continue
        kv_lines.append(f'{indent}\t\t"{_escape_kv(k)}" "string" "{_escape_kv(v)}"')
    kv_block = "\n".join(kv_lines)

    conn_blocks: List[str] = []
    for c_idx, conn in enumerate(ent.get("io") or []):
        c_uuid = _det_uuid(f"{seed}:io:{c_idx}")
        times_to_fire = 1 if conn.get("once") else -1
        conn_blocks.append(
            f"""{indent}\t\t"DmeConnectionData"
{indent}\t\t{{
{indent}\t\t\t"id" "elementid" "{c_uuid}"
{indent}\t\t\t"outputName" "string" "{_escape_kv(conn.get('output', 'OnTrigger'))}"
{indent}\t\t\t"targetType" "int" "7"
{indent}\t\t\t"targetName" "string" "{_escape_kv(conn.get('target', ''))}"
{indent}\t\t\t"inputName" "string" "{_escape_kv(conn.get('input', 'Trigger'))}"
{indent}\t\t\t"overrideParam" "string" "{_escape_kv(conn.get('param', ''))}"
{indent}\t\t\t"delay" "float" "{_fmt_num(float(conn.get('delay', 0.0)))}"
{indent}\t\t\t"timesToFire" "int" "{times_to_fire}"
{indent}\t\t}}"""
        )
    conn_str = ",\n".join(conn_blocks)
    if conn_str:
        conn_section = f"\n{conn_str}\n{indent}\t"
    else:
        conn_section = ""

    children_section = ""
    if ent["classname"] in VOLUME_ENTITY_CLASSES:
        vol_solid = make_box_solid(ent["pos"], ent["size"], material="toolstrigger")
        vol_solid.brush_name = f"{ent['name'] or ent['classname']}_volume"
        vol_mesh = _build_half_edge_mesh_dmx(vol_solid, seed + ":vol", indent=indent + "\t\t")
        children_section = f"\n{vol_mesh}\n{indent}\t"
        # Volume entity mesh vertices are already in world coordinates
        origin_str = "0 0 0"
    else:
        origin_str = f"{_fmt_num(px)} {_fmt_num(py)} {_fmt_num(pz)}"

    return f"""{indent}"CMapEntity"
{indent}{{
{indent}\t"id" "elementid" "{ent_uuid}"
{indent}\t"name" "string" "{_escape_kv(ent.get('name') or ent['classname'])}"
{indent}\t"origin" "vector3" "{origin_str}"
{indent}\t"angles" "qangle" "{_fmt_num(rx)} {_fmt_num(rz)} {_fmt_num(ry)}"
{indent}\t"scales" "vector3" "1 1 1"
{indent}\t"nodeID" "int" "{2000 + idx}"
{indent}\t"entity_properties" "EditGameClassProps"
{indent}\t{{
{kv_block}
{indent}\t}}
{indent}\t"connectionsData" "element_array"
{indent}\t[{conn_section}]
{indent}\t"children" "element_array"
{indent}\t[{children_section}]
{indent}}}"""


def export_vmap(raw_map: Dict[str, Any]) -> str:
    """Exports canonical map data into authentic Source 2 DMX KeyValues2 ASCII .vmap format."""
    m = normalize_map(raw_map)
    map_name = m["meta"]["name"]
    world_cfg = m["world"]

    children_dmx: List[str] = []
    for b_idx, brush in enumerate(m["brushes"]):
        solids = tessellate_brush(brush)
        for s_idx, solid in enumerate(solids):
            seed = f"{map_name}:brush:{brush['id']}:{b_idx}:{s_idx}"
            children_dmx.append(_build_half_edge_mesh_dmx(solid, seed, indent="\t\t\t"))

    for e_idx, ent in enumerate(m["entities"]):
        children_dmx.append(_build_entity_dmx(ent, map_name, e_idx, indent="\t\t\t"))

    children_joined = ",\n".join(children_dmx)
    prefix_uuid = _det_uuid(f"{map_name}:prefix")
    root_uuid = _det_uuid(f"{map_name}:root")
    world_uuid = _det_uuid(f"{map_name}:world")
    world_props_uuid = _det_uuid(f"{map_name}:world_props")

    return f"""<!-- dmx encoding keyvalues2 4 format vmap 29 -->
"$prefix_element$"
{{
\t"id" "elementid" "{prefix_uuid}"
\t"map_asset_references" "string_array"
\t[
\t\t"materials/dev/dev_measuregeneric01b.vmat"
\t]
}}
"CMapRootElement"
{{
\t"id" "elementid" "{root_uuid}"
\t"isprefab" "bool" "0"
\t"editorbuild" "int" "9842"
\t"editorversion" "int" "400"
\t"itemFile" "string" ""
\t"world" "CMapWorld"
\t{{
\t\t"id" "elementid" "{world_uuid}"
\t\t"name" "string" "world"
\t\t"nodeID" "int" "1"
\t\t"origin" "vector3" "0 0 0"
\t\t"angles" "qangle" "0 0 0"
\t\t"scales" "vector3" "1 1 1"
\t\t"entity_properties" "EditGameClassProps"
\t\t{{
\t\t\t"id" "elementid" "{world_props_uuid}"
\t\t\t"classname" "string" "worldspawn"
\t\t\t"skyname" "string" "{_escape_kv(world_cfg['skyname'])}"
\t\t\t"description" "string" "{_escape_kv(m['meta']['author'])} - {_escape_kv(map_name)}"
\t\t}}
\t\t"children" "element_array"
\t\t[
{children_joined}
\t\t]
\t}}
}}
"""


# ===========================================================================
# 2. Hammer .vmf Exporter
# ===========================================================================


def _solid_to_vmf_block(
    solid: ConvexSolid,
    solid_id: int,
    side_id_ref: List[int],
    indent: str = "\t",
    studio_comment: str = "",
) -> str:
    mat_info = get_material_info(solid.material)
    vmf_tex = mat_info["vmf"]
    side_blocks: List[str] = []

    for face in solid.faces:
        if len(face.indices) < 3:
            continue
        # ConvexFace indices are CCW from outside; Hammer .vmf plane expects CW from outside
        # so (P1 - P2) x (P3 - P2) points along +outward normal.
        p1 = solid.vertices[face.indices[0]]
        p2 = solid.vertices[face.indices[2]]
        p3 = solid.vertices[face.indices[1]]
        hammer_n = v_cross(v_sub(p1, p2), v_sub(p3, p2))
        if v_dot(hammer_n, face.normal) < 0.0:
            p1, p3 = p3, p1

        side_id = side_id_ref[0]
        side_id_ref[0] += 1

        ux, uy, uz = face.u_axis
        vx, vy, vz = face.v_axis
        uv = face.uv
        plane_str = (
            f"({_fmt_num(p1[0])} {_fmt_num(p1[1])} {_fmt_num(p1[2])}) "
            f"({_fmt_num(p2[0])} {_fmt_num(p2[1])} {_fmt_num(p2[2])}) "
            f"({_fmt_num(p3[0])} {_fmt_num(p3[1])} {_fmt_num(p3[2])})"
        )
        uaxis_str = f"[{_fmt_num(ux)} {_fmt_num(uy)} {_fmt_num(uz)} {_fmt_num(uv['offsetU'])}] {_fmt_num(uv['scaleU'])}"
        vaxis_str = f"[{_fmt_num(vx)} {_fmt_num(vy)} {_fmt_num(vz)} {_fmt_num(uv['offsetV'])}] {_fmt_num(uv['scaleV'])}"

        side_blocks.append(
            f"""{indent}\tside
{indent}\t{{
{indent}\t\t"id" "{side_id}"
{indent}\t\t"plane" "{plane_str}"
{indent}\t\t"material" "{vmf_tex}"
{indent}\t\t"uaxis" "{uaxis_str}"
{indent}\t\t"vaxis" "{vaxis_str}"
{indent}\t\t"rotation" "{_fmt_num(uv.get('rot', 0.0))}"
{indent}\t\t"lightmapscale" "16"
{indent}\t\t"smoothing_groups" "0"
{indent}\t}}"""
        )

    comment_line = f'\n{indent}\t\t"comments" "{_escape_kv(studio_comment)}"' if studio_comment else ""
    sides_joined = "\n".join(side_blocks)
    return f"""{indent}solid
{indent}{{
{indent}\t"id" "{solid_id}"
{sides_joined}
{indent}\teditor
{indent}\t{{
{indent}\t\t"color" "0 180 220"
{indent}\t\t"visgroupshown" "1"
{indent}\t\t"visgroupautoshown" "1"{comment_line}
{indent}\t}}
{indent}}}"""


def export_vmf(raw_map: Dict[str, Any]) -> str:
    """Exports canonical map data into authentic Valve Hammer .vmf format."""
    m = normalize_map(raw_map)
    world_cfg = m["world"]
    meta = m["meta"]

    next_id = 2
    side_id_ref = [1]

    world_solids: List[str] = []
    for brush in m["brushes"]:
        solids = tessellate_brush(brush)
        brush_tag = json.dumps(
            {
                "id": brush["id"],
                "name": brush["name"],
                "type": brush["type"],
                "pos": brush["pos"],
                "size": brush["size"],
                "rot": brush["rot"],
                "material": brush["material"],
                "uv": brush["uv"],
                "detail": brush["detail"],
                "clipType": brush["clipType"],
                "groupId": brush["groupId"],
                "params": brush["params"],
            },
            separators=(",", ":"),
        )
        comment = f"CS2STUDIO_BRUSH:{brush_tag}"
        for solid in solids:
            world_solids.append(
                _solid_to_vmf_block(solid, next_id, side_id_ref, indent="\t", studio_comment=comment)
            )
            next_id += 1

    world_meta_comment = "CS2STUDIO_WORLD:" + json.dumps(
        {"meta": meta, "world": world_cfg},
        separators=(",", ":"),
    )

    entity_blocks: List[str] = []
    for ent in m["entities"]:
        ent_id = next_id
        next_id += 1
        px, py, pz = ent["pos"]
        rx, ry, rz = ent["rot"]

        lines = [
            "entity",
            "{",
            f'\t"id" "{ent_id}"',
            f'\t"classname" "{_escape_kv(ent["classname"])}"',
        ]
        if ent.get("name"):
            lines.append(f'\t"targetname" "{_escape_kv(ent["name"])}"')

        for k, v in (ent.get("properties") or {}).items():
            if k in ("id", "classname", "targetname", "origin", "angles"):
                continue
            lines.append(f'\t"{_escape_kv(k)}" "{_escape_kv(v)}"')

        if ent["classname"] in VOLUME_ENTITY_CLASSES:
            vol_solid = make_box_solid(ent["pos"], ent["size"], material="toolstrigger")
            solid_block = _solid_to_vmf_block(vol_solid, next_id, side_id_ref, indent="\t")
            next_id += 1
            lines.append(solid_block)
        else:
            lines.append(f'\t"origin" "{_fmt_num(px)} {_fmt_num(py)} {_fmt_num(pz)}"')
            lines.append(f'\t"angles" "{_fmt_num(rx)} {_fmt_num(rz)} {_fmt_num(ry)}"')

        if ent.get("io"):
            lines.append("\tconnections")
            lines.append("\t{")
            for conn in ent["io"]:
                times = "1" if conn.get("once") else "-1"
                val = (
                    f"{_escape_kv(conn.get('target', ''))},"
                    f"{_escape_kv(conn.get('input', 'Trigger'))},"
                    f"{_escape_kv(conn.get('param', ''))},"
                    f"{_fmt_num(float(conn.get('delay', 0.0)))},"
                    f"{times}"
                )
                lines.append(f'\t\t"{_escape_kv(conn.get("output", "OnTrigger"))}" "{val}"')
            lines.append("\t}")

        ent_comment = "CS2STUDIO_ENT:" + json.dumps(
            {"id": ent["id"], "rot": ent["rot"], "size": ent["size"]},
            separators=(",", ":"),
        )
        lines.extend(
            [
                "\teditor",
                "\t{",
                '\t\t"color" "220 160 0"',
                '\t\t"visgroupshown" "1"',
                '\t\t"visgroupautoshown" "1"',
                f'\t\t"comments" "{_escape_kv(ent_comment)}"',
                "\t}",
                "}",
            ]
        )
        entity_blocks.append("\n".join(lines))

    world_solids_str = ("\n" + "\n".join(world_solids)) if world_solids else ""
    entities_str = ("\n" + "\n".join(entity_blocks)) if entity_blocks else ""

    return f"""versioninfo
{{
\t"editorversion" "400"
\t"editorbuild" "9842"
\t"mapversion" "1"
\t"formatversion" "100"
\t"prefab" "0"
}}
visgroups
{{
}}
viewsettings
{{
\t"bSnapToGrid" "1"
\t"bShowGrid" "1"
\t"bShowLogicalGrid" "0"
\t"nGridSpacing" "{meta['gridSize']}"
\t"bShow3DGrid" "0"
}}
world
{{
\t"id" "1"
\t"mapversion" "1"
\t"classname" "worldspawn"
\t"skyname" "{_escape_kv(world_cfg['skyname'])}"
\t"author" "{_escape_kv(meta['author'])}"{world_solids_str}
\teditor
\t{{
\t\t"color" "0 100 250"
\t\t"comments" "{_escape_kv(world_meta_comment)}"
\t}}
}}{entities_str}
"""


# ===========================================================================
# 3. Wavefront .obj + .mtl Exporter
# ===========================================================================


def export_obj(raw_map: Dict[str, Any]) -> Tuple[str, str]:
    """Exports map geometry to Wavefront (obj_text, mtl_text)."""
    m = normalize_map(raw_map)
    map_name = m["meta"]["name"]

    obj_lines = [
        "# CS2 Map Studio Lite - Wavefront OBJ Export (Hammer Z-up units)",
        f"# Map: {map_name}",
        f"mtllib {map_name}.mtl",
        "",
    ]

    v_offset = 1
    vt_offset = 1
    vn_offset = 1
    used_materials: set[str] = set()

    for brush in m["brushes"]:
        solids = tessellate_brush(brush)
        obj_lines.append(f"o {sanitize_map_name(brush['name'], brush['id'])}")
        for solid in solids:
            used_materials.add(solid.material)
            base_v = v_offset
            for vx, vy, vz in solid.vertices:
                obj_lines.append(f"v {_fmt_num(vx)} {_fmt_num(vy)} {_fmt_num(vz)}")
            v_offset += len(solid.vertices)

            obj_lines.append(f"usemtl {solid.material}")
            for face in solid.faces:
                nx, ny, nz = face.normal
                obj_lines.append(f"vn {_fmt_num(nx)} {_fmt_num(ny)} {_fmt_num(nz)}")
                cur_vn = vn_offset
                vn_offset += 1

                face_vt_indices: List[int] = []
                for u, v in face.uvs:
                    obj_lines.append(f"vt {_fmt_num(u)} {_fmt_num(v)}")
                    face_vt_indices.append(vt_offset)
                    vt_offset += 1

                # Fan triangulate convex polygon face (CCW outward)
                for k in range(1, len(face.indices) - 1):
                    i0 = base_v + face.indices[0]
                    i1 = base_v + face.indices[k]
                    i2 = base_v + face.indices[k + 1]
                    t0 = face_vt_indices[0]
                    t1 = face_vt_indices[k]
                    t2 = face_vt_indices[k + 1]
                    obj_lines.append(f"f {i0}/{t0}/{cur_vn} {i1}/{t1}/{cur_vn} {i2}/{t2}/{cur_vn}")
        obj_lines.append("")

    if not used_materials:
        used_materials.add("dev_measuregeneric01b")

    mtl_lines = [
        f"# CS2 Map Studio Lite - Material Library for {map_name}",
        "",
    ]
    for mat_id in sorted(used_materials):
        info = get_material_info(mat_id)
        r, g, b = info["color"]
        alpha = info["alpha"]
        mtl_lines.extend(
            [
                f"newmtl {mat_id}",
                f"Ka {r * 0.25:.4f} {g * 0.25:.4f} {b * 0.25:.4f}",
                f"Kd {r:.4f} {g:.4f} {b:.4f}",
                "Ks 0.1500 0.1500 0.1500",
                "Ns 32.0",
                f"d {alpha:.4f}",
                "illum 2",
                "",
            ]
        )

    return "\n".join(obj_lines), "\n".join(mtl_lines)


# ===========================================================================
# 4. Single-File Embedded glTF 2.0 Exporter
# ===========================================================================


def _hammer_to_gltf_pos(pt: Vec3, scale: float = 0.0254) -> Vec3:
    """Converts Hammer right-handed Z-up inches (X, Y, Z) -> glTF right-handed Y-up meters (X, Z, -Y)."""
    return (pt[0] * scale, pt[2] * scale, -pt[1] * scale)


def _hammer_to_gltf_dir(vec: Vec3) -> Vec3:
    return (vec[0], vec[2], -vec[1])


def export_gltf(raw_map: Dict[str, Any]) -> str:
    """Exports map geometry & entity markers as a valid single-file glTF 2.0 JSON string."""
    m = normalize_map(raw_map)
    map_name = m["meta"]["name"]

    # Group triangle batches by material ID
    batches: Dict[str, Dict[str, List[Any]]] = {}

    for brush in m["brushes"]:
        for solid in tessellate_brush(brush):
            batch = batches.setdefault(
                solid.material,
                {"positions": [], "normals": [], "uvs": [], "indices": []},
            )
            for face in solid.faces:
                gn = _hammer_to_gltf_dir(face.normal)
                base_idx = len(batch["positions"])
                for k, v_idx in enumerate(face.indices):
                    gp = _hammer_to_gltf_pos(solid.vertices[v_idx])
                    batch["positions"].append(gp)
                    batch["normals"].append(gn)
                    batch["uvs"].append(face.uvs[k])
                for k in range(1, len(face.indices) - 1):
                    batch["indices"].extend([base_idx, base_idx + k, base_idx + k + 1])

    # Ensure even an empty map produces a valid glTF 2.0 document
    gltf_materials: List[Dict[str, Any]] = []
    buffer_views: List[Dict[str, Any]] = []
    accessors: List[Dict[str, Any]] = []
    primitives: List[Dict[str, Any]] = []
    bin_blob = bytearray()

    def _align4(buf: bytearray) -> None:
        rem = len(buf) % 4
        if rem:
            buf.extend(b"\x00" * (4 - rem))

    for mat_id in sorted(batches.keys()):
        batch = batches[mat_id]
        if not batch["indices"]:
            continue
        info = get_material_info(mat_id)
        r, g, b = info["color"]
        alpha = float(info["alpha"])
        mat_def: Dict[str, Any] = {
            "name": mat_id,
            "pbrMetallicRoughness": {
                "baseColorFactor": [r, g, b, alpha],
                "metallicFactor": float(info["metallic"]),
                "roughnessFactor": float(info["roughness"]),
            },
        }
        if alpha < 0.999:
            mat_def["alphaMode"] = "BLEND"
        mat_index = len(gltf_materials)
        gltf_materials.append(mat_def)

        positions: List[Vec3] = batch["positions"]
        normals: List[Vec3] = batch["normals"]
        uvs: List[Vec2] = batch["uvs"]
        indices: List[int] = batch["indices"]
        v_count = len(positions)

        # Pack POSITION
        _align4(bin_blob)
        pos_offset = len(bin_blob)
        min_p = [min(p[i] for p in positions) for i in range(3)]
        max_p = [max(p[i] for p in positions) for i in range(3)]
        for p in positions:
            bin_blob.extend(struct.pack("<3f", p[0], p[1], p[2]))
        pos_len = len(bin_blob) - pos_offset
        pos_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": pos_offset, "byteLength": pos_len, "target": 34962})
        pos_acc = len(accessors)
        accessors.append(
            {
                "bufferView": pos_bv,
                "componentType": 5126,
                "count": v_count,
                "type": "VEC3",
                "min": min_p,
                "max": max_p,
            }
        )

        # Pack NORMAL
        _align4(bin_blob)
        norm_offset = len(bin_blob)
        for n in normals:
            bin_blob.extend(struct.pack("<3f", n[0], n[1], n[2]))
        norm_len = len(bin_blob) - norm_offset
        norm_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": norm_offset, "byteLength": norm_len, "target": 34962})
        norm_acc = len(accessors)
        accessors.append({"bufferView": norm_bv, "componentType": 5126, "count": v_count, "type": "VEC3"})

        # Pack TEXCOORD_0
        _align4(bin_blob)
        uv_offset = len(bin_blob)
        for uv in uvs:
            bin_blob.extend(struct.pack("<2f", uv[0], uv[1]))
        uv_len = len(bin_blob) - uv_offset
        uv_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": uv_offset, "byteLength": uv_len, "target": 34962})
        uv_acc = len(accessors)
        accessors.append({"bufferView": uv_bv, "componentType": 5126, "count": v_count, "type": "VEC2"})

        # Pack INDICES (uint32)
        _align4(bin_blob)
        idx_offset = len(bin_blob)
        bin_blob.extend(struct.pack(f"<{len(indices)}I", *indices))
        idx_len = len(bin_blob) - idx_offset
        idx_bv = len(buffer_views)
        buffer_views.append({"buffer": 0, "byteOffset": idx_offset, "byteLength": idx_len, "target": 34963})
        idx_acc = len(accessors)
        accessors.append(
            {
                "bufferView": idx_bv,
                "componentType": 5125,
                "count": len(indices),
                "type": "SCALAR",
                "min": [min(indices)],
                "max": [max(indices)],
            }
        )

        primitives.append(
            {
                "attributes": {
                    "POSITION": pos_acc,
                    "NORMAL": norm_acc,
                    "TEXCOORD_0": uv_acc,
                },
                "indices": idx_acc,
                "material": mat_index,
                "mode": 4,
            }
        )

    nodes: List[Dict[str, Any]] = []
    meshes: List[Dict[str, Any]] = []
    scene_nodes: List[int] = []

    if primitives:
        meshes.append({"name": f"{map_name}_world", "primitives": primitives})
        nodes.append({"name": f"{map_name}_geometry", "mesh": 0})
        scene_nodes.append(0)

    for ent in m["entities"]:
        gp = _hammer_to_gltf_pos((ent["pos"][0], ent["pos"][1], ent["pos"][2]))
        idx = len(nodes)
        nodes.append(
            {
                "name": ent["name"] or f"{ent['classname']}_{ent['id']}",
                "translation": [round(gp[0], 4), round(gp[1], 4), round(gp[2], 4)],
                "extras": {
                    "classname": ent["classname"],
                    "properties": ent["properties"],
                },
            }
        )
        scene_nodes.append(idx)

    gltf_doc: Dict[str, Any] = {
        "asset": {
            "version": "2.0",
            "generator": "CS2 Map Studio Lite",
        },
        "scene": 0,
        "scenes": [{"name": map_name, "nodes": scene_nodes}],
        "nodes": nodes,
    }
    if meshes:
        gltf_doc["meshes"] = meshes
    if gltf_materials:
        gltf_doc["materials"] = gltf_materials
    if accessors:
        gltf_doc["accessors"] = accessors
    if buffer_views:
        gltf_doc["bufferViews"] = buffer_views
    if len(bin_blob) > 0:
        b64 = base64.b64encode(bytes(bin_blob)).decode("ascii")
        gltf_doc["buffers"] = [
            {
                "byteLength": len(bin_blob),
                "uri": f"data:application/octet-stream;base64,{b64}",
            }
        ]

    return json.dumps(gltf_doc, indent=2)


# ===========================================================================
# 5. Pure-Python Tactical CS2 Radar PNG + Overview .txt Generator
# ===========================================================================

_GLYPH_5X7: Dict[str, List[str]] = {
    "A": [
        " 111 ",
        "1   1",
        "1   1",
        "11111",
        "1   1",
        "1   1",
        "1   1",
    ],
    "B": [
        "1111 ",
        "1   1",
        "1   1",
        "1111 ",
        "1   1",
        "1   1",
        "1111 ",
    ],
    "C": [
        " 1111",
        "1    ",
        "1    ",
        "1    ",
        "1    ",
        "1    ",
        " 1111",
    ],
}


def _encode_png_rgba(width: int, height: int, rgba: bytearray) -> bytes:
    """Pure-Python (zlib + struct) PNG encoder for an 8-bit RGBA framebuffer."""
    stride = width * 4
    raw_rows = bytearray((stride + 1) * height)
    for y in range(height):
        dst = y * (stride + 1)
        raw_rows[dst] = 0  # Filter type 0 (None)
        src = y * stride
        raw_rows[dst + 1 : dst + 1 + stride] = rgba[src : src + stride]

    def _chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    compressed = zlib.compress(bytes(raw_rows), level=6)
    return (
        b"\x89PNG\r\n\x1a\n"
        + _chunk(b"IHDR", ihdr)
        + _chunk(b"IDAT", compressed)
        + _chunk(b"IEND", b"")
    )


def _fill_rect_opaque(
    buf: bytearray, size: int, x0: int, y0: int, x1: int, y1: int, color: Tuple[int, int, int, int]
) -> None:
    cx0 = max(0, min(size, x0))
    cy0 = max(0, min(size, y0))
    cx1 = max(0, min(size, x1))
    cy1 = max(0, min(size, y1))
    if cx1 <= cx0 or cy1 <= cy0:
        return
    span_len = cx1 - cx0
    row_bytes = bytes(color) * span_len
    stride = size * 4
    for y in range(cy0, cy1):
        off = y * stride + cx0 * 4
        buf[off : off + span_len * 4] = row_bytes


def _fill_rect_alpha(
    buf: bytearray, size: int, x0: int, y0: int, x1: int, y1: int, color: Tuple[int, int, int, int]
) -> None:
    cx0 = max(0, min(size, x0))
    cy0 = max(0, min(size, y0))
    cx1 = max(0, min(size, x1))
    cy1 = max(0, min(size, y1))
    if cx1 <= cx0 or cy1 <= cy0:
        return
    r, g, b, a = color
    if a >= 255:
        _fill_rect_opaque(buf, size, cx0, cy0, cx1, cy1, color)
        return
    inv_a = 255 - a
    stride = size * 4
    for y in range(cy0, cy1):
        row_off = y * stride
        for x in range(cx0, cx1):
            idx = row_off + x * 4
            buf[idx] = (r * a + buf[idx] * inv_a) // 255
            buf[idx + 1] = (g * a + buf[idx + 1] * inv_a) // 255
            buf[idx + 2] = (b * a + buf[idx + 2] * inv_a) // 255
            buf[idx + 3] = 255


def _stroke_rect(
    buf: bytearray,
    size: int,
    x0: int,
    y0: int,
    x1: int,
    y1: int,
    thickness: int,
    color: Tuple[int, int, int, int],
) -> None:
    t = max(1, thickness)
    _fill_rect_alpha(buf, size, x0, y0, x1, y0 + t, color)
    _fill_rect_alpha(buf, size, x0, y1 - t, x1, y1, color)
    _fill_rect_alpha(buf, size, x0, y0 + t, x0 + t, y1 - t, color)
    _fill_rect_alpha(buf, size, x1 - t, y0 + t, x1, y1 - t, color)


def _fill_circle(
    buf: bytearray, size: int, cx: int, cy: int, radius: int, color: Tuple[int, int, int, int]
) -> None:
    r2 = radius * radius
    for dy in range(-radius, radius + 1):
        py = cy + dy
        if py < 0 or py >= size:
            continue
        dx = int(math.sqrt(max(0, r2 - dy * dy)))
        _fill_rect_alpha(buf, size, cx - dx, py, cx + dx + 1, py + 1, color)


def _draw_glyph(
    buf: bytearray,
    size: int,
    letter: str,
    cx: int,
    cy: int,
    pixel_scale: int,
    color: Tuple[int, int, int, int],
) -> None:
    rows = _GLYPH_5X7.get(letter.upper())
    if not rows:
        return
    gw = 5 * pixel_scale
    gh = 7 * pixel_scale
    ox = cx - gw // 2
    oy = cy - gh // 2
    for ry, row in enumerate(rows):
        for rx, ch in enumerate(row):
            if ch == "1":
                _fill_rect_alpha(
                    buf,
                    size,
                    ox + rx * pixel_scale,
                    oy + ry * pixel_scale,
                    ox + (rx + 1) * pixel_scale,
                    oy + (ry + 1) * pixel_scale,
                    color,
                )


def _compute_radar_calibration(m: Dict[str, Any], size: int) -> Dict[str, Any]:
    min_x, min_y, min_z = float("inf"), float("inf"), float("inf")
    max_x, max_y, max_z = float("-inf"), float("-inf"), float("-inf")

    for b in m["brushes"]:
        if b["clipType"] in ("skybox", "trigger"):
            continue
        b_min, b_max = brush_world_aabb(b)
        min_x, min_y, min_z = min(min_x, b_min[0]), min(min_y, b_min[1]), min(min_z, b_min[2])
        max_x, max_y, max_z = max(max_x, b_max[0]), max(max_y, b_max[1]), max(max_z, b_max[2])

    for e in m["entities"]:
        ex, ey, ez = e["pos"]
        hx, hy = e["size"][0] * 0.5, e["size"][1] * 0.5
        min_x, min_y = min(min_x, ex - hx), min(min_y, ey - hy)
        max_x, max_y = max(max_x, ex + hx), max(max_y, ey + hy)
        min_z = min(min_z, ez)
        max_z = max(max_z, ez)

    if min_x == float("inf"):
        min_x, max_x = -1024.0, 1024.0
        min_y, max_y = -1024.0, 1024.0
        min_z, max_z = -32.0, 256.0

    raw_span = max(max_x - min_x, max_y - min_y, 512.0)
    world_span = math.ceil((raw_span * 1.14) / 64.0) * 64.0
    mid_x = (min_x + max_x) * 0.5
    mid_y = (min_y + max_y) * 0.5

    sq_min_x = round(mid_x - world_span * 0.5, 2)
    sq_max_x = round(mid_x + world_span * 0.5, 2)
    sq_min_y = round(mid_y - world_span * 0.5, 2)
    sq_max_y = round(mid_y + world_span * 0.5, 2)
    scale = round(world_span / float(size), 4)

    return {
        "mapName": m["meta"]["name"],
        "size": size,
        "pos_x": sq_min_x,
        "pos_y": sq_max_y,
        "scale": scale,
        "worldSpan": world_span,
        "bounds": {
            "min_x": sq_min_x,
            "max_x": sq_max_x,
            "min_y": sq_min_y,
            "max_y": sq_max_y,
            "min_z": round(min_z, 2),
            "max_z": round(max_z, 2),
        },
    }


def _format_overview_txt(map_name: str, pos_x: float, pos_y: float, scale: float) -> str:
    return f"""// CS2 Radar Overview - Generated by CS2 Map Studio Lite
// Place in: game/csgo_addons/{map_name}/resource/overviews/{map_name}.txt
"{map_name}"
{{
\t"material"\t"overviews/{map_name}_radar"
\t"pos_x"\t\t"{_fmt_num(pos_x)}"
\t"pos_y"\t\t"{_fmt_num(pos_y)}"
\t"scale"\t\t"{scale:.4f}"
\t"rotate"\t"0"
\t"zoom"\t\t"1.0"
}}
"""


def export_overview_txt(raw_map: Dict[str, Any], size: int = 1024) -> str:
    m = normalize_map(raw_map)
    cal = _compute_radar_calibration(m, max(128, min(2048, int(size))))
    return _format_overview_txt(cal["mapName"], cal["pos_x"], cal["pos_y"], cal["scale"])


def export_radar_png(raw_map: Dict[str, Any], size: int = 1024) -> Tuple[bytes, str, Dict[str, Any]]:
    """Renders a top-down tactical CS2 radar PNG + auto-calibrated overview .txt."""
    m = normalize_map(raw_map)
    img_size = max(128, min(2048, int(size or 1024)))
    cal = _compute_radar_calibration(m, img_size)

    pos_x = cal["pos_x"]
    pos_y = cal["pos_y"]
    inv_scale = 1.0 / max(cal["scale"], 1e-6)
    min_z = cal["bounds"]["min_z"]
    z_span = max(64.0, cal["bounds"]["max_z"] - min_z)

    def w2p(wx: float, wy: float) -> Tuple[int, int]:
        px = int(round((wx - pos_x) * inv_scale))
        py = int(round((pos_y - wy) * inv_scale))
        return px, py

    # 1. Tactical Dark Slate Background
    buf = bytearray(b"\x0b\x10\x17\xff" * (img_size * img_size))

    # Subtle 512-hu tactical radar grid lines
    grid_step = 512.0
    gx = math.floor(pos_x / grid_step) * grid_step
    while gx <= cal["bounds"]["max_x"]:
        px, _ = w2p(gx, 0.0)
        if 0 <= px < img_size:
            _fill_rect_opaque(buf, img_size, px, 0, px + 1, img_size, (19, 27, 39, 255))
        gx += grid_step

    gy = math.floor(cal["bounds"]["min_y"] / grid_step) * grid_step
    while gy <= pos_y:
        _, py = w2p(0.0, gy)
        if 0 <= py < img_size:
            _fill_rect_opaque(buf, img_size, 0, py, img_size, py + 1, (19, 27, 39, 255))
        gy += grid_step

    # 2. Sort brushes by top Z elevation so floors draw first, then ramps/crates, then tall walls
    brush_records: List[Tuple[float, Dict[str, Any], Vec3, Vec3]] = []
    for b in m["brushes"]:
        if b["clipType"] in ("clip", "trigger", "skybox"):
            continue
        b_min, b_max = brush_world_aabb(b)
        brush_records.append((b_max[2], b, b_min, b_max))
    brush_records.sort(key=lambda item: item[0])

    line_w = max(1, img_size // 512)

    for top_z, b, b_min, b_max in brush_records:
        x0, y0 = w2p(b_min[0], b_max[1])
        x1, y1 = w2p(b_max[0], b_min[1])
        if x1 < x0:
            x0, x1 = x1, x0
        if y1 < y0:
            y0, y1 = y1, y0
        x1 = max(x0 + 1, x1)
        y1 = max(y0 + 1, y1)

        height = b_max[2] - b_min[2]
        elev_t = max(0.0, min(1.0, (top_z - min_z) / z_span))

        if b["clipType"] == "water" or b["material"] == "water_canal":
            _fill_rect_alpha(buf, img_size, x0, y0, x1, y1, (26, 118, 168, 150))
            _stroke_rect(buf, img_size, x0, y0, x1, y1, line_w, (56, 189, 248, 200))
        elif b["material"] == "glass_window_blue":
            _fill_rect_alpha(buf, img_size, x0, y0, x1, y1, (125, 211, 252, 130))
        elif b["material"] in ("decal_bombsite_a", "decal_bombsite_b"):
            continue
        elif height <= 44.0 or b["type"] in ("stairs", "wedge"):
            # Walkable floor / platform / ramp shaded by Z-elevation gradient
            base_r = int(42 + elev_t * 58)
            base_g = int(52 + elev_t * 64)
            base_b = int(68 + elev_t * 70)
            _fill_rect_opaque(buf, img_size, x0, y0, x1, y1, (base_r, base_g, base_b, 255))
            _stroke_rect(buf, img_size, x0, y0, x1, y1, line_w, (88, 104, 126, 220))
            if b["type"] == "stairs":
                steps = max(2, int(b["params"].get("steps", 6)))
                if (x1 - x0) >= (y1 - y0):
                    for s_i in range(1, steps):
                        sx = x0 + ((x1 - x0) * s_i) // steps
                        _fill_rect_alpha(buf, img_size, sx, y0, sx + 1, y1, (148, 163, 184, 180))
                else:
                    for s_i in range(1, steps):
                        sy = y0 + ((y1 - y0) * s_i) // steps
                        _fill_rect_alpha(buf, img_size, x0, sy, x1, sy + 1, (148, 163, 184, 180))
        elif height <= 96.0 and b["detail"]:
            # Cover crate / low tactical barricade
            _fill_rect_opaque(buf, img_size, x0, y0, x1, y1, (92, 74, 48, 255))
            _stroke_rect(buf, img_size, x0, y0, x1, y1, line_w, (217, 155, 67, 240))
        else:
            # Structural wall / pillar with crisp CS2 radar outline
            _fill_rect_opaque(buf, img_size, x0, y0, x1, y1, (22, 29, 39, 255))
            _stroke_rect(buf, img_size, x0, y0, x1, y1, max(2, line_w * 2), (212, 224, 238, 255))

    # 3. Overlays: Buyzones, Bombsites A/B, and T/CT Spawn Dots
    bombsite_idx = 0
    for ent in m["entities"]:
        cls = ent["classname"]
        ex, ey, _ = ent["pos"]
        hx, hy = ent["size"][0] * 0.5, ent["size"][1] * 0.5
        x0, y0 = w2p(ex - hx, ey + hy)
        x1, y1 = w2p(ex + hx, ey - hy)

        if cls == "func_buyzone":
            team = str(ent.get("properties", {}).get("team", "0"))
            b_col = (245, 158, 11, 165) if team == "2" else (56, 189, 248, 165)
            _stroke_rect(buf, img_size, x0, y0, x1, y1, max(1, line_w), b_col)
        elif cls == "func_bomb_target":
            bombsite_idx += 1
            ename = (ent.get("name") or "").lower()
            if "b" in ename and not ename.endswith("_a"):
                letter = "B"
                fill_c = (234, 179, 8, 72)
                border_c = (250, 204, 21, 235)
            elif "a" in ename or bombsite_idx == 1:
                letter = "A"
                fill_c = (239, 68, 68, 72)
                border_c = (248, 113, 113, 235)
            else:
                letter = "B"
                fill_c = (234, 179, 8, 72)
                border_c = (250, 204, 21, 235)

            _fill_rect_alpha(buf, img_size, x0, y0, x1, y1, fill_c)
            _stroke_rect(buf, img_size, x0, y0, x1, y1, max(2, line_w * 2), border_c)
            cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
            g_scale = max(2, img_size // 220)
            _draw_glyph(buf, img_size, letter, cx + 1, cy + 1, g_scale, (10, 14, 20, 240))
            _draw_glyph(buf, img_size, letter, cx, cy, g_scale, (255, 244, 214, 255))

    dot_r = max(3, img_size // 150)
    for ent in m["entities"]:
        cls = ent["classname"]
        if cls == "info_player_terrorist":
            px, py = w2p(ent["pos"][0], ent["pos"][1])
            _fill_circle(buf, img_size, px, py, dot_r + 2, (15, 23, 42, 240))
            _fill_circle(buf, img_size, px, py, dot_r, (245, 166, 35, 255))
        elif cls == "info_player_counterterrorist":
            px, py = w2p(ent["pos"][0], ent["pos"][1])
            _fill_circle(buf, img_size, px, py, dot_r + 2, (15, 23, 42, 240))
            _fill_circle(buf, img_size, px, py, dot_r, (56, 189, 248, 255))

    png_bytes = _encode_png_rgba(img_size, img_size, buf)
    overview_txt = _format_overview_txt(cal["mapName"], cal["pos_x"], cal["pos_y"], cal["scale"])
    return png_bytes, overview_txt, cal


# ===========================================================================
# 6. CS2 Practice Server .cfg Exporter
# ===========================================================================


def export_practice_cfg(raw_map: Dict[str, Any]) -> str:
    m = normalize_map(raw_map)
    map_name = m["meta"]["name"]
    mode = m["meta"]["gameMode"]
    return f"""// CS2 Practice & Map Testing Config - Generated by CS2 Map Studio Lite
// Execute in CS2 console: exec {map_name}_practice

sv_cheats 1
bot_kick
mp_limitteams 0
mp_autoteambalance 0
mp_roundtime 60
mp_roundtime_defuse 60
mp_roundtime_hostage 60
mp_maxmoney 60000
mp_startmoney 60000
mp_freezetime 0
mp_buytime 9999
mp_buy_anywhere 1
sv_infinite_ammo 1
ammo_grenade_limit_total 5
sv_grenade_trajectory_prac_pipreview 1
sv_grenade_trajectory_prac_trailtime 8
sv_showimpacts 1
sv_showimpacts_time 6
mp_respawn_on_death_ct 1
mp_respawn_on_death_t 1
mp_warmup_end
mp_restartgame 1

echo "========================================================"
echo " CS2 Map Studio Lite - Loaded {map_name} ({mode})"
echo " Commands: noclip | sv_rethrow_last_grenade | bot_place"
echo "========================================================"
"""


# ===========================================================================
# 7. Complete CS2 Workshop Addon .zip Packager
# ===========================================================================


def export_addon_zip(raw_map: Dict[str, Any]) -> bytes:
    """Packages all Source 2 content/game addon assets into an in-memory .zip archive."""
    m = normalize_map(raw_map)
    name = m["meta"]["name"]

    vmap_str = export_vmap(m)
    vmf_str = export_vmf(m)
    obj_str, mtl_str = export_obj(m)
    gltf_str = export_gltf(m)
    radar_png, overview_txt, _ = export_radar_png(m, size=1024)
    cfg_str = export_practice_cfg(m)
    project_json = json.dumps(m, indent=2)

    addoninfo_txt = f""""AddonInfo"
{{
\t"addonSteamAppID"\t"730"
\t"addontitle"\t\t"{_escape_kv(name)}"
\t"addonversion"\t\t"{_escape_kv(m['meta']['version'])}"
\t"addonauthor"\t\t"{_escape_kv(m['meta']['author'])}"
\t"addonDescription"\t"Built with CS2 Map Studio Lite ({_escape_kv(m['meta']['gameMode'])})"
}}
"""

    compile_bat = f"""@echo off
REM CS2 Map Studio Lite - 1-Click Source 2 ResourceCompiler Helper
setlocal
set "ADDON={name}"
if "%CS2_DIR%"=="" set "CS2_DIR=C:\\Program Files (x86)\\Steam\\steamapps\\common\\Counter-Strike Global Offensive"

set "RC=%CS2_DIR%\\game\\bin\\win64\\resourcecompiler.exe"
set "CS2_EXE=%CS2_DIR%\\game\\bin\\win64\\cs2.exe"

if not exist "%RC%" (
    echo [ERROR] Could not find resourcecompiler.exe at "%RC%"
    echo Set CS2_DIR to your Counter-Strike Global Offensive folder and re-run.
    pause
    exit /b 1
)

echo [1/3] Copying addon folders into CS2 content/ and game/ ...
xcopy /E /I /Y "content\\csgo_addons\\%ADDON%" "%CS2_DIR%\\content\\csgo_addons\\%ADDON%"
xcopy /E /I /Y "game\\csgo_addons\\%ADDON%" "%CS2_DIR%\\game\\csgo_addons\\%ADDON%"

echo [2/3] Compiling %ADDON%.vmap with Source 2 resourcecompiler.exe ...
"%RC%" -i "%CS2_DIR%\\content\\csgo_addons\\%ADDON%\\maps\\%ADDON%.vmap" -world -phys -vis -nav

echo [3/3] Launching CS2 Tools Mode ...
"%CS2_EXE%" -tools -addon %ADDON% -insecure +sv_cheats 1 +map %ADDON%
"""

    mem_buf = io.BytesIO()
    with zipfile.ZipFile(mem_buf, mode="w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(f"content/csgo_addons/{name}/maps/{name}.vmap", vmap_str)
        zf.writestr(f"content/csgo_addons/{name}/maps/{name}.vmf", vmf_str)
        zf.writestr(f"content/csgo_addons/{name}/maps/{name}.obj", obj_str)
        zf.writestr(f"content/csgo_addons/{name}/maps/{name}.mtl", mtl_str)
        zf.writestr(f"content/csgo_addons/{name}/maps/{name}.gltf", gltf_str)
        zf.writestr(f"game/csgo_addons/{name}/addoninfo.txt", addoninfo_txt)
        zf.writestr(f"game/csgo_addons/{name}/resource/overviews/{name}_radar.png", radar_png)
        zf.writestr(f"game/csgo_addons/{name}/resource/overviews/{name}.txt", overview_txt)
        zf.writestr(f"game/csgo_addons/{name}/cfg/{name}_practice.cfg", cfg_str)
        zf.writestr("compile_and_test_cs2.bat", compile_bat)
        zf.writestr("project.cs2map.json", project_json)

    return mem_buf.getvalue()
