/**
 * CS2 Map Studio Lite — Geometry, CSG, Undo/Redo, Entity Catalog & Client Exporters
 * Coordinate convention: Hammer Z-up, pos = center [x, y, z], size = full [dx, dy, dz], rot = [rx, ry, rz] deg.
 * Exposes window.CS2Tools.
 */
(function (root) {
  'use strict';

  const GRID_SIZES = [1, 2, 4, 8, 16, 32, 64, 128];
  const BRUSH_TYPES = ['box', 'wedge', 'stairs', 'arch', 'cylinder'];
  const CLIP_TYPES = ['solid', 'clip', 'trigger', 'detail'];

  const DEFAULT_UV = Object.freeze({
    scaleU: 0.25,
    scaleV: 0.25,
    offsetU: 0,
    offsetV: 0,
    rot: 0
  });

  const DEFAULT_PARAMS = Object.freeze({
    steps: 8,
    sides: 12,
    thickness: 16,
    archAngle: 180
  });

  let idSequence = 100;

  function uid(prefix) {
    idSequence += 1;
    const rand = Math.floor(Math.random() * 46656).toString(36).padStart(3, '0');
    return (prefix || 'b') + '_' + idSequence.toString(36) + rand;
  }

  function deepClone(obj) {
    if (obj === null || typeof obj !== 'object') return obj;
    return JSON.parse(JSON.stringify(obj));
  }

  function snap(val, grid) {
    const g = Number(grid) || 1;
    const n = Number(val) || 0;
    if (g <= 0) return n;
    return Math.round(n / g) * g;
  }

  function snapVec3(vec, grid) {
    const arr = Array.isArray(vec) ? vec : [0, 0, 0];
    return [
      snap(arr[0], grid),
      snap(arr[1], grid),
      snap(arr[2], grid)
    ];
  }

  function clampNum(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  /**
   * Undo / Redo Command Stack supporting up to 60 steps.
   * Supports both execute(label, doFn, undoFn) and pushSnapshot(label, before, after, applyFn).
   */
  class CommandStack {
    constructor(maxSteps, onChange) {
      this.maxSteps = Number(maxSteps) > 0 ? Number(maxSteps) : 60;
      this.onChange = typeof onChange === 'function' ? onChange : null;
      this.undoStack = [];
      this.redoStack = [];
    }

    execute(label, doFn, undoFn) {
      if (typeof doFn !== 'function' || typeof undoFn !== 'function') {
        throw new Error('CommandStack.execute requires doFn and undoFn functions');
      }
      const res = doFn();
      this.record(label, doFn, undoFn);
      return res;
    }

    record(label, doFn, undoFn) {
      this.undoStack.push({
        label: String(label || 'Edit'),
        doFn,
        undoFn
      });
      if (this.undoStack.length > this.maxSteps) {
        this.undoStack.shift();
      }
      this.redoStack.length = 0;
      if (this.onChange) this.onChange(this);
    }

    pushSnapshot(label, beforeState, afterState, applyFn) {
      const beforeSnap = deepClone(beforeState);
      const afterSnap = deepClone(afterState);
      this.record(
        label,
        () => applyFn(deepClone(afterSnap)),
        () => applyFn(deepClone(beforeSnap))
      );
    }

    canUndo() {
      return this.undoStack.length > 0;
    }

    canRedo() {
      return this.redoStack.length > 0;
    }

    undo() {
      if (!this.canUndo()) return null;
      const cmd = this.undoStack.pop();
      cmd.undoFn();
      this.redoStack.push(cmd);
      if (this.onChange) this.onChange(this);
      return cmd.label;
    }

    redo() {
      if (!this.canRedo()) return null;
      const cmd = this.redoStack.pop();
      cmd.doFn();
      this.undoStack.push(cmd);
      if (this.onChange) this.onChange(this);
      return cmd.label;
    }

    clear() {
      this.undoStack.length = 0;
      this.redoStack.length = 0;
      if (this.onChange) this.onChange(this);
    }

    peekUndo() {
      return this.undoStack.length ? this.undoStack[this.undoStack.length - 1].label : null;
    }

    peekRedo() {
      return this.redoStack.length ? this.redoStack[this.redoStack.length - 1].label : null;
    }
  }

  // =========================================================================
  // 24 Authentic CS2 Entities Catalog
  // =========================================================================
  const ENTITY_CATEGORIES = [
    'All',
    'Spawns',
    'Objectives',
    'Lighting',
    'Triggers',
    'Props & Gameplay',
    'Weapons'
  ];

  const ENTITY_CATALOG = [
    // --- Spawns ---
    {
      classname: 'info_player_terrorist',
      label: 'Terrorist Spawn (T)',
      category: 'Spawns',
      size: [32, 32, 72],
      color: '#f59e0b',
      isBrushEntity: false,
      description: 'CS2 Terrorist player spawn hull (32x32x72 hu). Needs 16+ hu floor & wall clearance.',
      properties: { enabled: '1', priority: '0' },
      outputs: ['OnPlayerSpawn'],
      inputs: ['SetEnabled', 'SetDisabled']
    },
    {
      classname: 'info_player_counterterrorist',
      label: 'Counter-Terrorist Spawn (CT)',
      category: 'Spawns',
      size: [32, 32, 72],
      color: '#38bdf8',
      isBrushEntity: false,
      description: 'CS2 Counter-Terrorist player spawn hull (32x32x72 hu). Place 5+ for 5v5 competitive.',
      properties: { enabled: '1', priority: '0' },
      outputs: ['OnPlayerSpawn'],
      inputs: ['SetEnabled', 'SetDisabled']
    },

    // --- Objectives ---
    {
      classname: 'func_bomb_target',
      label: 'Bombsite Zone (A / B)',
      category: 'Objectives',
      size: [256, 256, 128],
      color: '#ef4444',
      isBrushEntity: true,
      description: 'C4 plant zone volume for Defusal (de_) and Wingman maps.',
      properties: { bomb_mount_target: '', heistbomb: '0', site_label: 'A' },
      outputs: ['BombExplode', 'BombPlanted', 'BombDefused'],
      inputs: ['Enable', 'Disable']
    },
    {
      classname: 'func_buyzone',
      label: 'Team Buyzone Volume',
      category: 'Objectives',
      size: [384, 384, 160],
      color: '#22c55e',
      isBrushEntity: true,
      description: 'Weapon buy area around T/CT spawns (TeamNum: 2 = Terrorist, 3 = Counter-Terrorist).',
      properties: { TeamNum: '2' },
      outputs: ['OnEnterBuyZone', 'OnLeaveBuyZone'],
      inputs: ['Enable', 'Disable', 'SetTeam_TerroristOnly', 'SetTeam_CTOnly']
    },
    {
      classname: 'func_hostage_rescue',
      label: 'Hostage Rescue Zone',
      category: 'Objectives',
      size: [256, 256, 128],
      color: '#10b981',
      isBrushEntity: true,
      description: 'CT hostage extraction zone volume for cs_ maps.',
      properties: { enabled: '1' },
      outputs: ['OnHostageRescued'],
      inputs: ['Enable', 'Disable']
    },
    {
      classname: 'hostage_entity',
      label: 'Hostage NPC',
      category: 'Objectives',
      size: [32, 32, 72],
      color: '#fb923c',
      isBrushEntity: false,
      description: 'Interactive CS2 rescue hostage character.',
      properties: { HostageType: '0' },
      outputs: ['OnHostageBeginGrab', 'OnFirstPickedUp', 'OnRescued'],
      inputs: ['OnRescueZoneTouch']
    },

    // --- Lighting ---
    {
      classname: 'light_environment',
      label: 'Sun & Sky Light (Environment)',
      category: 'Lighting',
      size: [32, 32, 32],
      color: '#fde047',
      isBrushEntity: false,
      description: 'Directional sunlight and sky ambient light caster for outdoor CS2 lighting.',
      properties: {
        color: '255 241 214',
        brightness: '3.2',
        ambient_color: '143 164 191',
        pitch: '-55'
      },
      outputs: [],
      inputs: ['TurnOn', 'TurnOff', 'SetBrightness']
    },
    {
      classname: 'light_omni2',
      label: 'Omni Point Light (Source 2)',
      category: 'Lighting',
      size: [24, 24, 24],
      color: '#fef08a',
      isBrushEntity: false,
      description: 'Source 2 physically-based omnidirectional point light for interiors & tunnels.',
      properties: {
        color: '255 235 200',
        lumens: '1200',
        range: '512',
        castshadows: '1'
      },
      outputs: [],
      inputs: ['TurnOn', 'TurnOff', 'SetLightBrightness', 'SetLightColor']
    },
    {
      classname: 'light_barn',
      label: 'Barn / Spot Light (Source 2)',
      category: 'Lighting',
      size: [28, 28, 28],
      color: '#fcd34d',
      isBrushEntity: false,
      description: 'Source 2 directional barn-door spotlight with shaped frustum.',
      properties: {
        color: '255 244 225',
        lumens: '1800',
        range: '768',
        fov_h: '60',
        fov_v: '45'
      },
      outputs: [],
      inputs: ['TurnOn', 'TurnOff', 'SetLightBrightness']
    },
    {
      classname: 'env_sky',
      label: 'Source 2 3D Sky Material',
      category: 'Lighting',
      size: [32, 32, 32],
      color: '#38bdf8',
      isBrushEntity: false,
      description: 'Source 2 HDR sky dome controller.',
      properties: {
        skyname: 'materials/skybox/sky_csgo_cloudy01.vmat',
        tint_color: '255 255 255',
        brightnessscale: '1.0'
      },
      outputs: [],
      inputs: ['Enable', 'Disable']
    },
    {
      classname: 'env_cubemap_box',
      label: 'Parallax Cubemap Volume',
      category: 'Lighting',
      size: [256, 256, 192],
      color: '#60a5fa',
      isBrushEntity: true,
      description: 'Box-projected specular reflection probe volume for PBR metals & glass.',
      properties: { edge_fade_dists: '32 32 32', indoor_outdoor_level: '0' },
      outputs: [],
      inputs: []
    },
    {
      classname: 'env_combined_light_probe_volume',
      label: 'Combined Light Probe Volume',
      category: 'Lighting',
      size: [512, 512, 256],
      color: '#818cf8',
      isBrushEntity: true,
      description: 'Source 2 indirect GI irradiance + cubemap volume for dynamic models & viewmodels.',
      properties: { voxel_size: '48.0', indoor_outdoor_level: '0' },
      outputs: [],
      inputs: []
    },

    // --- Triggers ---
    {
      classname: 'trigger_multiple',
      label: 'Trigger Multiple Volume',
      category: 'Triggers',
      size: [128, 128, 128],
      color: '#f97316',
      isBrushEntity: true,
      description: 'Repeatable volume trigger firing Entity I/O outputs when players enter or exit.',
      properties: { wait: '1', spawnflags: '1', StartDisabled: '0' },
      outputs: ['OnTrigger', 'OnStartTouch', 'OnEndTouch', 'OnStartTouchAll', 'OnEndTouchAll'],
      inputs: ['Enable', 'Disable', 'Toggle', 'TouchTest']
    },
    {
      classname: 'trigger_hurt',
      label: 'Trigger Hurt Hazard',
      category: 'Triggers',
      size: [128, 128, 64],
      color: '#dc2626',
      isBrushEntity: true,
      description: 'Applies periodic damage to players inside the volume (pits, lasers, zombie traps).',
      properties: { damage: '50', damagetype: '0', damagecap: '100', StartDisabled: '0' },
      outputs: ['OnHurt', 'OnHurtPlayer'],
      inputs: ['Enable', 'Disable', 'Toggle', 'SetDamage']
    },
    {
      classname: 'trigger_push',
      label: 'Trigger Push / Boost',
      category: 'Triggers',
      size: [128, 128, 128],
      color: '#eab308',
      isBrushEntity: true,
      description: 'Applies continuous velocity push (surf boosters, air vents, jump pads).',
      properties: { pushdir: '0 0 0', speed: '600', spawnflags: '1' },
      outputs: ['OnStartTouch', 'OnEndTouch'],
      inputs: ['Enable', 'Disable', 'Toggle', 'SetPushSpeed']
    },
    {
      classname: 'trigger_teleport',
      label: 'Trigger Teleport Volume',
      category: 'Triggers',
      size: [192, 192, 96],
      color: '#a855f7',
      isBrushEntity: true,
      description: 'Instantly teleports touching players to target info_teleport_destination (Surf / KZ / ZE).',
      properties: { target: 'tp_dest_1', UseLandmarkAngles: '1', CheckDestIfClearForPlayer: '0' },
      outputs: ['OnStartTouch', 'OnEndTouch'],
      inputs: ['Enable', 'Disable', 'Toggle']
    },
    {
      classname: 'info_teleport_destination',
      label: 'Teleport Destination Marker',
      category: 'Triggers',
      size: [32, 32, 72],
      color: '#c084fc',
      isBrushEntity: false,
      description: 'Named landing point and facing angle for trigger_teleport.',
      properties: {},
      outputs: [],
      inputs: []
    },

    // --- Props & Gameplay ---
    {
      classname: 'func_door',
      label: 'Sliding Brush Door',
      category: 'Props & Gameplay',
      size: [16, 128, 128],
      color: '#14b8a6',
      isBrushEntity: true,
      description: 'Sliding mechanical / bunker blast door controlled via touch or Entity I/O.',
      properties: { movedir: '0 90 0', speed: '120', wait: '4', lip: '4', spawnflags: '0' },
      outputs: ['OnOpen', 'OnClose', 'OnFullyOpen', 'OnFullyClosed'],
      inputs: ['Open', 'Close', 'Toggle', 'Lock', 'Unlock']
    },
    {
      classname: 'prop_door_rotating',
      label: 'Rotating Hinged Door',
      category: 'Props & Gameplay',
      size: [12, 56, 108],
      color: '#2dd4bf',
      isBrushEntity: false,
      description: 'Standard CS2 squeaky / double hinged tactical door.',
      properties: {
        model: 'models/props_downtown/metal_door_112.vmdl',
        speed: '100',
        distance: '90',
        returndelay: '-1'
      },
      outputs: ['OnOpen', 'OnClose', 'OnFullyOpen', 'OnFullyClosed', 'OnLockedUse'],
      inputs: ['Open', 'Close', 'Toggle', 'Lock', 'Unlock']
    },
    {
      classname: 'func_ladder',
      label: 'Climbable Ladder Volume',
      category: 'Props & Gameplay',
      size: [8, 48, 192],
      color: '#fb7185',
      isBrushEntity: true,
      description: 'Climbable CS2 ladder volume placed flush in front of ladder rungs.',
      properties: {},
      outputs: [],
      inputs: []
    },
    {
      classname: 'prop_static',
      label: 'Static Detail Prop (Model)',
      category: 'Props & Gameplay',
      size: [48, 48, 64],
      color: '#94a3b8',
      isBrushEntity: false,
      description: 'Baked static Source 2 .vmdl world prop with collision.',
      properties: {
        model: 'models/props/de_dust/hr_dust/dust_crates/dust_crate_style_01_64x64x64.vmdl',
        solid: '6'
      },
      outputs: [],
      inputs: []
    },

    // --- Weapons ---
    {
      classname: 'weapon_ak47',
      label: 'AK-47 Rifle Pickup',
      category: 'Weapons',
      size: [36, 12, 16],
      color: '#f59e0b',
      isBrushEntity: false,
      description: 'Placed AK-47 rifle for aim_ / fy_ / arena maps.',
      properties: { CanBePickedUp: '1', ammo: '90' },
      outputs: ['OnPlayerPickup'],
      inputs: ['Kill']
    },
    {
      classname: 'weapon_m4a1_silencer',
      label: 'M4A1-S Rifle Pickup',
      category: 'Weapons',
      size: [36, 12, 16],
      color: '#38bdf8',
      isBrushEntity: false,
      description: 'Placed M4A1-S suppressed rifle for aim_ / arena maps.',
      properties: { CanBePickedUp: '1', ammo: '80' },
      outputs: ['OnPlayerPickup'],
      inputs: ['Kill']
    },
    {
      classname: 'weapon_awp',
      label: 'AWP Sniper Pickup',
      category: 'Weapons',
      size: [44, 12, 16],
      color: '#22c55e',
      isBrushEntity: false,
      description: 'Placed AWP sniper rifle for awp_ / duel arenas.',
      properties: { CanBePickedUp: '1', ammo: '30' },
      outputs: ['OnPlayerPickup'],
      inputs: ['Kill']
    }
  ];

  const ENTITY_BY_CLASS = Object.create(null);
  for (let i = 0; i < ENTITY_CATALOG.length; i += 1) {
    ENTITY_BY_CLASS[ENTITY_CATALOG[i].classname] = ENTITY_CATALOG[i];
  }

  function getEntityDef(classname) {
    return ENTITY_BY_CLASS[classname] || {
      classname: String(classname || 'info_target'),
      label: String(classname || 'Custom Entity'),
      category: 'Props & Gameplay',
      size: [32, 32, 32],
      color: '#94a3b8',
      isBrushEntity: false,
      description: 'Custom Source 2 entity.',
      properties: {},
      outputs: ['OnTrigger'],
      inputs: ['Enable', 'Disable', 'Kill']
    };
  }

  // =========================================================================
  // Brush & Entity Creation + Normalization
  // =========================================================================
  function createBrush(spec) {
    const s = spec || {};
    const type = BRUSH_TYPES.includes(s.type) ? s.type : 'box';
    const id = s.id || uid('b');
    const pos = Array.isArray(s.pos) && s.pos.length >= 3
      ? [Number(s.pos[0]) || 0, Number(s.pos[1]) || 0, Number(s.pos[2]) || 0]
      : [0, 0, 64];
    const size = Array.isArray(s.size) && s.size.length >= 3
      ? [
          Math.max(1, Math.abs(Number(s.size[0]) || 64)),
          Math.max(1, Math.abs(Number(s.size[1]) || 64)),
          Math.max(1, Math.abs(Number(s.size[2]) || 64))
        ]
      : [128, 128, 128];
    const rot = Array.isArray(s.rot) && s.rot.length >= 3
      ? [Number(s.rot[0]) || 0, Number(s.rot[1]) || 0, Number(s.rot[2]) || 0]
      : [0, 0, 0];

    let clipType = CLIP_TYPES.includes(s.clipType) ? s.clipType : 'solid';
    let material = s.material || 'dev_measuregeneric01b';
    if (material === 'toolsclip' && !s.clipType) clipType = 'clip';
    if (material === 'toolstrigger' && !s.clipType) clipType = 'trigger';
    if (clipType === 'clip' && !s.material) material = 'toolsclip';
    if (clipType === 'trigger' && !s.material) material = 'toolstrigger';

    const uvSrc = s.uv || {};
    const uv = {
      scaleU: Number(uvSrc.scaleU) > 0 ? Number(uvSrc.scaleU) : DEFAULT_UV.scaleU,
      scaleV: Number(uvSrc.scaleV) > 0 ? Number(uvSrc.scaleV) : DEFAULT_UV.scaleV,
      offsetU: Number(uvSrc.offsetU) || 0,
      offsetV: Number(uvSrc.offsetV) || 0,
      rot: Number(uvSrc.rot) || 0
    };

    const pSrc = s.params || {};
    const params = {
      steps: Math.round(clampNum(pSrc.steps, 2, 64, DEFAULT_PARAMS.steps)),
      sides: Math.round(clampNum(pSrc.sides, 3, 64, DEFAULT_PARAMS.sides)),
      thickness: clampNum(pSrc.thickness, 2, 512, DEFAULT_PARAMS.thickness),
      archAngle: clampNum(pSrc.archAngle, 30, 360, DEFAULT_PARAMS.archAngle)
    };

    return {
      id,
      name: s.name || (type.charAt(0).toUpperCase() + type.slice(1) + '_' + id),
      type,
      pos,
      size,
      rot,
      material,
      uv,
      detail: Boolean(s.detail || clipType === 'detail'),
      clipType,
      groupId: s.groupId || null,
      params,
      hidden: Boolean(s.hidden)
    };
  }

  function createEntity(spec) {
    const s = spec || {};
    const classname = s.classname || 'info_player_terrorist';
    const def = getEntityDef(classname);
    const id = s.id || uid('e');
    const size = Array.isArray(s.size) && s.size.length >= 3
      ? [
          Math.max(1, Math.abs(Number(s.size[0]) || def.size[0])),
          Math.max(1, Math.abs(Number(s.size[1]) || def.size[1])),
          Math.max(1, Math.abs(Number(s.size[2]) || def.size[2]))
        ]
      : def.size.slice();
    const pos = Array.isArray(s.pos) && s.pos.length >= 3
      ? [Number(s.pos[0]) || 0, Number(s.pos[1]) || 0, Number(s.pos[2]) || 0]
      : [0, 0, Math.round(size[2] * 0.5)];
    const rot = Array.isArray(s.rot) && s.rot.length >= 3
      ? [Number(s.rot[0]) || 0, Number(s.rot[1]) || 0, Number(s.rot[2]) || 0]
      : [0, 0, 0];

    const properties = Object.assign({}, def.properties || {}, s.properties || {});
    const io = Array.isArray(s.io)
      ? s.io.map((conn) => ({
          output: String(conn.output || 'OnTrigger'),
          target: String(conn.target || ''),
          input: String(conn.input || 'Toggle'),
          param: conn.param !== undefined ? String(conn.param) : '',
          delay: Number(conn.delay) || 0,
          once: Boolean(conn.once)
        }))
      : [];

    return {
      id,
      classname,
      name: s.name !== undefined ? String(s.name) : (classname.replace(/^(info_|func_|trigger_|env_|prop_|weapon_)/, '') + '_' + id),
      pos,
      rot,
      size,
      properties,
      io,
      hidden: Boolean(s.hidden)
    };
  }

  function normalizeMap(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const metaSrc = src.meta || {};
    const worldSrc = src.world || {};

    const map = {
      meta: {
        name: String(metaSrc.name || 'de_studio_map'),
        author: String(metaSrc.author || 'CS2MapStudio'),
        version: String(metaSrc.version || '1.0'),
        gameMode: String(metaSrc.gameMode || 'defusal'),
        gridSize: GRID_SIZES.includes(Number(metaSrc.gridSize)) ? Number(metaSrc.gridSize) : 16
      },
      world: {
        skyname: String(worldSrc.skyname || 'sky_csgo_cloudy01'),
        ambientColor: String(worldSrc.ambientColor || '#8fa4bf'),
        sunPitch: Number.isFinite(Number(worldSrc.sunPitch)) ? Number(worldSrc.sunPitch) : -55,
        sunYaw: Number.isFinite(Number(worldSrc.sunYaw)) ? Number(worldSrc.sunYaw) : 135,
        sunColor: String(worldSrc.sunColor || '#fff1d6'),
        sunIntensity: Number.isFinite(Number(worldSrc.sunIntensity)) ? Number(worldSrc.sunIntensity) : 3.2,
        fogEnabled: Boolean(worldSrc.fogEnabled),
        fogDensity: Number.isFinite(Number(worldSrc.fogDensity)) ? Number(worldSrc.fogDensity) : 0.0002
      },
      brushes: Array.isArray(src.brushes) ? src.brushes.map(createBrush) : [],
      entities: Array.isArray(src.entities) ? src.entities.map(createEntity) : []
    };

    return map;
  }

  // =========================================================================
  // CSG & Parametric Operations: Hollow, AABB Carve, Plane Clip
  // =========================================================================
  function brushToAABB(brush) {
    const p = brush.pos || [0, 0, 0];
    const s = brush.size || [64, 64, 64];
    const hx = Math.abs(s[0]) * 0.5;
    const hy = Math.abs(s[1]) * 0.5;
    const hz = Math.abs(s[2]) * 0.5;
    return {
      min: [p[0] - hx, p[1] - hy, p[2] - hz],
      max: [p[0] + hx, p[1] + hy, p[2] + hz]
    };
  }

  function aabbToPosSize(min, max) {
    return {
      pos: [
        (min[0] + max[0]) * 0.5,
        (min[1] + max[1]) * 0.5,
        (min[2] + max[2]) * 0.5
      ],
      size: [
        max[0] - min[0],
        max[1] - min[1],
        max[2] - min[2]
      ]
    };
  }

  function aabbOverlaps(a, b, eps) {
    const e = eps !== undefined ? eps : 0.05;
    return (
      a.min[0] < b.max[0] - e && a.max[0] > b.min[0] + e &&
      a.min[1] < b.max[1] - e && a.max[1] > b.min[1] + e &&
      a.min[2] < b.max[2] - e && a.max[2] > b.min[2] + e
    );
  }

  /**
   * Turns one box brush into 6 clean, non-overlapping wall/floor/ceiling brushes
   * enclosing the hollow interior room (zero Z-fighting corner overlap).
   */
  function makeHollowRoom(brush, wallThickness) {
    const b = createBrush(brush);
    const cx = b.pos[0];
    const cy = b.pos[1];
    const cz = b.pos[2];
    const sx = b.size[0];
    const sy = b.size[1];
    const sz = b.size[2];

    const minDim = Math.min(sx, sy, sz);
    const maxAllowed = Math.max(1, Math.floor(minDim * 0.5) - 1);
    const t = clampNum(wallThickness, 1, maxAllowed, Math.min(16, maxAllowed));

    const innerZ = Math.max(2, sz - 2 * t);
    const innerX = Math.max(2, sx - 2 * t);
    const groupId = b.groupId || uid('grp_room');
    const baseName = b.name || 'Room';

    const specs = [
      { suffix: 'Floor', pos: [cx, cy, cz - sz * 0.5 + t * 0.5], size: [sx, sy, t] },
      { suffix: 'Ceiling', pos: [cx, cy, cz + sz * 0.5 - t * 0.5], size: [sx, sy, t] },
      { suffix: 'Wall_W', pos: [cx - sx * 0.5 + t * 0.5, cy, cz], size: [t, sy, innerZ] },
      { suffix: 'Wall_E', pos: [cx + sx * 0.5 - t * 0.5, cy, cz], size: [t, sy, innerZ] },
      { suffix: 'Wall_S', pos: [cx, cy - sy * 0.5 + t * 0.5, cz], size: [innerX, t, innerZ] },
      { suffix: 'Wall_N', pos: [cx, cy + sy * 0.5 - t * 0.5, cz], size: [innerX, t, innerZ] }
    ];

    return specs.map((part) => createBrush({
      name: baseName + '_' + part.suffix,
      type: 'box',
      pos: part.pos,
      size: part.size,
      rot: [0, 0, 0],
      material: b.material,
      uv: deepClone(b.uv),
      clipType: b.clipType,
      detail: b.detail,
      groupId
    }));
  }

  /**
   * Real 3D AABB CSG Carve: splits any overlapping solid box brushes around cutterBox
   * into up to 6 non-overlapping box pieces (instant doorways, windows, vents, tunnels).
   */
  function subtractAABB(targetBrushes, cutterBox) {
    const list = Array.isArray(targetBrushes) ? targetBrushes : [targetBrushes];
    if (!cutterBox) return list.slice();

    const cBounds = brushToAABB(cutterBox);
    const result = [];
    let carvedCount = 0;
    const minSliver = 0.5;

    for (let i = 0; i < list.length; i += 1) {
      const target = list[i];
      if (!target) continue;

      // Never carve the cutter against itself or carve non-solid helper volumes unless box
      if (cutterBox.id && target.id === cutterBox.id) {
        continue;
      }
      if (target.clipType && target.clipType !== 'solid' && target.clipType !== 'detail') {
        result.push(target);
        continue;
      }

      const tBounds = brushToAABB(target);
      if (!aabbOverlaps(tBounds, cBounds, minSliver)) {
        result.push(target);
        continue;
      }

      carvedCount += 1;
      const bMin = tBounds.min;
      const bMax = tBounds.max;
      const iMin = [
        Math.max(bMin[0], cBounds.min[0]),
        Math.max(bMin[1], cBounds.min[1]),
        Math.max(bMin[2], cBounds.min[2])
      ];
      const iMax = [
        Math.min(bMax[0], cBounds.max[0]),
        Math.min(bMax[1], cBounds.max[1]),
        Math.min(bMax[2], cBounds.max[2])
      ];

      const pieces = [];
      // 1. -X slab (full Y, full Z)
      if (iMin[0] - bMin[0] >= minSliver) {
        pieces.push([[bMin[0], bMin[1], bMin[2]], [iMin[0], bMax[1], bMax[2]], 'W']);
      }
      // 2. +X slab (full Y, full Z)
      if (bMax[0] - iMax[0] >= minSliver) {
        pieces.push([[iMax[0], bMin[1], bMin[2]], [bMax[0], bMax[1], bMax[2]], 'E']);
      }
      // 3. -Y slab (clamped X, full Z)
      if (iMin[1] - bMin[1] >= minSliver) {
        pieces.push([[iMin[0], bMin[1], bMin[2]], [iMax[0], iMin[1], bMax[2]], 'S']);
      }
      // 4. +Y slab (clamped X, full Z)
      if (bMax[1] - iMax[1] >= minSliver) {
        pieces.push([[iMin[0], iMax[1], bMin[2]], [iMax[0], bMax[1], bMax[2]], 'N']);
      }
      // 5. -Z slab (clamped X, clamped Y)
      if (iMin[2] - bMin[2] >= minSliver) {
        pieces.push([[iMin[0], iMin[1], bMin[2]], [iMax[0], iMax[1], iMin[2]], 'Bot']);
      }
      // 6. +Z slab (clamped X, clamped Y)
      if (bMax[2] - iMax[2] >= minSliver) {
        pieces.push([[iMin[0], iMin[1], iMax[2]], [iMax[0], iMax[1], bMax[2]], 'Top']);
      }

      for (let p = 0; p < pieces.length; p += 1) {
        const ps = aabbToPosSize(pieces[p][0], pieces[p][1]);
        result.push(createBrush({
          name: (target.name || 'Carved') + '_' + pieces[p][2],
          type: 'box',
          pos: ps.pos,
          size: ps.size,
          rot: [0, 0, 0],
          material: target.material,
          uv: deepClone(target.uv),
          clipType: target.clipType,
          detail: target.detail,
          groupId: target.groupId
        }));
      }
    }

    Object.defineProperty(result, 'carvedCount', {
      value: carvedCount,
      enumerable: false
    });
    return result;
  }

  function extract2DPoint(pt, axisMode) {
    const axes = axisMode === 'front' ? [0, 2] : (axisMode === 'side' ? [1, 2] : [0, 1]);
    if (Array.isArray(pt)) {
      if (pt.length >= 3) {
        return [Number(pt[axes[0]]) || 0, Number(pt[axes[1]]) || 0];
      }
      return [Number(pt[0]) || 0, Number(pt[1]) || 0];
    }
    if (pt && typeof pt === 'object') {
      const names = ['x', 'y', 'z'];
      const k0 = names[axes[0]];
      const k1 = names[axes[1]];
      if (k0 in pt && k1 in pt) {
        return [Number(pt[k0]) || 0, Number(pt[k1]) || 0];
      }
      if ('h' in pt && 'v' in pt) {
        return [Number(pt.h) || 0, Number(pt.v) || 0];
      }
      if ('u' in pt && 'v' in pt) {
        return [Number(pt.u) || 0, Number(pt.v) || 0];
      }
      if ('x' in pt && 'y' in pt) {
        return [Number(pt.x) || 0, Number(pt.y) || 0];
      }
    }
    return [0, 0];
  }

  /**
   * Slices an axis-aligned box brush along the dominant or midpoint split plane
   * drawn between p1 and p2 in a 2D viewport ('top' | 'front' | 'side').
   */
  function clipBrushByPlane(brush, p1, p2, axisMode, keepMode) {
    const b = createBrush(brush);
    const mode = axisMode || 'top';
    const axes = mode === 'front' ? [0, 2] : (mode === 'side' ? [1, 2] : [0, 1]);

    const a = extract2DPoint(p1, mode);
    const c = extract2DPoint(p2, mode);
    const du = Math.abs(c[0] - a[0]);
    const dv = Math.abs(c[1] - a[1]);
    if (du < 0.01 && dv < 0.01) {
      return [b];
    }

    const midU = (a[0] + c[0]) * 0.5;
    const midV = (a[1] + c[1]) * 0.5;

    // A vertical drag line (dv >= du) cuts across the horizontal axis (axes[0]);
    // a horizontal drag line (du > dv) cuts across the vertical axis (axes[1]).
    const splitWorldAxis = dv >= du ? axes[0] : axes[1];
    const splitCoord = Math.round(dv >= du ? midU : midV);

    const bounds = brushToAABB(b);
    if (splitCoord <= bounds.min[splitWorldAxis] + 1 || splitCoord >= bounds.max[splitWorldAxis] - 1) {
      return [b];
    }

    const minA = bounds.min.slice();
    const maxA = bounds.max.slice();
    maxA[splitWorldAxis] = splitCoord;

    const minB = bounds.min.slice();
    const maxB = bounds.max.slice();
    minB[splitWorldAxis] = splitCoord;

    const psA = aabbToPosSize(minA, maxA);
    const psB = aabbToPosSize(minB, maxB);

    const brushA = createBrush(Object.assign({}, b, {
      id: uid('b'),
      name: b.name + '_A',
      type: 'box',
      pos: psA.pos,
      size: psA.size
    }));
    const brushB = createBrush(Object.assign({}, b, {
      id: uid('b'),
      name: b.name + '_B',
      type: 'box',
      pos: psB.pos,
      size: psB.size
    }));

    if (keepMode === 'first' || keepMode === 'back') return [brushA];
    if (keepMode === 'second' || keepMode === 'front') return [brushB];
    return [brushA, brushB];
  }

  // =========================================================================
  // 5v5 Spawn Generator & Client-Side Map Validator
  // =========================================================================
  function generate5v5Spawns(map, options) {
    const opts = options || {};
    const tCenter = opts.tCenter || [-768, 0, 36];
    const ctCenter = opts.ctCenter || [768, 0, 36];
    const spacing = Number(opts.spacing) || 72;
    const offsets = [
      [0, -spacing * 2],
      [0, -spacing],
      [0, 0],
      [0, spacing],
      [0, spacing * 2]
    ];

    const created = [];
    for (let i = 0; i < 5; i += 1) {
      created.push(createEntity({
        classname: 'info_player_terrorist',
        name: 't_spawn_' + (i + 1),
        pos: [tCenter[0] + offsets[i][0], tCenter[1] + offsets[i][1], tCenter[2]],
        rot: [0, 0, 0]
      }));
    }
    for (let i = 0; i < 5; i += 1) {
      created.push(createEntity({
        classname: 'info_player_counterterrorist',
        name: 'ct_spawn_' + (i + 1),
        pos: [ctCenter[0] + offsets[i][0], ctCenter[1] + offsets[i][1], ctCenter[2]],
        rot: [0, 180, 0]
      }));
    }
    return created;
  }

  function validateClientMap(map) {
    const m = normalizeMap(map);
    const issues = [];
    const tSpawns = m.entities.filter((e) => e.classname === 'info_player_terrorist');
    const ctSpawns = m.entities.filter((e) => e.classname === 'info_player_counterterrorist');
    const bombsites = m.entities.filter((e) => e.classname === 'func_bomb_target');
    const buyzones = m.entities.filter((e) => e.classname === 'func_buyzone');
    const lights = m.entities.filter((e) => e.classname.startsWith('light_'));

    const mode = m.meta.gameMode || 'defusal';
    if (tSpawns.length === 0) {
      issues.push({ severity: 'error', code: 'NO_T_SPAWN', message: 'Missing info_player_terrorist spawn point.', targetId: null });
    } else if (mode === 'defusal' && tSpawns.length < 5) {
      issues.push({ severity: 'warning', code: 'LOW_T_SPAWNS', message: 'Competitive 5v5 recommends at least 5 T spawns (found ' + tSpawns.length + ').', targetId: tSpawns[0].id });
    }

    if (ctSpawns.length === 0) {
      issues.push({ severity: 'error', code: 'NO_CT_SPAWN', message: 'Missing info_player_counterterrorist spawn point.', targetId: null });
    } else if (mode === 'defusal' && ctSpawns.length < 5) {
      issues.push({ severity: 'warning', code: 'LOW_CT_SPAWNS', message: 'Competitive 5v5 recommends at least 5 CT spawns (found ' + ctSpawns.length + ').', targetId: ctSpawns[0].id });
    }

    if ((mode === 'defusal' || mode === 'wingman') && bombsites.length === 0) {
      issues.push({ severity: 'warning', code: 'NO_BOMBSITE', message: 'Defusal/Wingman map has no func_bomb_target volume.', targetId: null });
    }
    if ((mode === 'defusal' || mode === 'wingman') && buyzones.length === 0) {
      issues.push({ severity: 'info', code: 'NO_BUYZONE', message: 'No func_buyzone volumes placed around spawns.', targetId: null });
    }
    if (lights.length === 0) {
      issues.push({ severity: 'warning', code: 'NO_LIGHTING', message: 'No light_environment or light_omni2 entities found.', targetId: null });
    }

    const solids = m.brushes.filter((b) => b.clipType === 'solid');
    const allSpawns = tSpawns.concat(ctSpawns);
    for (let i = 0; i < allSpawns.length; i += 1) {
      const sp = allSpawns[i];
      const spBox = brushToAABB({ pos: sp.pos, size: sp.size || [32, 32, 72] });
      for (let j = 0; j < solids.length; j += 1) {
        if (aabbOverlaps(spBox, brushToAABB(solids[j]), 0.5)) {
          issues.push({
            severity: 'error',
            code: 'SPAWN_BLOCKED',
            message: 'Spawn "' + sp.name + '" overlaps solid brush "' + solids[j].name + '".',
            targetId: sp.id
          });
          break;
        }
      }
    }

    const namedEntities = new Set(m.entities.map((e) => e.name).filter(Boolean));
    for (let i = 0; i < m.entities.length; i += 1) {
      const ent = m.entities[i];
      const ioList = ent.io || [];
      for (let k = 0; k < ioList.length; k += 1) {
        const target = ioList[k].target;
        if (target && !namedEntities.has(target)) {
          issues.push({
            severity: 'warning',
            code: 'BROKEN_IO_TARGET',
            message: 'Entity "' + ent.name + '" I/O targets missing entity "' + target + '".',
            targetId: ent.id
          });
        }
      }
    }

    const errorCount = issues.filter((x) => x.severity === 'error').length;
    return {
      ok: true,
      valid: errorCount === 0,
      stats: {
        brushes: m.brushes.length,
        entities: m.entities.length,
        tSpawns: tSpawns.length,
        ctSpawns: ctSpawns.length,
        bombsites: bombsites.length,
        lights: lights.length
      },
      issues
    };
  }

  // =========================================================================
  // Convex Solid Tessellation & Client-Side Fallback Exporters (.vmf, .obj, .cfg)
  // =========================================================================
  function rotatePointXYZ(pt, rotDeg) {
    let x = pt[0];
    let y = pt[1];
    let z = pt[2];
    const rx = ((Number(rotDeg[0]) || 0) * Math.PI) / 180;
    const ry = ((Number(rotDeg[1]) || 0) * Math.PI) / 180;
    const rz = ((Number(rotDeg[2]) || 0) * Math.PI) / 180;

    if (rx !== 0) {
      const c = Math.cos(rx);
      const s = Math.sin(rx);
      const ny = y * c - z * s;
      const nz = y * s + z * c;
      y = ny;
      z = nz;
    }
    if (ry !== 0) {
      const c = Math.cos(ry);
      const s = Math.sin(ry);
      const nx = x * c + z * s;
      const nz = -x * s + z * c;
      x = nx;
      z = nz;
    }
    if (rz !== 0) {
      const c = Math.cos(rz);
      const s = Math.sin(rz);
      const nx = x * c - y * s;
      const ny = x * s + y * c;
      x = nx;
      y = ny;
    }
    return [x, y, z];
  }

  function buildBoxConvex(localPos, localSize) {
    const hx = localSize[0] * 0.5;
    const hy = localSize[1] * 0.5;
    const hz = localSize[2] * 0.5;
    const cx = localPos[0];
    const cy = localPos[1];
    const cz = localPos[2];
    const v = [
      [cx - hx, cy - hy, cz - hz], // 0: ---
      [cx + hx, cy - hy, cz - hz], // 1: +--
      [cx + hx, cy + hy, cz - hz], // 2: ++-
      [cx - hx, cy + hy, cz - hz], // 3: -+-
      [cx - hx, cy - hy, cz + hz], // 4: --+
      [cx + hx, cy - hy, cz + hz], // 5: +-+
      [cx + hx, cy + hy, cz + hz], // 6: +++
      [cx - hx, cy + hy, cz + hz]  // 7: -++
    ];
    // Outward CCW faces (for VMF we reverse the first 3 points to clockwise)
    const faces = [
      [4, 5, 6, 7], // +Z top
      [0, 3, 2, 1], // -Z bottom
      [1, 2, 6, 5], // +X east
      [3, 0, 4, 7], // -X west
      [2, 3, 7, 6], // +Y north
      [0, 1, 5, 4]  // -Y south
    ];
    return { vertices: v, faces };
  }

  function buildWedgeConvex(size) {
    const hx = size[0] * 0.5;
    const hy = size[1] * 0.5;
    const hz = size[2] * 0.5;
    // Ramp rising from -X (z = -hz) up to +X (z = +hz)
    const v = [
      [-hx, -hy, -hz], // 0
      [hx, -hy, -hz],  // 1
      [hx, hy, -hz],   // 2
      [-hx, hy, -hz],  // 3
      [hx, -hy, hz],   // 4
      [hx, hy, hz]     // 5
    ];
    const faces = [
      [0, 3, 2, 1], // -Z bottom
      [1, 2, 5, 4], // +X vertical back
      [0, 4, 5, 3], // sloped ramp top
      [0, 1, 4],    // -Y side triangle
      [2, 3, 5]     // +Y side triangle
    ];
    return { vertices: v, faces };
  }

  function decomposeBrushSolids(brush) {
    const b = createBrush(brush);
    const sx = b.size[0];
    const sy = b.size[1];
    const sz = b.size[2];
    const localSolids = [];

    if (b.type === 'wedge') {
      localSolids.push(buildWedgeConvex(b.size));
    } else if (b.type === 'stairs') {
      const steps = Math.max(2, Math.min(48, b.params.steps || 8));
      const stepX = sx / steps;
      const stepZ = sz / steps;
      for (let i = 0; i < steps; i += 1) {
        const h = stepZ * (i + 1);
        const lx = -sx * 0.5 + stepX * (i + 0.5);
        const lz = -sz * 0.5 + h * 0.5;
        localSolids.push(buildBoxConvex([lx, 0, lz], [stepX, sy, h]));
      }
    } else if (b.type === 'cylinder') {
      const sides = Math.max(3, Math.min(48, b.params.sides || 12));
      const rx = sx * 0.5;
      const ry = sy * 0.5;
      const hz = sz * 0.5;
      const verts = [];
      const botFace = [];
      const topFace = [];
      for (let i = 0; i < sides; i += 1) {
        const ang = (i / sides) * Math.PI * 2;
        verts.push([Math.cos(ang) * rx, Math.sin(ang) * ry, -hz]);
      }
      for (let i = 0; i < sides; i += 1) {
        const ang = (i / sides) * Math.PI * 2;
        verts.push([Math.cos(ang) * rx, Math.sin(ang) * ry, hz]);
      }
      for (let i = 0; i < sides; i += 1) {
        topFace.push(sides + i);
        botFace.push(sides - 1 - i);
      }
      const faces = [topFace, botFace];
      for (let i = 0; i < sides; i += 1) {
        const next = (i + 1) % sides;
        faces.push([i, next, sides + next, sides + i]);
      }
      localSolids.push({ vertices: verts, faces });
    } else if (b.type === 'arch') {
      const segs = Math.max(4, Math.min(32, b.params.sides || 10));
      const totalRad = ((b.params.archAngle || 180) * Math.PI) / 180;
      const startRad = (Math.PI - totalRad) * 0.5;
      const outerRx = sx * 0.5;
      const outerRz = sz;
      const thick = Math.min(outerRx * 0.8, b.params.thickness || 16);
      const innerRx = Math.max(4, outerRx - thick);
      const innerRz = Math.max(4, outerRz - thick);
      const hy = sy * 0.5;
      const zBase = -sz * 0.5;

      for (let i = 0; i < segs; i += 1) {
        const a0 = startRad + (i / segs) * totalRad;
        const a1 = startRad + ((i + 1) / segs) * totalRad;
        const p0o = [Math.cos(a0) * outerRx, zBase + Math.sin(a0) * outerRz];
        const p1o = [Math.cos(a1) * outerRx, zBase + Math.sin(a1) * outerRz];
        const p0i = [Math.cos(a0) * innerRx, zBase + Math.sin(a0) * innerRz];
        const p1i = [Math.cos(a1) * innerRx, zBase + Math.sin(a1) * innerRz];
        const v = [
          [p0i[0], -hy, p0i[1]], // 0
          [p0o[0], -hy, p0o[1]], // 1
          [p1o[0], -hy, p1o[1]], // 2
          [p1i[0], -hy, p1i[1]], // 3
          [p0i[0], hy, p0i[1]],  // 4
          [p0o[0], hy, p0o[1]],  // 5
          [p1o[0], hy, p1o[1]],  // 6
          [p1i[0], hy, p1i[1]]   // 7
        ];
        const faces = [
          [0, 3, 2, 1], // -Y
          [4, 5, 6, 7], // +Y
          [1, 2, 6, 5], // outer arc
          [3, 0, 4, 7], // inner arc
          [0, 1, 5, 4], // start cap
          [2, 3, 7, 6]  // end cap
        ];
        localSolids.push({ vertices: v, faces });
      }
    } else {
      localSolids.push(buildBoxConvex([0, 0, 0], b.size));
    }

    // Transform local vertices to world space
    return localSolids.map((solid) => ({
      vertices: solid.vertices.map((pt) => {
        const r = rotatePointXYZ(pt, b.rot);
        return [r[0] + b.pos[0], r[1] + b.pos[1], r[2] + b.pos[2]];
      }),
      faces: solid.faces
    }));
  }

  function faceNormal(p0, p1, p2) {
    const ux = p1[0] - p0[0];
    const uy = p1[1] - p0[1];
    const uz = p1[2] - p0[2];
    const vx = p2[0] - p0[0];
    const vy = p2[1] - p0[1];
    const vz = p2[2] - p0[2];
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    return [nx / len, ny / len, nz / len];
  }

  function uvAxesForNormal(n) {
    const ax = Math.abs(n[0]);
    const ay = Math.abs(n[1]);
    const az = Math.abs(n[2]);
    if (az >= ax && az >= ay) {
      return { u: [1, 0, 0], v: [0, -1, 0] };
    }
    if (ax >= ay) {
      return { u: [0, 1, 0], v: [0, 0, -1] };
    }
    return { u: [1, 0, 0], v: [0, 0, -1] };
  }

  function fmtNum(n) {
    const v = Math.round(Number(n) * 1000) / 1000;
    return Object.is(v, -0) ? '0' : String(v);
  }

  function exportClientVMF(rawMap) {
    const map = normalizeMap(rawMap);
    let nextId = 1;
    const lines = [];

    lines.push('versioninfo', '{', '\t"editorversion" "400"', '\t"editorbuild" "9600"', '\t"mapversion" "1"', '\t"formatversion" "100"', '\t"prefab" "0"', '}');
    lines.push('world', '{', '\t"id" "' + (nextId++) + '"', '\t"mapversion" "1"', '\t"classname" "worldspawn"', '\t"skyname" "' + map.world.skyname + '"');

    for (let i = 0; i < map.brushes.length; i += 1) {
      const b = map.brushes[i];
      if (b.hidden) continue;
      const solids = decomposeBrushSolids(b);
      const matUpper = String(b.material || 'DEV/DEV_MEASUREGENERIC01B').toUpperCase();

      for (let s = 0; s < solids.length; s += 1) {
        const solid = solids[s];
        lines.push('\tsolid', '\t{', '\t\t"id" "' + (nextId++) + '"');
        for (let f = 0; f < solid.faces.length; f += 1) {
          const idx = solid.faces[f];
          if (idx.length < 3) continue;
          const p0 = solid.vertices[idx[0]];
          const p1 = solid.vertices[idx[1]];
          const p2 = solid.vertices[idx[2]];
          const n = faceNormal(p0, p1, p2);
          const axes = uvAxesForNormal(n);
          // Hammer plane points use clockwise winding for outward normal: (p0, p2, p1)
          const planeStr =
            '(' + fmtNum(p0[0]) + ' ' + fmtNum(p0[1]) + ' ' + fmtNum(p0[2]) + ') ' +
            '(' + fmtNum(p2[0]) + ' ' + fmtNum(p2[1]) + ' ' + fmtNum(p2[2]) + ') ' +
            '(' + fmtNum(p1[0]) + ' ' + fmtNum(p1[1]) + ' ' + fmtNum(p1[2]) + ')';
          const uStr = '[' + axes.u.join(' ') + ' ' + fmtNum(b.uv.offsetU) + '] ' + fmtNum(b.uv.scaleU);
          const vStr = '[' + axes.v.join(' ') + ' ' + fmtNum(b.uv.offsetV) + '] ' + fmtNum(b.uv.scaleV);

          lines.push(
            '\t\tside',
            '\t\t{',
            '\t\t\t"id" "' + (nextId++) + '"',
            '\t\t\t"plane" "' + planeStr + '"',
            '\t\t\t"material" "' + matUpper + '"',
            '\t\t\t"uaxis" "' + uStr + '"',
            '\t\t\t"vaxis" "' + vStr + '"',
            '\t\t\t"rotation" "' + fmtNum(b.uv.rot) + '"',
            '\t\t\t"lightmapscale" "16"',
            '\t\t\t"smoothing_groups" "0"',
            '\t\t}'
          );
        }
        lines.push('\t}');
      }
    }
    lines.push('}');

    for (let i = 0; i < map.entities.length; i += 1) {
      const ent = map.entities[i];
      if (ent.hidden) continue;
      const def = getEntityDef(ent.classname);
      lines.push('entity', '{', '\t"id" "' + (nextId++) + '"', '\t"classname" "' + ent.classname + '"');
      if (ent.name) {
        lines.push('\t"targetname" "' + ent.name + '"');
      }
      if (!def.isBrushEntity) {
        lines.push('\t"origin" "' + fmtNum(ent.pos[0]) + ' ' + fmtNum(ent.pos[1]) + ' ' + fmtNum(ent.pos[2]) + '"');
        lines.push('\t"angles" "' + fmtNum(ent.rot[0]) + ' ' + fmtNum(ent.rot[1]) + ' ' + fmtNum(ent.rot[2]) + '"');
      }
      const propKeys = Object.keys(ent.properties || {});
      for (let k = 0; k < propKeys.length; k += 1) {
        const key = propKeys[k];
        lines.push('\t"' + key + '" "' + String(ent.properties[key]).replace(/"/g, '') + '"');
      }

      if (ent.io && ent.io.length > 0) {
        lines.push('\tconnections', '\t{');
        for (let c = 0; c < ent.io.length; c += 1) {
          const io = ent.io[c];
          const val = [io.target, io.input, io.param || '', fmtNum(io.delay || 0), io.once ? '1' : '-1'].join(',');
          lines.push('\t\t"' + io.output + '" "' + val + '"');
        }
        lines.push('\t}');
      }

      if (def.isBrushEntity) {
        const solid = buildBoxConvex(ent.pos, ent.size);
        const toolMat = ent.classname.startsWith('trigger_') ? 'TOOLS/TOOLSTRIGGER' : 'TOOLS/TOOLSTRIGGER';
        lines.push('\tsolid', '\t{', '\t\t"id" "' + (nextId++) + '"');
        for (let f = 0; f < solid.faces.length; f += 1) {
          const idx = solid.faces[f];
          const p0 = solid.vertices[idx[0]];
          const p1 = solid.vertices[idx[1]];
          const p2 = solid.vertices[idx[2]];
          const n = faceNormal(p0, p1, p2);
          const axes = uvAxesForNormal(n);
          const planeStr =
            '(' + fmtNum(p0[0]) + ' ' + fmtNum(p0[1]) + ' ' + fmtNum(p0[2]) + ') ' +
            '(' + fmtNum(p2[0]) + ' ' + fmtNum(p2[1]) + ' ' + fmtNum(p2[2]) + ') ' +
            '(' + fmtNum(p1[0]) + ' ' + fmtNum(p1[1]) + ' ' + fmtNum(p1[2]) + ')';
          lines.push(
            '\t\tside',
            '\t\t{',
            '\t\t\t"id" "' + (nextId++) + '"',
            '\t\t\t"plane" "' + planeStr + '"',
            '\t\t\t"material" "' + toolMat + '"',
            '\t\t\t"uaxis" "[' + axes.u.join(' ') + ' 0] 0.25"',
            '\t\t\t"vaxis" "[' + axes.v.join(' ') + ' 0] 0.25"',
            '\t\t\t"rotation" "0"',
            '\t\t\t"lightmapscale" "16"',
            '\t\t\t"smoothing_groups" "0"',
            '\t\t}'
          );
        }
        lines.push('\t}');
      }
      lines.push('}');
    }

    return lines.join('\n') + '\n';
  }

  function exportClientMTL(rawMap) {
    const map = normalizeMap(rawMap);
    const used = new Set(map.brushes.map((b) => b.material || 'dev_measuregeneric01b'));
    const lines = ['# CS2 Map Studio Lite Material Library'];
    used.forEach((matId) => {
      const mat = root.CS2Materials ? root.CS2Materials.getMaterial(matId) : { rgb: [0.5, 0.5, 0.5], opacity: 1.0 };
      const rgb = mat.rgb || [0.5, 0.5, 0.5];
      lines.push(
        'newmtl ' + matId,
        'Kd ' + fmtNum(rgb[0]) + ' ' + fmtNum(rgb[1]) + ' ' + fmtNum(rgb[2]),
        'Ka 0.15 0.15 0.15',
        'Ks 0.10 0.10 0.10',
        'd ' + fmtNum(mat.opacity !== undefined ? mat.opacity : 1.0),
        ''
      );
    });
    return lines.join('\n');
  }

  function exportClientOBJ(rawMap) {
    const map = normalizeMap(rawMap);
    const mapName = (map.meta.name || 'cs2_map').replace(/[^a-zA-Z0-9_-]/g, '_');
    const lines = [
      '# CS2 Map Studio Lite Wavefront OBJ Export (Hammer Z-up)',
      'mtllib ' + mapName + '.mtl',
      ''
    ];
    let vCount = 0;
    let vtCount = 0;
    let vnCount = 0;

    for (let i = 0; i < map.brushes.length; i += 1) {
      const b = map.brushes[i];
      if (b.hidden || b.clipType === 'clip' || b.clipType === 'trigger') continue;
      lines.push('o ' + (b.name || b.id).replace(/\s+/g, '_'));
      lines.push('usemtl ' + (b.material || 'dev_measuregeneric01b'));

      const solids = decomposeBrushSolids(b);
      for (let s = 0; s < solids.length; s += 1) {
        const solid = solids[s];
        const baseV = vCount;
        for (let vi = 0; vi < solid.vertices.length; vi += 1) {
          const p = solid.vertices[vi];
          lines.push('v ' + fmtNum(p[0]) + ' ' + fmtNum(p[1]) + ' ' + fmtNum(p[2]));
          vCount += 1;
        }
        for (let fi = 0; fi < solid.faces.length; fi += 1) {
          const face = solid.faces[fi];
          if (face.length < 3) continue;
          const p0 = solid.vertices[face[0]];
          const p1 = solid.vertices[face[1]];
          const p2 = solid.vertices[face[2]];
          const n = faceNormal(p0, p1, p2);
          const axes = uvAxesForNormal(n);
          lines.push('vn ' + fmtNum(n[0]) + ' ' + fmtNum(n[1]) + ' ' + fmtNum(n[2]));
          vnCount += 1;

          const fTokens = [];
          for (let k = 0; k < face.length; k += 1) {
            const pt = solid.vertices[face[k]];
            const u = ((pt[0] * axes.u[0] + pt[1] * axes.u[1] + pt[2] * axes.u[2]) / (128 * (b.uv.scaleU || 0.25))) + (b.uv.offsetU || 0) / 128;
            const v = ((pt[0] * axes.v[0] + pt[1] * axes.v[1] + pt[2] * axes.v[2]) / (128 * (b.uv.scaleV || 0.25))) + (b.uv.offsetV || 0) / 128;
            lines.push('vt ' + fmtNum(u) + ' ' + fmtNum(v));
            vtCount += 1;
            fTokens.push((baseV + face[k] + 1) + '/' + vtCount + '/' + vnCount);
          }
          lines.push('f ' + fTokens.join(' '));
        }
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  function exportClientCFG(rawMap) {
    const map = normalizeMap(rawMap);
    return [
      '// CS2 Practice & Map Testing Config — ' + map.meta.name,
      'sv_cheats 1',
      'bot_kick',
      'mp_limitteams 0',
      'mp_autoteambalance 0',
      'mp_roundtime 60',
      'mp_roundtime_defuse 60',
      'mp_maxmoney 60000',
      'mp_startmoney 60000',
      'mp_freezetime 0',
      'mp_buytime 9999',
      'mp_buy_anywhere 1',
      'sv_infinite_ammo 1',
      'ammo_grenade_limit_total 5',
      'sv_grenade_trajectory_prac_pipreview 1',
      'sv_grenade_trajectory_prac_trailtime 8',
      'sv_showimpacts 1',
      'mp_warmup_end',
      'mp_restartgame 1',
      'echo "[CS2 Map Studio Lite] Practice config loaded for ' + map.meta.name + '"'
    ].join('\n') + '\n';
  }

  // =========================================================================
  // Offline Starter Map Fallback (de_competitive_5v5 Lite)
  // =========================================================================
  function createStarterMap() {
    const brushes = [
      createBrush({ id: 'b_floor_main', name: 'Arena_Main_Floor', type: 'box', pos: [0, 0, -16], size: [2560, 2048, 32], material: 'sand_dust2_ground' }),
      createBrush({ id: 'b_wall_north', name: 'Perimeter_North', type: 'box', pos: [0, 1008, 128], size: [2560, 32, 256], material: 'sandstone_block' }),
      createBrush({ id: 'b_wall_south', name: 'Perimeter_South', type: 'box', pos: [0, -1008, 128], size: [2560, 32, 256], material: 'sandstone_block' }),
      createBrush({ id: 'b_wall_west', name: 'Perimeter_West', type: 'box', pos: [-1264, 0, 128], size: [32, 1984, 256], material: 'sandstone_block' }),
      createBrush({ id: 'b_wall_east', name: 'Perimeter_East', type: 'box', pos: [1264, 0, 128], size: [32, 1984, 256], material: 'sandstone_block' }),
      createBrush({ id: 'b_mid_divider_a', name: 'Mid_Divider_North', type: 'box', pos: [0, 448, 96], size: [64, 512, 192], material: 'concrete_wall_bunker' }),
      createBrush({ id: 'b_mid_divider_b', name: 'Mid_Divider_South', type: 'box', pos: [0, -448, 96], size: [64, 512, 192], material: 'concrete_wall_bunker' }),
      createBrush({ id: 'b_site_a_plat', name: 'SiteA_Platform', type: 'box', pos: [640, 640, 32], size: [512, 448, 64], material: 'decal_bombsite_a' }),
      createBrush({ id: 'b_site_a_ramp', name: 'SiteA_Ramp', type: 'wedge', pos: [288, 640, 32], size: [192, 192, 64], material: 'concrete_floor_01' }),
      createBrush({ id: 'b_site_a_crate', name: 'SiteA_Default_Crate', type: 'box', pos: [672, 640, 96], size: [64, 64, 64], material: 'wood_crate_01' }),
      createBrush({ id: 'b_site_b_plat', name: 'SiteB_Platform', type: 'box', pos: [640, -640, 16], size: [448, 448, 32], material: 'decal_bombsite_b' }),
      createBrush({ id: 'b_site_b_crate', name: 'SiteB_Double_Crate', type: 'box', pos: [640, -608, 80], size: [96, 64, 96], material: 'metal_crate_olive' }),
      createBrush({ id: 'b_mid_stairs', name: 'Mid_Catwalk_Stairs', type: 'stairs', pos: [-256, 192, 32], size: [192, 128, 64], material: 'concrete_floor_01', params: { steps: 8 } })
    ];

    const spawns = generate5v5Spawns(null, {
      tCenter: [-960, 0, 36],
      ctCenter: [960, 0, 36],
      spacing: 80
    });

    const entities = spawns.concat([
      createEntity({ id: 'e_buy_t', classname: 'func_buyzone', name: 'buyzone_t', pos: [-960, 0, 80], size: [384, 512, 160], properties: { TeamNum: '2' } }),
      createEntity({ id: 'e_buy_ct', classname: 'func_buyzone', name: 'buyzone_ct', pos: [960, 0, 80], size: [384, 512, 160], properties: { TeamNum: '3' } }),
      createEntity({ id: 'e_bomb_a', classname: 'func_bomb_target', name: 'bombsite_a', pos: [640, 640, 128], size: [384, 320, 128], properties: { site_label: 'A' } }),
      createEntity({ id: 'e_bomb_b', classname: 'func_bomb_target', name: 'bombsite_b', pos: [640, -640, 96], size: [352, 352, 128], properties: { site_label: 'B' } }),
      createEntity({ id: 'e_sun', classname: 'light_environment', name: 'sun_env', pos: [0, 0, 320], rot: [-55, 135, 0] }),
      createEntity({ id: 'e_omni_mid', classname: 'light_omni2', name: 'light_mid', pos: [0, 0, 192], properties: { color: '255 235 200', lumens: '1600', range: '640' } }),
      createEntity({ id: 'e_sky', classname: 'env_sky', name: 'sky_controller', pos: [0, 64, 320] }),
      createEntity({ id: 'e_cubemap_mid', classname: 'env_cubemap_box', name: 'cubemap_mid', pos: [0, 0, 128], size: [512, 512, 256] })
    ]);

    return normalizeMap({
      meta: {
        name: 'de_competitive_5v5',
        author: 'CS2MapStudio',
        version: '1.0',
        gameMode: 'defusal',
        gridSize: 16
      },
      world: {
        skyname: 'sky_csgo_cloudy01',
        ambientColor: '#8fa4bf',
        sunPitch: -55,
        sunYaw: 135,
        sunColor: '#fff1d6',
        sunIntensity: 3.2,
        fogEnabled: false,
        fogDensity: 0.0002
      },
      brushes,
      entities
    });
  }

  const OFFLINE_TEMPLATES = [
    { id: 'de_competitive_5v5', name: 'Competitive 5v5 Defusal (3-Lane)', gameMode: 'defusal', description: 'Classic 3-lane CS2 defusal layout with Mid doors, A ramp/site, B site, 5v5 spawns & buyzones.' },
    { id: 'de_wingman_2v2', name: 'Wingman 2v2 Single-Site Arena', gameMode: 'wingman', description: 'Compact single-bombsite tactical Wingman layout with vertical catwalk & stairs.' },
    { id: 'aim_duel_1v1', name: 'Aim Duel 1v1 Head-Glitch Arena', gameMode: 'aim', description: 'Symmetrical aim_ warmup & duel arena with crates, bridge, and AK-47 / M4A1-S / AWP pickups.' },
    { id: 'surf_ramp_arena', name: 'Surf Wedge Ramp Course', gameMode: 'surf', description: 'Smooth wedge surf ramps with spawn deck, finish platform, and trigger_teleport respawn loop.' },
    { id: 'ze_holdout_bunker', name: 'Zombie Escape Holdout Bunker', gameMode: 'ze', description: 'Holdout bridge & blast door func_door wired to trigger_multiple countdown Entity I/O.' }
  ];

  const CS2Tools = {
    GRID_SIZES,
    BRUSH_TYPES,
    CLIP_TYPES,
    DEFAULT_UV,
    DEFAULT_PARAMS,
    ENTITY_CATEGORIES,
    ENTITY_CATALOG,
    ENTITY_BY_CLASS,
    OFFLINE_TEMPLATES,
    CommandStack,
    uid,
    deepClone,
    snap,
    snapVec3,
    getEntityDef,
    createBrush,
    createEntity,
    normalizeMap,
    brushToAABB,
    aabbToPosSize,
    aabbOverlaps,
    makeHollowRoom,
    subtractAABB,
    clipBrushByPlane,
    generate5v5Spawns,
    validateClientMap,
    decomposeBrushSolids,
    exportClientVMF,
    exportClientOBJ,
    exportClientMTL,
    exportClientCFG,
    createStarterMap
  };

  root.CS2Tools = CS2Tools;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CS2Tools;
  }
})(typeof window !== 'undefined' ? window : globalThis);
