/**
 * CS2 Map Studio Lite — Main Studio Application Controller
 * Coordinates 3D WebGL2 & 2D Orthographic CAD Viewports, Undo/Redo CommandStack,
 * Right Sidebar Inspector/Catalogs/Outliner, Validation Drawer, and Backend REST APIs.
 * Exposes window.CS2Studio.
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'cs2_map_studio_lite_draft_v1';
  const SKY_PRESETS = [
    'sky_csgo_cloudy01',
    'sky_dust',
    'sky_venice',
    'sky_overpass_01',
    'sky_nuke_01',
    'sky_csgo_night02'
  ];
  const GAME_MODES = [
    { id: 'defusal', label: 'Competitive Defusal (de_)' },
    { id: 'wingman', label: 'Wingman 2v2 (de_)' },
    { id: 'hostage', label: 'Hostage Rescue (cs_)' },
    { id: 'aim', label: 'Aim Duel Arena (aim_)' },
    { id: 'surf', label: 'Skill Surf Ramp (surf_)' },
    { id: 'ze', label: 'Zombie Escape / Holdout (ze_)' }
  ];

  function escHtml(str) {
    return String(str === undefined || str === null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    return bytes;
  }

  function triggerDownload(filename, content, mimeType) {
    const blob = content instanceof Blob
      ? content
      : new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  class CS2MapStudioApp {
    constructor() {
      this.tools = root.CS2Tools;
      this.materials = root.CS2Materials;

      this.map = this.tools.createStarterMap();
      this.selectedIds = [];
      this.clipboard = [];
      this.activeTool = 'select';
      this.gizmoMode = 'translate';
      this.shadingMode = 'lit';
      this.viewLayout = 'quad';
      this.gridSize = 16;

      this.activeMaterialId = 'dev_measuregeneric01b';
      this.materialCategory = 'All';
      this.materialSearch = '';

      this.activeEntityClass = 'info_player_terrorist';
      this.entityCategory = 'All';
      this.entitySearch = '';

      this.outlinerSearch = '';
      this.outlinerFilter = 'all';
      this.activeTab = 'inspector';

      this.backendOnline = false;
      this.healthInfo = null;
      this.lastValidation = null;
      this.isRmbDown = false;
      this.isLmbDown = false;
      this._activeDrag = null;
      this._saveTimer = null;

      this.dom = {};
      this.vp3d = null;
      this.vp2d = {};

      this.commands = new this.tools.CommandStack(60, () => {
        this.updateUndoRedoButtons();
      });
    }

    async init() {
      this.cacheDom();
      this.initViewports();
      this.bindToolbar();
      this.bindToolRail();
      this.bindSidebarTabs();
      this.bindDrawerAndModal();
      this.bindKeyboardShortcuts();

      this.renderEntitiesPanel();
      this.renderMaterialsPanel();
      this.renderWorldPanel();
      this.renderInspectorPanel();
      this.renderOutlinerPanel();

      await this.checkHealth();
      await this.loadInitialMap();

      this.setGridSize(this.map.meta.gridSize || 16);
      this.setTool('select');
      this.setGizmoMode('translate');
      this.setViewLayout('quad');
      this.updateStatusBar();

      root.addEventListener('resize', () => this.resizeAllViewports());
    }

    cacheDom() {
      const byId = (id) => document.getElementById(id);
      this.dom = {
        inputMapName: byId('input-map-name'),
        btnNew: byId('btn-new'),
        btnTemplates: byId('btn-templates'),
        btnImport: byId('btn-import'),
        btnSaveJson: byId('btn-save-json'),
        btnUndo: byId('btn-undo'),
        btnRedo: byId('btn-redo'),
        btnHollow: byId('btn-hollow'),
        btnCsgCarve: byId('btn-csg-carve'),
        selectGridSize: byId('select-grid-size'),
        selectViewLayout: byId('select-view-layout'),
        selectShadingMode: byId('select-shading-mode'),
        btnValidate: byId('btn-validate'),
        btnRadar: byId('btn-radar'),
        btnExport: byId('btn-export'),
        btnCompile: byId('btn-compile'),

        viewportGrid: byId('viewport-grid'),
        pane3d: byId('pane-3d'),
        viewport3d: byId('viewport-3d'),
        paneTop: byId('pane-top'),
        viewportTop: byId('viewport-top'),
        paneFront: byId('pane-front'),
        viewportFront: byId('viewport-front'),
        paneSide: byId('pane-side'),
        viewportSide: byId('viewport-side'),

        panelInspector: byId('panel-inspector'),
        panelEntities: byId('panel-entities'),
        panelMaterials: byId('panel-materials'),
        panelWorld: byId('panel-world'),
        panelOutliner: byId('panel-outliner'),

        validationDrawer: byId('validation-drawer'),
        btnCloseDrawer: byId('btn-close-drawer'),
        validationList: byId('validation-list'),

        statusTool: byId('status-tool'),
        statusCoords: byId('status-coords'),
        statusSelection: byId('status-selection'),
        statusCounts: byId('status-counts'),
        statusCs2: byId('status-cs2'),

        modalOverlay: byId('modal-overlay'),
        modalTitle: byId('modal-title'),
        modalClose: byId('modal-close'),
        modalBody: byId('modal-body')
      };
    }

    initViewports() {
      const self = this;
      if (root.CS2Viewport3D && this.dom.viewport3d) {
        this.vp3d = new root.CS2Viewport3D(this.dom.viewport3d, {
          onSelect(ids, additive) {
            self.handleViewportSelect(ids, additive);
          },
          onTransformBrush(id, patch) {
            self.applyObjectPatch('brush', id, patch, 'Transform Brush', true);
          },
          onTransformEntity(id, patch) {
            self.applyObjectPatch('entity', id, patch, 'Transform Entity', true);
          },
          onHoverCoords(xyz) {
            self.updateCoordsDisplay(xyz);
          }
        });
      }

      const axes = [
        ['top', this.dom.viewportTop],
        ['front', this.dom.viewportFront],
        ['side', this.dom.viewportSide]
      ];

      axes.forEach(([axisMode, canvasEl]) => {
        if (root.CS2Viewport2D && canvasEl) {
          this.vp2d[axisMode] = new root.CS2Viewport2D(canvasEl, axisMode, {
            onSelect(ids, additive) {
              self.handleViewportSelect(ids, additive);
            },
            onCreateBrush(brushSpec) {
              self.createNewBrushFromViewport(brushSpec);
            },
            onPlaceEntity(pos) {
              self.placeEntityAt(pos, axisMode);
            },
            onUpdateObject(kind, id, patch) {
              if (patch === undefined && typeof id === 'object') {
                self.applyObjectPatch(null, kind, id, 'Move / Resize Object', true);
              } else {
                self.applyObjectPatch(kind, id, patch, 'Move / Resize Object', true);
              }
            },
            onClipPlane(p1, p2, mode) {
              self.performClipByPlane(p1, p2, mode || axisMode);
            },
            onHoverCoords(xyz) {
              self.updateCoordsDisplay(xyz);
            }
          });
        }
      });
    }

    // =======================================================================
    // API & Startup
    // =======================================================================
    async apiFetch(path, options) {
      const opts = Object.assign({
        headers: { 'Content-Type': 'application/json' }
      }, options || {});
      const resp = await fetch(path, opts);
      const data = await resp.json();
      if (!resp.ok || data.ok === false) {
        throw new Error(data.error || ('HTTP ' + resp.status));
      }
      return data;
    }

    async checkHealth() {
      try {
        const data = await this.apiFetch('/api/health', { method: 'GET' });
        this.backendOnline = true;
        this.healthInfo = data;
        const compilerObj = data.compiler || {};
        const found = Boolean(data.cs2Found || data.compilerFound || compilerObj.found || compilerObj.resourcecompiler);
        if (this.dom.statusCs2) {
          this.dom.statusCs2.textContent = found
            ? 'CS2 SDK: Ready (resourcecompiler)'
            : 'Backend: Ready (CS2 Dry-Run)';
        }
      } catch (_err) {
        this.backendOnline = false;
        if (this.dom.statusCs2) {
          this.dom.statusCs2.textContent = 'Offline Client Mode';
        }
      }
    }

    async loadInitialMap() {
      try {
        const saved = root.localStorage ? root.localStorage.getItem(STORAGE_KEY) : null;
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && Array.isArray(parsed.brushes)) {
            this.loadMapData(parsed, false);
            return;
          }
        }
      } catch (_e) {
        // Ignore corrupt localStorage draft
      }

      if (this.backendOnline) {
        try {
          const data = await this.apiFetch('/api/templates/de_competitive_5v5', { method: 'GET' });
          const tplMap = data.map || (data.meta ? data : null);
          if (tplMap) {
            this.loadMapData(tplMap, false);
            return;
          }
        } catch (_err) {
          // Fall back to starter map
        }
      }

      this.loadMapData(this.tools.createStarterMap(), false);
    }

    scheduleDraftSave() {
      if (this._saveTimer) clearTimeout(this._saveTimer);
      this._saveTimer = setTimeout(() => {
        try {
          if (root.localStorage) {
            root.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.map));
          }
        } catch (_e) {
          // Ignore quota issues
        }
      }, 350);
    }

    loadMapData(rawMap, recordUndo) {
      const nextMap = this.tools.normalizeMap(rawMap);
      if (recordUndo) {
        const prevMap = this.tools.deepClone(this.map);
        const prevSel = this.selectedIds.slice();
        this.commands.execute(
          'Load Map ' + nextMap.meta.name,
          () => {
            this.map = this.tools.deepClone(nextMap);
            this.selectedIds = [];
            this.syncMapEverywhere();
          },
          () => {
            this.map = this.tools.deepClone(prevMap);
            this.selectedIds = prevSel.slice();
            this.syncMapEverywhere();
          }
        );
      } else {
        this.map = nextMap;
        this.selectedIds = [];
        this.commands.clear();
        this.syncMapEverywhere();
      }

      if (this.dom.inputMapName) {
        this.dom.inputMapName.value = this.map.meta.name || 'de_studio_map';
      }
      if (this.map.meta.gridSize) {
        this.setGridSize(this.map.meta.gridSize);
      }
    }

    mutateMap(label, mutatorFn) {
      const beforeMap = this.tools.deepClone(this.map);
      const beforeSel = this.selectedIds.slice();
      mutatorFn(this.map);
      const afterMap = this.tools.deepClone(this.map);
      const afterSel = this.selectedIds.slice();

      this.commands.record(
        label,
        () => {
          this.map = this.tools.deepClone(afterMap);
          this.selectedIds = afterSel.slice();
          this.syncMapEverywhere();
        },
        () => {
          this.map = this.tools.deepClone(beforeMap);
          this.selectedIds = beforeSel.slice();
          this.syncMapEverywhere();
        }
      );

      this.syncMapEverywhere();
    }

    syncMapEverywhere() {
      if (this.dom.inputMapName && document.activeElement !== this.dom.inputMapName) {
        this.dom.inputMapName.value = this.map.meta.name || 'de_studio_map';
      }
      if (this.vp3d && typeof this.vp3d.setMap === 'function') {
        this.vp3d.setMap(this.map);
        if (typeof this.vp3d.setSelection === 'function') {
          this.vp3d.setSelection(this.selectedIds);
        }
      }
      Object.values(this.vp2d).forEach((vp) => {
        if (vp && typeof vp.setMap === 'function') {
          vp.setMap(this.map);
          if (typeof vp.setSelection === 'function') {
            vp.setSelection(this.selectedIds);
          }
        }
      });

      this.renderInspectorPanel();
      this.renderWorldPanel();
      this.renderOutlinerPanel();
      this.updateUndoRedoButtons();
      this.updateStatusBar();
      this.scheduleDraftSave();
    }

    syncSelectionOnly() {
      if (this.vp3d && typeof this.vp3d.setSelection === 'function') {
        this.vp3d.setSelection(this.selectedIds);
      }
      Object.values(this.vp2d).forEach((vp) => {
        if (vp && typeof vp.setSelection === 'function') {
          vp.setSelection(this.selectedIds);
        }
      });
      this.renderInspectorPanel();
      this.renderOutlinerPanel();
      this.updateStatusBar();
    }

    // =======================================================================
    // Selection & Lookup Helpers
    // =======================================================================
    findObjectById(id) {
      if (!id) return null;
      for (let i = 0; i < this.map.brushes.length; i += 1) {
        if (this.map.brushes[i].id === id) {
          return { kind: 'brush', item: this.map.brushes[i], index: i };
        }
      }
      for (let i = 0; i < this.map.entities.length; i += 1) {
        if (this.map.entities[i].id === id) {
          return { kind: 'entity', item: this.map.entities[i], index: i };
        }
      }
      return null;
    }

    getSelectedObjects() {
      const list = [];
      for (let i = 0; i < this.selectedIds.length; i += 1) {
        const found = this.findObjectById(this.selectedIds[i]);
        if (found) list.push(found);
      }
      return list;
    }

    getSelectedBrushes() {
      return this.getSelectedObjects().filter((o) => o.kind === 'brush').map((o) => o.item);
    }

    handleViewportSelect(ids, additive) {
      const incoming = Array.isArray(ids)
        ? ids.filter(Boolean)
        : (ids ? [ids] : []);

      // Expand group members if single click on grouped object without additive toggle
      const expanded = [];
      incoming.forEach((id) => {
        if (!expanded.includes(id)) expanded.push(id);
        const found = this.findObjectById(id);
        if (found && found.item.groupId && !additive && incoming.length === 1) {
          const gid = found.item.groupId;
          this.map.brushes.forEach((b) => {
            if (b.groupId === gid && !expanded.includes(b.id)) expanded.push(b.id);
          });
        }
      });

      if (additive) {
        const set = new Set(this.selectedIds);
        expanded.forEach((id) => {
          if (set.has(id)) set.delete(id);
          else set.add(id);
        });
        this.selectedIds = Array.from(set);
      } else {
        this.selectedIds = expanded;
      }

      this.syncSelectionOnly();
    }

    // =======================================================================
    // Viewport Creation, Editing & CSG Callbacks
    // =======================================================================
    createNewBrushFromViewport(spec) {
      const brushTools = ['block', 'wedge', 'stairs', 'arch', 'cylinder'];
      const toolType = this.activeTool === 'block'
        ? 'box'
        : (brushTools.includes(this.activeTool) ? this.activeTool : 'box');
      const requestedType = spec && spec.type
        ? (spec.type === 'block' ? 'box' : spec.type)
        : toolType;

      const brush = this.tools.createBrush(Object.assign({}, spec || {}, {
        type: requestedType,
        material: (spec && spec.material) || this.activeMaterialId
      }));

      this.mutateMap('Create ' + brush.type, (m) => {
        m.brushes.push(brush);
        this.selectedIds = [brush.id];
      });
    }

    placeEntityAt(rawPos, axisMode) {
      const def = this.tools.getEntityDef(this.activeEntityClass);
      const pos = this.tools.snapVec3(Array.isArray(rawPos) ? rawPos : [0, 0, 0], this.gridSize);

      // Lift ground entities placed on Top (X/Y) plane so hull bottom rests cleanly on Z=0
      if ((!axisMode || axisMode === 'top') && pos[2] === 0) {
        pos[2] = Math.round((def.size[2] || 64) * 0.5);
      }

      const ent = this.tools.createEntity({
        classname: this.activeEntityClass,
        pos,
        size: def.size.slice()
      });

      this.mutateMap('Place ' + ent.classname, (m) => {
        m.entities.push(ent);
        this.selectedIds = [ent.id];
      });
    }

    applyObjectPatch(kind, id, patch, label, coalesceDrag) {
      if (!id || !patch || typeof patch !== 'object') return;
      const found = this.findObjectById(id);
      if (!found) return;

      const applyInPlace = () => {
        const target = found.item;
        if (Array.isArray(patch.pos) && patch.pos.length >= 3) {
          target.pos = [Number(patch.pos[0]) || 0, Number(patch.pos[1]) || 0, Number(patch.pos[2]) || 0];
        }
        if (Array.isArray(patch.size) && patch.size.length >= 3) {
          target.size = [
            Math.max(1, Math.abs(Number(patch.size[0]) || 1)),
            Math.max(1, Math.abs(Number(patch.size[1]) || 1)),
            Math.max(1, Math.abs(Number(patch.size[2]) || 1))
          ];
        }
        if (Array.isArray(patch.rot) && patch.rot.length >= 3) {
          target.rot = [Number(patch.rot[0]) || 0, Number(patch.rot[1]) || 0, Number(patch.rot[2]) || 0];
        }
        Object.keys(patch).forEach((k) => {
          if (k === 'pos' || k === 'size' || k === 'rot') return;
          if (k === 'uv' && target.uv) {
            Object.assign(target.uv, patch.uv);
          } else if (k === 'params' && target.params) {
            Object.assign(target.params, patch.params);
          } else if (k === 'properties' && target.properties) {
            target.properties = Object.assign({}, target.properties, patch.properties);
          } else {
            target[k] = patch[k];
          }
        });
      };

      if (coalesceDrag && this.isLmbDown) {
        if (!this._activeDrag) {
          this._activeDrag = {
            label: label || 'Transform Object',
            beforeMap: this.tools.deepClone(this.map),
            beforeSel: this.selectedIds.slice()
          };
        }
        applyInPlace();
        if (this.vp3d && typeof this.vp3d.setMap === 'function') this.vp3d.setMap(this.map);
        Object.values(this.vp2d).forEach((vp) => {
          if (vp && typeof vp.setMap === 'function') vp.setMap(this.map);
        });
        this.updateStatusBar();
        return;
      }

      this.mutateMap(label || 'Update Object', applyInPlace);
    }

    commitActiveDrag() {
      if (!this._activeDrag) return;
      const drag = this._activeDrag;
      this._activeDrag = null;
      const afterMap = this.tools.deepClone(this.map);
      const afterSel = this.selectedIds.slice();

      this.commands.record(
        drag.label,
        () => {
          this.map = this.tools.deepClone(afterMap);
          this.selectedIds = afterSel.slice();
          this.syncMapEverywhere();
        },
        () => {
          this.map = this.tools.deepClone(drag.beforeMap);
          this.selectedIds = drag.beforeSel.slice();
          this.syncMapEverywhere();
        }
      );
      this.syncMapEverywhere();
    }

    performHollowSelected() {
      const brushes = this.getSelectedBrushes();
      if (brushes.length === 0) {
        this.setStatusMessage('Hollow: Select at least 1 brush first');
        return;
      }

      this.mutateMap('Make Hollow Room', (m) => {
        const selectedSet = new Set(brushes.map((b) => b.id));
        const nextBrushes = [];
        const newSelection = [];

        m.brushes.forEach((b) => {
          if (!selectedSet.has(b.id)) {
            nextBrushes.push(b);
          } else {
            const thickness = (b.params && b.params.thickness) || this.gridSize || 16;
            const walls = this.tools.makeHollowRoom(b, thickness);
            walls.forEach((w) => {
              nextBrushes.push(w);
              newSelection.push(w.id);
            });
          }
        });

        m.brushes = nextBrushes;
        this.selectedIds = newSelection;
      });
    }

    performCsgCarve() {
      const cutters = this.getSelectedBrushes();
      if (cutters.length === 0) {
        this.setStatusMessage('CSG Carve: Select a cutter brush overlapping solid walls');
        return;
      }

      let totalCarved = 0;
      const cutterIds = new Set(cutters.map((c) => c.id));
      let working = this.map.brushes.filter((b) => !cutterIds.has(b.id));

      cutters.forEach((cutter) => {
        const carved = this.tools.subtractAABB(working, cutter);
        totalCarved += carved.carvedCount || 0;
        working = carved;
      });

      if (totalCarved === 0) {
        this.setStatusMessage('CSG Carve: Cutter brush did not overlap any solid brushes');
        return;
      }

      this.mutateMap('CSG Carve (' + totalCarved + ' brushes)', (m) => {
        m.brushes = working;
        this.selectedIds = [];
      });
      this.setStatusMessage('CSG Carve split ' + totalCarved + ' overlapping brush(es)');
    }

    performClipByPlane(p1, p2, axisMode) {
      const selected = this.getSelectedBrushes();
      if (selected.length === 0) {
        this.setStatusMessage('Clip Tool: Select a brush before drawing a cut plane');
        return;
      }

      const selSet = new Set(selected.map((b) => b.id));
      let didSplit = false;
      const nextBrushes = [];
      const nextSel = [];

      this.map.brushes.forEach((b) => {
        if (!selSet.has(b.id)) {
          nextBrushes.push(b);
        } else {
          const pieces = this.tools.clipBrushByPlane(b, p1, p2, axisMode);
          if (pieces.length > 1) didSplit = true;
          pieces.forEach((p) => {
            nextBrushes.push(p);
            nextSel.push(p.id);
          });
        }
      });

      if (!didSplit) {
        this.setStatusMessage('Clip Tool: Cut line did not cross selected brush interior');
        return;
      }

      this.mutateMap('Clip Brush', (m) => {
        m.brushes = nextBrushes;
        this.selectedIds = nextSel;
      });
    }

    deleteSelected() {
      if (this.selectedIds.length === 0) return;
      const delSet = new Set(this.selectedIds);
      this.mutateMap('Delete Selection', (m) => {
        m.brushes = m.brushes.filter((b) => !delSet.has(b.id));
        m.entities = m.entities.filter((e) => !delSet.has(e.id));
        this.selectedIds = [];
      });
    }

    duplicateSelected() {
      const objs = this.getSelectedObjects();
      if (objs.length === 0) return;
      const step = this.gridSize || 16;

      this.mutateMap('Duplicate Selection', (m) => {
        const newIds = [];
        objs.forEach(({ kind, item }) => {
          const copy = this.tools.deepClone(item);
          copy.id = this.tools.uid(kind === 'brush' ? 'b' : 'e');
          copy.name = (item.name || copy.id) + '_copy';
          copy.pos = [item.pos[0] + step, item.pos[1] + step, item.pos[2]];
          if (kind === 'brush') m.brushes.push(copy);
          else m.entities.push(copy);
          newIds.push(copy.id);
        });
        this.selectedIds = newIds;
      });
    }

    copySelected() {
      const objs = this.getSelectedObjects();
      if (objs.length === 0) return;
      this.clipboard = objs.map(({ kind, item }) => ({
        kind,
        data: this.tools.deepClone(item)
      }));
      this.setStatusMessage('Copied ' + this.clipboard.length + ' item(s)');
    }

    pasteClipboard() {
      if (!this.clipboard || this.clipboard.length === 0) return;
      const step = this.gridSize || 16;
      this.mutateMap('Paste Selection', (m) => {
        const newIds = [];
        this.clipboard.forEach((entry) => {
          const copy = this.tools.deepClone(entry.data);
          copy.id = this.tools.uid(entry.kind === 'brush' ? 'b' : 'e');
          copy.name = (copy.name || copy.id) + '_paste';
          copy.pos = [copy.pos[0] + step, copy.pos[1] + step, copy.pos[2]];
          if (entry.kind === 'brush') m.brushes.push(copy);
          else m.entities.push(copy);
          newIds.push(copy.id);
        });
        this.selectedIds = newIds;
      });
    }

    groupSelected() {
      const objs = this.getSelectedObjects();
      if (objs.length === 0) return;

      const existingGroups = new Set(objs.map((o) => o.item.groupId).filter(Boolean));
      const shouldUngroup = existingGroups.size === 1 && objs.every((o) => o.item.groupId);
      const nextGroupId = shouldUngroup ? null : this.tools.uid('grp');

      this.mutateMap(shouldUngroup ? 'Ungroup Selection' : 'Group Selection', () => {
        objs.forEach((o) => {
          o.item.groupId = nextGroupId;
        });
      });
      this.setStatusMessage(shouldUngroup ? 'Ungrouped selection' : 'Grouped ' + objs.length + ' items');
    }

    focusSelection() {
      const objs = this.getSelectedObjects();
      let center = [0, 0, 64];
      let span = [512, 512, 256];

      if (objs.length > 0) {
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        objs.forEach(({ item }) => {
          const p = item.pos || [0, 0, 0];
          const s = item.size || [64, 64, 64];
          for (let a = 0; a < 3; a += 1) {
            min[a] = Math.min(min[a], p[a] - s[a] * 0.5);
            max[a] = Math.max(max[a], p[a] + s[a] * 0.5);
          }
        });
        center = [(min[0] + max[0]) * 0.5, (min[1] + max[1]) * 0.5, (min[2] + max[2]) * 0.5];
        span = [Math.max(64, max[0] - min[0]), Math.max(64, max[1] - min[1]), Math.max(64, max[2] - min[2])];
      }

      this.focusTargetAll(center, span);
    }

    focusTargetAll(pos, size) {
      if (this.vp3d && typeof this.vp3d.focusTarget === 'function') {
        this.vp3d.focusTarget(pos, size);
      }
      Object.values(this.vp2d).forEach((vp) => {
        if (vp && typeof vp.focusTarget === 'function') {
          vp.focusTarget(pos, size);
        }
      });
    }

    // =======================================================================
    // Toolbar, Tool Rail, Layout & Hotkey Bindings
    // =======================================================================
    bindToolbar() {
      const d = this.dom;

      if (d.inputMapName) {
        d.inputMapName.addEventListener('change', () => {
          const val = d.inputMapName.value.trim() || 'de_studio_map';
          this.mutateMap('Rename Map', (m) => {
            m.meta.name = val;
          });
        });
      }

      if (d.btnNew) {
        d.btnNew.addEventListener('click', () => this.createNewBlankMap());
      }
      if (d.btnTemplates) {
        d.btnTemplates.addEventListener('click', () => this.openTemplatesModal());
      }
      if (d.btnImport) {
        d.btnImport.addEventListener('click', () => this.openImportModal());
      }
      if (d.btnSaveJson) {
        d.btnSaveJson.addEventListener('click', () => this.saveProjectJson());
      }
      if (d.btnUndo) {
        d.btnUndo.addEventListener('click', () => this.commands.undo());
      }
      if (d.btnRedo) {
        d.btnRedo.addEventListener('click', () => this.commands.redo());
      }
      if (d.btnHollow) {
        d.btnHollow.addEventListener('click', () => this.performHollowSelected());
      }
      if (d.btnCsgCarve) {
        d.btnCsgCarve.addEventListener('click', () => this.performCsgCarve());
      }

      if (d.selectGridSize) {
        d.selectGridSize.addEventListener('change', () => {
          this.setGridSize(Number(d.selectGridSize.value) || 16);
        });
      }
      if (d.selectViewLayout) {
        d.selectViewLayout.addEventListener('change', () => {
          this.setViewLayout(d.selectViewLayout.value || 'quad');
        });
      }
      if (d.selectShadingMode) {
        d.selectShadingMode.addEventListener('change', () => {
          this.setShadingMode(d.selectShadingMode.value || 'lit');
        });
      }

      if (d.btnValidate) {
        d.btnValidate.addEventListener('click', () => this.runValidation());
      }
      if (d.btnRadar) {
        d.btnRadar.addEventListener('click', () => this.openRadarModal());
      }
      if (d.btnExport) {
        d.btnExport.addEventListener('click', () => this.openExportModal());
      }
      if (d.btnCompile) {
        d.btnCompile.addEventListener('click', () => this.openCompileModal());
      }
    }

    bindToolRail() {
      document.querySelectorAll('[data-tool]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setTool(btn.getAttribute('data-tool') || 'select');
        });
      });

      document.querySelectorAll('[data-gizmo]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.setGizmoMode(btn.getAttribute('data-gizmo') || 'translate');
        });
      });

      document.querySelectorAll('[data-cam]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const preset = btn.getAttribute('data-cam') || 'iso';
          if (this.vp3d && typeof this.vp3d.setCameraPreset === 'function') {
            this.vp3d.setCameraPreset(preset);
          }
        });
      });
    }

    bindSidebarTabs() {
      document.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tab = btn.getAttribute('data-tab') || 'inspector';
          this.switchSidebarTab(tab);
        });
      });
    }

    switchSidebarTab(tabName) {
      this.activeTab = tabName;
      document.querySelectorAll('[data-tab]').forEach((btn) => {
        const active = btn.getAttribute('data-tab') === tabName;
        btn.classList.toggle('active', active);
      });

      const mapping = {
        inspector: this.dom.panelInspector,
        entities: this.dom.panelEntities,
        materials: this.dom.panelMaterials,
        world: this.dom.panelWorld,
        outliner: this.dom.panelOutliner
      };

      Object.keys(mapping).forEach((key) => {
        const panel = mapping[key];
        if (!panel) return;
        const isTarget = key === tabName;
        panel.classList.toggle('active', isTarget);
        panel.classList.toggle('hidden', !isTarget);
        panel.style.display = isTarget ? '' : 'none';
      });
    }

    bindDrawerAndModal() {
      if (this.dom.btnCloseDrawer) {
        this.dom.btnCloseDrawer.addEventListener('click', () => {
          if (this.dom.validationDrawer) {
            this.dom.validationDrawer.classList.add('hidden');
            this.dom.validationDrawer.classList.remove('open');
            this.resizeAllViewports();
          }
        });
      }

      if (this.dom.modalClose) {
        this.dom.modalClose.addEventListener('click', () => this.closeModal());
      }
      if (this.dom.modalOverlay) {
        this.dom.modalOverlay.addEventListener('click', (e) => {
          if (e.target === this.dom.modalOverlay) {
            this.closeModal();
          }
        });
      }
    }

    bindKeyboardShortcuts() {
      root.addEventListener('mousedown', (e) => {
        if (e.button === 0) this.isLmbDown = true;
        if (e.button === 2) this.isRmbDown = true;
      });
      root.addEventListener('mouseup', (e) => {
        if (e.button === 0) {
          this.isLmbDown = false;
          this.commitActiveDrag();
        }
        if (e.button === 2) this.isRmbDown = false;
      });
      root.addEventListener('blur', () => {
        this.isLmbDown = false;
        this.isRmbDown = false;
        this.commitActiveDrag();
      });

      root.addEventListener('keydown', (e) => {
        const el = e.target;
        const isTyping = el && (
          el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable
        );

        if (e.key === 'Escape') {
          if (this.dom.modalOverlay && !this.dom.modalOverlay.classList.contains('hidden')) {
            this.closeModal();
            return;
          }
          if (isTyping) {
            el.blur();
            return;
          }
          this.handleViewportSelect([], false);
          return;
        }

        if (e.key === 'F5') {
          e.preventDefault();
          this.runValidation();
          return;
        }
        if (e.key === 'F9') {
          e.preventDefault();
          this.openCompileModal();
          return;
        }

        if (isTyping) return;

        const ctrl = e.ctrlKey || e.metaKey;
        const keyLower = e.key.toLowerCase();

        if (ctrl) {
          if (keyLower === 'z') {
            e.preventDefault();
            if (e.shiftKey) this.commands.redo();
            else this.commands.undo();
            return;
          }
          if (keyLower === 'y') {
            e.preventDefault();
            this.commands.redo();
            return;
          }
          if (keyLower === 'd') {
            e.preventDefault();
            this.duplicateSelected();
            return;
          }
          if (keyLower === 'c') {
            e.preventDefault();
            this.copySelected();
            return;
          }
          if (keyLower === 'v') {
            e.preventDefault();
            this.pasteClipboard();
            return;
          }
          if (keyLower === 'g') {
            e.preventDefault();
            this.groupSelected();
            return;
          }
          if (keyLower === 's') {
            e.preventDefault();
            this.saveProjectJson();
            return;
          }
          return;
        }

        // Ignore single-key tool hotkeys while RMB flycam is active in 3D view
        if (this.isRmbDown || (e.buttons && (e.buttons & 2))) {
          return;
        }

        switch (keyLower) {
          case 'v':
          case 's':
            this.setTool('select');
            break;
          case 'b':
            this.setTool('block');
            break;
          case 'w':
            this.setTool('wedge');
            break;
          case 'e':
            this.setTool('entity');
            break;
          case 'x':
            this.setTool('clip');
            break;
          case 'm':
            this.setTool('measure');
            break;
          case 'h':
            this.performHollowSelected();
            break;
          case 'f':
            this.focusSelection();
            break;
          case '[':
            this.stepGridSize(-1);
            break;
          case ']':
            this.stepGridSize(1);
            break;
          case '1':
            this.setViewLayout('quad');
            break;
          case '2':
            this.setViewLayout('3d');
            break;
          case '3':
            this.setViewLayout('top');
            break;
          case '4':
            this.setViewLayout('front');
            break;
          case 'delete':
          case 'backspace':
            e.preventDefault();
            this.deleteSelected();
            break;
          default:
            break;
        }
      });
    }

    // =======================================================================
    // Mode Setters & Status Bar
    // =======================================================================
    setTool(tool) {
      this.activeTool = tool || 'select';
      document.querySelectorAll('[data-tool]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-tool') === this.activeTool);
      });
      Object.values(this.vp2d).forEach((vp) => {
        if (vp && typeof vp.setTool === 'function') {
          vp.setTool(this.activeTool);
        }
      });
      this.updateStatusBar();
    }

    setGizmoMode(mode) {
      this.gizmoMode = mode || 'translate';
      document.querySelectorAll('[data-gizmo]').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-gizmo') === this.gizmoMode);
      });
      if (this.vp3d && typeof this.vp3d.setTransformMode === 'function') {
        this.vp3d.setTransformMode(this.gizmoMode);
      }
      this.updateStatusBar();
    }

    setShadingMode(mode) {
      this.shadingMode = mode || 'lit';
      if (this.dom.selectShadingMode) {
        this.dom.selectShadingMode.value = this.shadingMode;
      }
      if (this.vp3d && typeof this.vp3d.setShadingMode === 'function') {
        this.vp3d.setShadingMode(this.shadingMode);
      }
    }

    setGridSize(size) {
      const valid = this.tools.GRID_SIZES.includes(Number(size)) ? Number(size) : 16;
      this.gridSize = valid;
      this.map.meta.gridSize = valid;
      if (this.dom.selectGridSize) {
        this.dom.selectGridSize.value = String(valid);
      }
      if (this.vp3d && typeof this.vp3d.setGridSize === 'function') {
        this.vp3d.setGridSize(valid);
      }
      Object.values(this.vp2d).forEach((vp) => {
        if (vp && typeof vp.setGridSize === 'function') {
          vp.setGridSize(valid);
        }
      });
      this.updateStatusBar();
    }

    stepGridSize(delta) {
      const list = this.tools.GRID_SIZES;
      const idx = list.indexOf(this.gridSize);
      const nextIdx = Math.max(0, Math.min(list.length - 1, (idx === -1 ? 4 : idx) + delta));
      this.setGridSize(list[nextIdx]);
    }

    setViewLayout(layout) {
      this.viewLayout = layout || 'quad';
      if (this.dom.selectViewLayout) {
        this.dom.selectViewLayout.value = this.viewLayout;
      }

      const grid = this.dom.viewportGrid;
      const panes = {
        '3d': this.dom.pane3d,
        top: this.dom.paneTop,
        front: this.dom.paneFront,
        side: this.dom.paneSide
      };

      if (grid) {
        grid.classList.toggle('layout-quad', this.viewLayout === 'quad');
        grid.classList.toggle('layout-single', this.viewLayout !== 'quad');
      }

      Object.keys(panes).forEach((key) => {
        const pane = panes[key];
        if (!pane) return;
        const visible = this.viewLayout === 'quad' || this.viewLayout === key;
        pane.classList.toggle('hidden', !visible);
        pane.style.display = visible ? '' : 'none';
      });

      requestAnimationFrame(() => this.resizeAllViewports());
    }

    resizeAllViewports() {
      if (this.vp3d && typeof this.vp3d.resize === 'function') {
        this.vp3d.resize();
      }
      Object.values(this.vp2d).forEach((vp) => {
        if (vp && typeof vp.resize === 'function') {
          vp.resize();
        }
      });
    }

    updateUndoRedoButtons() {
      if (this.dom.btnUndo) {
        this.dom.btnUndo.disabled = !this.commands.canUndo();
        const label = this.commands.peekUndo();
        this.dom.btnUndo.title = label ? ('Undo: ' + label + ' (Ctrl+Z)') : 'Undo (Ctrl+Z)';
      }
      if (this.dom.btnRedo) {
        this.dom.btnRedo.disabled = !this.commands.canRedo();
        const label = this.commands.peekRedo();
        this.dom.btnRedo.title = label ? ('Redo: ' + label + ' (Ctrl+Y)') : 'Redo (Ctrl+Y)';
      }
    }

    updateCoordsDisplay(xyz) {
      if (!this.dom.statusCoords || !xyz) return;
      const x = Array.isArray(xyz) ? xyz[0] : xyz.x;
      const y = Array.isArray(xyz) ? xyz[1] : xyz.y;
      const z = Array.isArray(xyz) ? xyz[2] : xyz.z;
      this.dom.statusCoords.textContent =
        'X: ' + Math.round(Number(x) || 0) +
        '  Y: ' + Math.round(Number(y) || 0) +
        '  Z: ' + Math.round(Number(z) || 0) + ' hu';
    }

    setStatusMessage(msg) {
      if (this.dom.statusSelection) {
        this.dom.statusSelection.textContent = msg;
      }
    }

    updateStatusBar() {
      if (this.dom.statusTool) {
        const extra = this.activeTool === 'entity'
          ? ' [' + this.activeEntityClass + ']'
          : (' [Grid ' + this.gridSize + ' hu]');
        this.dom.statusTool.textContent = 'Tool: ' + this.activeTool.toUpperCase() + extra;
      }
      if (this.dom.statusSelection) {
        if (this.selectedIds.length === 0) {
          this.dom.statusSelection.textContent = 'Selection: None';
        } else if (this.selectedIds.length === 1) {
          const found = this.findObjectById(this.selectedIds[0]);
          if (found) {
            const s = found.item.size || [0, 0, 0];
            this.dom.statusSelection.textContent =
              'Selected: ' + (found.item.name || found.item.id) +
              ' (' + Math.round(s[0]) + 'x' + Math.round(s[1]) + 'x' + Math.round(s[2]) + ' hu)';
          }
        } else {
          this.dom.statusSelection.textContent = 'Selected: ' + this.selectedIds.length + ' objects';
        }
      }
      if (this.dom.statusCounts) {
        this.dom.statusCounts.textContent =
          'Brushes: ' + this.map.brushes.length + ' | Entities: ' + this.map.entities.length;
      }
    }

    // =======================================================================
    // Right Sidebar Panel 1: Inspector
    // =======================================================================
    renderInspectorPanel() {
      const container = this.dom.panelInspector;
      if (!container) return;

      const selected = this.getSelectedObjects();
      if (selected.length === 0) {
        container.innerHTML =
          '<div class="inspector-empty" style="padding:14px;opacity:0.85;font-size:12px;line-height:1.6;">' +
            '<div style="font-weight:700;margin-bottom:6px;">No Object Selected</div>' +
            '<div>Click any brush or entity in 3D or 2D CAD viewports to inspect geometry, UV projection, materials, keyvalues, and Entity I/O.</div>' +
            '<div style="margin-top:12px;padding-top:10px;border-top:1px solid rgba(148,163,184,0.18);">' +
              '<div><strong>Active Material:</strong> ' + escHtml(this.activeMaterialId) + '</div>' +
              '<div><strong>Active Entity:</strong> ' + escHtml(this.activeEntityClass) + '</div>' +
              '<div><strong>Hotkeys:</strong> [B] Block, [W] Wedge, [E] Entity, [X] Clip, [H] Hollow, [F] Focus</div>' +
            '</div>' +
          '</div>';
        return;
      }

      if (selected.length > 1) {
        const brushCount = selected.filter((s) => s.kind === 'brush').length;
        const entCount = selected.length - brushCount;
        const matOptions = this.materials.CATALOG.map((m) =>
          '<option value="' + escHtml(m.id) + '"' + (m.id === this.activeMaterialId ? ' selected' : '') + '>' +
          escHtml(m.name) + ' (' + escHtml(m.category) + ')</option>'
        ).join('');

        container.innerHTML =
          '<div class="inspector-section" style="padding:10px;display:flex;flex-direction:column;gap:10px;">' +
            '<div style="font-weight:700;font-size:13px;">Multi-Selection (' + selected.length + ' items)</div>' +
            '<div style="font-size:12px;opacity:0.8;">' + brushCount + ' brush(es), ' + entCount + ' entity(ies)</div>' +
            (brushCount > 0
              ? '<div>' +
                  '<label style="display:block;font-size:11px;margin-bottom:4px;">Batch Apply Material</label>' +
                  '<select data-role="batch-mat" style="width:100%;">' + matOptions + '</select>' +
                '</div>'
              : '') +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
              '<button type="button" class="btn" data-action="group">Group / Ungroup</button>' +
              '<button type="button" class="btn" data-action="duplicate">Duplicate</button>' +
              '<button type="button" class="btn" data-action="hollow">Hollow Boxes</button>' +
              '<button type="button" class="btn" data-action="delete">Delete All</button>' +
            '</div>' +
          '</div>';

        const matSel = container.querySelector('[data-role="batch-mat"]');
        if (matSel) {
          matSel.addEventListener('change', () => {
            this.applyMaterialToSelected(matSel.value);
          });
        }
        container.querySelectorAll('[data-action]').forEach((btn) => {
          btn.addEventListener('click', () => {
            const act = btn.getAttribute('data-action');
            if (act === 'group') this.groupSelected();
            else if (act === 'duplicate') this.duplicateSelected();
            else if (act === 'hollow') this.performHollowSelected();
            else if (act === 'delete') this.deleteSelected();
          });
        });
        return;
      }

      const { kind, item } = selected[0];
      if (kind === 'brush') {
        this.renderBrushInspector(container, item);
      } else {
        this.renderEntityInspector(container, item);
      }
    }

    renderBrushInspector(container, b) {
      const step = this.gridSize || 1;
      const typeOpts = this.tools.BRUSH_TYPES.map((t) =>
        '<option value="' + t + '"' + (b.type === t ? ' selected' : '') + '>' + t.toUpperCase() + '</option>'
      ).join('');
      const clipOpts = this.tools.CLIP_TYPES.map((c) =>
        '<option value="' + c + '"' + (b.clipType === c ? ' selected' : '') + '>' + c.toUpperCase() + '</option>'
      ).join('');
      const matOpts = this.materials.CATALOG.map((m) =>
        '<option value="' + escHtml(m.id) + '"' + (b.material === m.id ? ' selected' : '') + '>' +
        escHtml(m.name) + ' [' + escHtml(m.category) + ']</option>'
      ).join('');

      const uv = b.uv || this.tools.DEFAULT_UV;
      const params = b.params || this.tools.DEFAULT_PARAMS;

      container.innerHTML =
        '<div class="inspector-form" style="padding:10px;display:flex;flex-direction:column;gap:10px;font-size:12px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<strong>BRUSH INSPECTOR</strong>' +
            '<span style="opacity:0.7;font-family:monospace;">' + escHtml(b.id) + (b.groupId ? ' [' + escHtml(b.groupId) + ']' : '') + '</span>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Name</label>' +
            '<input type="text" data-field="name" value="' + escHtml(b.name) + '" style="width:100%;" />' +
          '</div>' +

          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
            '<div>' +
              '<label style="display:block;font-size:11px;margin-bottom:3px;">Primitive Type</label>' +
              '<select data-field="type" style="width:100%;">' + typeOpts + '</select>' +
            '</div>' +
            '<div>' +
              '<label style="display:block;font-size:11px;margin-bottom:3px;">Collision / Clip</label>' +
              '<select data-field="clipType" style="width:100%;">' + clipOpts + '</select>' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Position Center (X / Y / Z hu)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">' +
              '<input type="number" step="' + step + '" data-vec="pos" data-idx="0" value="' + Number(b.pos[0]) + '" />' +
              '<input type="number" step="' + step + '" data-vec="pos" data-idx="1" value="' + Number(b.pos[1]) + '" />' +
              '<input type="number" step="' + step + '" data-vec="pos" data-idx="2" value="' + Number(b.pos[2]) + '" />' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Dimensions Full (W / L / H hu)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">' +
              '<input type="number" min="1" step="' + step + '" data-vec="size" data-idx="0" value="' + Number(b.size[0]) + '" />' +
              '<input type="number" min="1" step="' + step + '" data-vec="size" data-idx="1" value="' + Number(b.size[1]) + '" />' +
              '<input type="number" min="1" step="' + step + '" data-vec="size" data-idx="2" value="' + Number(b.size[2]) + '" />' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Rotation (Pitch / Yaw / Roll deg)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">' +
              '<input type="number" step="5" data-vec="rot" data-idx="0" value="' + Number(b.rot[0]) + '" />' +
              '<input type="number" step="5" data-vec="rot" data-idx="1" value="' + Number(b.rot[1]) + '" />' +
              '<input type="number" step="5" data-vec="rot" data-idx="2" value="' + Number(b.rot[2]) + '" />' +
            '</div>' +
          '</div>' +

          '<div style="padding-top:6px;border-top:1px solid rgba(148,163,184,0.16);">' +
            '<label style="display:block;font-size:11px;margin-bottom:4px;">Parametric Settings (Stairs / Arch / Cylinder / Hollow)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
              '<label style="font-size:11px;">Steps <input type="number" min="2" max="64" data-param="steps" value="' + Number(params.steps) + '" style="width:100%;" /></label>' +
              '<label style="font-size:11px;">Sides <input type="number" min="3" max="64" data-param="sides" value="' + Number(params.sides) + '" style="width:100%;" /></label>' +
              '<label style="font-size:11px;">Wall Thick <input type="number" min="2" max="256" data-param="thickness" value="' + Number(params.thickness) + '" style="width:100%;" /></label>' +
              '<label style="font-size:11px;">Arch Deg <input type="number" min="30" max="360" data-param="archAngle" value="' + Number(params.archAngle) + '" style="width:100%;" /></label>' +
            '</div>' +
          '</div>' +

          '<div style="padding-top:6px;border-top:1px solid rgba(148,163,184,0.16);">' +
            '<label style="display:block;font-size:11px;margin-bottom:4px;">Surface Material</label>' +
            '<div style="display:flex;gap:8px;align-items:center;">' +
              '<div data-role="mat-preview" style="width:44px;height:44px;flex-shrink:0;border-radius:4px;overflow:hidden;border:1px solid rgba(255,255,255,0.2);"></div>' +
              '<select data-field="material" style="flex:1;min-width:0;">' + matOpts + '</select>' +
            '</div>' +
          '</div>' +

          '<div style="padding-top:6px;border-top:1px solid rgba(148,163,184,0.16);">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">' +
              '<label style="font-size:11px;">UV Texture Projection</label>' +
              '<div style="display:flex;gap:4px;">' +
                '<button type="button" class="btn" data-uv-action="reset" style="padding:2px 6px;font-size:11px;">Reset UV</button>' +
                '<button type="button" class="btn" data-uv-action="fit" style="padding:2px 6px;font-size:11px;">Fit UV</button>' +
              '</div>' +
            '</div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">' +
              '<label style="font-size:10px;">Scale U<input type="number" step="0.05" min="0.01" data-uv="scaleU" value="' + Number(uv.scaleU) + '" style="width:100%;" /></label>' +
              '<label style="font-size:10px;">Scale V<input type="number" step="0.05" min="0.01" data-uv="scaleV" value="' + Number(uv.scaleV) + '" style="width:100%;" /></label>' +
              '<label style="font-size:10px;">Rot Deg<input type="number" step="15" data-uv="rot" value="' + Number(uv.rot) + '" style="width:100%;" /></label>' +
            '</div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px;">' +
              '<label style="font-size:10px;">Offset U<input type="number" step="8" data-uv="offsetU" value="' + Number(uv.offsetU) + '" style="width:100%;" /></label>' +
              '<label style="font-size:10px;">Offset V<input type="number" step="8" data-uv="offsetV" value="' + Number(uv.offsetV) + '" style="width:100%;" /></label>' +
            '</div>' +
          '</div>' +

          '<div style="padding-top:6px;border-top:1px solid rgba(148,163,184,0.16);display:flex;flex-direction:column;gap:5px;">' +
            '<label style="font-size:11px;">Quick Prefab Conversions</label>' +
            '<button type="button" class="btn" data-prefab="hollow">Make Hollow Room</button>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:5px;">' +
              '<button type="button" class="btn" data-prefab="trigger">Convert to Trigger</button>' +
              '<button type="button" class="btn" data-prefab="bombsite">Convert to Bombsite</button>' +
            '</div>' +
          '</div>' +
        '</div>';

      // Mount canvas material preview
      const previewSlot = container.querySelector('[data-role="mat-preview"]');
      const texCanvas = this.materials.getTextureCanvas(b.material, 64);
      if (previewSlot && texCanvas) {
        const clone = document.createElement('canvas');
        clone.width = 44;
        clone.height = 44;
        clone.getContext('2d').drawImage(texCanvas, 0, 0, 44, 44);
        previewSlot.appendChild(clone);
      }

      container.querySelectorAll('[data-field]').forEach((input) => {
        input.addEventListener('change', () => {
          const field = input.getAttribute('data-field');
          const patch = { [field]: input.value };
          if (field === 'material') {
            this.activeMaterialId = input.value;
            this.renderMaterialsPanel();
          }
          if (field === 'clipType') {
            patch.detail = input.value === 'detail';
            if (input.value === 'clip') patch.material = 'toolsclip';
            if (input.value === 'trigger') patch.material = 'toolstrigger';
          }
          this.applyObjectPatch('brush', b.id, patch, 'Edit Brush ' + field);
        });
      });

      container.querySelectorAll('[data-vec]').forEach((input) => {
        input.addEventListener('change', () => {
          const vecName = input.getAttribute('data-vec');
          const idx = Number(input.getAttribute('data-idx'));
          const nextVec = b[vecName].slice();
          nextVec[idx] = vecName === 'size' ? Math.max(1, Number(input.value) || 1) : (Number(input.value) || 0);
          this.applyObjectPatch('brush', b.id, { [vecName]: nextVec }, 'Edit Brush ' + vecName);
        });
      });

      container.querySelectorAll('[data-param]').forEach((input) => {
        input.addEventListener('change', () => {
          const key = input.getAttribute('data-param');
          this.applyObjectPatch('brush', b.id, { params: { [key]: Number(input.value) || 8 } }, 'Edit Brush Param');
        });
      });

      container.querySelectorAll('[data-uv]').forEach((input) => {
        input.addEventListener('change', () => {
          const key = input.getAttribute('data-uv');
          const val = Number(input.value);
          this.applyObjectPatch('brush', b.id, { uv: { [key]: Number.isFinite(val) ? val : 0 } }, 'Adjust UV');
        });
      });

      container.querySelectorAll('[data-uv-action]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const act = btn.getAttribute('data-uv-action');
          if (act === 'reset') {
            this.applyObjectPatch('brush', b.id, {
              uv: Object.assign({}, this.tools.DEFAULT_UV)
            }, 'Reset UV');
          } else if (act === 'fit') {
            const fitU = Math.max(0.05, Math.round((b.size[0] / 128) * 100) / 100);
            const fitV = Math.max(0.05, Math.round((Math.max(b.size[1], b.size[2]) / 128) * 100) / 100);
            this.applyObjectPatch('brush', b.id, {
              uv: { scaleU: fitU, scaleV: fitV, offsetU: 0, offsetV: 0, rot: 0 }
            }, 'Fit UV');
          }
        });
      });

      container.querySelectorAll('[data-prefab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const pf = btn.getAttribute('data-prefab');
          if (pf === 'hollow') {
            this.performHollowSelected();
          } else if (pf === 'trigger') {
            this.convertBrushToEntity(b, 'trigger_multiple');
          } else if (pf === 'bombsite') {
            this.convertBrushToEntity(b, 'func_bomb_target');
          }
        });
      });
    }

    convertBrushToEntity(brush, classname) {
      const ent = this.tools.createEntity({
        classname,
        name: classname === 'func_bomb_target' ? ('bombsite_' + this.tools.uid('site')) : ('trigger_' + this.tools.uid('trg')),
        pos: brush.pos.slice(),
        size: brush.size.slice(),
        rot: brush.rot.slice()
      });

      this.mutateMap('Convert Brush to ' + classname, (m) => {
        m.brushes = m.brushes.filter((x) => x.id !== brush.id);
        m.entities.push(ent);
        this.selectedIds = [ent.id];
      });
    }

    renderEntityInspector(container, ent) {
      const step = this.gridSize || 1;
      const def = this.tools.getEntityDef(ent.classname);

      const classOpts = this.tools.ENTITY_CATALOG.map((c) =>
        '<option value="' + escHtml(c.classname) + '"' + (c.classname === ent.classname ? ' selected' : '') + '>' +
        escHtml(c.classname) + ' — ' + escHtml(c.label) + '</option>'
      ).join('');

      const propKeys = Object.keys(ent.properties || {});
      const propsHtml = propKeys.map((key) =>
        '<div style="display:grid;grid-template-columns:1fr 1.2fr auto;gap:4px;align-items:center;margin-bottom:4px;">' +
          '<span style="font-family:monospace;font-size:11px;overflow:hidden;text-overflow:ellipsis;" title="' + escHtml(key) + '">' + escHtml(key) + '</span>' +
          '<input type="text" data-prop-key="' + escHtml(key) + '" value="' + escHtml(ent.properties[key]) + '" />' +
          '<button type="button" class="btn" data-prop-del="' + escHtml(key) + '" style="padding:2px 6px;">&times;</button>' +
        '</div>'
      ).join('');

      const namedTargets = this.map.entities
        .filter((e) => e.name && e.id !== ent.id)
        .map((e) => e.name);

      const outputChoices = (def.outputs && def.outputs.length ? def.outputs : ['OnTrigger', 'OnStartTouch', 'OnOpen', 'OnPlayerSpawn']);

      const ioRowsHtml = (ent.io || []).map((conn, idx) => {
        const targetEnt = this.map.entities.find((x) => x.name === conn.target);
        const targetDef = targetEnt ? this.tools.getEntityDef(targetEnt.classname) : null;
        const inputChoices = (targetDef && targetDef.inputs && targetDef.inputs.length)
          ? targetDef.inputs
          : ['Open', 'Close', 'Toggle', 'Enable', 'Disable', 'TurnOn', 'TurnOff', 'Trigger'];

        const targetOptions = ['<option value="">-- target --</option>']
          .concat(namedTargets.map((tName) =>
            '<option value="' + escHtml(tName) + '"' + (conn.target === tName ? ' selected' : '') + '>' + escHtml(tName) + '</option>'
          ))
          .concat(conn.target && !namedTargets.includes(conn.target)
            ? ['<option value="' + escHtml(conn.target) + '" selected>' + escHtml(conn.target) + '</option>']
            : [])
          .join('');

        return (
          '<div style="padding:6px;border:1px solid rgba(148,163,184,0.18);border-radius:4px;margin-bottom:6px;display:flex;flex-direction:column;gap:4px;">' +
            '<div style="display:grid;grid-template-columns:1fr 1fr auto;gap:4px;">' +
              '<input type="text" data-io-idx="' + idx + '" data-io-field="output" value="' + escHtml(conn.output) + '" placeholder="Output (' + escHtml(outputChoices[0] || 'OnTrigger') + ')" />' +
              '<select data-io-idx="' + idx + '" data-io-field="target">' + targetOptions + '</select>' +
              '<button type="button" class="btn" data-io-del="' + idx + '" style="padding:2px 6px;">&times;</button>' +
            '</div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 64px;gap:4px;">' +
              '<input type="text" data-io-idx="' + idx + '" data-io-field="input" value="' + escHtml(conn.input) + '" placeholder="Input (' + escHtml(inputChoices[0] || 'Toggle') + ')" />' +
              '<input type="text" data-io-idx="' + idx + '" data-io-field="param" value="' + escHtml(conn.param || '') + '" placeholder="Param" />' +
              '<input type="number" step="0.1" min="0" data-io-idx="' + idx + '" data-io-field="delay" value="' + Number(conn.delay || 0) + '" title="Delay (sec)" />' +
            '</div>' +
          '</div>'
        );
      }).join('');

      container.innerHTML =
        '<div class="inspector-form" style="padding:10px;display:flex;flex-direction:column;gap:10px;font-size:12px;">' +
          '<div style="display:flex;justify-content:space-between;align-items:center;">' +
            '<strong>ENTITY INSPECTOR</strong>' +
            '<span style="opacity:0.7;font-family:monospace;">' + escHtml(ent.id) + '</span>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Classname</label>' +
            '<select data-ent-field="classname" style="width:100%;">' + classOpts + '</select>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Targetname (Entity I/O Name)</label>' +
            '<input type="text" data-ent-field="name" value="' + escHtml(ent.name) + '" style="width:100%;" />' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Origin (X / Y / Z hu)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">' +
              '<input type="number" step="' + step + '" data-ent-vec="pos" data-idx="0" value="' + Number(ent.pos[0]) + '" />' +
              '<input type="number" step="' + step + '" data-ent-vec="pos" data-idx="1" value="' + Number(ent.pos[1]) + '" />' +
              '<input type="number" step="' + step + '" data-ent-vec="pos" data-idx="2" value="' + Number(ent.pos[2]) + '" />' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Bounds Size (W / L / H hu)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">' +
              '<input type="number" min="4" step="' + step + '" data-ent-vec="size" data-idx="0" value="' + Number(ent.size[0]) + '" />' +
              '<input type="number" min="4" step="' + step + '" data-ent-vec="size" data-idx="1" value="' + Number(ent.size[1]) + '" />' +
              '<input type="number" min="4" step="' + step + '" data-ent-vec="size" data-idx="2" value="' + Number(ent.size[2]) + '" />' +
            '</div>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Angles (Pitch / Yaw / Roll deg)</label>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;">' +
              '<input type="number" step="15" data-ent-vec="rot" data-idx="0" value="' + Number(ent.rot[0]) + '" />' +
              '<input type="number" step="15" data-ent-vec="rot" data-idx="1" value="' + Number(ent.rot[1]) + '" />' +
              '<input type="number" step="15" data-ent-vec="rot" data-idx="2" value="' + Number(ent.rot[2]) + '" />' +
            '</div>' +
          '</div>' +

          '<div style="padding-top:6px;border-top:1px solid rgba(148,163,184,0.16);">' +
            '<label style="display:block;font-size:11px;margin-bottom:6px;font-weight:600;">KeyValue Properties</label>' +
            (propsHtml || '<div style="opacity:0.6;margin-bottom:6px;">No custom keyvalues</div>') +
            '<div style="display:grid;grid-template-columns:1fr 1fr auto;gap:4px;margin-top:4px;">' +
              '<input type="text" data-role="new-kv-key" placeholder="key" />' +
              '<input type="text" data-role="new-kv-val" placeholder="value" />' +
              '<button type="button" class="btn" data-role="add-kv">+ KV</button>' +
            '</div>' +
          '</div>' +

          '<div style="padding-top:6px;border-top:1px solid rgba(148,163,184,0.16);">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">' +
              '<label style="font-size:11px;font-weight:600;">Entity I/O Connections (' + (ent.io ? ent.io.length : 0) + ')</label>' +
              '<button type="button" class="btn" data-role="add-io" style="padding:2px 8px;font-size:11px;">+ Add Output</button>' +
            '</div>' +
            (ioRowsHtml || '<div style="opacity:0.6;font-size:11px;">No outputs wired yet.</div>') +
          '</div>' +
        '</div>';

      container.querySelectorAll('[data-ent-field]').forEach((el) => {
        el.addEventListener('change', () => {
          const field = el.getAttribute('data-ent-field');
          if (field === 'classname') {
            const nextDef = this.tools.getEntityDef(el.value);
            this.applyObjectPatch('entity', ent.id, {
              classname: el.value,
              size: nextDef.size.slice(),
              properties: Object.assign({}, nextDef.properties, ent.properties)
            }, 'Change Entity Class');
          } else {
            this.applyObjectPatch('entity', ent.id, { [field]: el.value }, 'Rename Entity');
          }
        });
      });

      container.querySelectorAll('[data-ent-vec]').forEach((el) => {
        el.addEventListener('change', () => {
          const vecName = el.getAttribute('data-ent-vec');
          const idx = Number(el.getAttribute('data-idx'));
          const next = ent[vecName].slice();
          next[idx] = vecName === 'size' ? Math.max(4, Number(el.value) || 16) : (Number(el.value) || 0);
          this.applyObjectPatch('entity', ent.id, { [vecName]: next }, 'Edit Entity ' + vecName);
        });
      });

      container.querySelectorAll('[data-prop-key]').forEach((el) => {
        el.addEventListener('change', () => {
          const key = el.getAttribute('data-prop-key');
          this.applyObjectPatch('entity', ent.id, { properties: { [key]: el.value } }, 'Edit KeyValue');
        });
      });

      container.querySelectorAll('[data-prop-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const key = btn.getAttribute('data-prop-del');
          this.mutateMap('Remove KeyValue', () => {
            delete ent.properties[key];
          });
        });
      });

      const addKvBtn = container.querySelector('[data-role="add-kv"]');
      if (addKvBtn) {
        addKvBtn.addEventListener('click', () => {
          const kInput = container.querySelector('[data-role="new-kv-key"]');
          const vInput = container.querySelector('[data-role="new-kv-val"]');
          const key = kInput ? kInput.value.trim() : '';
          if (!key) return;
          this.applyObjectPatch('entity', ent.id, {
            properties: { [key]: vInput ? vInput.value : '' }
          }, 'Add KeyValue');
        });
      }

      const addIoBtn = container.querySelector('[data-role="add-io"]');
      if (addIoBtn) {
        addIoBtn.addEventListener('click', () => {
          const defaultOut = (def.outputs && def.outputs[0]) || 'OnTrigger';
          const defaultTarget = namedTargets[0] || '';
          this.mutateMap('Add Entity I/O', () => {
            if (!Array.isArray(ent.io)) ent.io = [];
            ent.io.push({
              output: defaultOut,
              target: defaultTarget,
              input: 'Toggle',
              param: '',
              delay: 0,
              once: false
            });
          });
        });
      }

      container.querySelectorAll('[data-io-field]').forEach((el) => {
        el.addEventListener('change', () => {
          const idx = Number(el.getAttribute('data-io-idx'));
          const field = el.getAttribute('data-io-field');
          this.mutateMap('Update Entity I/O', () => {
            if (ent.io && ent.io[idx]) {
              ent.io[idx][field] = field === 'delay' ? (Number(el.value) || 0) : el.value;
            }
          });
        });
      });

      container.querySelectorAll('[data-io-del]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const idx = Number(btn.getAttribute('data-io-del'));
          this.mutateMap('Delete Entity I/O', () => {
            if (ent.io) ent.io.splice(idx, 1);
          });
        });
      });
    }

    // =======================================================================
    // Right Sidebar Panel 2: Entities Catalog (24 CS2 Entities)
    // =======================================================================
    renderEntitiesPanel() {
      const container = this.dom.panelEntities;
      if (!container) return;

      const q = this.entitySearch.trim().toLowerCase();
      const filtered = this.tools.ENTITY_CATALOG.filter((item) => {
        if (this.entityCategory !== 'All' && item.category !== this.entityCategory) return false;
        if (q && !item.classname.toLowerCase().includes(q) && !item.label.toLowerCase().includes(q)) return false;
        return true;
      });

      const catPills = this.tools.ENTITY_CATEGORIES.map((cat) =>
        '<button type="button" class="btn' + (this.entityCategory === cat ? ' active' : '') + '" data-ent-cat="' + escHtml(cat) + '" style="padding:3px 7px;font-size:11px;">' +
        escHtml(cat) + '</button>'
      ).join('');

      const cardsHtml = filtered.map((item) => {
        const isSel = item.classname === this.activeEntityClass;
        return (
          '<div data-ent-card="' + escHtml(item.classname) + '" class="entity-card' + (isSel ? ' active' : '') + '" ' +
               'style="padding:8px;border-radius:5px;border:1px solid ' + (isSel ? 'rgba(56,189,248,0.85)' : 'rgba(148,163,184,0.18)') + ';cursor:pointer;display:flex;flex-direction:column;gap:4px;">' +
            '<div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">' +
              '<div style="display:flex;align-items:center;gap:6px;min-width:0;">' +
                '<span style="width:10px;height:10px;border-radius:50%;flex-shrink:0;background:' + escHtml(item.color) + ';"></span>' +
                '<strong style="font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(item.label) + '</strong>' +
              '</div>' +
              '<button type="button" class="btn" data-spawn-now="' + escHtml(item.classname) + '" style="padding:2px 6px;font-size:10px;">Spawn</button>' +
            '</div>' +
            '<div style="font-family:monospace;font-size:11px;opacity:0.78;">' + escHtml(item.classname) + ' (' + item.size.join('x') + ')</div>' +
            '<div style="font-size:11px;opacity:0.7;line-height:1.35;">' + escHtml(item.description) + '</div>' +
          '</div>'
        );
      }).join('');

      container.innerHTML =
        '<div style="padding:10px;display:flex;flex-direction:column;gap:8px;">' +
          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">' +
            '<button type="button" class="btn" data-role="spawn-center">Spawn at Center</button>' +
            '<button type="button" class="btn" data-role="gen-5v5">Auto 5v5 Spawns</button>' +
          '</div>' +
          '<input type="search" data-role="ent-search" placeholder="Filter 24 CS2 entities..." value="' + escHtml(this.entitySearch) + '" style="width:100%;" />' +
          '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + catPills + '</div>' +
          '<div style="display:flex;flex-direction:column;gap:6px;">' + cardsHtml + '</div>' +
        '</div>';

      const searchEl = container.querySelector('[data-role="ent-search"]');
      if (searchEl) {
        searchEl.addEventListener('input', () => {
          this.entitySearch = searchEl.value;
          this.renderEntitiesPanel();
          const nextInput = container.querySelector('[data-role="ent-search"]');
          if (nextInput) {
            nextInput.focus();
            nextInput.setSelectionRange(nextInput.value.length, nextInput.value.length);
          }
        });
      }

      container.querySelectorAll('[data-ent-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.entityCategory = btn.getAttribute('data-ent-cat') || 'All';
          this.renderEntitiesPanel();
        });
      });

      container.querySelectorAll('[data-ent-card]').forEach((card) => {
        card.addEventListener('click', (e) => {
          if (e.target && e.target.hasAttribute('data-spawn-now')) return;
          this.activeEntityClass = card.getAttribute('data-ent-card');
          this.setTool('entity');
          this.renderEntitiesPanel();
        });
      });

      container.querySelectorAll('[data-spawn-now]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.activeEntityClass = btn.getAttribute('data-spawn-now');
          this.placeEntityAt([0, 0, 0], 'top');
          this.renderEntitiesPanel();
        });
      });

      const spawnCenterBtn = container.querySelector('[data-role="spawn-center"]');
      if (spawnCenterBtn) {
        spawnCenterBtn.addEventListener('click', () => {
          this.placeEntityAt([0, 0, 0], 'top');
        });
      }

      const gen5v5Btn = container.querySelector('[data-role="gen-5v5"]');
      if (gen5v5Btn) {
        gen5v5Btn.addEventListener('click', () => {
          const spawns = this.tools.generate5v5Spawns(this.map);
          this.mutateMap('Auto-Generate 5v5 Spawns', (m) => {
            m.entities = m.entities.filter(
              (e) => e.classname !== 'info_player_terrorist' && e.classname !== 'info_player_counterterrorist'
            ).concat(spawns);
            this.selectedIds = spawns.map((s) => s.id);
          });
          this.setStatusMessage('Generated 5 T + 5 CT spawns');
        });
      }
    }

    // =======================================================================
    // Right Sidebar Panel 3: Materials Browser (26 Procedural Materials)
    // =======================================================================
    applyMaterialToSelected(matId) {
      this.activeMaterialId = matId;
      const brushes = this.getSelectedBrushes();
      if (brushes.length > 0) {
        const mat = this.materials.getMaterial(matId);
        this.mutateMap('Apply Material ' + matId, () => {
          brushes.forEach((b) => {
            b.material = mat.id;
            if (mat.clipType) b.clipType = mat.clipType;
          });
        });
      }
      this.renderMaterialsPanel();
    }

    renderMaterialsPanel() {
      const container = this.dom.panelMaterials;
      if (!container) return;

      const q = this.materialSearch.trim().toLowerCase();
      const list = this.materials.listMaterials(this.materialCategory).filter((m) => {
        if (!q) return true;
        return m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
      });

      const catBtns = this.materials.CATEGORIES.map((cat) =>
        '<button type="button" class="btn' + (this.materialCategory === cat ? ' active' : '') + '" data-mat-cat="' + escHtml(cat) + '" style="padding:3px 7px;font-size:11px;">' +
        escHtml(cat) + '</button>'
      ).join('');

      const gridHtml = list.map((m) => {
        const active = m.id === this.activeMaterialId;
        return (
          '<div data-mat-id="' + escHtml(m.id) + '" class="material-card' + (active ? ' active' : '') + '" ' +
               'style="padding:6px;border-radius:5px;border:1px solid ' + (active ? 'rgba(245,158,11,0.95)' : 'rgba(148,163,184,0.2)') + ';cursor:pointer;display:flex;flex-direction:column;gap:4px;align-items:center;text-align:center;">' +
            '<div data-mat-thumb="' + escHtml(m.id) + '" style="width:68px;height:68px;border-radius:4px;overflow:hidden;"></div>' +
            '<div style="font-size:11px;font-weight:600;line-height:1.2;">' + escHtml(m.name) + '</div>' +
            '<div style="font-family:monospace;font-size:10px;opacity:0.68;word-break:break-all;">' + escHtml(m.id) + '</div>' +
          '</div>'
        );
      }).join('');

      container.innerHTML =
        '<div style="padding:10px;display:flex;flex-direction:column;gap:8px;">' +
          '<input type="search" data-role="mat-search" placeholder="Search 26 CS2 materials..." value="' + escHtml(this.materialSearch) + '" style="width:100%;" />' +
          '<div style="display:flex;flex-wrap:wrap;gap:4px;">' + catBtns + '</div>' +
          '<div style="display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;">' + gridHtml + '</div>' +
        '</div>';

      container.querySelectorAll('[data-mat-thumb]').forEach((slot) => {
        const matId = slot.getAttribute('data-mat-thumb');
        const srcCanvas = this.materials.getTextureCanvas(matId, 68);
        if (srcCanvas) {
          const thumb = document.createElement('canvas');
          thumb.width = 68;
          thumb.height = 68;
          thumb.getContext('2d').drawImage(srcCanvas, 0, 0, 68, 68);
          slot.appendChild(thumb);
        }
      });

      const searchEl = container.querySelector('[data-role="mat-search"]');
      if (searchEl) {
        searchEl.addEventListener('input', () => {
          this.materialSearch = searchEl.value;
          this.renderMaterialsPanel();
          const next = container.querySelector('[data-role="mat-search"]');
          if (next) {
            next.focus();
            next.setSelectionRange(next.value.length, next.value.length);
          }
        });
      }

      container.querySelectorAll('[data-mat-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.materialCategory = btn.getAttribute('data-mat-cat') || 'All';
          this.renderMaterialsPanel();
        });
      });

      container.querySelectorAll('[data-mat-id]').forEach((card) => {
        card.addEventListener('click', () => {
          const matId = card.getAttribute('data-mat-id');
          this.applyMaterialToSelected(matId);
        });
      });
    }

    // =======================================================================
    // Right Sidebar Panel 4: World & Sky Settings
    // =======================================================================
    renderWorldPanel() {
      const container = this.dom.panelWorld;
      if (!container) return;

      const meta = this.map.meta;
      const world = this.map.world;

      const modeOpts = GAME_MODES.map((gm) =>
        '<option value="' + gm.id + '"' + (meta.gameMode === gm.id ? ' selected' : '') + '>' + escHtml(gm.label) + '</option>'
      ).join('');

      const skyList = SKY_PRESETS.includes(world.skyname) ? SKY_PRESETS : SKY_PRESETS.concat([world.skyname]);
      const skyOpts = skyList.map((sky) =>
        '<option value="' + escHtml(sky) + '"' + (world.skyname === sky ? ' selected' : '') + '>' + escHtml(sky) + '</option>'
      ).join('');

      const tCount = this.map.entities.filter((e) => e.classname === 'info_player_terrorist').length;
      const ctCount = this.map.entities.filter((e) => e.classname === 'info_player_counterterrorist').length;
      const siteCount = this.map.entities.filter((e) => e.classname === 'func_bomb_target').length;
      const lightCount = this.map.entities.filter((e) => e.classname.startsWith('light_')).length;

      container.innerHTML =
        '<div style="padding:10px;display:flex;flex-direction:column;gap:10px;font-size:12px;">' +
          '<strong>WORLD &amp; ENVIRONMENT</strong>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">Author</label>' +
            '<input type="text" data-meta="author" value="' + escHtml(meta.author) + '" style="width:100%;" />' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">CS2 Game Mode</label>' +
            '<select data-meta="gameMode" style="width:100%;">' + modeOpts + '</select>' +
          '</div>' +

          '<div>' +
            '<label style="display:block;font-size:11px;margin-bottom:3px;">2D / 3D Skybox Material</label>' +
            '<select data-world="skyname" style="width:100%;">' + skyOpts + '</select>' +
          '</div>' +

          '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
            '<label style="font-size:11px;">Sky Ambient<input type="color" data-world="ambientColor" value="' + escHtml(world.ambientColor) + '" style="width:100%;height:30px;" /></label>' +
            '<label style="font-size:11px;">Sun Color<input type="color" data-world="sunColor" value="' + escHtml(world.sunColor) + '" style="width:100%;height:30px;" /></label>' +
          '</div>' +

          '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;">' +
            '<label style="font-size:11px;">Sun Pitch<input type="number" min="-90" max="0" step="5" data-world-num="sunPitch" value="' + Number(world.sunPitch) + '" style="width:100%;" /></label>' +
            '<label style="font-size:11px;">Sun Yaw<input type="number" min="0" max="360" step="5" data-world-num="sunYaw" value="' + Number(world.sunYaw) + '" style="width:100%;" /></label>' +
            '<label style="font-size:11px;">Intensity<input type="number" min="0" max="12" step="0.2" data-world-num="sunIntensity" value="' + Number(world.sunIntensity) + '" style="width:100%;" /></label>' +
          '</div>' +

          '<div style="display:flex;align-items:center;justify-content:space-between;padding-top:4px;">' +
            '<label style="display:flex;align-items:center;gap:6px;cursor:pointer;">' +
              '<input type="checkbox" data-world-bool="fogEnabled"' + (world.fogEnabled ? ' checked' : '') + ' /> Enable Atmospheric Fog' +
            '</label>' +
            '<input type="number" step="0.0001" min="0" max="0.02" data-world-num="fogDensity" value="' + Number(world.fogDensity) + '" style="width:84px;" title="Fog Density" />' +
          '</div>' +

          '<div style="padding:10px;border-radius:6px;border:1px solid rgba(148,163,184,0.2);margin-top:6px;">' +
            '<div style="font-weight:700;margin-bottom:6px;font-size:11px;">MAP TELEMETRY SUMMARY</div>' +
            '<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:11px;">' +
              '<div>Brushes: <strong>' + this.map.brushes.length + '</strong></div>' +
              '<div>Entities: <strong>' + this.map.entities.length + '</strong></div>' +
              '<div>T Spawns: <strong>' + tCount + '</strong></div>' +
              '<div>CT Spawns: <strong>' + ctCount + '</strong></div>' +
              '<div>Bombsites: <strong>' + siteCount + '</strong></div>' +
              '<div>Light Sources: <strong>' + lightCount + '</strong></div>' +
            '</div>' +
          '</div>' +
        '</div>';

      container.querySelectorAll('[data-meta]').forEach((el) => {
        el.addEventListener('change', () => {
          const key = el.getAttribute('data-meta');
          this.mutateMap('Update Map ' + key, (m) => {
            m.meta[key] = el.value;
          });
        });
      });

      container.querySelectorAll('[data-world]').forEach((el) => {
        el.addEventListener('change', () => {
          const key = el.getAttribute('data-world');
          this.mutateMap('Update World ' + key, (m) => {
            m.world[key] = el.value;
          });
        });
      });

      container.querySelectorAll('[data-world-num]').forEach((el) => {
        el.addEventListener('change', () => {
          const key = el.getAttribute('data-world-num');
          this.mutateMap('Update World ' + key, (m) => {
            m.world[key] = Number(el.value) || 0;
          });
        });
      });

      container.querySelectorAll('[data-world-bool]').forEach((el) => {
        el.addEventListener('change', () => {
          const key = el.getAttribute('data-world-bool');
          this.mutateMap('Toggle World ' + key, (m) => {
            m.world[key] = Boolean(el.checked);
          });
        });
      });
    }

    // =======================================================================
    // Right Sidebar Panel 5: Scene Outliner
    // =======================================================================
    renderOutlinerPanel() {
      const container = this.dom.panelOutliner;
      if (!container) return;

      const q = this.outlinerSearch.trim().toLowerCase();
      const rows = [];

      if (this.outlinerFilter === 'all' || this.outlinerFilter === 'brushes') {
        this.map.brushes.forEach((b) => {
          if (q && !b.name.toLowerCase().includes(q) && !b.material.toLowerCase().includes(q) && !b.type.toLowerCase().includes(q)) return;
          rows.push({ kind: 'brush', id: b.id, name: b.name || b.id, badge: b.type.toUpperCase(), sub: b.material, hidden: Boolean(b.hidden), pos: b.pos, size: b.size });
        });
      }
      if (this.outlinerFilter === 'all' || this.outlinerFilter === 'entities') {
        this.map.entities.forEach((e) => {
          if (q && !(e.name || '').toLowerCase().includes(q) && !e.classname.toLowerCase().includes(q)) return;
          rows.push({ kind: 'entity', id: e.id, name: e.name || e.classname, badge: 'ENT', sub: e.classname, hidden: Boolean(e.hidden), pos: e.pos, size: e.size });
        });
      }

      const selSet = new Set(this.selectedIds);
      const listHtml = rows.map((r) => {
        const isSel = selSet.has(r.id);
        return (
          '<div data-outliner-id="' + escHtml(r.id) + '" class="outliner-row' + (isSel ? ' active' : '') + '" ' +
               'style="display:flex;align-items:center;justify-content:space-between;gap:6px;padding:5px 7px;border-radius:4px;cursor:pointer;border:1px solid ' +
               (isSel ? 'rgba(56,189,248,0.85)' : 'rgba(148,163,184,0.14)') + ';opacity:' + (r.hidden ? '0.45' : '1') + ';">' +
            '<div style="min-width:0;flex:1;">' +
              '<div style="display:flex;align-items:center;gap:5px;">' +
                '<span style="font-size:9px;padding:1px 4px;border-radius:3px;background:rgba(148,163,184,0.2);font-family:monospace;">' + escHtml(r.badge) + '</span>' +
                '<span style="font-size:12px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(r.name) + '</span>' +
              '</div>' +
              '<div style="font-size:10px;opacity:0.65;font-family:monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escHtml(r.sub) + '</div>' +
            '</div>' +
            '<div style="display:flex;gap:3px;flex-shrink:0;">' +
              '<button type="button" class="btn" data-hide-id="' + escHtml(r.id) + '" title="Toggle Visibility" style="padding:2px 5px;font-size:10px;">' + (r.hidden ? 'Show' : 'Hide') + '</button>' +
              '<button type="button" class="btn" data-focus-id="' + escHtml(r.id) + '" title="Focus Camera" style="padding:2px 5px;font-size:10px;">F</button>' +
            '</div>' +
          '</div>'
        );
      }).join('');

      container.innerHTML =
        '<div style="padding:10px;display:flex;flex-direction:column;gap:8px;">' +
          '<input type="search" data-role="outliner-search" placeholder="Search scene objects..." value="' + escHtml(this.outlinerSearch) + '" style="width:100%;" />' +
          '<div style="display:flex;gap:4px;">' +
            ['all', 'brushes', 'entities'].map((f) =>
              '<button type="button" class="btn' + (this.outlinerFilter === f ? ' active' : '') + '" data-outliner-filter="' + f + '" style="flex:1;padding:3px 6px;font-size:11px;">' +
              f.toUpperCase() + '</button>'
            ).join('') +
          '</div>' +
          '<div style="display:flex;flex-direction:column;gap:4px;">' +
            (listHtml || '<div style="font-size:12px;opacity:0.65;padding:8px;">No matching objects.</div>') +
          '</div>' +
        '</div>';

      const searchEl = container.querySelector('[data-role="outliner-search"]');
      if (searchEl) {
        searchEl.addEventListener('input', () => {
          this.outlinerSearch = searchEl.value;
          this.renderOutlinerPanel();
          const next = container.querySelector('[data-role="outliner-search"]');
          if (next) {
            next.focus();
            next.setSelectionRange(next.value.length, next.value.length);
          }
        });
      }

      container.querySelectorAll('[data-outliner-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          this.outlinerFilter = btn.getAttribute('data-outliner-filter') || 'all';
          this.renderOutlinerPanel();
        });
      });

      container.querySelectorAll('[data-outliner-id]').forEach((row) => {
        row.addEventListener('click', (e) => {
          if (e.target && (e.target.hasAttribute('data-hide-id') || e.target.hasAttribute('data-focus-id'))) return;
          const id = row.getAttribute('data-outliner-id');
          this.handleViewportSelect([id], e.shiftKey);
        });
      });

      container.querySelectorAll('[data-hide-id]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const found = this.findObjectById(btn.getAttribute('data-hide-id'));
          if (found) {
            found.item.hidden = !found.item.hidden;
            this.syncMapEverywhere();
          }
        });
      });

      container.querySelectorAll('[data-focus-id]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const id = btn.getAttribute('data-focus-id');
          const found = this.findObjectById(id);
          if (found) {
            this.handleViewportSelect([id], false);
            this.focusTargetAll(found.item.pos, found.item.size);
          }
        });
      });
    }

    // =======================================================================
    // Map Actions, Modals & Backend Endpoints
    // =======================================================================
    openModal(title, renderFn) {
      if (!this.dom.modalOverlay || !this.dom.modalBody) return;
      if (this.dom.modalTitle) this.dom.modalTitle.textContent = title;
      this.dom.modalBody.innerHTML = '';
      renderFn(this.dom.modalBody);
      this.dom.modalOverlay.classList.remove('hidden');
    }

    closeModal() {
      if (this.dom.modalOverlay) {
        this.dom.modalOverlay.classList.add('hidden');
      }
    }

    createNewBlankMap() {
      const defaults = this.tools.createStarterMap().world;
      const blank = this.tools.normalizeMap({
        meta: { name: 'de_new_arena', author: 'CS2MapStudio', version: '1.0', gameMode: 'defusal', gridSize: this.gridSize },
        world: { skyname: 'sky_csgo_cloudy01', ambientColor: defaults.ambientColor, sunPitch: -55, sunYaw: 135, sunColor: defaults.sunColor, sunIntensity: 3.2 },
        brushes: [
          this.tools.createBrush({ name: 'Base_Floor', type: 'box', pos: [0, 0, -16], size: [1024, 1024, 32], material: 'dev_measuregeneric01b' })
        ],
        entities: [
          this.tools.createEntity({ classname: 'info_player_terrorist', name: 't_spawn_1', pos: [-256, 0, 36] }),
          this.tools.createEntity({ classname: 'info_player_counterterrorist', name: 'ct_spawn_1', pos: [256, 0, 36], rot: [0, 180, 0] }),
          this.tools.createEntity({ classname: 'light_environment', name: 'sun_light', pos: [0, 0, 256], rot: [-55, 135, 0] })
        ]
      });
      this.loadMapData(blank, true);
      this.focusTargetAll([0, 0, 32], [1024, 1024, 256]);
    }

    saveProjectJson() {
      const safeName = (this.map.meta.name || 'cs2_map').replace(/[^a-zA-Z0-9_-]/g, '_');
      triggerDownload(safeName + '.cs2map.json', JSON.stringify(this.map, null, 2), 'application/json');
      this.setStatusMessage('Saved ' + safeName + '.cs2map.json');
    }

    async openTemplatesModal() {
      let templates = this.tools.OFFLINE_TEMPLATES;
      if (this.backendOnline) {
        try {
          const res = await this.apiFetch('/api/templates', { method: 'GET' });
          const arr = Array.isArray(res) ? res : res.templates;
          if (Array.isArray(arr) && arr.length > 0) templates = arr;
        } catch (_e) {
          // Use offline metadata list
        }
      }

      this.openModal('CS2 Map Templates Library', (body) => {
        body.innerHTML =
          '<div style="display:flex;flex-direction:column;gap:10px;">' +
            '<div style="font-size:12px;opacity:0.8;">Load a complete playable Source 2 CS2 architectural template with spawns, objectives, lighting, and skybox:</div>' +
            templates.map((t) =>
              '<div style="padding:12px;border:1px solid rgba(148,163,184,0.25);border-radius:6px;display:flex;justify-content:space-between;align-items:center;gap:12px;">' +
                '<div>' +
                  '<div style="font-weight:700;font-size:14px;">' + escHtml(t.name || t.id) + '</div>' +
                  '<div style="font-family:monospace;font-size:11px;opacity:0.75;">' + escHtml(t.id) + ' &bull; Mode: ' + escHtml(t.gameMode || 'defusal') + '</div>' +
                  '<div style="font-size:12px;opacity:0.85;margin-top:4px;">' + escHtml(t.description || '') + '</div>' +
                '</div>' +
                '<button type="button" class="btn primary" data-load-tpl="' + escHtml(t.id) + '">Load Template</button>' +
              '</div>'
            ).join('') +
          '</div>';

        body.querySelectorAll('[data-load-tpl]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const tplId = btn.getAttribute('data-load-tpl');
            btn.disabled = true;
            btn.textContent = 'Loading...';
            try {
              const data = await this.apiFetch('/api/templates/' + encodeURIComponent(tplId), { method: 'GET' });
              const mapObj = data.map || (data.meta ? data : null);
              if (mapObj) {
                this.loadMapData(mapObj, true);
                this.closeModal();
                this.focusTargetAll([0, 0, 64], [1536, 1536, 384]);
                return;
              }
            } catch (_err) {
              const fallback = this.tools.createStarterMap();
              fallback.meta.name = tplId;
              this.loadMapData(fallback, true);
              this.closeModal();
            }
          });
        });
      });
    }

    openImportModal() {
      this.openModal('Import Project (.cs2map.json) or Hammer (.vmf)', (body) => {
        body.innerHTML =
          '<div style="display:flex;flex-direction:column;gap:10px;font-size:12px;">' +
            '<div>Upload or paste a <strong>.cs2map.json</strong> project file or a Valve Hammer <strong>.vmf</strong> map file:</div>' +
            '<input type="file" data-role="import-file" accept=".json,.vmf,.txt" />' +
            '<textarea data-role="import-text" rows="10" placeholder="Paste .cs2map.json or Hammer .vmf content here..." style="width:100%;font-family:monospace;font-size:11px;"></textarea>' +
            '<div data-role="import-error" style="color:rgb(248,113,113);min-height:16px;"></div>' +
            '<div style="display:flex;justify-content:flex-end;gap:8px;">' +
              '<button type="button" class="btn" data-role="cancel">Cancel</button>' +
              '<button type="button" class="btn primary" data-role="do-import">Import Map</button>' +
            '</div>' +
          '</div>';

        const fileInput = body.querySelector('[data-role="import-file"]');
        const textArea = body.querySelector('[data-role="import-text"]');
        const errBox = body.querySelector('[data-role="import-error"]');
        let uploadedName = 'imported_map';

        fileInput.addEventListener('change', () => {
          const file = fileInput.files && fileInput.files[0];
          if (!file) return;
          uploadedName = file.name.replace(/\.(cs2map\.json|json|vmf)$/i, '');
          const reader = new FileReader();
          reader.onload = () => {
            textArea.value = String(reader.result || '');
          };
          reader.readAsText(file);
        });

        body.querySelector('[data-role="cancel"]').addEventListener('click', () => this.closeModal());

        body.querySelector('[data-role="do-import"]').addEventListener('click', async () => {
          const raw = textArea.value.trim();
          if (!raw) {
            errBox.textContent = 'Please choose a file or paste map content first.';
            return;
          }
          errBox.textContent = '';

          if (raw.startsWith('{')) {
            try {
              const parsed = JSON.parse(raw);
              this.loadMapData(parsed.map || parsed, true);
              this.closeModal();
              return;
            } catch (err) {
              errBox.textContent = 'Invalid JSON: ' + err.message;
              return;
            }
          }

          // VMF import via backend /api/import/vmf
          try {
            const res = await this.apiFetch('/api/import/vmf', {
              method: 'POST',
              body: JSON.stringify({ content: raw, vmf: raw, name: uploadedName })
            });
            this.loadMapData(res.map || res, true);
            this.closeModal();
          } catch (err) {
            errBox.textContent = 'VMF Import Error: ' + err.message;
          }
        });
      });
    }

    async runValidation() {
      let result = null;
      if (this.backendOnline) {
        try {
          const payload = Object.assign({ map: this.map }, this.map);
          result = await this.apiFetch('/api/validate', {
            method: 'POST',
            body: JSON.stringify(payload)
          });
        } catch (_err) {
          result = null;
        }
      }
      if (!result) {
        result = this.tools.validateClientMap(this.map);
      }

      this.lastValidation = result;
      this.renderValidationDrawer(result);
    }

    renderValidationDrawer(result) {
      const drawer = this.dom.validationDrawer;
      const listEl = this.dom.validationList;
      if (!drawer || !listEl) return;

      drawer.classList.remove('hidden');
      drawer.classList.add('open');

      const issues = Array.isArray(result.issues) ? result.issues : [];
      if (issues.length === 0) {
        listEl.innerHTML =
          '<div style="padding:10px 14px;color:rgb(74,222,128);font-size:12px;font-weight:600;">' +
            'PASS — All CS2 competitive spawn, clearance, lighting, and objective checks passed with 0 issues!' +
          '</div>';
      } else {
        listEl.innerHTML = issues.map((iss, idx) => {
          const sev = (iss.severity || 'info').toLowerCase();
          const badgeBg = sev === 'error'
            ? 'rgba(239,68,68,0.22)'
            : (sev === 'warning' ? 'rgba(245,158,11,0.22)' : 'rgba(56,189,248,0.22)');
          const badgeFg = sev === 'error'
            ? 'rgb(252,165,165)'
            : (sev === 'warning' ? 'rgb(253,224,71)' : 'rgb(125,211,252)');
          return (
            '<div data-issue-idx="' + idx + '" class="validation-item" ' +
                 'style="padding:7px 12px;border-bottom:1px solid rgba(148,163,184,0.14);display:flex;align-items:center;gap:10px;font-size:12px;cursor:' + (iss.targetId ? 'pointer' : 'default') + ';">' +
              '<span style="padding:2px 6px;border-radius:4px;font-size:10px;font-weight:700;text-transform:uppercase;background:' + badgeBg + ';color:' + badgeFg + ';">' +
                escHtml(sev) +
              '</span>' +
              '<span style="font-family:monospace;font-size:11px;opacity:0.75;">[' + escHtml(iss.code || 'CHECK') + ']</span>' +
              '<span style="flex:1;">' + escHtml(iss.message) + '</span>' +
              (iss.targetId ? '<span style="font-size:11px;opacity:0.75;text-decoration:underline;">Select &amp; Focus &rarr;</span>' : '') +
            '</div>'
          );
        }).join('');

        listEl.querySelectorAll('[data-issue-idx]').forEach((row) => {
          row.addEventListener('click', () => {
            const iss = issues[Number(row.getAttribute('data-issue-idx'))];
            if (iss && iss.targetId) {
              const found = this.findObjectById(iss.targetId);
              if (found) {
                this.handleViewportSelect([iss.targetId], false);
                this.focusTargetAll(found.item.pos, found.item.size);
              }
            }
          });
        });
      }

      this.resizeAllViewports();
    }

    async openRadarModal() {
      const safeName = (this.map.meta.name || 'de_studio_map').replace(/[^a-zA-Z0-9_-]/g, '_');

      this.openModal('CS2 Tactical Radar & Overview Calibrator', (body) => {
        body.innerHTML = '<div style="padding:16px;font-size:13px;">Generating top-down CS2 tactical radar PNG &amp; overview calibration...</div>';
      });

      try {
        const res = await this.apiFetch('/api/export/radar', {
          method: 'POST',
          body: JSON.stringify({ map: this.map, size: 1024 })
        });

        this.openModal('CS2 Tactical Radar — ' + safeName, (body) => {
          const meta = res.meta || {};
          body.innerHTML =
            '<div style="display:grid;grid-template-columns:1.1fr 1fr;gap:14px;align-items:start;font-size:12px;">' +
              '<div style="border:1px solid rgba(148,163,184,0.25);border-radius:6px;padding:8px;text-align:center;background:rgba(13,17,23,0.9);">' +
                '<img src="data:image/png;base64,' + res.pngBase64 + '" alt="CS2 Radar" style="max-width:100%;max-height:360px;border-radius:4px;" />' +
              '</div>' +
              '<div style="display:flex;flex-direction:column;gap:8px;">' +
                '<div><strong>Auto-Calibrated Overview:</strong> <code>resource/overviews/' + escHtml(safeName) + '.txt</code></div>' +
                (meta.scale !== undefined
                  ? '<div style="font-family:monospace;font-size:11px;opacity:0.85;">pos_x: ' + escHtml(meta.pos_x) + ' | pos_y: ' + escHtml(meta.pos_y) + ' | scale: ' + escHtml(meta.scale) + '</div>'
                  : '') +
                '<textarea readonly rows="11" style="width:100%;font-family:monospace;font-size:11px;">' + escHtml(res.overviewTxt || '') + '</textarea>' +
                '<div style="display:flex;gap:8px;flex-wrap:wrap;">' +
                  '<button type="button" class="btn primary" data-role="dl-png">Download ' + escHtml(safeName) + '_radar.png</button>' +
                  '<button type="button" class="btn" data-role="dl-txt">Download ' + escHtml(safeName) + '.txt</button>' +
                '</div>' +
              '</div>' +
            '</div>';

          body.querySelector('[data-role="dl-png"]').addEventListener('click', () => {
            const bytes = base64ToUint8Array(res.pngBase64);
            triggerDownload(safeName + '_radar.png', new Blob([bytes], { type: 'image/png' }), 'image/png');
          });
          body.querySelector('[data-role="dl-txt"]').addEventListener('click', () => {
            triggerDownload(safeName + '.txt', res.overviewTxt || '', 'text/plain');
          });
        });
      } catch (err) {
        this.openModal('CS2 Tactical Radar (Offline Fallback)', (body) => {
          body.innerHTML =
            '<div style="font-size:12px;">Backend radar endpoint unavailable (' + escHtml(err.message) + '). Start <code>python app.py</code> for 1024x1024 PNG radar generation.</div>';
        });
      }
    }

    openExportModal() {
      const safeName = (this.map.meta.name || 'de_studio_map').replace(/[^a-zA-Z0-9_-]/g, '_');

      const formats = [
        { id: 'addon_zip', title: 'Full CS2 Workshop Addon Pack (.zip)', desc: 'Complete content/ + game/ addon folder with .vmap, .vmf, .obj/.mtl, .gltf, radar .png + overview .txt, practice .cfg & compile.bat.', primary: true },
        { id: 'vmap', title: 'Source 2 Hammer Map (.vmap)', desc: 'DMX KeyValues2 ASCII vmap 29 with CMapWorld, CDmePolygonMesh geometry, UVs, CMapEntity & Entity I/O.' },
        { id: 'vmf', title: 'Valve Hammer Format (.vmf)', desc: 'Classic solid plane-triplet Hammer VMF compatible with Source 1 & Source 2 VMF Importer.' },
        { id: 'obj', title: 'Wavefront 3D Mesh (.obj + .mtl)', desc: '3D geometry & material library for Blender, Maya, Unreal, or Unity blockout review.' },
        { id: 'gltf', title: 'glTF 2.0 Scene (.gltf)', desc: 'Single-file PBR glTF 2.0 with embedded binary POSITION/NORMAL/TEXCOORD_0 buffers.' },
        { id: 'cfg', title: 'CS2 Practice Server Config (.cfg)', desc: 'Grenade trajectory preview, infinite ammo, 60m roundtime, buy anywhere warmup script.' },
        { id: 'json', title: 'Studio Project File (.cs2map.json)', desc: 'Lossless studio project JSON preserving parametric stairs/arches/cylinders.' }
      ];

      this.openModal('Export CS2 Map & Workshop Assets', (body) => {
        body.innerHTML =
          '<div style="display:flex;flex-direction:column;gap:8px;font-size:12px;">' +
            formats.map((f) =>
              '<div style="padding:10px;border:1px solid rgba(148,163,184,0.22);border-radius:6px;display:flex;justify-content:space-between;align-items:center;gap:12px;">' +
                '<div>' +
                  '<div style="font-weight:700;font-size:13px;">' + escHtml(f.title) + '</div>' +
                  '<div style="opacity:0.78;margin-top:2px;">' + escHtml(f.desc) + '</div>' +
                '</div>' +
                '<button type="button" class="btn' + (f.primary ? ' primary' : '') + '" data-export-fmt="' + f.id + '" style="flex-shrink:0;">Download</button>' +
              '</div>'
            ).join('') +
            '<div data-role="export-status" style="font-family:monospace;font-size:11px;min-height:16px;padding-top:4px;"></div>' +
          '</div>';

        const statusEl = body.querySelector('[data-role="export-status"]');
        body.querySelectorAll('[data-export-fmt]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const fmt = btn.getAttribute('data-export-fmt');
            if (fmt === 'json') {
              this.saveProjectJson();
              statusEl.textContent = 'Downloaded ' + safeName + '.cs2map.json';
              return;
            }

            btn.disabled = true;
            statusEl.textContent = 'Building ' + fmt.toUpperCase() + ' export...';

            try {
              if (fmt === 'addon_zip') {
                const res = await this.apiFetch('/api/export/addon-zip', {
                  method: 'POST',
                  body: JSON.stringify({ map: this.map })
                });
                const bytes = base64ToUint8Array(res.zipBase64);
                const fname = res.filename || (safeName + '_cs2_addon.zip');
                triggerDownload(fname, new Blob([bytes], { type: 'application/zip' }), 'application/zip');
                statusEl.textContent = 'Exported ' + fname + ' (' + (res.files ? res.files.length : 'all') + ' files packaged)';
              } else {
                const res = await this.apiFetch('/api/export', {
                  method: 'POST',
                  body: JSON.stringify({ map: this.map, format: fmt })
                });
                triggerDownload(res.filename || (safeName + '.' + fmt), res.content || '');
                if (res.extraFiles && typeof res.extraFiles === 'object') {
                  Object.keys(res.extraFiles).forEach((extraName) => {
                    triggerDownload(extraName, res.extraFiles[extraName]);
                  });
                }
                statusEl.textContent = 'Exported ' + (res.filename || (safeName + '.' + fmt));
              }
            } catch (err) {
              // Offline client-side fallbacks
              if (fmt === 'vmf') {
                triggerDownload(safeName + '.vmf', this.tools.exportClientVMF(this.map));
                statusEl.textContent = 'Exported ' + safeName + '.vmf (offline client exporter)';
              } else if (fmt === 'obj') {
                triggerDownload(safeName + '.obj', this.tools.exportClientOBJ(this.map));
                triggerDownload(safeName + '.mtl', this.tools.exportClientMTL(this.map));
                statusEl.textContent = 'Exported ' + safeName + '.obj + .mtl (offline client exporter)';
              } else if (fmt === 'cfg') {
                triggerDownload(safeName + '_practice.cfg', this.tools.exportClientCFG(this.map));
                statusEl.textContent = 'Exported ' + safeName + '_practice.cfg (offline client exporter)';
              } else {
                statusEl.textContent = 'Export requires python app.py backend: ' + err.message;
              }
            } finally {
              btn.disabled = false;
            }
          });
        });
      });
    }

    async openCompileModal() {
      this.openModal('CS2 Source 2 ResourceCompiler Bridge', (body) => {
        body.innerHTML = '<div style="padding:14px;font-size:12px;">Probing Steam CS2 SDK &amp; generating compile pipeline...</div>';
      });

      const renderCompileState = (data) => {
        this.openModal('CS2 Source 2 Map Compiler (resourcecompiler.exe)', (body) => {
          const found = Boolean(data.cs2Found || data.compilerFound || data.resourceCompilerPath || data.compilerPath);
          const compilerPath = data.resourceCompilerPath || data.compilerPath || data.cs2Path || 'Not detected (Dry-Run Command Preview)';
          const compileCmd = data.compileCommand || data.command || (Array.isArray(data.commands) ? data.commands.join('\n') : '');
          const launchCmd = data.launchCommand || '';
          const logOutput = data.output || data.stdout || data.message || '';

          body.innerHTML =
            '<div style="display:flex;flex-direction:column;gap:10px;font-size:12px;">' +
              '<div style="padding:10px;border-radius:6px;border:1px solid rgba(148,163,184,0.25);">' +
                '<div><strong>CS2 Tools Status:</strong> ' + (found ? 'Detected on this machine' : 'Not installed / Dry-Run Preview') + '</div>' +
                '<div style="font-family:monospace;font-size:11px;opacity:0.8;margin-top:4px;word-break:break-all;">' + escHtml(compilerPath) + '</div>' +
              '</div>' +

              '<div>' +
                '<label style="display:block;font-size:11px;margin-bottom:4px;font-weight:600;">ResourceCompiler Command (-world -phys -vis -nav)</label>' +
                '<textarea readonly rows="3" style="width:100%;font-family:monospace;font-size:11px;">' + escHtml(compileCmd) + '</textarea>' +
              '</div>' +

              (launchCmd
                ? '<div>' +
                    '<label style="display:block;font-size:11px;margin-bottom:4px;font-weight:600;">CS2 Launch Command</label>' +
                    '<textarea readonly rows="2" style="width:100%;font-family:monospace;font-size:11px;">' + escHtml(launchCmd) + '</textarea>' +
                  '</div>'
                : '') +

              (logOutput
                ? '<div>' +
                    '<label style="display:block;font-size:11px;margin-bottom:4px;font-weight:600;">Compiler Output</label>' +
                    '<pre style="max-height:150px;overflow:auto;padding:8px;border-radius:4px;background:rgba(0,0,0,0.35);font-size:11px;white-space:pre-wrap;">' + escHtml(logOutput) + '</pre>' +
                  '</div>'
                : '') +

              '<div style="display:flex;justify-content:flex-end;gap:8px;padding-top:4px;">' +
                '<button type="button" class="btn" data-role="run-compile">Run Live Compile</button>' +
                '<button type="button" class="btn primary" data-role="compile-launch">Compile + Launch CS2</button>' +
              '</div>' +
            '</div>';

          const runCompile = async (launchGame) => {
            body.querySelectorAll('button').forEach((b) => { b.disabled = true; });
            try {
              const res = await this.apiFetch('/api/compile', {
                method: 'POST',
                body: JSON.stringify({ map: this.map, dryRun: false, launchGame })
              });
              renderCompileState(res);
            } catch (err) {
              renderCompileState({
                compilerPath,
                compileCommand: compileCmd,
                output: 'Compile Error: ' + err.message
              });
            }
          };

          body.querySelector('[data-role="run-compile"]').addEventListener('click', () => runCompile(false));
          body.querySelector('[data-role="compile-launch"]').addEventListener('click', () => runCompile(true));
        });
      };

      try {
        const preview = await this.apiFetch('/api/compile', {
          method: 'POST',
          body: JSON.stringify({ map: this.map, dryRun: true, launchGame: false })
        });
        renderCompileState(preview);
      } catch (err) {
        const safeName = (this.map.meta.name || 'de_studio_map').replace(/[^a-zA-Z0-9_-]/g, '_');
        renderCompileState({
          cs2Found: false,
          compilerPath: 'Offline Mode (' + err.message + ')',
          compileCommand: 'resourcecompiler.exe -i "content/csgo_addons/' + safeName + '/maps/' + safeName + '.vmap" -world -phys -vis -nav',
          launchCommand: 'cs2.exe -tools -addon ' + safeName + ' +map ' + safeName
        });
      }
    }
  }

  function bootStudio() {
    const app = new CS2MapStudioApp();
    root.CS2Studio = app;
    app.init();
    return app;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', bootStudio);
    } else {
      bootStudio();
    }
  } else {
    root.CS2Studio = { CS2MapStudioApp };
  }
})(typeof window !== 'undefined' ? window : globalThis);
