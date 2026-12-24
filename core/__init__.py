"""CS2 Map Studio Lite - Zero-dependency Python 3 core engine."""

from .schema import (
    MATERIAL_CATALOG,
    ENTITY_DEFAULTS,
    normalize_map,
    normalize_brush,
    normalize_entity,
    tessellate_brush,
    brush_world_aabb,
    sanitize_map_name,
)
from .templates import (
    TEMPLATES,
    list_template_ids,
    list_templates_summary,
    get_template,
)
from .validator import validate_map
from .exporters import (
    export_vmap,
    export_vmf,
    export_obj,
    export_gltf,
    export_radar_png,
    export_practice_cfg,
    export_overview_txt,
    export_addon_zip,
)
from .importers import import_vmf
from .compiler import detect_cs2_paths, compile_map
from .installer import (
    ensure_safe_stdio,
    generate_ico_bytes,
    get_default_install_dir,
    is_running_from_install_dir,
    open_native_app_window,
    run_auto_installer,
    run_system_tray,
    run_uninstaller,
)

__all__ = [
    "MATERIAL_CATALOG",
    "ENTITY_DEFAULTS",
    "normalize_map",
    "normalize_brush",
    "normalize_entity",
    "tessellate_brush",
    "brush_world_aabb",
    "sanitize_map_name",
    "TEMPLATES",
    "list_template_ids",
    "list_templates_summary",
    "get_template",
    "validate_map",
    "export_vmap",
    "export_vmf",
    "export_obj",
    "export_gltf",
    "export_radar_png",
    "export_practice_cfg",
    "export_overview_txt",
    "export_addon_zip",
    "import_vmf",
    "detect_cs2_paths",
    "compile_map",
    "ensure_safe_stdio",
    "generate_ico_bytes",
    "get_default_install_dir",
    "is_running_from_install_dir",
    "open_native_app_window",
    "run_auto_installer",
    "run_system_tray",
    "run_uninstaller",
]
