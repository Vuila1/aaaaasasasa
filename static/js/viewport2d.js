/* ==========================================================================
   CS2 Map Studio Lite — 2D Orthographic Hammer CAD Viewports (Z-Up)
   Axis Modes:
     'top'   -> Horizontal = +X (East),  Vertical = +Y Up on screen (V = -Y)
     'front' -> Horizontal = +X (East),  Vertical = +Z Up on screen (V = -Z)
     'side'  -> Horizontal = +Y (North), Vertical = +Z Up on screen (V = -Z)
   Supports Select/Move/8-Handle Resize, Block/Wedge/Stairs/Arch/Cylinder Draw,
   Entity Placement, 2-Point Clip Plane, and Hammer Unit / Player Scale Ruler.
   ========================================================================== */
(function () {
  'use strict';

  const DEG2RAD = Math.PI / 180;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function snap(v, grid) {
    if (!grid || grid <= 0) return v;
    return Math.round(v / grid) * grid;
  }

  // Dual Array + {x,y,z} point so both p[0..2] and p.x/.y/.z consumers work seamlessly
  function makePoint3(x, y, z) {
    const pt = [x, y, z];
    pt.x = x;
    pt.y = y;
    pt.z = z;
    return pt;
  }

  const AXIS_CONFIG = {
    top:   { h: 0, v: 1, d: 2, hLabel: 'X', vLabel: 'Y', hColor: '#ef4444', vColor: '#22c55e' },
    front: { h: 0, v: 2, d: 1, hLabel: 'X', vLabel: 'Z', hColor: '#ef4444', vColor: '#3b82f6' },
    side:  { h: 1, v: 2, d: 0, hLabel: 'Y', vLabel: 'Z', hColor: '#22c55e', vColor: '#3b82f6' }
  };

  const BRUSH_DRAW_TOOLS = new Set(['block', 'box', 'wedge', 'stairs', 'arch', 'cylinder']);

  class CS2Viewport2D {
    constructor(canvasEl, axisMode, callbacks) {
      if (typeof canvasEl === 'string') {
        canvasEl = document.querySelector(canvasEl);
      }
      this.canvas = canvasEl;
      this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
      this.axisMode = AXIS_CONFIG[axisMode] ? axisMode : 'top';
      this.axes = AXIS_CONFIG[this.axisMode];
      this.callbacks = callbacks || {};

      // State
      this.map = { meta: { gridSize: 16 }, world: {}, brushes: [], entities: [] };
      this.selectedIds = new Set();
      this.gridSize = 16;
      this.tool = 'select';

      // Camera: panH/panV in Hammer world units, zoom in CSS pixels per Hammer unit
      this.panH = 0;
      this.panV = this.axisMode === 'top' ? 0 : 64;
      this.zoom = 0.28;

      this.cssWidth = 320;
      this.cssHeight = 240;
      this.dpr = 1;

      // Interaction state
      this.spaceDown = false;
      this.hoverWorld = [0, 0, 0];
      this.drag = null;
      this.measureLine = null;
      this.clipLine = null;
      this.lastClickCycle = { x: -999, y: -999, index: 0 };
      this.renderQueued = false;

      if (this.canvas) {
        this.canvas.tabIndex = 0;
        this._bindEvents();
        this.resize();
      }
    }

    /* -------------------- Coordinate Conversions -------------------- */

    worldToScreen(hVal, vVal) {
      return [
        this.cssWidth * 0.5 + (hVal - this.panH) * this.zoom,
        this.cssHeight * 0.5 - (vVal - this.panV) * this.zoom
      ];
    }

    screenToWorld(sx, sy) {
      return [
        this.panH + (sx - this.cssWidth * 0.5) / this.zoom,
        this.panV - (sy - this.cssHeight * 0.5) / this.zoom
      ];
    }

    _composeVec3(hVal, vVal, dVal) {
      const out = [0, 0, 0];
      out[this.axes.h] = hVal;
      out[this.axes.v] = vVal;
      out[this.axes.d] = dVal;
      return out;
    }

    _getReferenceDepth() {
      // Use primary selected object's 3rd-axis coordinate if available (Hammer convention)
      const sel = this._getSelectedItems();
      if (sel.length > 0) {
        const p = sel[sel.length - 1].obj.pos || [0, 0, 0];
        return p[this.axes.d] || 0;
      }
      return 0;
    }

    _findFloorTopUnderXY(wx, wy) {
      const brushes = (this.map && Array.isArray(this.map.brushes)) ? this.map.brushes : [];
      let bestTop = null;
      for (const b of brushes) {
        if (!b || b.hidden || b.visible === false) continue;
        if ((b.clipType || 'solid') !== 'solid') continue;
        const p = b.pos || [0, 0, 0];
        const s = b.size || [64, 64, 64];
        if (
          wx >= p[0] - s[0] * 0.5 && wx <= p[0] + s[0] * 0.5 &&
          wy >= p[1] - s[1] * 0.5 && wy <= p[1] + s[1] * 0.5
        ) {
          const topZ = p[2] + s[2] * 0.5;
          if (topZ <= 256 && (bestTop === null || topZ > bestTop)) {
            bestTop = topZ;
          }
        }
      }
      return bestTop !== null ? bestTop : 0;
    }

    /* -------------------- Public API -------------------- */

    setMap(mapData) {
      this.map = mapData || { meta: { gridSize: 16 }, world: {}, brushes: [], entities: [] };
      if (this.map.meta && Number(this.map.meta.gridSize) > 0) {
        this.gridSize = Number(this.map.meta.gridSize);
      }
      this._requestRender();
    }

    setSelection(ids) {
      if (ids instanceof Set) this.selectedIds = new Set(ids);
      else if (Array.isArray(ids)) this.selectedIds = new Set(ids);
      else if (typeof ids === 'string' && ids) this.selectedIds = new Set([ids]);
      else this.selectedIds = new Set();
      this._requestRender();
    }

    setGridSize(n) {
      const g = Number(n);
      if (g > 0) {
        this.gridSize = g;
        this._requestRender();
      }
    }

    setTool(tool) {
      this.tool = tool || 'select';
      if (this.tool !== 'measure') this.measureLine = null;
      if (this.tool !== 'clip') this.clipLine = null;
      this._updateCursor();
      this._requestRender();
    }

    focusTarget(pos, size) {
      let p = pos;
      let s = size;
      if (pos && !Array.isArray(pos) && typeof pos === 'object') {
        p = pos.pos || [pos.x || 0, pos.y || 0, pos.z || 0];
        s = pos.size || [256, 256, 256];
      }
      if (!Array.isArray(p)) return;
      const sz = Array.isArray(s) ? s : [256, 256, 256];

      this.panH = p[this.axes.h] || 0;
      this.panV = p[this.axes.v] || 0;

      const spanH = Math.max((sz[this.axes.h] || 128) * 2.4, 384);
      const spanV = Math.max((sz[this.axes.v] || 128) * 2.4, 384);
      const fitZoom = Math.min(
        Math.max(this.cssWidth - 48, 120) / spanH,
        Math.max(this.cssHeight - 48, 120) / spanV
      );
      this.zoom = clamp(fitZoom, 0.025, 6.0);
      this._requestRender();
    }

    resize() {
      if (!this.canvas) return;
      const host = this.canvas.parentElement || this.canvas;
      const rect = host.getBoundingClientRect();
      this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
      this.cssWidth = Math.max(1, Math.floor(rect.width || 320));
      this.cssHeight = Math.max(1, Math.floor(rect.height || 240));

      const pw = Math.max(1, Math.floor(this.cssWidth * this.dpr));
      const ph = Math.max(1, Math.floor(this.cssHeight * this.dpr));
      if (this.canvas.width !== pw || this.canvas.height !== ph) {
        this.canvas.width = pw;
        this.canvas.height = ph;
      }
      this._requestRender();
    }

    render() {
      this._requestRender();
    }

    /* -------------------- Object Bounds & Selection Helpers -------------------- */

    _getEntitySize(ent) {
      if (Array.isArray(ent.size) && ent.size.length === 3) return ent.size;
      const cls = (ent.classname || '').toLowerCase();
      if (cls.includes('player_')) return [32, 32, 72];
      if (cls === 'func_bomb_target' || cls === 'func_buyzone') return [256, 256, 128];
      if (cls.startsWith('trigger_')) return [128, 128, 128];
      return [28, 28, 28];
    }

    _getObject2DBox(kind, obj) {
      const p = obj.pos || [0, 0, 0];
      const s = kind === 'brush' ? (obj.size || [64, 64, 64]) : this._getEntitySize(obj);
      const ch = p[this.axes.h];
      const cv = p[this.axes.v];
      let wh = Math.max(s[this.axes.h] || 16, 4);
      let wv = Math.max(s[this.axes.v] || 16, 4);

      // Account for Z-yaw rotation in Top view
      const rot = obj.rot || [0, 0, 0];
      if (this.axisMode === 'top' && rot[2] && Math.abs(rot[2] % 180) > 0.5) {
        const rad = rot[2] * DEG2RAD;
        const c = Math.abs(Math.cos(rad)), sn = Math.abs(Math.sin(rad));
        const rwh = wh * c + wv * sn;
        const rwv = wh * sn + wv * c;
        wh = rwh;
        wv = rwv;
      }

      return {
        minH: ch - wh * 0.5,
        maxH: ch + wh * 0.5,
        minV: cv - wv * 0.5,
        maxV: cv + wv * 0.5,
        ch,
        cv,
        wh,
        wv
      };
    }

    _getSelectedItems() {
      const out = [];
      if (!this.map || !this.selectedIds.size) return out;
      const brushes = Array.isArray(this.map.brushes) ? this.map.brushes : [];
      for (const b of brushes) {
        if (b && !b.hidden && b.visible !== false && this.selectedIds.has(b.id)) {
          out.push({ kind: 'brush', id: b.id, obj: b });
        }
      }
      const entities = Array.isArray(this.map.entities) ? this.map.entities : [];
      for (const e of entities) {
        if (e && !e.hidden && e.visible !== false && this.selectedIds.has(e.id)) {
          out.push({ kind: 'entity', id: e.id, obj: e });
        }
      }
      return out;
    }

    _getSelectionUnionBox() {
      const items = this._getSelectedItems();
      if (!items.length) return null;
      let minH = Infinity, maxH = -Infinity, minV = Infinity, maxV = -Infinity;
      for (const it of items) {
        const box = this._getObject2DBox(it.kind, it.obj);
        if (box.minH < minH) minH = box.minH;
        if (box.maxH > maxH) maxH = box.maxH;
        if (box.minV < minV) minV = box.minV;
        if (box.maxV > maxV) maxV = box.maxV;
      }
      return { minH, maxH, minV, maxV };
    }

    _getResizeHandles(box) {
      if (!box) return [];
      const [x0, y0] = this.worldToScreen(box.minH, box.maxV); // top-left
      const [x1, y1] = this.worldToScreen(box.maxH, box.minV); // bottom-right
      const xm = (x0 + x1) * 0.5;
      const ym = (y0 + y1) * 0.5;
      return [
        { id: 'nw', x: x0, y: y0, cursor: 'nwse-resize', hSide: -1, vSide:  1 },
        { id: 'n',  x: xm, y: y0, cursor: 'ns-resize',   hSide:  0, vSide:  1 },
        { id: 'ne', x: x1, y: y0, cursor: 'nesw-resize', hSide:  1, vSide:  1 },
        { id: 'e',  x: x1, y: ym, cursor: 'ew-resize',   hSide:  1, vSide:  0 },
        { id: 'se', x: x1, y: y1, cursor: 'nwse-resize', hSide:  1, vSide: -1 },
        { id: 's',  x: xm, y: y1, cursor: 'ns-resize',   hSide:  0, vSide: -1 },
        { id: 'sw', x: x0, y: y1, cursor: 'nesw-resize', hSide: -1, vSide: -1 },
        { id: 'w',  x: x0, y: ym, cursor: 'ew-resize',   hSide: -1, vSide:  0 }
      ];
    }

    _hitTestHandle(sx, sy) {
      const sel = this._getSelectedItems();
      if (sel.length !== 1) return null;
      const box = this._getObject2DBox(sel[0].kind, sel[0].obj);
      const handles = this._getResizeHandles(box);
      for (const h of handles) {
        if (Math.abs(sx - h.x) <= 6 && Math.abs(sy - h.y) <= 6) {
          return { handle: h, target: sel[0], box };
        }
      }
      return null;
    }

    _hitTestObjects(sx, sy) {
      const [wh, wv] = this.screenToWorld(sx, sy);
      const padWorld = 5 / this.zoom;
      const hits = [];

      const entities = (this.map && Array.isArray(this.map.entities)) ? this.map.entities : [];
      for (let i = entities.length - 1; i >= 0; i--) {
        const e = entities[i];
        if (!e || e.hidden || e.visible === false) continue;
        const box = this._getObject2DBox('entity', e);
        if (
          wh >= box.minH - padWorld && wh <= box.maxH + padWorld &&
          wv >= box.minV - padWorld && wv <= box.maxV + padWorld
        ) {
          // Prioritize point entities over huge brushes
          hits.push({ kind: 'entity', id: e.id, obj: e, area: box.wh * box.wv * 0.5 });
        }
      }

      const brushes = (this.map && Array.isArray(this.map.brushes)) ? this.map.brushes : [];
      for (let i = brushes.length - 1; i >= 0; i--) {
        const b = brushes[i];
        if (!b || b.hidden || b.visible === false) continue;
        const box = this._getObject2DBox('brush', b);
        if (
          wh >= box.minH - padWorld && wh <= box.maxH + padWorld &&
          wv >= box.minV - padWorld && wv <= box.maxV + padWorld
        ) {
          hits.push({ kind: 'brush', id: b.id, obj: b, area: box.wh * box.wv });
        }
      }

      // Smallest footprint first so crates/spawns inside rooms are clickable cleanly
      hits.sort((a, b) => a.area - b.area);
      return hits;
    }

    /* -------------------- Events & Interactive CAD Tools -------------------- */

    _updateCursor(override) {
      if (!this.canvas) return;
      if (override) {
        this.canvas.style.cursor = override;
        return;
      }
      if (this.spaceDown) {
        this.canvas.style.cursor = 'grab';
      } else if (this.tool === 'select') {
        this.canvas.style.cursor = 'default';
      } else {
        this.canvas.style.cursor = 'crosshair';
      }
    }

    _localMouse(e) {
      const rect = this.canvas.getBoundingClientRect();
      return [e.clientX - rect.left, e.clientY - rect.top];
    }

    _bindEvents() {
      const canvas = this.canvas;
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      window.addEventListener('keydown', (e) => {
        const tag = e.target && e.target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (e.code === 'Space' && !this.spaceDown) {
          this.spaceDown = true;
          this._updateCursor();
        }
      });

      window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') {
          this.spaceDown = false;
          this._updateCursor();
        }
      });

      canvas.addEventListener('mousedown', (e) => {
        canvas.focus();
        const [sx, sy] = this._localMouse(e);
        const [rawH, rawV] = this.screenToWorld(sx, sy);
        const g = e.altKey ? 1 : this.gridSize;
        const snapH = snap(rawH, g);
        const snapV = snap(rawV, g);

        // MMB or Space+LMB or RMB -> Pan 2D CAD view
        if (e.button === 1 || e.button === 2 || (e.button === 0 && this.spaceDown)) {
          e.preventDefault();
          this.drag = {
            type: 'pan',
            startSX: sx,
            startSY: sy,
            startPanH: this.panH,
            startPanV: this.panV
          };
          this._updateCursor('grabbing');
          return;
        }

        if (e.button !== 0) return;

        // Tool: Entity Placement
        if (this.tool === 'entity') {
          let depthVal = this._getReferenceDepth();
          if (this.axisMode === 'top') {
            const floorTop = this._findFloorTopUnderXY(snapH, snapV);
            // When floorTop is 0, pass 0 so app.js lifts pos[2] by exact half-height (e.g. 36hu for 72hu spawns)
            depthVal = floorTop === 0 ? 0 : floorTop + 36;
          }
          const pos = this._composeVec3(snapH, snapV, depthVal);
          if (typeof this.callbacks.onPlaceEntity === 'function') {
            this.callbacks.onPlaceEntity(pos);
          }
          return;
        }

        // Tool: Brush Rubber-Band Creation ('block' | 'wedge' | 'stairs' | 'arch' | 'cylinder')
        if (BRUSH_DRAW_TOOLS.has(this.tool)) {
          this.drag = {
            type: 'create',
            brushType: this.tool === 'block' ? 'box' : this.tool,
            h0: snapH,
            v0: snapV,
            h1: snapH,
            v1: snapV
          };
          this._requestRender();
          return;
        }

        // Tool: 2-Point Clip Plane
        if (this.tool === 'clip') {
          this.drag = {
            type: 'clip',
            h0: snapH,
            v0: snapV,
            h1: snapH,
            v1: snapV
          };
          this.clipLine = { h0: snapH, v0: snapV, h1: snapH, v1: snapV };
          this._requestRender();
          return;
        }

        // Tool: Measure Ruler
        if (this.tool === 'measure') {
          this.drag = {
            type: 'measure',
            h0: snapH,
            v0: snapV,
            h1: snapH,
            v1: snapV
          };
          this.measureLine = { h0: snapH, v0: snapV, h1: snapH, v1: snapV };
          this._requestRender();
          return;
        }

        // Tool: Select / Move / 8-Handle Resize
        const handleHit = this._hitTestHandle(sx, sy);
        if (handleHit) {
          const obj = handleHit.target.obj;
          const origSize = handleHit.target.kind === 'brush'
            ? [...(obj.size || [64, 64, 64])]
            : [...this._getEntitySize(obj)];
          this.drag = {
            type: 'resize',
            handle: handleHit.handle,
            kind: handleHit.target.kind,
            id: handleHit.target.id,
            origPos: [...(obj.pos || [0, 0, 0])],
            origSize,
            origBox: handleHit.box
          };
          return;
        }

        // Check if dragging inside existing selection box (when clicking an already-selected item without Shift)
        const unionBox = this._getSelectionUnionBox();
        const hits = this._hitTestObjects(sx, sy);
        const topHitSelected = hits.length > 0 && this.selectedIds.has(hits[0].id);

        if (!e.shiftKey && unionBox && (topHitSelected || (
          hits.length > 0 && hits.some((h) => this.selectedIds.has(h.id)) &&
          rawH >= unionBox.minH && rawH <= unionBox.maxH &&
          rawV >= unionBox.minV && rawV <= unionBox.maxV
        ))) {
          const selItems = this._getSelectedItems();
          this.drag = {
            type: 'move',
            startSX: sx,
            startSY: sy,
            moved: false,
            startH: snapH,
            startV: snapV,
            hitsAtDown: hits,
            snapshots: selItems.map((it) => ({
              kind: it.kind,
              id: it.id,
              pos: [...(it.obj.pos || [0, 0, 0])]
            }))
          };
          return;
        }

        // Immediate pick (and start drag if hit an object)
        if (hits.length > 0) {
          let pickIdx = 0;
          if (Math.hypot(sx - this.lastClickCycle.x, sy - this.lastClickCycle.y) < 5) {
            pickIdx = (this.lastClickCycle.index + 1) % hits.length;
          }
          this.lastClickCycle = { x: sx, y: sy, index: pickIdx };
          const chosen = hits[pickIdx];

          if (typeof this.callbacks.onSelect === 'function') {
            this.callbacks.onSelect([chosen.id], Boolean(e.shiftKey));
          } else {
            this.setSelection([chosen.id]);
          }

          if (!e.shiftKey) {
            this.drag = {
              type: 'move',
              startSX: sx,
              startSY: sy,
              moved: false,
              startH: snapH,
              startV: snapV,
              hitsAtDown: hits,
              snapshots: [{
                kind: chosen.kind,
                id: chosen.id,
                pos: [...(chosen.obj.pos || [0, 0, 0])]
              }]
            };
          }
        } else if (!e.shiftKey) {
          if (typeof this.callbacks.onSelect === 'function') {
            this.callbacks.onSelect([], false);
          } else {
            this.setSelection([]);
          }
        }
      });

      window.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        const inside = (
          e.clientX >= rect.left && e.clientX <= rect.right &&
          e.clientY >= rect.top && e.clientY <= rect.bottom
        );
        const sx = e.clientX - rect.left;
        const sy = e.clientY - rect.top;
        const [rawH, rawV] = this.screenToWorld(sx, sy);
        const g = e.altKey ? 1 : this.gridSize;
        const snapH = snap(rawH, g);
        const snapV = snap(rawV, g);

        if (inside) {
          this.hoverWorld = this._composeVec3(Math.round(snapH), Math.round(snapV), Math.round(this._getReferenceDepth()));
          if (typeof this.callbacks.onHoverCoords === 'function') {
            this.callbacks.onHoverCoords(this.hoverWorld);
          }
          if (this.tool === 'entity') {
            this._requestRender();
          }
        }

        if (!this.drag) {
          if (inside && this.tool === 'select' && !this.spaceDown) {
            const hHit = this._hitTestHandle(sx, sy);
            this._updateCursor(hHit ? hHit.handle.cursor : 'default');
          }
          return;
        }

        const d = this.drag;
        if (d.type === 'pan') {
          this.panH = d.startPanH - (sx - d.startSX) / this.zoom;
          this.panV = d.startPanV + (sy - d.startSY) / this.zoom;
          this._requestRender();
          return;
        }

        if (d.type === 'create') {
          d.h1 = snapH;
          d.v1 = snapV;
          this._requestRender();
          return;
        }

        if (d.type === 'clip') {
          d.h1 = snapH;
          d.v1 = snapV;
          this.clipLine = { h0: d.h0, v0: d.v0, h1: snapH, v1: snapV };
          this._requestRender();
          return;
        }

        if (d.type === 'measure') {
          d.h1 = snapH;
          d.v1 = snapV;
          this.measureLine = { h0: d.h0, v0: d.v0, h1: snapH, v1: snapV };
          this._requestRender();
          return;
        }

        if (d.type === 'move') {
          const dh = snap(snapH - d.startH, g);
          const dv = snap(snapV - d.startV, g);
          if (dh === 0 && dv === 0 && !d.moved) return;
          d.moved = true;
          for (const item of d.snapshots) {
            const nextPos = [...item.pos];
            nextPos[this.axes.h] = snap(item.pos[this.axes.h] + dh, g);
            nextPos[this.axes.v] = snap(item.pos[this.axes.v] + dv, g);
            if (typeof this.callbacks.onUpdateObject === 'function') {
              this.callbacks.onUpdateObject(item.kind, item.id, { pos: nextPos });
            }
          }
          return;
        }

        if (d.type === 'resize') {
          let minH = d.origBox.minH;
          let maxH = d.origBox.maxH;
          let minV = d.origBox.minV;
          let maxV = d.origBox.maxV;
          const minSpan = Math.max(g, 1);

          if (d.handle.hSide < 0) minH = Math.min(snapH, maxH - minSpan);
          if (d.handle.hSide > 0) maxH = Math.max(snapH, minH + minSpan);
          if (d.handle.vSide < 0) minV = Math.min(snapV, maxV - minSpan);
          if (d.handle.vSide > 0) maxV = Math.max(snapV, minV + minSpan);

          const nextPos = [...d.origPos];
          const nextSize = [...d.origSize];
          nextPos[this.axes.h] = (minH + maxH) * 0.5;
          nextPos[this.axes.v] = (minV + maxV) * 0.5;
          nextSize[this.axes.h] = Math.max(minSpan, maxH - minH);
          nextSize[this.axes.v] = Math.max(minSpan, maxV - minV);

          if (typeof this.callbacks.onUpdateObject === 'function') {
            this.callbacks.onUpdateObject(d.kind, d.id, { pos: nextPos, size: nextSize });
          }
        }
      });

      window.addEventListener('mouseup', (e) => {
        if (!this.drag) return;
        const d = this.drag;
        this.drag = null;
        this._updateCursor();

        // Cycle click if mousedown was on a selected group without dragging
        if (d.type === 'move' && !d.moved && d.hitsAtDown && d.hitsAtDown.length > 0 && e.button === 0) {
          let pickIdx = 0;
          if (Math.hypot(d.startSX - this.lastClickCycle.x, d.startSY - this.lastClickCycle.y) < 5) {
            pickIdx = (this.lastClickCycle.index + 1) % d.hitsAtDown.length;
          }
          this.lastClickCycle = { x: d.startSX, y: d.startSY, index: pickIdx };
          const chosen = d.hitsAtDown[pickIdx];
          if (typeof this.callbacks.onSelect === 'function') {
            this.callbacks.onSelect([chosen.id], false);
          }
        }

        if (d.type === 'create') {
          const minH = Math.min(d.h0, d.h1);
          const maxH = Math.max(d.h0, d.h1);
          const minV = Math.min(d.v0, d.v1);
          const maxV = Math.max(d.v0, d.v1);
          const spanH = maxH - minH;
          const spanV = maxV - minV;

          if (spanH >= 1 && spanV >= 1) {
            let thirdSize = 128;
            let thirdCenter = this._getReferenceDepth();

            if (this.axisMode === 'top') {
              const hasBrushes = this.map && Array.isArray(this.map.brushes) && this.map.brushes.length > 0;
              if (!hasBrushes && d.brushType === 'box' && spanH >= 256 && spanV >= 256) {
                // First floor slab sitting with top surface at Z=0
                thirdSize = 32;
                thirdCenter = -16;
              } else {
                const floorZ = this._findFloorTopUnderXY((minH + maxH) * 0.5, (minV + maxV) * 0.5);
                thirdSize = 128;
                thirdCenter = floorZ + thirdSize * 0.5;
              }
            } else {
              thirdSize = d.brushType === 'box' ? 32 : 128;
            }

            const pos = [0, 0, 0];
            const size = [0, 0, 0];
            pos[this.axes.h] = (minH + maxH) * 0.5;
            pos[this.axes.v] = (minV + maxV) * 0.5;
            pos[this.axes.d] = thirdCenter;

            size[this.axes.h] = spanH;
            size[this.axes.v] = spanV;
            size[this.axes.d] = thirdSize;

            if (typeof this.callbacks.onCreateBrush === 'function') {
              this.callbacks.onCreateBrush({
                type: d.brushType,
                pos,
                size
              });
            }
          }
          this._requestRender();
        }

        if (d.type === 'clip') {
          const dist = Math.hypot(d.h1 - d.h0, d.v1 - d.v0);
          if (dist >= 2 && typeof this.callbacks.onClipPlane === 'function') {
            const refD = this._getReferenceDepth();
            const c0 = this._composeVec3(d.h0, d.v0, refD);
            const c1 = this._composeVec3(d.h1, d.v1, refD);
            const p1 = makePoint3(c0[0], c0[1], c0[2]);
            const p2 = makePoint3(c1[0], c1[1], c1[2]);
            this.callbacks.onClipPlane(p1, p2, this.axisMode);
          }
          this.clipLine = null;
          this._requestRender();
        }

        if (d.type === 'measure') {
          this._requestRender();
        }
      });

      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const [sx, sy] = this._localMouse(e);
        const [beforeH, beforeV] = this.screenToWorld(sx, sy);
        const factor = e.deltaY < 0 ? 1.16 : 1 / 1.16;
        this.zoom = clamp(this.zoom * factor, 0.02, 8.0);
        // Keep world point under cursor stationary
        this.panH = beforeH - (sx - this.cssWidth * 0.5) / this.zoom;
        this.panV = beforeV + (sy - this.cssHeight * 0.5) / this.zoom;
        this._requestRender();
      }, { passive: false });

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(canvas.parentElement || canvas);
      } else {
        window.addEventListener('resize', () => this.resize());
      }
    }

    /* -------------------- 2D CAD Rendering -------------------- */

    _requestRender() {
      if (this.renderQueued) return;
      this.renderQueued = true;
      requestAnimationFrame(() => {
        this.renderQueued = false;
        this._renderNow();
      });
    }

    _renderNow() {
      const ctx = this.ctx;
      if (!ctx) return;
      const w = this.cssWidth;
      const h = this.cssHeight;

      ctx.save();
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      // CAD Deep Slate Background
      ctx.fillStyle = '#090d13';
      ctx.fillRect(0, 0, w, h);

      this._drawGrid(ctx, w, h);
      this._drawBrushes(ctx);
      this._drawEntityIOLinks(ctx);
      this._drawEntities(ctx);
      this._drawSelectionHandles(ctx);
      this._drawToolOverlays(ctx);
      this._drawRulers(ctx, w, h);

      ctx.restore();
    }

    _drawGrid(ctx, w, h) {
      const [minH, maxV] = this.screenToWorld(0, 0);
      const [maxH, minV] = this.screenToWorld(w, h);

      // Choose minor grid step so lines never crowd closer than 7px
      let minorStep = Math.max(1, this.gridSize || 16);
      while (minorStep * this.zoom < 7) {
        minorStep *= 2;
      }

      const drawGridLayer = (step, stroke, lineWidth) => {
        if (step * this.zoom < 6) return;
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.beginPath();
        const startH = Math.floor(minH / step) * step;
        for (let x = startH; x <= maxH; x += step) {
          const sx = Math.round(this.cssWidth * 0.5 + (x - this.panH) * this.zoom) + 0.5;
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
        }
        const startV = Math.floor(minV / step) * step;
        for (let y = startV; y <= maxV; y += step) {
          const sy = Math.round(this.cssHeight * 0.5 - (y - this.panV) * this.zoom) + 0.5;
          ctx.moveTo(0, sy);
          ctx.lineTo(w, sy);
        }
        ctx.stroke();
      };

      drawGridLayer(minorStep, 'rgba(38, 52, 70, 0.42)', 1);
      drawGridLayer(64, 'rgba(54, 73, 98, 0.48)', 1);
      drawGridLayer(128, 'rgba(71, 95, 125, 0.55)', 1);
      drawGridLayer(512, 'rgba(98, 130, 168, 0.65)', 1.2);

      // Origin (0, 0) Crosshairs
      const [ox, oy] = this.worldToScreen(0, 0);
      if (oy >= 0 && oy <= h) {
        ctx.strokeStyle = this.axes.hColor;
        ctx.globalAlpha = 0.68;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(oy) + 0.5);
        ctx.lineTo(w, Math.round(oy) + 0.5);
        ctx.stroke();
      }
      if (ox >= 0 && ox <= w) {
        ctx.strokeStyle = this.axes.vColor;
        ctx.globalAlpha = 0.68;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(Math.round(ox) + 0.5, 0);
        ctx.lineTo(Math.round(ox) + 0.5, h);
        ctx.stroke();
      }
      ctx.globalAlpha = 1.0;
    }

    _getBrushStyle(brush, isSelected) {
      if (isSelected) {
        return { stroke: '#f59e0b', fill: 'rgba(245, 158, 11, 0.16)', width: 1.9, dash: [] };
      }
      const ct = (brush.clipType || 'solid').toLowerCase();
      const mat = (brush.material || '').toLowerCase();
      if (ct === 'trigger' || mat === 'toolstrigger') {
        return { stroke: '#fb923c', fill: 'rgba(251, 146, 60, 0.10)', width: 1.2, dash: [5, 3] };
      }
      if (ct === 'clip' || mat === 'toolsclip') {
        return { stroke: '#ec4899', fill: 'rgba(236, 72, 153, 0.10)', width: 1.2, dash: [4, 3] };
      }
      if (mat === 'toolsskybox') {
        return { stroke: '#38bdf8', fill: 'rgba(56, 189, 248, 0.08)', width: 1.1, dash: [6, 3] };
      }
      if (mat.includes('water')) {
        return { stroke: '#22d3ee', fill: 'rgba(34, 211, 238, 0.12)', width: 1.1, dash: [] };
      }
      if (mat.includes('bombsite')) {
        return { stroke: '#f87171', fill: 'rgba(248, 113, 113, 0.14)', width: 1.3, dash: [] };
      }
      // Subtle tint from material catalog if present
      let stroke = '#5ea2d6';
      if (window.CS2Materials && typeof window.CS2Materials.getMaterial === 'function') {
        const m = window.CS2Materials.getMaterial(brush.material);
        if (m && m.color) stroke = m.color;
      }
      return { stroke, fill: 'rgba(94, 162, 214, 0.07)', width: 1.15, dash: [] };
    }

    _drawBrushes(ctx) {
      const brushes = (this.map && Array.isArray(this.map.brushes)) ? this.map.brushes : [];

      // Draw unselected brushes first, then selected brushes on top
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < brushes.length; i++) {
          const b = brushes[i];
          if (!b || b.hidden || b.visible === false) continue;
          const isSel = this.selectedIds.has(b.id);
          if ((pass === 0 && isSel) || (pass === 1 && !isSel)) continue;

          const p = b.pos || [0, 0, 0];
          const s = b.size || [64, 64, 64];
          const rot = b.rot || [0, 0, 0];
          const type = (b.type || 'box').toLowerCase();
          const params = b.params || {};
          const style = this._getBrushStyle(b, isSel);

          const ch = p[this.axes.h];
          const cv = p[this.axes.v];
          const wh = Math.max(s[this.axes.h] || 4, 2);
          const wv = Math.max(s[this.axes.v] || 4, 2);

          const [scx, scy] = this.worldToScreen(ch, cv);
          const pw = wh * this.zoom;
          const ph = wv * this.zoom;

          // Quick frustum cull
          const maxDim = Math.max(pw, ph);
          if (scx + maxDim < -10 || scx - maxDim > this.cssWidth + 10 ||
              scy + maxDim < -10 || scy - maxDim > this.cssHeight + 10) {
            continue;
          }

          ctx.save();
          ctx.translate(scx, scy);
          if (this.axisMode === 'top' && rot[2]) {
            ctx.rotate(-rot[2] * DEG2RAD);
          }

          ctx.strokeStyle = style.stroke;
          ctx.fillStyle = style.fill;
          ctx.lineWidth = style.width;
          ctx.setLineDash(style.dash);

          const x0 = -pw * 0.5;
          const y0 = -ph * 0.5;

          if (type === 'cylinder' && this.axisMode === 'top') {
            const sides = clamp(Math.round(params.sides || 16), 3, 64);
            ctx.beginPath();
            for (let k = 0; k <= sides; k++) {
              const a = (k / sides) * Math.PI * 2;
              const px = Math.cos(a) * pw * 0.5;
              const py = -Math.sin(a) * ph * 0.5;
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (type === 'wedge' && this.axisMode === 'front') {
            // Wedge rises from -X (bottom) to +X (top)
            ctx.beginPath();
            ctx.moveTo(x0, y0 + ph);
            ctx.lineTo(x0 + pw, y0 + ph);
            ctx.lineTo(x0 + pw, y0);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (type === 'stairs' && this.axisMode === 'front') {
            const steps = clamp(Math.round(params.steps || 8), 2, 48);
            const sdx = pw / steps;
            const sdy = ph / steps;
            ctx.beginPath();
            ctx.moveTo(x0, y0 + ph);
            ctx.lineTo(x0 + pw, y0 + ph);
            ctx.lineTo(x0 + pw, y0);
            for (let st = steps - 1; st >= 0; st--) {
              const topY = y0 + ph - (st + 1) * sdy;
              ctx.lineTo(x0 + (st + 1) * sdx, topY);
              ctx.lineTo(x0 + st * sdx, topY);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else if (type === 'arch' && this.axisMode === 'front') {
            const sides = clamp(Math.round(params.sides || 12), 3, 48);
            const archAng = clamp(Number(params.archAngle) || 180, 30, 360) * DEG2RAD;
            const thickRatio = clamp((Number(params.thickness) || 16) / Math.max(s[0] * 0.5, 1), 0.1, 0.85);
            const orx = pw * 0.5;
            const orz = archAng <= Math.PI + 0.01 ? ph : ph * 0.5;
            const baseY = archAng <= Math.PI + 0.01 ? y0 + ph : 0;
            const irx = orx * (1 - thickRatio);
            const irz = orz * (1 - thickRatio);
            const a0 = Math.PI * 0.5 - archAng * 0.5;

            ctx.beginPath();
            for (let k = 0; k <= sides; k++) {
              const t = a0 + (k / sides) * archAng;
              const px = Math.sin(t) * orx;
              const py = clamp(baseY - Math.cos(t) * orz, y0, y0 + ph);
              if (k === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            for (let k = sides; k >= 0; k--) {
              const t = a0 + (k / sides) * archAng;
              const px = Math.sin(t) * irx;
              const py = clamp(baseY - Math.cos(t) * irz, y0, y0 + ph);
              ctx.lineTo(px, py);
            }
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.fillRect(x0, y0, pw, ph);
            ctx.strokeRect(x0, y0, pw, ph);
          }

          // Internal architectural CAD detail overlays
          ctx.setLineDash([]);
          ctx.lineWidth = 0.9;
          ctx.globalAlpha = isSel ? 0.85 : 0.45;

          if (type === 'stairs' && this.axisMode === 'top' && pw > 14) {
            const steps = clamp(Math.round(params.steps || 8), 2, 32);
            const sdx = pw / steps;
            ctx.beginPath();
            for (let st = 1; st < steps; st++) {
              ctx.moveTo(x0 + st * sdx, y0);
              ctx.lineTo(x0 + st * sdx, y0 + ph);
            }
            // Ascent arrow (+X)
            ctx.moveTo(x0 + pw * 0.2, 0);
            ctx.lineTo(x0 + pw * 0.8, 0);
            ctx.lineTo(x0 + pw * 0.8 - 5, -4);
            ctx.moveTo(x0 + pw * 0.8, 0);
            ctx.lineTo(x0 + pw * 0.8 - 5, 4);
            ctx.stroke();
          } else if (type === 'wedge' && this.axisMode === 'top' && pw > 16) {
            ctx.beginPath();
            ctx.moveTo(x0 + pw * 0.2, 0);
            ctx.lineTo(x0 + pw * 0.82, 0);
            ctx.lineTo(x0 + pw * 0.82 - 6, -4.5);
            ctx.moveTo(x0 + pw * 0.82, 0);
            ctx.lineTo(x0 + pw * 0.82 - 6, 4.5);
            ctx.stroke();
          } else if (type === 'cylinder' && this.axisMode !== 'top' && pw > 18) {
            ctx.beginPath();
            ctx.moveTo(-pw * 0.25, y0);
            ctx.lineTo(-pw * 0.25, y0 + ph);
            ctx.moveTo(pw * 0.25, y0);
            ctx.lineTo(pw * 0.25, y0 + ph);
            ctx.stroke();
          }

          ctx.restore();
        }
      }
    }

    _drawEntityIOLinks(ctx) {
      const entities = (this.map && Array.isArray(this.map.entities)) ? this.map.entities : [];
      if (entities.length < 2) return;

      const lookup = new Map();
      for (const e of entities) {
        if (!e || e.hidden || e.visible === false) continue;
        if (e.name) lookup.set(e.name, e);
        if (e.id) lookup.set(e.id, e);
      }

      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.fillStyle = '#38bdf8';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);

      for (const src of entities) {
        if (!src || src.hidden || src.visible === false || !Array.isArray(src.io)) continue;
        const sp = src.pos || [0, 0, 0];
        const [sx0, sy0] = this.worldToScreen(sp[this.axes.h], sp[this.axes.v]);

        for (const conn of src.io) {
          const dst = conn && conn.target ? lookup.get(conn.target) : null;
          if (!dst || dst === src) continue;
          const dp = dst.pos || [0, 0, 0];
          const [sx1, sy1] = this.worldToScreen(dp[this.axes.h], dp[this.axes.v]);

          ctx.beginPath();
          ctx.moveTo(sx0, sy0);
          ctx.lineTo(sx1, sy1);
          ctx.stroke();

          // Arrowhead at midpoint/destination
          const ang = Math.atan2(sy1 - sy0, sx1 - sx0);
          const mx = sx0 + (sx1 - sx0) * 0.65;
          const my = sy0 + (sy1 - sy0) * 0.65;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(mx + Math.cos(ang) * 5, my + Math.sin(ang) * 5);
          ctx.lineTo(mx - Math.cos(ang - 0.5) * 6, my - Math.sin(ang - 0.5) * 6);
          ctx.lineTo(mx - Math.cos(ang + 0.5) * 6, my - Math.sin(ang + 0.5) * 6);
          ctx.closePath();
          ctx.fill();
          ctx.setLineDash([5, 4]);
        }
      }
      ctx.restore();
    }

    _drawEntities(ctx) {
      const entities = (this.map && Array.isArray(this.map.entities)) ? this.map.entities : [];

      for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        if (!e || e.hidden || e.visible === false) continue;
        const isSel = this.selectedIds.has(e.id);
        const cls = (e.classname || '').toLowerCase();
        const p = e.pos || [0, 0, 0];
        const s = this._getEntitySize(e);
        const [sx, sy] = this.worldToScreen(p[this.axes.h], p[this.axes.v]);
        const pw = Math.max(s[this.axes.h] * this.zoom, 10);
        const ph = Math.max(s[this.axes.v] * this.zoom, 10);

        ctx.save();

        // Light attenuation radius ring
        if (cls === 'light_omni2' || cls === 'light_barn' || cls === 'light') {
          const rad = Number((e.properties && (e.properties.range || e.properties.radius)) || 450) * this.zoom;
          if (rad > 12) {
            ctx.strokeStyle = isSel ? 'rgba(251, 191, 36, 0.55)' : 'rgba(253, 224, 71, 0.24)';
            ctx.lineWidth = 1;
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.arc(sx, sy, rad, 0, Math.PI * 2);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }

        // Volume entities (Bombsites, Buyzones, Triggers)
        if (cls === 'func_bomb_target' || cls === 'func_buyzone' || cls === 'func_hostage_rescue' || cls.startsWith('trigger_')) {
          const isBomb = cls === 'func_bomb_target';
          const isBuy = cls === 'func_buyzone';
          const color = isSel
            ? '#f59e0b'
            : isBomb ? '#ef4444' : isBuy ? '#22c55e' : '#fb923c';
          ctx.fillStyle = isBomb
            ? 'rgba(239, 68, 68, 0.13)'
            : isBuy ? 'rgba(34, 197, 94, 0.10)' : 'rgba(251, 146, 60, 0.10)';
          ctx.strokeStyle = color;
          ctx.lineWidth = isSel ? 2 : 1.3;
          ctx.setLineDash([6, 3]);
          ctx.fillRect(sx - pw * 0.5, sy - ph * 0.5, pw, ph);
          ctx.strokeRect(sx - pw * 0.5, sy - ph * 0.5, pw, ph);
          ctx.setLineDash([]);

          let badge = e.name || cls.replace('func_', '').replace('trigger_', 'trig:').toUpperCase();
          if (isBomb) {
            const siteHint = ((e.name || '') + ' ' + ((e.properties && e.properties.site) || '')).toUpperCase();
            badge = siteHint.includes('B') && !siteHint.includes('A') ? 'BOMBSITE B' : 'BOMBSITE A';
            if ((e.name || '').toLowerCase().includes('_b') || (e.name || '').toLowerCase().endsWith('b')) {
              badge = 'BOMBSITE B';
            }
          } else if (isBuy) {
            badge = 'BUYZONE';
          }

          ctx.fillStyle = color;
          ctx.font = '700 10px "Cascadia Mono", Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(badge, sx, sy);
          ctx.restore();
          continue;
        }

        // Player Spawns (T & CT)
        if (cls === 'info_player_terrorist' || cls === 'info_player_counterterrorist') {
          const isT = cls === 'info_player_terrorist';
          const color = isSel ? '#fde047' : (isT ? '#f59e0b' : '#38bdf8');
          ctx.fillStyle = isT ? 'rgba(245, 158, 11, 0.22)' : 'rgba(56, 189, 248, 0.22)';
          ctx.strokeStyle = color;
          ctx.lineWidth = isSel ? 2 : 1.4;
          ctx.fillRect(sx - pw * 0.5, sy - ph * 0.5, pw, ph);
          ctx.strokeRect(sx - pw * 0.5, sy - ph * 0.5, pw, ph);

          // Yaw facing pointer in Top view
          if (this.axisMode === 'top') {
            const yaw = ((e.rot && e.rot[2]) || 0) * DEG2RAD;
            const len = Math.max(pw * 0.75, 12);
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + Math.cos(yaw) * len, sy - Math.sin(yaw) * len);
            ctx.stroke();
          }

          ctx.fillStyle = color;
          ctx.font = '800 9.5px "Cascadia Mono", Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(isT ? 'T' : 'CT', sx, sy);
          ctx.restore();
          continue;
        }

        // Generic Point Entities (Lights, Weapons, Props, Doors)
        let nodeColor = isSel ? '#f59e0b' : '#a78bfa';
        if (cls.startsWith('light_') || cls === 'env_sky') nodeColor = isSel ? '#fde047' : '#facc15';
        else if (cls.startsWith('weapon_')) nodeColor = isSel ? '#fde047' : '#fb923c';

        ctx.fillStyle = 'rgba(15, 23, 34, 0.88)';
        ctx.strokeStyle = nodeColor;
        ctx.lineWidth = isSel ? 2 : 1.35;

        if (cls.startsWith('light_')) {
          const r = clamp(pw * 0.45, 5, 10);
          ctx.beginPath();
          ctx.arc(sx, sy, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(sx - pw * 0.5, sy - ph * 0.5, pw, ph);
          ctx.strokeRect(sx - pw * 0.5, sy - ph * 0.5, pw, ph);
        }

        if (this.zoom >= 0.22 || isSel) {
          const label = e.name || cls.replace('weapon_', '').replace('info_', '').replace('env_', '');
          ctx.fillStyle = nodeColor;
          ctx.font = '600 9.5px "Cascadia Mono", Consolas, monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'bottom';
          ctx.fillText(label, sx, sy - ph * 0.5 - 3);
        }

        ctx.restore();
      }
    }

    _drawSelectionHandles(ctx) {
      const sel = this._getSelectedItems();
      if (!sel.length) return;

      const union = this._getSelectionUnionBox();
      if (!union) return;

      const [x0, y0] = this.worldToScreen(union.minH, union.maxV);
      const [x1, y1] = this.worldToScreen(union.maxH, union.minV);

      ctx.save();
      if (sel.length > 1) {
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        ctx.setLineDash([]);
      }

      // Dimension badge on selected box
      const dimH = Math.round(union.maxH - union.minH);
      const dimV = Math.round(union.maxV - union.minV);
      const dimText = `${dimH} x ${dimV} hu`;
      this._drawBadge(ctx, (x0 + x1) * 0.5, y0 - 12, dimText, '#f59e0b');

      // 8 Perimeter Resize Handles when single object selected
      if (sel.length === 1) {
        const box = this._getObject2DBox(sel[0].kind, sel[0].obj);
        const handles = this._getResizeHandles(box);
        for (const h of handles) {
          ctx.fillStyle = '#0d1117';
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 1.5;
          ctx.fillRect(h.x - 3.5, h.y - 3.5, 7, 7);
          ctx.strokeRect(h.x - 3.5, h.y - 3.5, 7, 7);
        }
      }
      ctx.restore();
    }

    _drawToolOverlays(ctx) {
      // 1. Rubber-band Brush Creation Preview
      if (this.drag && this.drag.type === 'create') {
        const d = this.drag;
        const minH = Math.min(d.h0, d.h1);
        const maxH = Math.max(d.h0, d.h1);
        const minV = Math.min(d.v0, d.v1);
        const maxV = Math.max(d.v0, d.v1);
        const [x0, y0] = this.worldToScreen(minH, maxV);
        const [x1, y1] = this.worldToScreen(maxH, minV);

        ctx.save();
        ctx.fillStyle = 'rgba(56, 189, 248, 0.14)';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 3]);
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
        ctx.setLineDash([]);

        const label = `${d.brushType.toUpperCase()}: ${Math.round(maxH - minH)} x ${Math.round(maxV - minV)} hu`;
        this._drawBadge(ctx, (x0 + x1) * 0.5, y0 - 13, label, '#38bdf8');
        ctx.restore();
      }

      // 2. Entity Placement Snap Ghost
      if (this.tool === 'entity' && !this.drag) {
        const hVal = this.hoverWorld[this.axes.h];
        const vVal = this.hoverWorld[this.axes.v];
        const [sx, sy] = this.worldToScreen(hVal, vVal);
        ctx.save();
        ctx.strokeStyle = '#22c55e';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(sx, sy, 8, 0, Math.PI * 2);
        ctx.moveTo(sx - 12, sy); ctx.lineTo(sx + 12, sy);
        ctx.moveTo(sx, sy - 12); ctx.lineTo(sx, sy + 12);
        ctx.stroke();
        ctx.restore();
      }

      // 3. 2-Point Clip Plane Preview
      if (this.clipLine) {
        const c = this.clipLine;
        const [x0, y0] = this.worldToScreen(c.h0, c.v0);
        const [x1, y1] = this.worldToScreen(c.h1, c.v1);
        const dx = x1 - x0, dy = y1 - y0;
        const len = Math.hypot(dx, dy);

        ctx.save();
        if (len > 1) {
          const ux = dx / len, uy = dy / len;
          // Infinite-look extended cut line
          ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(x0 - ux * 1200, y0 - uy * 1200);
          ctx.lineTo(x1 + ux * 1200, y1 + uy * 1200);
          ctx.stroke();

          ctx.setLineDash([]);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          // Plane normal indicator
          const mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
          ctx.moveTo(mx, my);
          ctx.lineTo(mx - uy * 16, my + ux * 16);
          ctx.stroke();
        }
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x0 - 3, y0 - 3, 6, 6);
        ctx.fillRect(x1 - 3, y1 - 3, 6, 6);
        this._drawBadge(ctx, (x0 + x1) * 0.5, Math.min(y0, y1) - 14, 'CLIP PLANE', '#ef4444');
        ctx.restore();
      }

      // 4. Measure Ruler Tape
      if (this.measureLine) {
        const m = this.measureLine;
        const [x0, y0] = this.worldToScreen(m.h0, m.v0);
        const [x1, y1] = this.worldToScreen(m.h1, m.v1);
        const dH = Math.abs(m.h1 - m.h0);
        const dV = Math.abs(m.v1 - m.v0);
        const dist = Math.hypot(dH, dV);
        const players = (dist / 72).toFixed(2);

        ctx.save();
        // Right-triangle component legs
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        // Main ruler line
        ctx.setLineDash([]);
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();

        ctx.fillStyle = '#38bdf8';
        ctx.beginPath();
        ctx.arc(x0, y0, 3.5, 0, Math.PI * 2);
        ctx.arc(x1, y1, 3.5, 0, Math.PI * 2);
        ctx.fill();

        const readout = `${dist.toFixed(1)} hu (d${this.axes.hLabel}:${Math.round(dH)} d${this.axes.vLabel}:${Math.round(dV)} | ${players}x 72hu player)`;
        this._drawBadge(ctx, (x0 + x1) * 0.5, (y0 + y1) * 0.5 - 14, readout, '#38bdf8');
        ctx.restore();
      }
    }

    _drawBadge(ctx, cx, cy, text, accentColor) {
      ctx.save();
      ctx.font = '700 10px "Cascadia Mono", Consolas, monospace';
      const padX = 6;
      const tw = ctx.measureText(text).width + padX * 2;
      const th = 17;
      const bx = clamp(cx - tw * 0.5, 4, Math.max(4, this.cssWidth - tw - 4));
      const by = clamp(cy - th * 0.5, 20, Math.max(20, this.cssHeight - th - 4));

      ctx.fillStyle = 'rgba(11, 15, 22, 0.92)';
      ctx.strokeStyle = accentColor || '#38bdf8';
      ctx.lineWidth = 1;
      ctx.fillRect(bx, by, tw, th);
      ctx.strokeRect(bx, by, tw, th);

      ctx.fillStyle = accentColor || '#e6edf3';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, bx + tw * 0.5, by + th * 0.5 + 0.5);
      ctx.restore();
    }

    _drawRulers(ctx, w, h) {
      // Pick clean world tick spacing (~60-130 px apart)
      const candidates = [8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096];
      let tickStep = 256;
      for (const c of candidates) {
        if (c * this.zoom >= 58) {
          tickStep = c;
          break;
        }
      }

      const [minH, maxV] = this.screenToWorld(0, 0);
      const [maxH, minV] = this.screenToWorld(w, h);

      ctx.save();
      // Top Horizontal Ruler strip
      ctx.fillStyle = 'rgba(13, 17, 23, 0.82)';
      ctx.fillRect(0, 0, w, 16);
      ctx.fillRect(0, 16, 38, h - 16);

      ctx.strokeStyle = 'rgba(59, 73, 92, 0.65)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 16.5); ctx.lineTo(w, 16.5);
      ctx.moveTo(38.5, 16); ctx.lineTo(38.5, h);
      ctx.stroke();

      ctx.fillStyle = '#7e91a8';
      ctx.font = '600 9px "Cascadia Mono", Consolas, monospace';

      // Horizontal ticks
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const firstH = Math.floor(minH / tickStep) * tickStep;
      for (let val = firstH; val <= maxH; val += tickStep) {
        const sx = Math.round(this.cssWidth * 0.5 + (val - this.panH) * this.zoom) + 0.5;
        if (sx < 42 || sx > w - 12) continue;
        ctx.beginPath();
        ctx.moveTo(sx, 12);
        ctx.lineTo(sx, 16);
        ctx.stroke();
        ctx.fillText(String(val), sx, 2);
      }

      // Vertical ticks
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      const firstV = Math.floor(minV / tickStep) * tickStep;
      for (let val = firstV; val <= maxV; val += tickStep) {
        const sy = Math.round(this.cssHeight * 0.5 - (val - this.panV) * this.zoom) + 0.5;
        if (sy < 24 || sy > h - 10) continue;
        ctx.beginPath();
        ctx.moveTo(34, sy);
        ctx.lineTo(38, sy);
        ctx.stroke();
        ctx.fillText(String(val), 32, sy);
      }

      // Corner Axis Badge
      ctx.fillStyle = '#151b23';
      ctx.fillRect(0, 0, 38, 16);
      ctx.fillStyle = '#38bdf8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${this.axes.hLabel}/${this.axes.vLabel}`, 19, 8.5);

      // Bottom-right Grid & Zoom Telemetry Pill
      const hud = `Grid:${this.gridSize}  Zoom:${Math.round(this.zoom * 100)}%`;
      ctx.font = '600 9.5px "Cascadia Mono", Consolas, monospace';
      const hw = ctx.measureText(hud).width + 12;
      ctx.fillStyle = 'rgba(13, 17, 23, 0.80)';
      ctx.fillRect(w - hw - 6, h - 20, hw, 15);
      ctx.fillStyle = '#7e91a8';
      ctx.textAlign = 'right';
      ctx.fillText(hud, w - 12, h - 12);

      ctx.restore();
    }
  }

  window.CS2Viewport2D = CS2Viewport2D;
})();
