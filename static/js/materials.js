/**
 * CS2 Map Studio Lite — Procedural Material & Texture Engine
 * Exposes window.CS2Materials with 26 authentic CS2 / Source 2 Hammer materials
 * and cached procedural tileable <canvas> texture generators.
 */
(function (root) {
  'use strict';

  function hexToRgbNorm(hex) {
    const clean = String(hex || '#808080').replace('#', '');
    const full = clean.length === 3
      ? clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2]
      : clean.padEnd(6, '8');
    const num = parseInt(full, 16);
    return [
      ((num >> 16) & 255) / 255,
      ((num >> 8) & 255) / 255,
      (num & 255) / 255
    ];
  }

  const CATEGORIES = [
    'All',
    'Dev',
    'Concrete',
    'Brick',
    'Metal',
    'Wood',
    'Nature',
    'Special'
  ];

  const RAW_CATALOG = [
    // --- Dev ---
    {
      id: 'dev_measuregeneric01',
      name: 'Orange Dev Grid',
      category: 'Dev',
      color: '#d97706',
      accent: '#fff7ed',
      roughness: 0.65,
      metallic: 0.05,
      opacity: 1.0,
      pattern: 'dev_grid',
      stamp: 'DEV 128',
      vmat: 'materials/dev/dev_measuregeneric01.vmat'
    },
    {
      id: 'dev_measuregeneric01b',
      name: 'Gray Dev Grid',
      category: 'Dev',
      color: '#525b66',
      accent: '#cbd5e1',
      roughness: 0.7,
      metallic: 0.05,
      opacity: 1.0,
      pattern: 'dev_grid',
      stamp: 'GRID 64',
      vmat: 'materials/dev/dev_measuregeneric01b.vmat'
    },
    {
      id: 'dev_measurewall01a',
      name: 'Blue Dev Wall Grid',
      category: 'Dev',
      color: '#2563eb',
      accent: '#dbeafe',
      roughness: 0.65,
      metallic: 0.05,
      opacity: 1.0,
      pattern: 'dev_grid',
      stamp: 'WALL 128',
      vmat: 'materials/dev/dev_measurewall01a.vmat'
    },
    {
      id: 'dev_reflectivity_30',
      name: 'Dev Reflectivity 30%',
      category: 'Dev',
      color: '#6b7280',
      accent: '#e5e7eb',
      roughness: 0.6,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'dev_grid',
      stamp: 'REFL 30%',
      vmat: 'materials/dev/reflectivity_30.vmat'
    },

    // --- Concrete ---
    {
      id: 'concrete_floor_01',
      name: 'Industrial Concrete Floor',
      category: 'Concrete',
      color: '#7c838c',
      accent: '#596069',
      roughness: 0.85,
      metallic: 0.02,
      opacity: 1.0,
      pattern: 'concrete_slab',
      vmat: 'materials/concrete/concrete_floor_01.vmat'
    },
    {
      id: 'concrete_wall_bunker',
      name: 'Bunker Poured Concrete',
      category: 'Concrete',
      color: '#687078',
      accent: '#4a5058',
      roughness: 0.88,
      metallic: 0.04,
      opacity: 1.0,
      pattern: 'bunker_formwork',
      vmat: 'materials/concrete/concrete_wall_bunker.vmat'
    },
    {
      id: 'plaster_wall_cream',
      name: 'Cream Stucco Plaster',
      category: 'Concrete',
      color: '#d8ccb8',
      accent: '#baa98e',
      roughness: 0.78,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'plaster',
      vmat: 'materials/plaster/plaster_wall_cream.vmat'
    },
    {
      id: 'tile_floor_white',
      name: 'Metro Ceramic Tile',
      category: 'Concrete',
      color: '#d6dde3',
      accent: '#8c99a6',
      roughness: 0.32,
      metallic: 0.06,
      opacity: 1.0,
      pattern: 'ceramic_tile',
      vmat: 'materials/tile/tile_floor_white.vmat'
    },
    {
      id: 'asphalt_road',
      name: 'Overpass Asphalt Road',
      category: 'Concrete',
      color: '#373b42',
      accent: '#eab308',
      roughness: 0.92,
      metallic: 0.02,
      opacity: 1.0,
      pattern: 'asphalt',
      vmat: 'materials/concrete/asphalt_road_01.vmat'
    },

    // --- Brick ---
    {
      id: 'brick_ext_red_01',
      name: 'Red Industrial Brick',
      category: 'Brick',
      color: '#9a3b2e',
      accent: '#cbbba8',
      roughness: 0.86,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'brick',
      vmat: 'materials/brick/brick_ext_red_01.vmat'
    },
    {
      id: 'sandstone_block',
      name: 'Dust2 Sandstone Ashlar',
      category: 'Brick',
      color: '#ccb083',
      accent: '#987c52',
      roughness: 0.84,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'sandstone',
      vmat: 'materials/stone/sandstone_block_01.vmat'
    },
    {
      id: 'cobble_stone_01',
      name: 'Cobblestone Courtyard',
      category: 'Brick',
      color: '#73767a',
      accent: '#484b4f',
      roughness: 0.89,
      metallic: 0.02,
      opacity: 1.0,
      pattern: 'cobble',
      vmat: 'materials/stone/cobble_stone_01.vmat'
    },

    // --- Metal ---
    {
      id: 'metal_grate_01',
      name: 'Catwalk Diamond Grate',
      category: 'Metal',
      color: '#5f6b78',
      accent: '#94a3b8',
      roughness: 0.42,
      metallic: 0.82,
      opacity: 1.0,
      pattern: 'diamond_plate',
      vmat: 'materials/metal/metal_grate_01.vmat'
    },
    {
      id: 'metal_crate_olive',
      name: 'Tactical Military Crate',
      category: 'Metal',
      color: '#4f5d3a',
      accent: '#829460',
      roughness: 0.55,
      metallic: 0.65,
      opacity: 1.0,
      pattern: 'metal_crate',
      vmat: 'materials/metal/metal_crate_olive.vmat'
    },
    {
      id: 'metal_trim_dark',
      name: 'Anodized Steel Trim',
      category: 'Metal',
      color: '#2c333d',
      accent: '#596575',
      roughness: 0.36,
      metallic: 0.88,
      opacity: 1.0,
      pattern: 'metal_trim',
      vmat: 'materials/metal/metal_trim_dark.vmat'
    },

    // --- Wood ---
    {
      id: 'wood_crate_01',
      name: 'Shipping Wood Crate',
      category: 'Wood',
      color: '#a47443',
      accent: '#6b4722',
      roughness: 0.8,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'wood_crate',
      vmat: 'materials/wood/wood_crate_01.vmat'
    },
    {
      id: 'wood_planks_floor',
      name: 'Hardwood Floor Planks',
      category: 'Wood',
      color: '#8c5e35',
      accent: '#56371b',
      roughness: 0.68,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'wood_planks',
      vmat: 'materials/wood/wood_planks_floor.vmat'
    },

    // --- Nature ---
    {
      id: 'sand_dust2_ground',
      name: 'Dust2 Packed Sand',
      category: 'Nature',
      color: '#d8be94',
      accent: '#b89a6c',
      roughness: 0.94,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'sand',
      vmat: 'materials/nature/sand_dust2_ground.vmat'
    },
    {
      id: 'grass_park_01',
      name: 'Park Turf Grass',
      category: 'Nature',
      color: '#4c7c38',
      accent: '#6da352',
      roughness: 0.92,
      metallic: 0.0,
      opacity: 1.0,
      pattern: 'grass',
      vmat: 'materials/nature/grass_park_01.vmat'
    },
    {
      id: 'water_canal',
      name: 'Canal Water Surface',
      category: 'Nature',
      color: '#1d6f8a',
      accent: '#67d4f0',
      roughness: 0.14,
      metallic: 0.1,
      opacity: 0.66,
      translucent: true,
      pattern: 'water',
      vmat: 'materials/water/water_canal.vmat'
    },

    // --- Special / Tools ---
    {
      id: 'glass_window_blue',
      name: 'Architectural Tinted Glass',
      category: 'Special',
      color: '#60a5fa',
      accent: '#e0f2fe',
      roughness: 0.08,
      metallic: 0.15,
      opacity: 0.42,
      translucent: true,
      pattern: 'glass',
      vmat: 'materials/glass/glass_window_blue.vmat'
    },
    {
      id: 'toolsclip',
      name: 'Player Clip (Tools)',
      category: 'Special',
      color: '#be185d',
      accent: '#fbcfe8',
      roughness: 0.5,
      metallic: 0.0,
      opacity: 0.44,
      translucent: true,
      clipType: 'clip',
      pattern: 'tool_stencil',
      stamp: 'CLIP',
      vmat: 'materials/tools/toolsclip.vmat'
    },
    {
      id: 'toolstrigger',
      name: 'Trigger Volume (Tools)',
      category: 'Special',
      color: '#ea580c',
      accent: '#ffedd5',
      roughness: 0.5,
      metallic: 0.0,
      opacity: 0.40,
      translucent: true,
      clipType: 'trigger',
      pattern: 'tool_stencil',
      stamp: 'TRIGGER',
      vmat: 'materials/tools/toolstrigger.vmat'
    },
    {
      id: 'toolsskybox',
      name: '2D Skybox Volume (Tools)',
      category: 'Special',
      color: '#0284c7',
      accent: '#e0f2fe',
      roughness: 0.5,
      metallic: 0.0,
      opacity: 0.72,
      translucent: true,
      pattern: 'tool_stencil',
      stamp: 'SKY',
      vmat: 'materials/tools/toolsskybox.vmat'
    },
    {
      id: 'decal_bombsite_a',
      name: 'Bombsite A Stencil',
      category: 'Special',
      color: '#475569',
      accent: '#ef4444',
      roughness: 0.72,
      metallic: 0.1,
      opacity: 1.0,
      pattern: 'bombsite',
      stamp: 'SITE A',
      vmat: 'materials/decals/bombsite_a.vmat'
    },
    {
      id: 'decal_bombsite_b',
      name: 'Bombsite B Stencil',
      category: 'Special',
      color: '#475569',
      accent: '#f59e0b',
      roughness: 0.72,
      metallic: 0.1,
      opacity: 1.0,
      pattern: 'bombsite',
      stamp: 'SITE B',
      vmat: 'materials/decals/bombsite_b.vmat'
    }
  ];

  const CATALOG = RAW_CATALOG.map((item) => {
    const opacity = typeof item.opacity === 'number' ? item.opacity : 1.0;
    const translucent = Boolean(item.translucent || opacity < 0.99);
    return Object.assign({}, item, {
      label: item.name,
      opacity,
      alpha: opacity,
      translucent,
      transparent: translucent,
      rgb: hexToRgbNorm(item.color)
    });
  });

  const BY_ID = Object.create(null);
  for (let i = 0; i < CATALOG.length; i += 1) {
    BY_ID[CATALOG[i].id] = CATALOG[i];
  }

  const FALLBACK_ID = 'dev_measuregeneric01b';
  const canvasCache = new Map();

  function getMaterial(id) {
    if (id && BY_ID[id]) return BY_ID[id];
    if (id && typeof id === 'string') {
      const normalized = id.toLowerCase().replace(/^materials\//, '').replace(/\.vmat$/, '');
      const base = normalized.split('/').pop();
      if (base && BY_ID[base]) return BY_ID[base];
    }
    return BY_ID[FALLBACK_ID] || CATALOG[0];
  }

  function listMaterials(category) {
    if (!category || category === 'All') return CATALOG.slice();
    return CATALOG.filter((m) => m.category === category);
  }

  // Deterministic LCG PRNG for consistent tileable procedural surface grain
  function createRng(seedStr) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < seedStr.length; i += 1) {
      h ^= seedStr.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
    return function next() {
      h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
      return h / 4294967296;
    };
  }

  function sprinkleSpeckles(ctx, size, rng, count, lightStyle, darkStyle) {
    for (let i = 0; i < count; i += 1) {
      const x = Math.floor(rng() * size);
      const y = Math.floor(rng() * size);
      const w = rng() > 0.75 ? 2 : 1;
      ctx.fillStyle = rng() > 0.5 ? lightStyle : darkStyle;
      ctx.fillRect(x, y, w, w);
    }
  }

  function drawDevGrid(ctx, size, mat) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);

    // Subtle 8x8 sub-grid
    const subStep = Math.max(8, Math.floor(size / 8));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let p = subStep; p < size; p += subStep) {
      ctx.moveTo(p + 0.5, 0);
      ctx.lineTo(p + 0.5, size);
      ctx.moveTo(0, p + 0.5);
      ctx.lineTo(size, p + 0.5);
    }
    ctx.stroke();

    // Major quarter lines
    const half = Math.floor(size / 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(half + 0.5, 0);
    ctx.lineTo(half + 0.5, size);
    ctx.moveTo(0, half + 0.5);
    ctx.lineTo(size, half + 0.5);
    ctx.stroke();

    // Outer Hammer tile border & ruler ticks
    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = Math.max(2, Math.round(size / 48));
    ctx.strokeRect(1, 1, size - 2, size - 2);

    const tickLen = Math.max(4, Math.round(size / 22));
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let p = subStep; p < size; p += subStep) {
      ctx.moveTo(p + 0.5, 1);
      ctx.lineTo(p + 0.5, 1 + tickLen);
      ctx.moveTo(1, p + 0.5);
      ctx.lineTo(1 + tickLen, p + 0.5);
    }
    ctx.stroke();

    // Center crosshair & Hammer measure label
    const ch = Math.max(5, Math.round(size / 16));
    ctx.beginPath();
    ctx.moveTo(half - ch, half + 0.5);
    ctx.lineTo(half + ch, half + 0.5);
    ctx.moveTo(half + 0.5, half - ch);
    ctx.lineTo(half + 0.5, half + ch);
    ctx.stroke();

    if (size >= 48) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.font = 'bold ' + Math.max(8, Math.round(size * 0.11)) + 'px monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(mat.stamp || 'DEV', Math.round(size * 0.08), Math.round(size * 0.08));
    }
  }

  function drawConcreteSlab(ctx, size, mat, rng) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 3.5), 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.12)');

    // Expansion seams
    const half = Math.floor(size / 2);
    ctx.strokeStyle = 'rgba(20, 24, 30, 0.42)';
    ctx.lineWidth = Math.max(1, Math.round(size / 64));
    ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
    ctx.beginPath();
    ctx.moveTo(half + 0.5, 0);
    ctx.lineTo(half + 0.5, size);
    ctx.moveTo(0, half + 0.5);
    ctx.lineTo(size, half + 0.5);
    ctx.stroke();
  }

  function drawBunkerFormwork(ctx, size, mat, rng) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 4), 'rgba(255,255,255,0.07)', 'rgba(0,0,0,0.14)');

    const rows = 4;
    const rowH = size / rows;
    ctx.strokeStyle = 'rgba(15, 18, 22, 0.45)';
    ctx.lineWidth = 1.5;
    for (let r = 0; r < rows; r += 1) {
      const y = Math.round(r * rowH) + 0.5;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();

      // Formwork tie-rod holes
      const holeR = Math.max(1.5, size / 44);
      const cy = r * rowH + rowH * 0.5;
      [size * 0.2, size * 0.8].forEach((cx) => {
        ctx.fillStyle = 'rgba(18, 20, 24, 0.6)';
        ctx.beginPath();
        ctx.arc(cx, cy, holeR, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  function drawPlaster(ctx, size, mat, rng) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 3.2), 'rgba(255,255,255,0.14)', 'rgba(90,70,45,0.10)');
  }

  function drawCeramicTile(ctx, size, mat) {
    ctx.fillStyle = mat.accent; // Grout
    ctx.fillRect(0, 0, size, size);
    const cells = 4;
    const cell = size / cells;
    const pad = Math.max(1, Math.round(size / 64));
    for (let gy = 0; gy < cells; gy += 1) {
      for (let gx = 0; gx < cells; gx += 1) {
        ctx.fillStyle = (gx + gy) % 2 === 0 ? mat.color : '#cad3dc';
        ctx.fillRect(gx * cell + pad, gy * cell + pad, cell - pad * 2, cell - pad * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.32)';
        ctx.fillRect(gx * cell + pad, gy * cell + pad, cell - pad * 2, Math.max(1, pad));
      }
    }
  }

  function drawAsphalt(ctx, size, mat, rng) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 6), 'rgba(255,255,255,0.12)', 'rgba(0,0,0,0.25)');
    // Subtle dashed lane edge stripe
    ctx.fillStyle = 'rgba(234, 179, 8, 0.72)';
    const stripeW = Math.max(3, Math.round(size * 0.06));
    ctx.fillRect(Math.round(size * 0.47), Math.round(size * 0.12), stripeW, Math.round(size * 0.32));
    ctx.fillRect(Math.round(size * 0.47), Math.round(size * 0.60), stripeW, Math.round(size * 0.28));
  }

  function drawBrick(ctx, size, mat, rng) {
    ctx.fillStyle = mat.accent; // Mortar
    ctx.fillRect(0, 0, size, size);
    const rows = 8;
    const cols = 4;
    const rowH = size / rows;
    const colW = size / cols;
    const mortar = Math.max(1, Math.round(size / 64));
    const shades = [mat.color, '#883226', '#ad4536', '#7d2d22'];

    for (let r = 0; r < rows; r += 1) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const x = Math.round(c * colW + offset);
        const y = Math.round(r * rowH);
        ctx.fillStyle = shades[Math.floor(rng() * shades.length)];
        ctx.fillRect(x + mortar, y + mortar, Math.ceil(colW - mortar * 2), Math.ceil(rowH - mortar * 2));
      }
    }
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 2), 'rgba(255,255,255,0.08)', 'rgba(0,0,0,0.15)');
  }

  function drawSandstone(ctx, size, mat, rng) {
    ctx.fillStyle = mat.accent;
    ctx.fillRect(0, 0, size, size);
    const rows = 4;
    const cols = 2;
    const rowH = size / rows;
    const colW = size / cols;
    const joint = Math.max(1, Math.round(size / 48));
    const tones = [mat.color, '#d6bc92', '#c3a476', '#cfb386'];

    for (let r = 0; r < rows; r += 1) {
      const offset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const x = Math.round(c * colW + offset);
        const y = Math.round(r * rowH);
        ctx.fillStyle = tones[Math.floor(rng() * tones.length)];
        ctx.fillRect(x + joint, y + joint, Math.ceil(colW - joint * 2), Math.ceil(rowH - joint * 2));
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.strokeRect(x + joint + 0.5, y + joint + 0.5, Math.ceil(colW - joint * 2) - 1, Math.ceil(rowH - joint * 2) - 1);
      }
    }
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 2.5), 'rgba(255,255,255,0.1)', 'rgba(90,65,35,0.12)');
  }

  function drawCobble(ctx, size, mat, rng) {
    ctx.fillStyle = mat.accent;
    ctx.fillRect(0, 0, size, size);
    const rows = 6;
    const cols = 6;
    const cw = size / cols;
    const ch = size / rows;
    const tones = ['#6c7075', '#7c8085', '#5e6268', '#85898f'];
    for (let r = 0; r < rows; r += 1) {
      const shift = (r % 2) * (cw * 0.5);
      for (let c = -1; c <= cols; c += 1) {
        const x = c * cw + shift + 1.5;
        const y = r * ch + 1.5;
        ctx.fillStyle = tones[Math.floor(rng() * tones.length)];
        ctx.beginPath();
        ctx.roundRect
          ? ctx.roundRect(x, y, cw - 3, ch - 3, Math.max(2, cw * 0.22))
          : ctx.rect(x, y, cw - 3, ch - 3);
        ctx.fill();
      }
    }
  }

  function drawDiamondPlate(ctx, size, mat) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    const step = Math.max(12, Math.floor(size / 6));
    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = Math.max(1.5, size / 48);

    for (let y = 0; y < size; y += step) {
      for (let x = 0; x < size; x += step) {
        const cx = x + step * 0.5;
        const cy = y + step * 0.5;
        const d = step * 0.26;
        ctx.beginPath();
        if (((x / step + y / step) | 0) % 2 === 0) {
          ctx.moveTo(cx - d, cy - d);
          ctx.lineTo(cx + d, cy + d);
        } else {
          ctx.moveTo(cx + d, cy - d);
          ctx.lineTo(cx - d, cy + d);
        }
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
  }

  function drawMetalCrate(ctx, size, mat) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    const pad = Math.round(size * 0.12);

    // Corrugated horizontal ribs
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = Math.max(1, size / 40);
    for (let y = pad * 1.4; y < size - pad * 1.2; y += Math.max(6, size / 10)) {
      ctx.beginPath();
      ctx.moveTo(pad, y);
      ctx.lineTo(size - pad, y);
      ctx.stroke();
    }

    // Heavy frame border + corner bolts
    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = Math.max(2, Math.round(size * 0.08));
    ctx.strokeRect(pad * 0.5, pad * 0.5, size - pad, size - pad);

    ctx.fillStyle = '#d9f99d';
    if (size >= 48) {
      ctx.font = 'bold ' + Math.max(8, Math.round(size * 0.1)) + 'px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('CS-TAC', size * 0.5, size * 0.5);
    }
  }

  function drawMetalTrim(ctx, size, mat) {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, '#404a57');
    grad.addColorStop(0.5, mat.color);
    grad.addColorStop(1, '#1c2128');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = Math.max(1, size / 32);
    ctx.beginPath();
    ctx.moveTo(0, size * 0.2);
    ctx.lineTo(size, size * 0.2);
    ctx.moveTo(0, size * 0.8);
    ctx.lineTo(size, size * 0.8);
    ctx.stroke();
  }

  function drawWoodPlanks(ctx, size, mat, rng) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    const planks = 4;
    const ph = size / planks;
    const shades = ['#96653a', '#865830', '#9f6d40', '#7c502a'];

    for (let p = 0; p < planks; p += 1) {
      const y = p * ph;
      ctx.fillStyle = shades[p % shades.length];
      ctx.fillRect(0, y, size, ph);

      // Wood grain streaks
      ctx.strokeStyle = 'rgba(55, 30, 10, 0.22)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 5; g += 1) {
        const gy = y + (g + 0.5) * (ph / 5);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.bezierCurveTo(size * 0.33, gy + (rng() - 0.5) * 4, size * 0.66, gy + (rng() - 0.5) * 4, size, gy);
        ctx.stroke();
      }

      // Plank seam + butt joint
      ctx.strokeStyle = mat.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(size, y + 0.5);
      const jointX = Math.round(((p * 0.37 + 0.25) % 1) * size) + 0.5;
      ctx.moveTo(jointX, y);
      ctx.lineTo(jointX, y + ph);
      ctx.stroke();
    }
  }

  function drawWoodCrate(ctx, size, mat, rng) {
    drawWoodPlanks(ctx, size, mat, rng);
    const frame = Math.max(4, Math.round(size * 0.11));

    // Diagonal cross brace
    ctx.strokeStyle = '#b98550';
    ctx.lineWidth = frame;
    ctx.beginPath();
    ctx.moveTo(frame * 0.6, frame * 0.6);
    ctx.lineTo(size - frame * 0.6, size - frame * 0.6);
    ctx.moveTo(size - frame * 0.6, frame * 0.6);
    ctx.lineTo(frame * 0.6, size - frame * 0.6);
    ctx.stroke();

    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(frame, frame, size - frame * 2, size - frame * 2);

    // Outer wood frame
    ctx.strokeStyle = '#b5804b';
    ctx.lineWidth = frame;
    ctx.strokeRect(frame * 0.5, frame * 0.5, size - frame, size - frame);
    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(1, 1, size - 2, size - 2);
  }

  function drawSand(ctx, size, mat, rng) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    // Wind ripples
    ctx.strokeStyle = 'rgba(155, 120, 72, 0.24)';
    ctx.lineWidth = Math.max(1, size / 32);
    const waves = 6;
    for (let i = 0; i < waves; i += 1) {
      const y = (i + 0.5) * (size / waves);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.quadraticCurveTo(size * 0.25, y - 4, size * 0.5, y);
      ctx.quadraticCurveTo(size * 0.75, y + 4, size, y);
      ctx.stroke();
    }
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 4), 'rgba(255,248,230,0.16)', 'rgba(120,90,45,0.14)');
  }

  function drawGrass(ctx, size, mat, rng) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    sprinkleSpeckles(ctx, size, rng, Math.round(size * 5), 'rgba(140,210,95,0.25)', 'rgba(30,65,20,0.25)');
    ctx.strokeStyle = 'rgba(163, 230, 110, 0.32)';
    ctx.lineWidth = 1;
    const blades = Math.round(size * 1.1);
    for (let i = 0; i < blades; i += 1) {
      const x = rng() * size;
      const y = rng() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rng() - 0.5) * 4, y - 3 - rng() * 4);
      ctx.stroke();
    }
  }

  function drawWater(ctx, size, mat) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(165, 243, 252, 0.34)';
    ctx.lineWidth = Math.max(1.2, size / 48);
    const rows = 5;
    for (let r = 0; r < rows; r += 1) {
      const y = (r + 0.5) * (size / rows);
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const wy = y + Math.sin((x / size) * Math.PI * 4 + r) * (size * 0.03);
        if (x === 0) ctx.moveTo(x, wy);
        else ctx.lineTo(x, wy);
      }
      ctx.stroke();
    }
  }

  function drawGlass(ctx, size, mat) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.52)';
    ctx.lineWidth = Math.max(2, size / 24);
    ctx.beginPath();
    ctx.moveTo(size * 0.15, size * 0.85);
    ctx.lineTo(size * 0.85, size * 0.15);
    ctx.moveTo(size * 0.45, size * 0.90);
    ctx.lineTo(size * 0.90, size * 0.45);
    ctx.stroke();
    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, size - 2, size - 2);
  }

  function drawToolStencil(ctx, size, mat) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);

    // Diagonal Hammer tool stripes
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = Math.max(3, Math.round(size / 16));
    const step = Math.max(16, Math.round(size / 4));
    ctx.beginPath();
    for (let d = -size; d < size * 2; d += step) {
      ctx.moveTo(d, 0);
      ctx.lineTo(d + size, size);
    }
    ctx.stroke();

    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = Math.max(2, Math.round(size / 40));
    ctx.strokeRect(1, 1, size - 2, size - 2);

    if (size >= 36) {
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold ' + Math.max(9, Math.round(size * 0.17)) + 'px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mat.stamp || 'TOOL', size * 0.5, size * 0.5);
    }
  }

  function drawBombsiteStencil(ctx, size, mat) {
    ctx.fillStyle = mat.color;
    ctx.fillRect(0, 0, size, size);

    // Hazard border stripes
    const border = Math.max(5, Math.round(size * 0.1));
    ctx.strokeStyle = mat.accent;
    ctx.lineWidth = border;
    ctx.strokeRect(border * 0.5, border * 0.5, size - border, size - border);

    // Crosshairs + bold SITE A / SITE B spray stencil
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(size * 0.5, border);
    ctx.lineTo(size * 0.5, size - border);
    ctx.moveTo(border, size * 0.5);
    ctx.lineTo(size - border, size * 0.5);
    ctx.stroke();

    if (size >= 36) {
      ctx.fillStyle = mat.accent;
      ctx.font = '900 ' + Math.max(10, Math.round(size * 0.20)) + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(mat.stamp || 'SITE', size * 0.5, size * 0.5);
    }
  }

  function getTextureCanvas(id, size) {
    const texSize = Math.max(16, Number(size) || 128);
    if (typeof document === 'undefined') return null;

    const mat = getMaterial(id);
    const cacheKey = mat.id + '@' + texSize;
    if (canvasCache.has(cacheKey)) {
      return canvasCache.get(cacheKey);
    }

    const canvas = document.createElement('canvas');
    canvas.width = texSize;
    canvas.height = texSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const rng = createRng(mat.id);
    switch (mat.pattern) {
      case 'dev_grid':
        drawDevGrid(ctx, texSize, mat);
        break;
      case 'concrete_slab':
        drawConcreteSlab(ctx, texSize, mat, rng);
        break;
      case 'bunker_formwork':
        drawBunkerFormwork(ctx, texSize, mat, rng);
        break;
      case 'plaster':
        drawPlaster(ctx, texSize, mat, rng);
        break;
      case 'ceramic_tile':
        drawCeramicTile(ctx, texSize, mat);
        break;
      case 'asphalt':
        drawAsphalt(ctx, texSize, mat, rng);
        break;
      case 'brick':
        drawBrick(ctx, texSize, mat, rng);
        break;
      case 'sandstone':
        drawSandstone(ctx, texSize, mat, rng);
        break;
      case 'cobble':
        drawCobble(ctx, texSize, mat, rng);
        break;
      case 'diamond_plate':
        drawDiamondPlate(ctx, texSize, mat);
        break;
      case 'metal_crate':
        drawMetalCrate(ctx, texSize, mat);
        break;
      case 'metal_trim':
        drawMetalTrim(ctx, texSize, mat);
        break;
      case 'wood_crate':
        drawWoodCrate(ctx, texSize, mat, rng);
        break;
      case 'wood_planks':
        drawWoodPlanks(ctx, texSize, mat, rng);
        break;
      case 'sand':
        drawSand(ctx, texSize, mat, rng);
        break;
      case 'grass':
        drawGrass(ctx, texSize, mat, rng);
        break;
      case 'water':
        drawWater(ctx, texSize, mat);
        break;
      case 'glass':
        drawGlass(ctx, texSize, mat);
        break;
      case 'tool_stencil':
        drawToolStencil(ctx, texSize, mat);
        break;
      case 'bombsite':
        drawBombsiteStencil(ctx, texSize, mat);
        break;
      default:
        drawDevGrid(ctx, texSize, mat);
        break;
    }

    canvasCache.set(cacheKey, canvas);
    return canvas;
  }

  function clearCache() {
    canvasCache.clear();
  }

  const CS2Materials = {
    CATALOG,
    CATEGORIES,
    BY_ID,
    FALLBACK_ID,
    getMaterial,
    listMaterials,
    getMaterialsByCategory: listMaterials,
    getTextureCanvas,
    clearCache
  };

  root.CS2Materials = CS2Materials;
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = CS2Materials;
  }
})(typeof window !== 'undefined' ? window : globalThis);
