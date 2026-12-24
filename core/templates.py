"""5 rich, playable CS2 map templates in canonical Hammer Z-up schema."""

from __future__ import annotations

import copy
from typing import Any, Callable, Dict, List

from .schema import normalize_map


def _b(
    bid: str,
    name: str,
    pos: List[float],
    size: List[float],
    material: str = "dev_measuregeneric01b",
    btype: str = "box",
    rot: List[float] | None = None,
    clip_type: str = "solid",
    detail: bool = False,
    params: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    return {
        "id": bid,
        "name": name,
        "type": btype,
        "pos": pos,
        "size": size,
        "rot": rot or [0, 0, 0],
        "material": material,
        "uv": {"scaleU": 0.25, "scaleV": 0.25, "offsetU": 0, "offsetV": 0, "rot": 0},
        "detail": detail,
        "clipType": clip_type,
        "groupId": None,
        "params": params or {"steps": 8, "sides": 12, "thickness": 16, "archAngle": 180},
    }


def _e(
    eid: str,
    classname: str,
    name: str,
    pos: List[float],
    rot: List[float] | None = None,
    size: List[float] | None = None,
    properties: Dict[str, str] | None = None,
    io: List[Dict[str, Any]] | None = None,
) -> Dict[str, Any]:
    ent: Dict[str, Any] = {
        "id": eid,
        "classname": classname,
        "name": name,
        "pos": pos,
        "rot": rot or [0, 0, 0],
        "properties": properties or {},
        "io": io or [],
    }
    if size is not None:
        ent["size"] = size
    return ent


def _build_de_competitive_5v5() -> Dict[str, Any]:
    brushes = [
        # Core playable floors (top at z = 0 except elevated A site at z = 32)
        _b("b_t_plaza", "T_Spawn_Plaza", [-1280, 0, -16], [640, 768, 32], "sand_dust2_ground"),
        _b("b_ct_plaza", "CT_Spawn_Plaza", [1280, 0, -16], [640, 768, 32], "concrete_floor_01"),
        _b("b_mid_lane", "Mid_Lane_Floor", [0, 0, -16], [1920, 512, 32], "sand_dust2_ground"),
        _b("b_t_a_conn", "T_To_ALong_Floor", [-832, 640, -16], [512, 512, 32], "sand_dust2_ground"),
        _b("b_a_long", "A_Long_Street", [-192, 896, -16], [768, 384, 32], "asphalt_road"),
        _b("b_a_stairs", "A_Site_Stairs", [256, 896, 16], [128, 256, 32], "sandstone_block", btype="stairs", detail=True, params={"steps": 6, "sides": 12, "thickness": 16, "archAngle": 180}),
        _b("b_a_site_plat", "Bombsite_A_Platform", [640, 896, 0], [640, 512, 64], "cobble_stone_01"),
        _b("b_ct_a_ramp", "CT_To_A_Ramp", [1024, 832, 16], [128, 256, 32], "concrete_floor_01", btype="wedge", rot=[0, 0, 180]),
        _b("b_ct_a_conn", "CT_A_Connector", [1216, 672, -16], [384, 576, 32], "concrete_floor_01"),
        _b("b_t_b_tunnels", "B_Tunnels_Floor", [-768, -704, -16], [640, 640, 32], "tile_floor_white"),
        _b("b_b_arch", "B_Tunnel_Archway", [-416, -896, 96], [256, 64, 192], "sandstone_block", btype="arch", rot=[0, 0, 90], detail=True, params={"steps": 8, "sides": 10, "thickness": 24, "archAngle": 180}),
        _b("b_b_site", "Bombsite_B_Floor", [320, -896, -16], [1408, 512, 32], "sand_dust2_ground"),
        _b("b_ct_b_conn", "CT_B_Connector", [1184, -672, -16], [320, 576, 32], "concrete_floor_01"),
        # Mid Double Doors & Tactical Cover
        _b("b_mid_wall_n", "Mid_Doors_North_Wall", [0, 160, 96], [32, 192, 192], "sandstone_block"),
        _b("b_mid_wall_s", "Mid_Doors_South_Wall", [0, -160, 96], [32, 192, 192], "sandstone_block"),
        _b("b_mid_xbox", "Mid_Xbox_Crate", [-128, -96, 32], [64, 64, 64], "metal_crate_olive", detail=True),
        _b("b_mid_cover_t", "Mid_Top_Crate", [-448, 112, 32], [64, 96, 64], "wood_crate_01", detail=True),
        # Bombsite A Cover & Decal Pad
        _b("b_a_default_box", "A_Default_Plant_Crate", [640, 928, 64], [96, 96, 64], "metal_crate_olive", detail=True),
        _b("b_a_headshot_box", "A_Headshot_Crate", [832, 1040, 56], [64, 128, 48], "wood_crate_01", detail=True),
        _b("b_a_pad", "A_Bombsite_Pad", [640, 896, 33], [256, 256, 2], "decal_bombsite_a", detail=True),
        # Bombsite B Pillar, Cover & Pad
        _b("b_b_pillar", "B_Site_Stone_Pillar", [256, -896, 96], [96, 96, 192], "sandstone_block", btype="cylinder", detail=True, params={"steps": 8, "sides": 12, "thickness": 16, "archAngle": 180}),
        _b("b_b_crate_1", "B_Double_Crate_Base", [544, -960, 32], [96, 96, 64], "wood_crate_01", detail=True),
        _b("b_b_crate_2", "B_Double_Crate_Top", [544, -960, 88], [64, 64, 48], "metal_crate_olive", detail=True),
        _b("b_b_pad", "B_Bombsite_Pad", [480, -896, 1], [256, 256, 2], "decal_bombsite_b", detail=True),
        # Perimeter Boundary Walls
        _b("b_wall_west", "Boundary_Wall_West", [-1616, 0, 128], [32, 2368, 288], "brick_ext_red_01"),
        _b("b_wall_east", "Boundary_Wall_East", [1616, 0, 128], [32, 2368, 288], "concrete_wall_bunker"),
        _b("b_wall_north", "Boundary_Wall_North", [0, 1168, 128], [3264, 32, 288], "plaster_wall_cream"),
        _b("b_wall_south", "Boundary_Wall_South", [0, -1168, 128], [3264, 32, 288], "sandstone_block"),
    ]

    entities: List[Dict[str, Any]] = []
    # 5 T Spawns (standing at z=2..74 above z=0 floor)
    for idx, y_pos in enumerate([-224, -112, 0, 112, 224], start=1):
        entities.append(
            _e(
                f"e_t_{idx}",
                "info_player_terrorist",
                f"t_spawn_{idx}",
                [-1344, y_pos, 38],
                rot=[0, 0, 0],
                size=[32, 32, 72],
                properties={"enabled": "1", "priority": "0"},
            )
        )
    # 5 CT Spawns (facing West 180 deg)
    for idx, y_pos in enumerate([-224, -112, 0, 112, 224], start=1):
        entities.append(
            _e(
                f"e_ct_{idx}",
                "info_player_counterterrorist",
                f"ct_spawn_{idx}",
                [1344, y_pos, 38],
                rot=[0, 0, 180],
                size=[32, 32, 72],
                properties={"enabled": "1", "priority": "0"},
            )
        )

    entities.extend(
        [
            _e("e_buy_t", "func_buyzone", "buyzone_t", [-1280, 0, 80], size=[576, 704, 160], properties={"team": "2"}),
            _e("e_buy_ct", "func_buyzone", "buyzone_ct", [1280, 0, 80], size=[576, 704, 160], properties={"team": "3"}),
            _e("e_bomb_a", "func_bomb_target", "bombsite_a", [640, 896, 96], size=[448, 384, 128], properties={"bomb_mount_target": "a"}),
            _e("e_bomb_b", "func_bomb_target", "bombsite_b", [480, -896, 64], size=[448, 384, 128], properties={"bomb_mount_target": "b"}),
            _e("e_sun", "light_environment", "sun_main", [0, 0, 384], rot=[-55, 135, 0], properties={"color": "255 241 214", "intensity": "3.4"}),
            _e("e_sky", "env_sky", "sky_controller", [0, 64, 384], properties={"skyname": "sky_csgo_cloudy01"}),
            _e("e_light_mid", "light_omni2", "omni_mid", [0, 0, 192], properties={"color": "255 230 190", "lumens": "1800", "range": "768"}),
            _e("e_light_a", "light_omni2", "omni_site_a", [640, 896, 224], properties={"color": "255 240 215", "lumens": "2200", "range": "896"}),
            _e("e_light_b", "light_omni2", "omni_site_b", [480, -896, 192], properties={"color": "255 220 185", "lumens": "2200", "range": "896"}),
            _e("e_light_tunnels", "light_omni2", "omni_b_tunnels", [-768, -704, 160], properties={"color": "195 225 255", "lumens": "1400", "range": "640"}),
            _e("e_cubemap_mid", "env_cubemap_box", "cubemap_mid", [0, 0, 128], size=[512, 512, 256]),
            _e("e_cubemap_a", "env_cubemap_box", "cubemap_site_a", [640, 896, 160], size=[640, 512, 256]),
        ]
    )

    return normalize_map(
        {
            "meta": {
                "name": "de_competitive_5v5",
                "author": "CS2MapStudio",
                "version": "1.0",
                "gameMode": "defusal",
                "gridSize": 16,
            },
            "world": {
                "skyname": "sky_csgo_cloudy01",
                "ambientColor": "#8fa4bf",
                "sunPitch": -55,
                "sunYaw": 135,
                "sunColor": "#fff1d6",
                "sunIntensity": 3.4,
                "fogEnabled": False,
                "fogDensity": 0.0002,
            },
            "brushes": brushes,
            "entities": entities,
        }
    )


def _build_de_wingman_2v2() -> Dict[str, Any]:
    brushes = [
        _b("b_wm_floor", "Wingman_Main_Floor", [0, 0, -16], [1792, 1280, 32], "cobble_stone_01"),
        _b("b_wm_catwalk", "Upper_Catwalk_Deck", [0, 448, 120], [896, 256, 16], "metal_grate_01"),
        _b("b_wm_stairs_t", "T_Catwalk_Stairs", [-544, 448, 64], [192, 192, 128], "concrete_floor_01", btype="stairs", detail=True, params={"steps": 8, "sides": 12, "thickness": 16, "archAngle": 180}),
        _b("b_wm_ramp_ct", "CT_Catwalk_Ramp", [544, 448, 64], [192, 192, 128], "concrete_floor_01", btype="wedge", rot=[0, 0, 180]),
        _b("b_wm_arch", "Site_Center_Arch", [0, -64, 96], [256, 64, 192], "brick_ext_red_01", btype="arch", detail=True, params={"steps": 8, "sides": 10, "thickness": 24, "archAngle": 180}),
        _b("b_wm_pillar", "Site_Cover_Cylinder", [0, -288, 64], [96, 96, 128], "concrete_wall_bunker", btype="cylinder", detail=True),
        _b("b_wm_crate_a1", "Site_Plant_Crate", [-160, -96, 32], [96, 96, 64], "metal_crate_olive", detail=True),
        _b("b_wm_crate_a2", "Site_East_Crate", [160, -96, 32], [64, 128, 64], "wood_crate_01", detail=True),
        _b("b_wm_pad", "Wingman_Site_Decal", [0, -96, 1], [256, 256, 2], "decal_bombsite_a", detail=True),
        _b("b_wm_div_t", "T_Spawn_Screen_Wall", [-512, -160, 80], [32, 384, 160], "brick_ext_red_01"),
        _b("b_wm_div_ct", "CT_Spawn_Screen_Wall", [512, -160, 80], [32, 384, 160], "concrete_wall_bunker"),
        _b("b_wm_wall_w", "Perimeter_West", [-912, 0, 128], [32, 1344, 288], "brick_ext_red_01"),
        _b("b_wm_wall_e", "Perimeter_East", [912, 0, 128], [32, 1344, 288], "concrete_wall_bunker"),
        _b("b_wm_wall_n", "Perimeter_North", [0, 656, 128], [1856, 32, 288], "plaster_wall_cream"),
        _b("b_wm_wall_s", "Perimeter_South", [0, -656, 128], [1856, 32, 288], "brick_ext_red_01"),
    ]

    entities: List[Dict[str, Any]] = []
    for idx, y_pos in enumerate([-256, -128, 0, 128, 256], start=1):
        entities.append(_e(f"e_wm_t_{idx}", "info_player_terrorist", f"wm_t_{idx}", [-736, y_pos, 38], size=[32, 32, 72]))
        entities.append(_e(f"e_wm_ct_{idx}", "info_player_counterterrorist", f"wm_ct_{idx}", [736, y_pos, 38], rot=[0, 0, 180], size=[32, 32, 72]))

    entities.extend(
        [
            _e("e_wm_buy_t", "func_buyzone", "wm_buy_t", [-736, 0, 80], size=[288, 640, 160], properties={"team": "2"}),
            _e("e_wm_buy_ct", "func_buyzone", "wm_buy_ct", [736, 0, 80], size=[288, 640, 160], properties={"team": "3"}),
            _e("e_wm_bomb", "func_bomb_target", "wm_bombsite_a", [0, -96, 64], size=[384, 384, 128]),
            _e("e_wm_sun", "light_environment", "wm_sun", [0, 0, 352], rot=[-50, 120, 0], properties={"color": "255 236 210", "intensity": "3.0"}),
            _e("e_wm_sky", "env_sky", "wm_sky", [0, 64, 352], properties={"skyname": "sky_csgo_cloudy01"}),
            _e("e_wm_omni_1", "light_omni2", "wm_omni_site", [0, -96, 208], properties={"color": "255 224 185", "lumens": "2000", "range": "768"}),
            _e("e_wm_omni_2", "light_omni2", "wm_omni_cat", [0, 448, 224], properties={"color": "200 230 255", "lumens": "1500", "range": "640"}),
            _e("e_wm_cube", "env_cubemap_box", "wm_cubemap", [0, 0, 128], size=[1024, 1024, 256]),
        ]
    )

    return normalize_map(
        {
            "meta": {
                "name": "de_wingman_2v2",
                "author": "CS2MapStudio",
                "version": "1.0",
                "gameMode": "wingman",
                "gridSize": 16,
            },
            "world": {
                "skyname": "sky_csgo_cloudy01",
                "ambientColor": "#93a8c4",
                "sunPitch": -50,
                "sunYaw": 120,
                "sunColor": "#ffecd2",
                "sunIntensity": 3.0,
                "fogEnabled": False,
                "fogDensity": 0.0002,
            },
            "brushes": brushes,
            "entities": entities,
        }
    )


def _build_aim_duel_1v1() -> Dict[str, Any]:
    brushes = [
        _b("b_aim_floor", "Aim_Arena_Floor", [0, 0, -16], [2048, 1024, 32], "dev_measuregeneric01b"),
        _b("b_aim_bridge", "Center_Duel_Bridge", [0, 0, 56], [320, 256, 16], "dev_measuregeneric01"),
        _b("b_aim_ramp_w", "Bridge_Ramp_West", [-256, 0, 32], [192, 256, 64], "dev_measuregeneric01", btype="wedge"),
        _b("b_aim_ramp_e", "Bridge_Ramp_East", [256, 0, 32], [192, 256, 64], "dev_measuregeneric01", btype="wedge", rot=[0, 0, 180]),
        _b("b_aim_glass", "Center_Glass_Divider", [0, 0, 104], [16, 192, 80], "glass_window_blue", detail=True),
        # Symmetrical head-glitch cover boxes (56 hu tall = chest/chin height against 64 hu eye level)
        _b("b_aim_cov_tl", "T_Headglitch_North", [-576, 288, 28], [64, 160, 56], "metal_crate_olive", detail=True),
        _b("b_aim_cov_tr", "T_Headglitch_South", [-576, -288, 28], [64, 160, 56], "metal_crate_olive", detail=True),
        _b("b_aim_cov_tm", "T_Center_Crate", [-512, 0, 32], [64, 96, 64], "wood_crate_01", detail=True),
        _b("b_aim_cov_ctl", "CT_Headglitch_North", [576, 288, 28], [64, 160, 56], "metal_crate_olive", detail=True),
        _b("b_aim_cov_ctr", "CT_Headglitch_South", [576, -288, 28], [64, 160, 56], "metal_crate_olive", detail=True),
        _b("b_aim_cov_ctm", "CT_Center_Crate", [512, 0, 32], [64, 96, 64], "wood_crate_01", detail=True),
        # Arena walls
        _b("b_aim_wall_w", "Aim_Wall_West", [-1040, 0, 96], [32, 1088, 224], "dev_measurewall01a"),
        _b("b_aim_wall_e", "Aim_Wall_East", [1040, 0, 96], [32, 1088, 224], "dev_measurewall01a"),
        _b("b_aim_wall_n", "Aim_Wall_North", [0, 528, 96], [2112, 32, 224], "dev_measurewall01a"),
        _b("b_aim_wall_s", "Aim_Wall_South", [0, -528, 96], [2112, 32, 224], "dev_measurewall01a"),
    ]

    entities: List[Dict[str, Any]] = []
    for idx, y_pos in enumerate([-320, -160, 0, 160, 320], start=1):
        entities.append(_e(f"e_aim_t_{idx}", "info_player_terrorist", f"aim_t_{idx}", [-864, y_pos, 38], size=[32, 32, 72]))
        entities.append(_e(f"e_aim_ct_{idx}", "info_player_counterterrorist", f"aim_ct_{idx}", [864, y_pos, 38], rot=[0, 0, 180], size=[32, 32, 72]))

    entities.extend(
        [
            _e("e_aim_ak_t", "weapon_ak47", "ak_rack_t", [-768, -96, 16]),
            _e("e_aim_awp_t", "weapon_awp", "awp_rack_t", [-768, 0, 16]),
            _e("e_aim_m4_t", "weapon_m4a1_silencer", "m4_rack_t", [-768, 96, 16]),
            _e("e_aim_ak_ct", "weapon_ak47", "ak_rack_ct", [768, -96, 16]),
            _e("e_aim_awp_ct", "weapon_awp", "awp_rack_ct", [768, 0, 16]),
            _e("e_aim_m4_ct", "weapon_m4a1_silencer", "m4_rack_ct", [768, 96, 16]),
            _e("e_aim_sun", "light_environment", "aim_sun", [0, 0, 320], rot=[-60, 45, 0], properties={"color": "255 248 235", "intensity": "3.5"}),
            _e("e_aim_sky", "env_sky", "aim_sky", [0, 64, 320], properties={"skyname": "sky_csgo_cloudy01"}),
            _e("e_aim_omni_w", "light_omni2", "aim_light_w", [-512, 0, 192], properties={"color": "255 235 205", "lumens": "1600", "range": "768"}),
            _e("e_aim_omni_e", "light_omni2", "aim_light_e", [512, 0, 192], properties={"color": "205 230 255", "lumens": "1600", "range": "768"}),
            _e("e_aim_cube", "env_cubemap_box", "aim_cubemap", [0, 0, 128], size=[1024, 1024, 256]),
        ]
    )

    return normalize_map(
        {
            "meta": {
                "name": "aim_duel_1v1",
                "author": "CS2MapStudio",
                "version": "1.0",
                "gameMode": "aim",
                "gridSize": 16,
            },
            "world": {
                "skyname": "sky_csgo_cloudy01",
                "ambientColor": "#9fb4d0",
                "sunPitch": -60,
                "sunYaw": 45,
                "sunColor": "#fff8eb",
                "sunIntensity": 3.5,
                "fogEnabled": False,
                "fogDensity": 0.0001,
            },
            "brushes": brushes,
            "entities": entities,
        }
    )


def _build_surf_ramp_arena() -> Dict[str, Any]:
    brushes = [
        # Elevated Spawn Platform (top z = 384)
        _b("b_surf_start", "Surf_Start_Deck", [-1152, 0, 368], [384, 512, 32], "dev_measuregeneric01"),
        # Stage 1 Twin Surf Wedge Ramps (spine along X, slopes facing +Y and -Y)
        _b("b_surf_spine_1", "Surf_Spine_Stage1", [-512, 0, 256], [768, 32, 192], "metal_trim_dark"),
        _b("b_surf_ramp_1n", "Surf_Ramp_1_North", [-512, 112, 256], [192, 768, 192], "dev_measurewall01a", btype="wedge", rot=[0, 0, -90]),
        _b("b_surf_ramp_1s", "Surf_Ramp_1_South", [-512, -112, 256], [192, 768, 192], "dev_measurewall01a", btype="wedge", rot=[0, 0, 90]),
        # Mid Boost Platform (top z = 160)
        _b("b_surf_mid", "Surf_Mid_Platform", [64, 0, 144], [256, 384, 32], "tile_floor_white"),
        # Stage 2 Surf Ramps
        _b("b_surf_spine_2", "Surf_Spine_Stage2", [640, 0, 96], [768, 32, 160], "metal_trim_dark"),
        _b("b_surf_ramp_2n", "Surf_Ramp_2_North", [640, 112, 96], [192, 768, 160], "dev_measuregeneric01", btype="wedge", rot=[0, 0, -90]),
        _b("b_surf_ramp_2s", "Surf_Ramp_2_South", [640, -112, 96], [192, 768, 160], "dev_measuregeneric01", btype="wedge", rot=[0, 0, 90]),
        # Finish Arch & Platform (top z = 32)
        _b("b_surf_arch", "Finish_Gate_Arch", [1120, 0, 128], [256, 64, 192], "metal_trim_dark", btype="arch", rot=[0, 0, 90], detail=True),
        _b("b_surf_finish", "Surf_Finish_Deck", [1280, 0, 16], [384, 512, 32], "grass_park_01"),
        # Lower Catch Basin Floor (top z = -256)
        _b("b_surf_catch_floor", "Lower_Catch_Floor", [64, 0, -272], [3072, 1280, 32], "dev_reflectivity_30"),
    ]

    entities: List[Dict[str, Any]] = []
    for idx, y_pos in enumerate([-192, -96, 0, 96, 192], start=1):
        entities.append(_e(f"e_surf_t_{idx}", "info_player_terrorist", f"surf_t_{idx}", [-1216, y_pos, 422], size=[32, 32, 72]))
        entities.append(_e(f"e_surf_ct_{idx}", "info_player_counterterrorist", f"surf_ct_{idx}", [-1088, y_pos, 422], size=[32, 32, 72]))

    entities.extend(
        [
            _e("e_surf_dest", "info_teleport_destination", "surf_start_dest", [-1152, 0, 460], rot=[0, 0, 0], size=[32, 32, 72]),
            _e(
                "e_surf_tele",
                "trigger_teleport",
                "surf_respawn_trigger",
                [64, 0, -216],
                size=[2944, 1152, 64],
                properties={"target": "surf_start_dest", "spawnflags": "1"},
                io=[
                    {
                        "output": "OnStartTouch",
                        "target": "surf_start_dest",
                        "input": "Enable",
                        "param": "",
                        "delay": 0.0,
                        "once": False,
                    }
                ],
            ),
            _e("e_surf_sun", "light_environment", "surf_sun", [0, 0, 640], rot=[-50, 145, 0], properties={"color": "255 245 230", "intensity": "3.6"}),
            _e("e_surf_sky", "env_sky", "surf_sky", [0, 64, 640], properties={"skyname": "sky_csgo_cloudy01"}),
            _e("e_surf_omni_1", "light_omni2", "surf_omni_start", [-1152, 0, 512], properties={"color": "255 210 150", "lumens": "2000", "range": "896"}),
            _e("e_surf_omni_2", "light_omni2", "surf_omni_finish", [1280, 0, 192], properties={"color": "170 255 190", "lumens": "2000", "range": "896"}),
            _e("e_surf_cube", "env_cubemap_box", "surf_cubemap", [0, 0, 256], size=[2048, 1024, 512]),
        ]
    )

    return normalize_map(
        {
            "meta": {
                "name": "surf_ramp_arena",
                "author": "CS2MapStudio",
                "version": "1.0",
                "gameMode": "surf",
                "gridSize": 16,
            },
            "world": {
                "skyname": "sky_csgo_cloudy01",
                "ambientColor": "#89b0d9",
                "sunPitch": -50,
                "sunYaw": 145,
                "sunColor": "#fff5e6",
                "sunIntensity": 3.6,
                "fogEnabled": False,
                "fogDensity": 0.0001,
            },
            "brushes": brushes,
            "entities": entities,
        }
    )


def _build_ze_holdout_bunker() -> Dict[str, Any]:
    brushes = [
        # Zombie Outpost Courtyard (West)
        _b("b_ze_outpost", "Zombie_Outpost_Ground", [-1024, 0, -16], [768, 896, 32], "asphalt_road"),
        # Water Canal Basin & Suspension Choke Bridge
        _b("b_ze_canal_bed", "Canal_Seabed", [-256, 0, -144], [768, 896, 32], "concrete_wall_bunker"),
        _b("b_ze_water", "Canal_Water_Volume", [-256, 0, -96], [768, 896, 64], "water_canal", clip_type="water"),
        _b("b_ze_bridge", "Holdout_Choke_Bridge", [-256, 0, -16], [768, 256, 32], "metal_grate_01"),
        _b("b_ze_rail_n", "Bridge_Rail_North", [-256, 120, 20], [768, 16, 40], "metal_trim_dark", detail=True),
        _b("b_ze_rail_s", "Bridge_Rail_South", [-256, -120, 20], [768, 16, 40], "metal_trim_dark", detail=True),
        # Fortified Human Holdout Bunker (East)
        _b("b_ze_bunker_floor", "Bunker_Interior_Floor", [640, 0, -16], [1024, 896, 32], "concrete_floor_01"),
        _b("b_ze_bunker_wall_n", "Bunker_Front_Wall_North", [144, 264, 96], [32, 368, 192], "concrete_wall_bunker"),
        _b("b_ze_bunker_wall_s", "Bunker_Front_Wall_South", [144, -264, 96], [32, 368, 192], "concrete_wall_bunker"),
        _b("b_ze_bunker_lintel", "Bunker_Door_Lintel", [144, 0, 160], [32, 160, 64], "metal_trim_dark"),
        _b("b_ze_roof_stairs", "Bunker_Mezzanine_Stairs", [768, -288, 64], [256, 160, 128], "metal_grate_01", btype="stairs", detail=True),
        _b("b_ze_mezzanine", "Bunker_Mezzanine_Deck", [992, -288, 120], [192, 256, 16], "concrete_floor_01"),
        _b("b_ze_crate_1", "Barricade_Crate_North", [352, 192, 32], [64, 128, 64], "metal_crate_olive", detail=True),
        _b("b_ze_crate_2", "Barricade_Crate_South", [352, -192, 32], [64, 128, 64], "wood_crate_01", detail=True),
        # Compound Perimeter Walls
        _b("b_ze_wall_w", "Compound_Wall_West", [-1424, 0, 128], [32, 960, 288], "concrete_wall_bunker"),
        _b("b_ze_wall_e", "Compound_Wall_East", [1168, 0, 128], [32, 960, 288], "concrete_wall_bunker"),
        _b("b_ze_wall_n", "Compound_Wall_North", [-128, 464, 128], [2624, 32, 288], "concrete_wall_bunker"),
        _b("b_ze_wall_s", "Compound_Wall_South", [-128, -464, 128], [2624, 32, 288], "concrete_wall_bunker"),
    ]

    entities: List[Dict[str, Any]] = []
    # 5 Zombie (T) Spawns in West Courtyard
    for idx, y_pos in enumerate([-256, -128, 0, 128, 256], start=1):
        entities.append(_e(f"e_ze_t_{idx}", "info_player_terrorist", f"ze_zombie_{idx}", [-1216, y_pos, 38], size=[32, 32, 72]))
    # 5 Defender (CT) Spawns inside Holdout Bunker
    for idx, y_pos in enumerate([-224, -112, 0, 112, 224], start=1):
        entities.append(_e(f"e_ze_ct_{idx}", "info_player_counterterrorist", f"ze_human_{idx}", [576, y_pos, 38], rot=[0, 0, 180], size=[32, 32, 72]))

    entities.extend(
        [
            _e(
                "e_ze_blast_door",
                "func_door",
                "bunker_blast_door",
                [144, 0, 64],
                size=[24, 160, 128],
                properties={"movedir": "90 0 0", "speed": "90", "wait": "-1", "spawnpos": "1"},
            ),
            _e(
                "e_ze_hold_trig",
                "trigger_multiple",
                "holdout_timer_trigger",
                [288, 0, 48],
                size=[160, 192, 96],
                properties={"wait": "1"},
                io=[
                    {
                        "output": "OnStartTouch",
                        "target": "bunker_blast_door",
                        "input": "Close",
                        "param": "",
                        "delay": 15.0,
                        "once": True,
                    }
                ],
            ),
            _e("e_ze_m4", "weapon_m4a1_silencer", "bunker_rifle_1", [480, 160, 16]),
            _e("e_ze_ak", "weapon_ak47", "bunker_rifle_2", [480, -160, 16]),
            _e("e_ze_sun", "light_environment", "ze_sun", [0, 0, 384], rot=[-35, 160, 0], properties={"color": "215 225 245", "intensity": "2.2"}),
            _e("e_ze_sky", "env_sky", "ze_sky", [0, 64, 384], properties={"skyname": "sky_csgo_night02"}),
            _e("e_ze_omni_bridge", "light_omni2", "omni_bridge_beacon", [-256, 0, 144], properties={"color": "255 160 90", "lumens": "1800", "range": "640"}),
            _e("e_ze_omni_bunker", "light_omni2", "omni_bunker_core", [640, 0, 192], properties={"color": "190 235 255", "lumens": "2400", "range": "896"}),
            _e("e_ze_cube", "env_cubemap_box", "ze_bunker_cubemap", [640, 0, 128], size=[1024, 896, 256]),
        ]
    )

    return normalize_map(
        {
            "meta": {
                "name": "ze_holdout_bunker",
                "author": "CS2MapStudio",
                "version": "1.0",
                "gameMode": "ze",
                "gridSize": 16,
            },
            "world": {
                "skyname": "sky_csgo_night02",
                "ambientColor": "#637894",
                "sunPitch": -35,
                "sunYaw": 160,
                "sunColor": "#d7e1f5",
                "sunIntensity": 2.2,
                "fogEnabled": True,
                "fogDensity": 0.00045,
            },
            "brushes": brushes,
            "entities": entities,
        }
    )


TEMPLATE_METADATA: List[Dict[str, str]] = [
    {
        "id": "de_competitive_5v5",
        "title": "Competitive 5v5 Defusal (3-Lane)",
        "gameMode": "defusal",
        "description": "Full 3-lane CS2 Bomb Defusal arena with T/CT Plazas, Mid Double Doors, A Long + Elevated Site A, B Tunnels Archway + Site B, Buyzones & 5v5 Spawns.",
    },
    {
        "id": "de_wingman_2v2",
        "title": "Wingman 2v2 Single-Site Arena",
        "gameMode": "wingman",
        "description": "Compact tactical Wingman complex featuring central Bombsite A archway, upper vertical catwalk with stairs & ramp, cover crates, and buyzones.",
    },
    {
        "id": "aim_duel_1v1",
        "title": "Aim Duel Symmetrical Arena",
        "gameMode": "aim",
        "description": "Symmetrical rifle/AWP warmup & 1v1-5v5 duel arena with elevated center bridge, glass divider, head-glitch cover boxes, and weapon racks.",
    },
    {
        "id": "surf_ramp_arena",
        "title": "Surf Skill Ramp Course",
        "gameMode": "surf",
        "description": "Two-stage CS2 wedge surf course with elevated start deck, twin spine surf ramps, boost platform, finish gate arch, and trigger_teleport respawn loop.",
    },
    {
        "id": "ze_holdout_bunker",
        "title": "Zombie Escape Holdout Bunker",
        "gameMode": "ze",
        "description": "Zombie Escape compound with canal choke bridge, reinforced human holdout bunker, timed blast func_door + trigger_multiple Entity I/O, and mezzanine.",
    },
]

_BUILDERS: Dict[str, Callable[[], Dict[str, Any]]] = {
    "de_competitive_5v5": _build_de_competitive_5v5,
    "de_wingman_2v2": _build_de_wingman_2v2,
    "aim_duel_1v1": _build_aim_duel_1v1,
    "surf_ramp_arena": _build_surf_ramp_arena,
    "ze_holdout_bunker": _build_ze_holdout_bunker,
}

TEMPLATES: Dict[str, Dict[str, Any]] = {tid: fn() for tid, fn in _BUILDERS.items()}


def list_template_ids() -> List[str]:
    return [item["id"] for item in TEMPLATE_METADATA]


def list_templates_summary() -> List[Dict[str, Any]]:
    summaries: List[Dict[str, Any]] = []
    for item in TEMPLATE_METADATA:
        tpl = TEMPLATES[item["id"]]
        summaries.append(
            {
                "id": item["id"],
                "name": tpl["meta"]["name"],
                "title": item["title"],
                "gameMode": item["gameMode"],
                "description": item["description"],
                "brushCount": len(tpl["brushes"]),
                "entityCount": len(tpl["entities"]),
            }
        )
    return summaries


def get_template(template_id: str) -> Dict[str, Any] | None:
    key = str(template_id or "").strip()
    if key not in TEMPLATES:
        return None
    return copy.deepcopy(TEMPLATES[key])
