/* ==========================================================================
   CS2 Map Studio Lite — Pure WebGL2 3D Hammer Viewport (Z-Up Coordinate Space)
   Zero external dependencies. Supports Box, Wedge, Stairs, Arch, Cylinder,
   World-Aligned Hammer UV projection, Directional Sun + Point Lights,
   Entity Hulls/Icons, Ray-Triangle Picking, Interactive XYZ Transform Gizmo,
   WASD+RMB Source 2 Flycam, Orbit/Pan, and 2D Isometric Fallback.
   ========================================================================== */
(function () {
  'use strict';

  const DEG2RAD = Math.PI / 180;
  const RAD2DEG = 180 / Math.PI;

  function clamp(v, lo, hi) {
    return v < lo ? lo : v > hi ? hi : v;
  }

  function snapVal(v, grid) {
    if (!grid || grid <= 0) return v;
    return Math.round(v / grid) * grid;
  }

  function hexToRgb01(hex, fallback) {
    if (typeof hex !== 'string') return fallback || [0.75, 0.78, 0.82];
    const clean = hex.trim().replace(/^#/, '');
    if (clean.length === 3) {
      const r = parseInt(clean[0] + clean[0], 16);
      const g = parseInt(clean[1] + clean[1], 16);
      const b = parseInt(clean[2] + clean[2], 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r / 255, g / 255, b / 255];
      }
    } else if (clean.length >= 6) {
      const r = parseInt(clean.slice(0, 2), 16);
      const g = parseInt(clean.slice(2, 4), 16);
      const b = parseInt(clean.slice(4, 6), 16);
      if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) {
        return [r / 255, g / 255, b / 255];
      }
    }
    if (clean.includes(' ')) {
      const parts = clean.split(/\s+/).map(Number);
      if (parts.length >= 3 && parts.every((n) => Number.isFinite(n))) {
        const scale = Math.max(parts[0], parts[1], parts[2]) > 1 ? 255 : 1;
        return [parts[0] / scale, parts[1] / scale, parts[2] / scale];
      }
    }
    return fallback || [0.75, 0.78, 0.82];
  }

  /* -------------------- 4x4 Column-Major Matrix & Vector Math -------------------- */

  function vec3Sub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function vec3Add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function vec3Scale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function vec3Dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function vec3Cross(a, b) {
    return [
      a[1] * b[2] - a[2] * b[1],
      a[2] * b[0] - a[0] * b[2],
      a[0] * b[1] - a[1] * b[0]
    ];
  }
  function vec3Len(a) { return Math.hypot(a[0], a[1], a[2]); }
  function vec3Norm(a) {
    const l = Math.hypot(a[0], a[1], a[2]);
    return l > 1e-8 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
  }

  function rotateZYX(v, rotDeg) {
    const rx = (rotDeg && rotDeg[0] ? rotDeg[0] : 0) * DEG2RAD;
    const ry = (rotDeg && rotDeg[1] ? rotDeg[1] : 0) * DEG2RAD;
    const rz = (rotDeg && rotDeg[2] ? rotDeg[2] : 0) * DEG2RAD;
    if (rx === 0 && ry === 0 && rz === 0) return [v[0], v[1], v[2]];

    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);

    // Rx
    const x1 = v[0];
    const y1 = v[1] * cx - v[2] * sx;
    const z1 = v[1] * sx + v[2] * cx;
    // Ry
    const x2 = x1 * cy + z1 * sy;
    const y2 = y1;
    const z2 = -x1 * sy + z1 * cy;
    // Rz
    return [
      x2 * cz - y2 * sz,
      x2 * sz + y2 * cz,
      z2
    ];
  }

  function mat4Perspective(fovRad, aspect, near, far) {
    const f = 1.0 / Math.tan(fovRad * 0.5);
    const nf = 1.0 / (near - far);
    const out = new Float32Array(16);
    out[0] = f / Math.max(aspect, 0.01);
    out[5] = f;
    out[10] = (far + near) * nf;
    out[11] = -1;
    out[14] = 2 * far * near * nf;
    return out;
  }

  function mat4LookAtZUp(eye, target, upHint) {
    let up = upHint || [0, 0, 1];
    const f = vec3Norm(vec3Sub(target, eye));
    if (Math.abs(vec3Dot(f, up)) > 0.998) {
      up = [0, 1, 0];
    }
    const r = vec3Norm(vec3Cross(f, up));
    const u = vec3Cross(r, f);

    const out = new Float32Array(16);
    out[0] = r[0];  out[4] = r[1];  out[8]  = r[2];  out[12] = -vec3Dot(r, eye);
    out[1] = u[0];  out[5] = u[1];  out[9]  = u[2];  out[13] = -vec3Dot(u, eye);
    out[2] = -f[0]; out[6] = -f[1]; out[10] = -f[2]; out[14] =  vec3Dot(f, eye);
    out[3] = 0;     out[7] = 0;     out[11] = 0;     out[15] = 1;
    return out;
  }

  function mat4Mul(a, b) {
    const out = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      const b0 = b[c * 4 + 0], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
      out[c * 4 + 0] = a[0] * b0 + a[4] * b1 + a[8]  * b2 + a[12] * b3;
      out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9]  * b2 + a[13] * b3;
      out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
      out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
    }
    return out;
  }

  function mat4Invert(m) {
    const inv = new Float32Array(16);
    inv[0] = m[5]  * m[10] * m[15] - m[5]  * m[11] * m[14] - m[9]  * m[6]  * m[15] + m[9]  * m[7]  * m[14] + m[13] * m[6]  * m[11] - m[13] * m[7]  * m[10];
    inv[4] = -m[4] * m[10] * m[15] + m[4]  * m[11] * m[14] + m[8]  * m[6]  * m[15] - m[8]  * m[7]  * m[14] - m[12] * m[6]  * m[11] + m[12] * m[7]  * m[10];
    inv[8] = m[4]  * m[9]  * m[15] - m[4]  * m[11] * m[13] - m[8]  * m[5]  * m[15] + m[8]  * m[7]  * m[13] + m[12] * m[5]  * m[11] - m[12] * m[7]  * m[9];
    inv[12] = -m[4]* m[9]  * m[14] + m[4]  * m[10] * m[13] + m[8]  * m[5]  * m[14] - m[8]  * m[6]  * m[13] - m[12] * m[5]  * m[10] + m[12] * m[6]  * m[9];
    inv[1] = -m[1] * m[10] * m[15] + m[1]  * m[11] * m[14] + m[9]  * m[2]  * m[15] - m[9]  * m[3]  * m[14] - m[13] * m[2]  * m[11] + m[13] * m[3]  * m[10];
    inv[5] = m[0]  * m[10] * m[15] - m[0]  * m[11] * m[14] - m[8]  * m[2]  * m[15] + m[8]  * m[3]  * m[14] + m[12] * m[2]  * m[11] - m[12] * m[3]  * m[10];
    inv[9] = -m[0] * m[9]  * m[15] + m[0]  * m[11] * m[13] + m[8]  * m[1]  * m[15] - m[8]  * m[3]  * m[13] - m[12] * m[1]  * m[11] + m[12] * m[3]  * m[9];
    inv[13] = m[0] * m[9]  * m[14] - m[0]  * m[10] * m[13] - m[8]  * m[1]  * m[14] + m[8]  * m[2]  * m[13] + m[12] * m[1]  * m[10] - m[12] * m[2]  * m[9];
    inv[2] = m[1]  * m[6]  * m[15] - m[1]  * m[7]  * m[14] - m[5]  * m[2]  * m[15] + m[5]  * m[3]  * m[14] + m[13] * m[2]  * m[7]  - m[13] * m[3]  * m[6];
    inv[6] = -m[0] * m[6]  * m[15] + m[0]  * m[7]  * m[14] + m[4]  * m[2]  * m[15] - m[4]  * m[3]  * m[14] - m[12] * m[2]  * m[7]  + m[12] * m[3]  * m[6];
    inv[10] = m[0] * m[5]  * m[15] - m[0]  * m[7]  * m[13] - m[4]  * m[1]  * m[15] + m[4]  * m[3]  * m[13] + m[12] * m[1]  * m[7]  - m[12] * m[3]  * m[5];
    inv[14] = -m[0]* m[5]  * m[14] + m[0]  * m[6]  * m[13] + m[4]  * m[1]  * m[14] - m[4]  * m[2]  * m[13] - m[12] * m[1]  * m[6]  + m[12] * m[2]  * m[5];
    inv[3] = -m[1] * m[6]  * m[11] + m[1]  * m[7]  * m[10] + m[5]  * m[2]  * m[11] - m[5]  * m[3]  * m[10] - m[9]  * m[2]  * m[7]  + m[9]  * m[3]  * m[6];
    inv[7] = m[0]  * m[6]  * m[11] - m[0]  * m[7]  * m[10] - m[4]  * m[2]  * m[11] + m[4]  * m[3]  * m[10] + m[8]  * m[2]  * m[7]  - m[8]  * m[3]  * m[6];
    inv[11] = -m[0]* m[5]  * m[11] + m[0]  * m[7]  * m[9]  + m[4]  * m[1]  * m[11] - m[4]  * m[3]  * m[9]  - m[8]  * m[1]  * m[7]  + m[8]  * m[3]  * m[5];
    inv[15] = m[0] * m[5]  * m[10] - m[0]  * m[6]  * m[9]  - m[4]  * m[1]  * m[10] + m[4]  * m[2]  * m[9]  + m[8]  * m[1]  * m[6]  - m[8]  * m[2]  * m[5];

    let det = m[0] * inv[0] + m[1] * inv[4] + m[2] * inv[8] + m[3] * inv[12];
    if (Math.abs(det) < 1e-12) return null;
    det = 1.0 / det;
    for (let i = 0; i < 16; i++) inv[i] *= det;
    return inv;
  }

  function unprojectPoint(ndcX, ndcY, ndcZ, invVP) {
    const x = invVP[0] * ndcX + invVP[4] * ndcY + invVP[8]  * ndcZ + invVP[12];
    const y = invVP[1] * ndcX + invVP[5] * ndcY + invVP[9]  * ndcZ + invVP[13];
    const z = invVP[2] * ndcX + invVP[6] * ndcY + invVP[10] * ndcZ + invVP[14];
    const w = invVP[3] * ndcX + invVP[7] * ndcY + invVP[11] * ndcZ + invVP[15];
    const iw = Math.abs(w) > 1e-8 ? 1.0 / w : 1.0;
    return [x * iw, y * iw, z * iw];
  }

  function projectWorldToScreen(pt, vp, width, height) {
    const x = vp[0] * pt[0] + vp[4] * pt[1] + vp[8]  * pt[2] + vp[12];
    const y = vp[1] * pt[0] + vp[5] * pt[1] + vp[9]  * pt[2] + vp[13];
    const z = vp[2] * pt[0] + vp[6] * pt[1] + vp[10] * pt[2] + vp[14];
    const w = vp[3] * pt[0] + vp[7] * pt[1] + vp[11] * pt[2] + vp[15];
    if (w <= 0.001) return null;
    const ndcX = x / w;
    const ndcY = y / w;
    return [
      (ndcX * 0.5 + 0.5) * width,
      (0.5 - ndcY * 0.5) * height,
      z / w
    ];
  }

  /* -------------------- Ray Intersection Helpers -------------------- */

  function rayIntersectAABB(ro, rd, bmin, bmax) {
    let tmin = -Infinity;
    let tmax = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(rd[i]) < 1e-8) {
        if (ro[i] < bmin[i] || ro[i] > bmax[i]) return null;
      } else {
        let t1 = (bmin[i] - ro[i]) / rd[i];
        let t2 = (bmax[i] - ro[i]) / rd[i];
        if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
        if (t1 > tmin) tmin = t1;
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return null;
      }
    }
    if (tmax < 0) return null;
    return tmin >= 0 ? tmin : tmax;
  }

  function rayIntersectTriangle(ro, rd, v0, v1, v2) {
    const e1x = v1[0] - v0[0], e1y = v1[1] - v0[1], e1z = v1[2] - v0[2];
    const e2x = v2[0] - v0[0], e2y = v2[1] - v0[1], e2z = v2[2] - v0[2];
    const hx = rd[1] * e2z - rd[2] * e2y;
    const hy = rd[2] * e2x - rd[0] * e2z;
    const hz = rd[0] * e2y - rd[1] * e2x;
    const a = e1x * hx + e1y * hy + e1z * hz;
    if (a > -1e-7 && a < 1e-7) return null;
    const f = 1.0 / a;
    const sx = ro[0] - v0[0], sy = ro[1] - v0[1], sz = ro[2] - v0[2];
    const u = f * (sx * hx + sy * hy + sz * hz);
    if (u < 0.0 || u > 1.0) return null;
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = f * (rd[0] * qx + rd[1] * qy + rd[2] * qz);
    if (v < 0.0 || u + v > 1.0) return null;
    const t = f * (e2x * qx + e2y * qy + e2z * qz);
    return t > 0.05 ? t : null;
  }

  function raySegmentDistance(ro, rd, p0, p1) {
    const u = rd;
    const v = vec3Sub(p1, p0);
    const w = vec3Sub(ro, p0);
    const a = vec3Dot(u, u);
    const b = vec3Dot(u, v);
    const c = vec3Dot(v, v);
    const d = vec3Dot(u, w);
    const e = vec3Dot(v, w);
    const D = a * c - b * b;
    let sc, tc;

    if (D < 1e-7) {
      sc = 0.0;
      tc = b > c ? d / b : e / c;
    } else {
      sc = (b * e - c * d) / D;
      tc = (a * e - b * d) / D;
    }
    tc = clamp(tc, 0, 1);
    if (sc < 0) sc = 0;

    const ptRay = vec3Add(ro, vec3Scale(u, sc));
    const ptSeg = vec3Add(p0, vec3Scale(v, tc));
    return { dist: vec3Len(vec3Sub(ptRay, ptSeg)), rayT: sc, segT: tc };
  }

  /* -------------------- World-Aligned Hammer UV Projection -------------------- */

  function computeWorldUV(worldPos, worldNormal, uvSpec) {
    const nx = Math.abs(worldNormal[0]);
    const ny = Math.abs(worldNormal[1]);
    const nz = Math.abs(worldNormal[2]);

    let rawU, rawV;
    if (nz >= nx && nz >= ny) {
      // Floor / Ceiling: X / -Y
      rawU = worldPos[0];
      rawV = -worldPos[1];
    } else if (nx >= ny) {
      // East / West wall: Y / -Z
      rawU = worldPos[1];
      rawV = -worldPos[2];
    } else {
      // North / South wall: X / -Z
      rawU = worldPos[0];
      rawV = -worldPos[2];
    }

    const scaleU = Math.max(Math.abs((uvSpec && uvSpec.scaleU) || 0.25), 0.005);
    const scaleV = Math.max(Math.abs((uvSpec && uvSpec.scaleV) || 0.25), 0.005);
    const offU = (uvSpec && uvSpec.offsetU) || 0;
    const offV = (uvSpec && uvSpec.offsetV) || 0;
    const rotRad = ((uvSpec && uvSpec.rot) || 0) * DEG2RAD;

    let rx = rawU;
    let ry = rawV;
    if (rotRad !== 0) {
      const c = Math.cos(rotRad), s = Math.sin(rotRad);
      rx = rawU * c - rawV * s;
      ry = rawU * s + rawV * c;
    }

    // In Hammer, default scale 0.25 tiles 1 texture across 128 hu (512 * 0.25 = 128)
    const tileU = 512.0 * scaleU;
    const tileV = 512.0 * scaleV;
    return [rx / tileU + offU / 128.0, ry / tileV + offV / 128.0];
  }

  /* -------------------- Standalone Procedural Geometry Builder -------------------- */

  function buildBrushGeometry(brush, rgba, allowToolsHelper) {
    const cr = rgba[0], cg = rgba[1], cb = rgba[2], ca = rgba[3];
    const uvSpec = brush.uv || { scaleU: 0.25, scaleV: 0.25, offsetU: 0, offsetV: 0, rot: 0 };

    // Use window.CS2Tools.decomposeBrushSolids when available for 1:1 exporter parity,
    // falling back seamlessly to the built-in standalone procedural mesh builder.
    if (
      allowToolsHelper &&
      window.CS2Tools &&
      typeof window.CS2Tools.decomposeBrushSolids === 'function'
    ) {
      try {
        const solids = window.CS2Tools.decomposeBrushSolids(brush);
        if (Array.isArray(solids) && solids.length > 0) {
          const verts = [];
          const edges = [];
          const tris = [];
          const bmin = [Infinity, Infinity, Infinity];
          const bmax = [-Infinity, -Infinity, -Infinity];

          for (let s = 0; s < solids.length; s++) {
            const sv = solids[s].vertices;
            const sf = solids[s].faces;
            for (let k = 0; k < sv.length; k++) {
              const p = sv[k];
              if (p[0] < bmin[0]) bmin[0] = p[0];
              if (p[1] < bmin[1]) bmin[1] = p[1];
              if (p[2] < bmin[2]) bmin[2] = p[2];
              if (p[0] > bmax[0]) bmax[0] = p[0];
              if (p[1] > bmax[1]) bmax[1] = p[1];
              if (p[2] > bmax[2]) bmax[2] = p[2];
            }
            for (let f = 0; f < sf.length; f++) {
              const face = sf[f];
              if (!face || face.length < 3) continue;
              const p0 = sv[face[0]];
              const p1 = sv[face[1]];
              const p2 = sv[face[2]];
              const wn = vec3Norm(vec3Cross(vec3Sub(p1, p0), vec3Sub(p2, p0)));

              for (let t = 1; t < face.length - 1; t++) {
                const w0 = sv[face[0]];
                const w1 = sv[face[t]];
                const w2 = sv[face[t + 1]];
                const uv0 = computeWorldUV(w0, wn, uvSpec);
                const uv1 = computeWorldUV(w1, wn, uvSpec);
                const uv2 = computeWorldUV(w2, wn, uvSpec);
                verts.push(
                  w0[0], w0[1], w0[2], wn[0], wn[1], wn[2], uv0[0], uv0[1], cr, cg, cb, ca,
                  w1[0], w1[1], w1[2], wn[0], wn[1], wn[2], uv1[0], uv1[1], cr, cg, cb, ca,
                  w2[0], w2[1], w2[2], wn[0], wn[1], wn[2], uv2[0], uv2[1], cr, cg, cb, ca
                );
                tris.push([w0, w1, w2]);
              }
              for (let e = 0; e < face.length; e++) {
                const a = sv[face[e]];
                const b = sv[face[(e + 1) % face.length]];
                edges.push(a[0], a[1], a[2], b[0], b[1], b[2]);
              }
            }
          }

          if (verts.length > 0) {
            return {
              verts: new Float32Array(verts),
              vertCount: verts.length / 12,
              edges: new Float32Array(edges),
              edgeVertCount: edges.length / 3,
              tris,
              bmin,
              bmax
            };
          }
        }
      } catch (_err) {
        // Fallback to built-in standalone procedural geometry below
      }
    }

    const pos = brush.pos || [0, 0, 0];
    const size = brush.size || [64, 64, 64];
    const rot = brush.rot || [0, 0, 0];
    const params = brush.params || {};
    const type = (brush.type || 'box').toLowerCase();

    const hx = Math.max(size[0] || 1, 0.5) * 0.5;
    const hy = Math.max(size[1] || 1, 0.5) * 0.5;
    const hz = Math.max(size[2] || 1, 0.5) * 0.5;

    // Interleaved vertex format: x, y, z, nx, ny, nz, u, v, r, g, b, a (12 floats)
    const verts = [];
    const edges = [];
    const tris = [];
    const bmin = [Infinity, Infinity, Infinity];
    const bmax = [-Infinity, -Infinity, -Infinity];

    function toWorld(lx, ly, lz) {
      const r = rotateZYX([lx, ly, lz], rot);
      const wx = r[0] + pos[0];
      const wy = r[1] + pos[1];
      const wz = r[2] + pos[2];
      if (wx < bmin[0]) bmin[0] = wx;
      if (wy < bmin[1]) bmin[1] = wy;
      if (wz < bmin[2]) bmin[2] = wz;
      if (wx > bmax[0]) bmax[0] = wx;
      if (wy > bmax[1]) bmax[1] = wy;
      if (wz > bmax[2]) bmax[2] = wz;
      return [wx, wy, wz];
    }

    function pushTriWorld(w0, w1, w2, wn) {
      const uv0 = computeWorldUV(w0, wn, uvSpec);
      const uv1 = computeWorldUV(w1, wn, uvSpec);
      const uv2 = computeWorldUV(w2, wn, uvSpec);
      verts.push(
        w0[0], w0[1], w0[2], wn[0], wn[1], wn[2], uv0[0], uv0[1], cr, cg, cb, ca,
        w1[0], w1[1], w1[2], wn[0], wn[1], wn[2], uv1[0], uv1[1], cr, cg, cb, ca,
        w2[0], w2[1], w2[2], wn[0], wn[1], wn[2], uv2[0], uv2[1], cr, cg, cb, ca
      );
      tris.push([w0, w1, w2]);
    }

    function addQuadLocal(p0, p1, p2, p3) {
      const w0 = toWorld(p0[0], p0[1], p0[2]);
      const w1 = toWorld(p1[0], p1[1], p1[2]);
      const w2 = toWorld(p2[0], p2[1], p2[2]);
      const w3 = toWorld(p3[0], p3[1], p3[2]);
      const wn = vec3Norm(vec3Cross(vec3Sub(w1, w0), vec3Sub(w2, w0)));
      pushTriWorld(w0, w1, w2, wn);
      pushTriWorld(w0, w2, w3, wn);
    }

    function addTriLocal(p0, p1, p2) {
      const w0 = toWorld(p0[0], p0[1], p0[2]);
      const w1 = toWorld(p1[0], p1[1], p1[2]);
      const w2 = toWorld(p2[0], p2[1], p2[2]);
      const wn = vec3Norm(vec3Cross(vec3Sub(w1, w0), vec3Sub(w2, w0)));
      pushTriWorld(w0, w1, w2, wn);
    }

    function addEdgeLocal(p0, p1) {
      const w0 = toWorld(p0[0], p0[1], p0[2]);
      const w1 = toWorld(p1[0], p1[1], p1[2]);
      edges.push(w0[0], w0[1], w0[2], w1[0], w1[1], w1[2]);
    }

    function addLocalBox(x0, y0, z0, x1, y1, z1) {
      // +Z top, -Z bottom, +X east, -X west, +Y north, -Y south
      addQuadLocal([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
      addQuadLocal([x0, y1, z0], [x1, y1, z0], [x1, y0, z0], [x0, y0, z0]);
      addQuadLocal([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]);
      addQuadLocal([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]);
      addQuadLocal([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]);
      addQuadLocal([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]);

      // 12 box edges
      addEdgeLocal([x0, y0, z0], [x1, y0, z0]);
      addEdgeLocal([x1, y0, z0], [x1, y1, z0]);
      addEdgeLocal([x1, y1, z0], [x0, y1, z0]);
      addEdgeLocal([x0, y1, z0], [x0, y0, z0]);

      addEdgeLocal([x0, y0, z1], [x1, y0, z1]);
      addEdgeLocal([x1, y0, z1], [x1, y1, z1]);
      addEdgeLocal([x1, y1, z1], [x0, y1, z1]);
      addEdgeLocal([x0, y1, z1], [x0, y0, z1]);

      addEdgeLocal([x0, y0, z0], [x0, y0, z1]);
      addEdgeLocal([x1, y0, z0], [x1, y0, z1]);
      addEdgeLocal([x1, y1, z0], [x1, y1, z1]);
      addEdgeLocal([x0, y1, z0], [x0, y1, z1]);
    }

    if (type === 'wedge') {
      // Ramp ascending from -hx (at -hz) to +hx (at +hz)
      const b0 = [-hx, -hy, -hz];
      const b1 = [ hx, -hy, -hz];
      const b2 = [ hx,  hy, -hz];
      const b3 = [-hx,  hy, -hz];
      const t1 = [ hx, -hy,  hz];
      const t2 = [ hx,  hy,  hz];

      addQuadLocal(b3, b2, b1, b0); // bottom
      addQuadLocal(b1, b2, t2, t1); // +X vertical back
      addQuadLocal(b0, t1, t2, b3); // sloped ramp top
      addTriLocal(b0, b1, t1);      // -Y side
      addTriLocal(b2, b3, t2);      // +Y side

      addEdgeLocal(b0, b1); addEdgeLocal(b1, b2); addEdgeLocal(b2, b3); addEdgeLocal(b3, b0);
      addEdgeLocal(b1, t1); addEdgeLocal(b2, t2); addEdgeLocal(t1, t2);
      addEdgeLocal(b0, t1); addEdgeLocal(b3, t2);
    } else if (type === 'stairs') {
      const steps = clamp(Math.round(params.steps || 8), 2, 48);
      const stepDx = (hx * 2) / steps;
      const stepDz = (hz * 2) / steps;
      for (let i = 0; i < steps; i++) {
        const sx0 = -hx + i * stepDx;
        const sx1 = sx0 + stepDx;
        const sz1 = -hz + (i + 1) * stepDz;
        addLocalBox(sx0, -hy, -hz, sx1, hy, sz1);
      }
    } else if (type === 'cylinder') {
      const sides = clamp(Math.round(params.sides || 16), 3, 64);
      const ringBot = [];
      const ringTop = [];
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const px = Math.cos(a) * hx;
        const py = Math.sin(a) * hy;
        ringBot.push([px, py, -hz]);
        ringTop.push([px, py,  hz]);
      }
      for (let i = 0; i < sides; i++) {
        const next = (i + 1) % sides;
        addQuadLocal(ringBot[i], ringBot[next], ringTop[next], ringTop[i]);
        addTriLocal([0, 0, hz], ringTop[i], ringTop[next]);
        addTriLocal([0, 0, -hz], ringBot[next], ringBot[i]);

        addEdgeLocal(ringBot[i], ringBot[next]);
        addEdgeLocal(ringTop[i], ringTop[next]);
        if (i % Math.max(1, Math.floor(sides / 8)) === 0) {
          addEdgeLocal(ringBot[i], ringTop[i]);
        }
      }
    } else if (type === 'arch') {
      // Arch curve in X/Z plane extruded along Y [-hy, +hy]
      const sides = clamp(Math.round(params.sides || 12), 3, 48);
      const archAngle = clamp(Number(params.archAngle) || 180, 30, 360) * DEG2RAD;
      const outerRx = hx;
      const outerRz = archAngle <= Math.PI + 0.01 ? hz * 2 : hz;
      const zCenter = archAngle <= Math.PI + 0.01 ? -hz : 0;
      const wallThick = clamp(Number(params.thickness) || Math.min(hx, hz) * 0.35, 2, Math.min(outerRx, outerRz) * 0.85);
      const innerRx = Math.max(2, outerRx - wallThick);
      const innerRz = Math.max(2, outerRz - wallThick);
      const startAng = Math.PI * 0.5 - archAngle * 0.5 + (archAngle <= Math.PI + 0.01 ? 0 : 0);
      // Standard arch spans from 0 to archAngle centered around +Z (90 deg)
      const a0 = Math.PI * 0.5 - archAngle * 0.5;

      for (let i = 0; i < sides; i++) {
        const t0 = a0 + (i / sides) * archAngle;
        const t1 = a0 + ((i + 1) / sides) * archAngle;
        const c0 = Math.sin(t0), s0 = Math.cos(t0);
        const c1 = Math.sin(t1), s1 = Math.cos(t1);

        const ox0 = c0 * outerRx, oz0 = clamp(zCenter + s0 * outerRz, -hz, hz);
        const ox1 = c1 * outerRx, oz1 = clamp(zCenter + s1 * outerRz, -hz, hz);
        const ix0 = c0 * innerRx, iz0 = clamp(zCenter + s0 * innerRz, -hz, hz);
        const ix1 = c1 * innerRx, iz1 = clamp(zCenter + s1 * innerRz, -hz, hz);

        // Outer, inner, -Y front, +Y back
        addQuadLocal([ox0, -hy, oz0], [ox0, hy, oz0], [ox1, hy, oz1], [ox1, -hy, oz1]);
        addQuadLocal([ix1, -hy, iz1], [ix1, hy, iz1], [ix0, hy, iz0], [ix0, -hy, iz0]);
        addQuadLocal([ix0, -hy, iz0], [ox0, -hy, oz0], [ox1, -hy, oz1], [ix1, -hy, iz1]);
        addQuadLocal([ox0,  hy, oz0], [ix0,  hy, iz0], [ix1,  hy, iz1], [ox1,  hy, oz1]);

        if (i === 0 && archAngle < Math.PI * 1.999) {
          addQuadLocal([ix0,  hy, iz0], [ox0,  hy, oz0], [ox0, -hy, oz0], [ix0, -hy, iz0]);
        }
        if (i === sides - 1 && archAngle < Math.PI * 1.999) {
          addQuadLocal([ox1,  hy, oz1], [ix1,  hy, iz1], [ix1, -hy, iz1], [ox1, -hy, oz1]);
        }

        addEdgeLocal([ox0, -hy, oz0], [ox1, -hy, oz1]);
        addEdgeLocal([ox0,  hy, oz0], [ox1,  hy, oz1]);
        addEdgeLocal([ix0, -hy, iz0], [ix1, -hy, iz1]);
        addEdgeLocal([ix0,  hy, iz0], [ix1,  hy, iz1]);
        addEdgeLocal([ox0, -hy, oz0], [ox0,  hy, oz0]);
        addEdgeLocal([ix0, -hy, iz0], [ix0,  hy, iz0]);
      }
    } else {
      addLocalBox(-hx, -hy, -hz, hx, hy, hz);
    }

    return {
      verts: new Float32Array(verts),
      vertCount: verts.length / 12,
      edges: new Float32Array(edges),
      edgeVertCount: edges.length / 3,
      tris,
      bmin,
      bmax
    };
  }

  /* -------------------- GLSL Shaders (WebGL2 #version 300 es) -------------------- */

  const MESH_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec3 aNormal;
  layout(location = 2) in vec2 aUV;
  layout(location = 3) in vec4 aColor;

  uniform mat4 uViewProj;

  out vec3 vWorldPos;
  out vec3 vNormal;
  out vec2 vUV;
  out vec4 vColor;

  void main() {
    vWorldPos = aPos;
    vNormal = aNormal;
    vUV = aUV;
    vColor = aColor;
    gl_Position = uViewProj * vec4(aPos, 1.0);
  }`;

  const MESH_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  in vec3 vNormal;
  in vec2 vUV;
  in vec4 vColor;

  uniform sampler2D uTex;
  uniform int uUseTex;
  uniform int uShadingMode;
  uniform vec3 uCamPos;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uSunIntensity;
  uniform vec3 uAmbientColor;

  uniform int uPointLightCount;
  uniform vec4 uPointLightPosRad[8];
  uniform vec4 uPointLightColInt[8];

  uniform int uFogEnabled;
  uniform float uFogDensity;
  uniform vec3 uFogColor;

  uniform float uSelected;
  uniform float uOpacity;

  out vec4 fragColor;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(uCamPos - vWorldPos);
    if (dot(N, V) < 0.0) {
      N = -N;
    }

    vec4 texSample = (uUseTex == 1) ? texture(uTex, vUV) : vec4(1.0);
    vec3 albedo = texSample.rgb * vColor.rgb;
    float alpha = texSample.a * vColor.a * uOpacity;

    vec3 color;
    if (uShadingMode == 1) {
      float subtle = 0.88 + 0.12 * abs(N.z);
      color = albedo * subtle;
    } else {
      float skyMix = 0.5 + 0.5 * N.z;
      vec3 hemiAmbient = uAmbientColor * mix(0.36, 0.78, skyMix);

      float ndl = max(dot(N, uSunDir), 0.0);
      vec3 sunTerm = uSunColor * (ndl * uSunIntensity * 0.34);

      vec3 H = normalize(uSunDir + V);
      float spec = pow(max(dot(N, H), 0.0), 28.0) * ndl * 0.12;

      vec3 bounce = uAmbientColor * (max(dot(N, -uSunDir), 0.0) * 0.10);
      vec3 totalLight = hemiAmbient + sunTerm + bounce;

      for (int i = 0; i < 8; i++) {
        if (i >= uPointLightCount) break;
        vec3 lVec = uPointLightPosRad[i].xyz - vWorldPos;
        float dist = length(lVec);
        float rad = max(uPointLightPosRad[i].w, 1.0);
        if (dist < rad) {
          vec3 L = lVec / max(dist, 0.001);
          float falloff = 1.0 - (dist / rad);
          falloff = falloff * falloff;
          float pNdl = max(dot(N, L), 0.18);
          totalLight += uPointLightColInt[i].rgb * (falloff * pNdl * uPointLightColInt[i].w);
        }
      }

      color = albedo * totalLight + uSunColor * spec;
      // Smooth filmic highlight compression
      color = color / (vec3(1.0) + color * 0.18);
    }

    if (uFogEnabled == 1) {
      float distCam = length(uCamPos - vWorldPos);
      float fogFactor = 1.0 - exp(-distCam * max(uFogDensity, 0.0));
      color = mix(color, uFogColor, clamp(fogFactor, 0.0, 0.88));
    }

    if (uSelected > 0.5) {
      color = mix(color, vec3(1.0, 0.65, 0.08), 0.26);
    }

    fragColor = vec4(color, clamp(alpha, 0.0, 1.0));
  }`;

  const LINE_VS = `#version 300 es
  precision highp float;
  layout(location = 0) in vec3 aPos;
  layout(location = 1) in vec4 aColor;

  uniform mat4 uViewProj;

  out vec3 vWorldPos;
  out vec4 vColor;

  void main() {
    vWorldPos = aPos;
    vColor = aColor;
    gl_Position = uViewProj * vec4(aPos, 1.0);
  }`;

  const LINE_FS = `#version 300 es
  precision highp float;
  in vec3 vWorldPos;
  in vec4 vColor;

  uniform vec3 uCamPos;
  uniform float uFadeDist;

  out vec4 fragColor;

  void main() {
    float alpha = vColor.a;
    if (uFadeDist > 0.0) {
      float d = length(vWorldPos.xy - uCamPos.xy);
      alpha *= clamp(1.0 - d / uFadeDist, 0.0, 1.0);
    }
    fragColor = vec4(vColor.rgb, alpha);
  }`;

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      console.error('WebGL2 shader error:', gl.getShaderInfoLog(sh));
      gl.deleteShader(sh);
      return null;
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.error('WebGL2 link error:', gl.getProgramInfoLog(prog));
      gl.deleteProgram(prog);
      return null;
    }
    return prog;
  }

  /* -------------------- Entity Classification & Styling -------------------- */

  function classifyEntity(ent) {
    const cls = (ent.classname || '').toLowerCase();
    let color = [0.55, 0.72, 0.92, 0.92];
    let size = ent.size && ent.size.length === 3 ? ent.size : null;
    let translucent = false;
    let shape = 'box';

    if (window.CS2Tools && Array.isArray(window.CS2Tools.ENTITY_CATALOG)) {
      const def = window.CS2Tools.ENTITY_CATALOG.find((e) => e.classname === ent.classname);
      if (def) {
        if (!size && Array.isArray(def.size)) size = def.size;
        if (def.color) {
          const rgb = hexToRgb01(def.color);
          color = [rgb[0], rgb[1], rgb[2], 0.92];
        }
      }
    }

    if (cls === 'info_player_terrorist') {
      size = size || [32, 32, 72];
      color = [0.96, 0.62, 0.04, 0.92];
      shape = 'spawn';
    } else if (cls === 'info_player_counterterrorist') {
      size = size || [32, 32, 72];
      color = [0.22, 0.74, 0.97, 0.92];
      shape = 'spawn';
    } else if (cls.startsWith('light_') || cls === 'env_sky') {
      size = size || [20, 20, 20];
      const propCol = ent.properties && (ent.properties.color || ent.properties._light);
      const rgb = propCol ? hexToRgb01(propCol, [1.0, 0.88, 0.55]) : [1.0, 0.88, 0.55];
      color = [rgb[0], rgb[1], rgb[2], 0.96];
      shape = 'light';
    } else if (cls === 'func_bomb_target') {
      size = size || [256, 256, 128];
      color = [0.94, 0.27, 0.27, 0.26];
      translucent = true;
    } else if (cls === 'func_buyzone') {
      size = size || [256, 256, 128];
      color = [0.13, 0.77, 0.37, 0.20];
      translucent = true;
    } else if (cls === 'func_hostage_rescue' || cls.startsWith('trigger_') || cls.startsWith('env_cubemap') || cls.includes('probe_volume')) {
      size = size || [128, 128, 128];
      color = cls.startsWith('trigger_') ? [0.98, 0.57, 0.14, 0.24] : [0.38, 0.65, 0.98, 0.20];
      translucent = true;
    } else if (cls.startsWith('weapon_')) {
      size = size || [36, 14, 14];
      color = [0.88, 0.75, 0.35, 0.95];
    } else {
      size = size || [32, 32, 32];
    }

    return { size, color, translucent, shape };
  }

  function isBrushTranslucent(brush) {
    const ct = (brush.clipType || 'solid').toLowerCase();
    if (ct === 'trigger' || ct === 'clip') return true;
    const matId = (brush.material || '').toLowerCase();
    if (
      matId.includes('glass') ||
      matId.includes('water') ||
      matId === 'toolsclip' ||
      matId === 'toolstrigger' ||
      matId.includes('decal_bombsite')
    ) {
      return true;
    }
    if (window.CS2Materials && typeof window.CS2Materials.getMaterial === 'function') {
      const m = window.CS2Materials.getMaterial(brush.material);
      if (m && (m.translucent || (typeof m.opacity === 'number' && m.opacity < 0.99))) {
        return true;
      }
    }
    return false;
  }

  function getBrushTintAndAlpha(brush) {
    const ct = (brush.clipType || 'solid').toLowerCase();
    const matId = (brush.material || '').toLowerCase();
    if (ct === 'trigger' || matId === 'toolstrigger') return [1.0, 0.62, 0.18, 0.36];
    if (ct === 'clip' || matId === 'toolsclip') return [0.95, 0.28, 0.68, 0.34];
    if (matId.includes('glass')) return [0.68, 0.88, 1.0, 0.42];
    if (matId.includes('water')) return [0.24, 0.68, 0.88, 0.55];
    if (matId.includes('decal_bombsite')) return [1.0, 0.75, 0.25, 0.62];
    return [1.0, 1.0, 1.0, 1.0];
  }

  /* ==========================================================================
     CS2Viewport3D CLASS
     ========================================================================== */

  class CS2Viewport3D {
    constructor(containerEl, callbacks) {
      if (typeof containerEl === 'string') {
        containerEl = document.querySelector(containerEl);
      }
      this.container = containerEl;
      this.callbacks = callbacks || {};

      if (containerEl && containerEl.tagName === 'CANVAS') {
        this.canvas = containerEl;
      } else {
        this.canvas = document.createElement('canvas');
        this.canvas.className = 'webgl3d-canvas';
        if (this.container) {
          this.container.innerHTML = '';
          this.container.appendChild(this.canvas);
        }
      }
      this.canvas.tabIndex = 0;

      // Map & Selection State
      this.map = { meta: { gridSize: 16 }, world: {}, brushes: [], entities: [] };
      this.selectedIds = new Set();
      this.transformMode = 'translate'; // 'translate' | 'rotate' | 'scale'
      this.shadingMode = 'lit';         // 'lit' | 'unlit' | 'wireframe'
      this.gridSize = 16;

      // Camera State (Hammer Z-Up)
      this.camPos = [-780, -780, 560];
      this.camYaw = 45;     // degrees around +Z
      this.camPitch = -28;  // degrees elevation
      this.orbitTarget = [0, 0, 32];
      this.fovDeg = 68;
      this.near = 4.0;
      this.far = 32768.0;

      // Matrices cached each frame for picking
      this.viewMatrix = new Float32Array(16);
      this.projMatrix = new Float32Array(16);
      this.vpMatrix = new Float32Array(16);
      this.invVpMatrix = null;

      // Input & Flycam State
      this.isFlying = false;
      this.keys = new Set();
      this.lastFlyTime = 0;
      this.flyRaf = 0;
      this.renderQueued = false;

      // Gizmo & Drag State
      this.hoveredAxis = -1; // 0=X, 1=Y, 2=Z
      this.dragState = null;
      this.pointerDownPos = null;

      // Scene caches
      this.sceneItems = [];
      this.textures = new Map();
      this.fallbackCanvas = this._buildFallbackTextureCanvas();

      // Init WebGL2 (or 2D fallback)
      this.gl = null;
      this.ctx2d = null;
      this._initContext();
      this._bindEvents();
      this.resize();
    }

    _buildFallbackTextureCanvas() {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#3c4654';
      ctx.fillRect(0, 0, 128, 128);
      ctx.fillStyle = '#4a5668';
      ctx.fillRect(0, 0, 64, 64);
      ctx.fillRect(64, 64, 64, 64);
      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 2;
      ctx.strokeRect(1, 1, 126, 126);
      return c;
    }

    _initContext() {
      let gl = null;
      try {
        gl = this.canvas.getContext('webgl2', {
          antialias: true,
          alpha: false,
          depth: true,
          preserveDrawingBuffer: true
        });
      } catch (_e) {
        gl = null;
      }

      if (!gl) {
        this.ctx2d = this.canvas.getContext('2d');
        return;
      }

      this.gl = gl;
      this.progMesh = createProgram(gl, MESH_VS, MESH_FS);
      this.progLine = createProgram(gl, LINE_VS, LINE_FS);

      if (!this.progMesh || !this.progLine) {
        this.gl = null;
        this.ctx2d = this.canvas.getContext('2d');
        return;
      }

      // Uniform Locations
      this.uMesh = {
        viewProj: gl.getUniformLocation(this.progMesh, 'uViewProj'),
        tex: gl.getUniformLocation(this.progMesh, 'uTex'),
        useTex: gl.getUniformLocation(this.progMesh, 'uUseTex'),
        shadingMode: gl.getUniformLocation(this.progMesh, 'uShadingMode'),
        camPos: gl.getUniformLocation(this.progMesh, 'uCamPos'),
        sunDir: gl.getUniformLocation(this.progMesh, 'uSunDir'),
        sunColor: gl.getUniformLocation(this.progMesh, 'uSunColor'),
        sunIntensity: gl.getUniformLocation(this.progMesh, 'uSunIntensity'),
        ambientColor: gl.getUniformLocation(this.progMesh, 'uAmbientColor'),
        pointLightCount: gl.getUniformLocation(this.progMesh, 'uPointLightCount'),
        pointLightPosRad: gl.getUniformLocation(this.progMesh, 'uPointLightPosRad'),
        pointLightColInt: gl.getUniformLocation(this.progMesh, 'uPointLightColInt'),
        fogEnabled: gl.getUniformLocation(this.progMesh, 'uFogEnabled'),
        fogDensity: gl.getUniformLocation(this.progMesh, 'uFogDensity'),
        fogColor: gl.getUniformLocation(this.progMesh, 'uFogColor'),
        selected: gl.getUniformLocation(this.progMesh, 'uSelected'),
        opacity: gl.getUniformLocation(this.progMesh, 'uOpacity')
      };

      this.uLine = {
        viewProj: gl.getUniformLocation(this.progLine, 'uViewProj'),
        camPos: gl.getUniformLocation(this.progLine, 'uCamPos'),
        fadeDist: gl.getUniformLocation(this.progLine, 'uFadeDist')
      };

      // Dynamic reusable VAOs/VBOs for mesh, lines, grid, gizmo
      this.meshVao = gl.createVertexArray();
      this.meshVbo = gl.createBuffer();
      gl.bindVertexArray(this.meshVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.meshVbo);
      const stride = 12 * 4;
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 24);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 32);

      this.lineVao = gl.createVertexArray();
      this.lineVbo = gl.createBuffer();
      gl.bindVertexArray(this.lineVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVbo);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 7 * 4, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 7 * 4, 12);

      // Static Z=0 Reference Grid VAO
      this._buildReferenceGrid();

      gl.bindVertexArray(null);
    }

    _buildReferenceGrid() {
      const gl = this.gl;
      if (!gl) return;

      const lines = [];
      const extent = 4096;
      const step = 64;

      function pushLine(x0, y0, z0, x1, y1, z1, r, g, b, a) {
        lines.push(x0, y0, z0, r, g, b, a, x1, y1, z1, r, g, b, a);
      }

      for (let i = -extent; i <= extent; i += step) {
        if (i === 0) continue;
        const isMajor512 = i % 512 === 0;
        const isMajor256 = i % 256 === 0;
        const c = isMajor512 ? 0.34 : isMajor256 ? 0.23 : 0.15;
        const a = isMajor512 ? 0.72 : isMajor256 ? 0.50 : 0.32;
        pushLine(i, -extent, 0, i, extent, 0, c * 0.85, c * 0.95, c * 1.1, a);
        pushLine(-extent, i, 0, extent, i, 0, c * 0.85, c * 0.95, c * 1.1, a);
      }

      // Origin XYZ Axes (X = Red, Y = Green, Z = Blue)
      pushLine(-extent, 0, 0.2, 0, 0, 0.2, 0.55, 0.18, 0.18, 0.65);
      pushLine(0, 0, 0.2, extent, 0, 0.2, 0.94, 0.27, 0.27, 0.95);

      pushLine(0, -extent, 0.2, 0, 0, 0.2, 0.16, 0.50, 0.24, 0.65);
      pushLine(0, 0, 0.2, 0, extent, 0.2, 0.14, 0.80, 0.38, 0.95);

      pushLine(0, 0, 0, 0, 0, 512, 0.23, 0.52, 0.96, 0.85);

      this.gridData = new Float32Array(lines);
      this.gridVertCount = lines.length / 7;
      this.gridVao = gl.createVertexArray();
      this.gridVbo = gl.createBuffer();
      gl.bindVertexArray(this.gridVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.gridVbo);
      gl.bufferData(gl.ARRAY_BUFFER, this.gridData, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 7 * 4, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 7 * 4, 12);
    }

    _getTexture(matId) {
      const gl = this.gl;
      if (!gl) return null;
      const key = matId || 'dev_measuregeneric01b';
      if (this.textures.has(key)) {
        return this.textures.get(key);
      }

      let srcCanvas = null;
      if (window.CS2Materials && typeof window.CS2Materials.getTextureCanvas === 'function') {
        try {
          srcCanvas = window.CS2Materials.getTextureCanvas(key, 128);
        } catch (_e) {
          srcCanvas = null;
        }
      }
      if (!srcCanvas) {
        // Don't permanently cache fallback if CS2Materials hasn't been initialized yet
        srcCanvas = this.fallbackCanvas;
      }

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, srcCanvas);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

      if (srcCanvas !== this.fallbackCanvas) {
        this.textures.set(key, tex);
      } else {
        this.textures.set('__fallback__', tex);
      }
      return tex;
    }

    /* -------------------- Camera Vector Helpers -------------------- */

    _getCameraForward() {
      const p = this.camPitch * DEG2RAD;
      const y = this.camYaw * DEG2RAD;
      const cp = Math.cos(p);
      return [cp * Math.cos(y), cp * Math.sin(y), Math.sin(p)];
    }

    _getCameraRight() {
      const y = this.camYaw * DEG2RAD;
      return [Math.sin(y), -Math.cos(y), 0];
    }

    _updateMatrices() {
      const w = Math.max(this.canvas.width, 1);
      const h = Math.max(this.canvas.height, 1);
      const fwd = this._getCameraForward();
      const target = vec3Add(this.camPos, vec3Scale(fwd, 100));

      this.projMatrix = mat4Perspective(this.fovDeg * DEG2RAD, w / h, this.near, this.far);
      this.viewMatrix = mat4LookAtZUp(this.camPos, target, [0, 0, 1]);
      this.vpMatrix = mat4Mul(this.projMatrix, this.viewMatrix);
      this.invVpMatrix = mat4Invert(this.vpMatrix);
    }

    _screenToRay(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height || !this.invVpMatrix) return null;
      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
      const nearPt = unprojectPoint(ndcX, ndcY, -1, this.invVpMatrix);
      const farPt = unprojectPoint(ndcX, ndcY, 1, this.invVpMatrix);
      const dir = vec3Norm(vec3Sub(farPt, nearPt));
      return { origin: nearPt, dir };
    }

    /* -------------------- Scene Geometry Rebuild -------------------- */

    _rebuildScene() {
      this.sceneItems = [];
      if (!this.map) return;

      const brushes = Array.isArray(this.map.brushes) ? this.map.brushes : [];
      for (let i = 0; i < brushes.length; i++) {
        const b = brushes[i];
        if (!b || b.hidden || b.visible === false) continue;
        const rgba = getBrushTintAndAlpha(b);
        const geom = buildBrushGeometry(b, rgba, true);
        this.sceneItems.push({
          kind: 'brush',
          id: b.id,
          obj: b,
          pos: b.pos || [0, 0, 0],
          material: b.material || 'dev_measuregeneric01b',
          useTex: true,
          translucent: isBrushTranslucent(b),
          opacity: rgba[3],
          geom
        });
      }

      const entities = Array.isArray(this.map.entities) ? this.map.entities : [];
      for (let i = 0; i < entities.length; i++) {
        const ent = entities[i];
        if (!ent || ent.hidden || ent.visible === false) continue;
        const meta = classifyEntity(ent);
        const ePos = ent.pos || [0, 0, 0];
        const eRot = ent.rot || [0, 0, 0];

        const proxySpec = {
          type: meta.shape === 'light' ? 'cylinder' : 'box',
          pos: ePos,
          size: meta.size,
          rot: eRot,
          params: meta.shape === 'light' ? { sides: 8 } : {}
        };
        const geom = buildBrushGeometry(proxySpec, meta.color);

        // Add facing directional arrow lines for spawns & oriented entities
        let extraLines = null;
        if (meta.shape === 'spawn' || (ent.classname || '').includes('door') || (ent.classname || '').includes('teleport')) {
          const yaw = ((eRot[2] || 0) * DEG2RAD);
          const dx = Math.cos(yaw), dy = Math.sin(yaw);
          const len = Math.max(meta.size[0], 28) * 1.15;
          const tip = [ePos[0] + dx * len, ePos[1] + dy * len, ePos[2]];
          const wingL = [ePos[0] + dx * (len - 10) - dy * 7, ePos[1] + dy * (len - 10) + dx * 7, ePos[2]];
          const wingR = [ePos[0] + dx * (len - 10) + dy * 7, ePos[1] + dy * (len - 10) - dx * 7, ePos[2]];
          extraLines = new Float32Array([
            ePos[0], ePos[1], ePos[2], tip[0], tip[1], tip[2],
            tip[0], tip[1], tip[2], wingL[0], wingL[1], wingL[2],
            tip[0], tip[1], tip[2], wingR[0], wingR[1], wingR[2]
          ]);
        }

        this.sceneItems.push({
          kind: 'entity',
          id: ent.id,
          obj: ent,
          pos: ePos,
          material: null,
          useTex: false,
          translucent: meta.translucent,
          opacity: meta.color[3],
          wireColor: meta.color,
          extraLines,
          geom
        });
      }
    }

    /* -------------------- Public API -------------------- */

    setMap(mapData) {
      this.map = mapData || { meta: { gridSize: 16 }, world: {}, brushes: [], entities: [] };
      if (this.map.meta && Number(this.map.meta.gridSize) > 0) {
        this.gridSize = Number(this.map.meta.gridSize);
      }
      this._rebuildScene();
      this._requestRender();
    }

    setSelection(ids) {
      if (ids instanceof Set) {
        this.selectedIds = new Set(ids);
      } else if (Array.isArray(ids)) {
        this.selectedIds = new Set(ids);
      } else if (typeof ids === 'string' && ids) {
        this.selectedIds = new Set([ids]);
      } else {
        this.selectedIds = new Set();
      }
      this._requestRender();
    }

    setGridSize(n) {
      const g = Number(n);
      if (g > 0) this.gridSize = g;
    }

    setTransformMode(mode) {
      if (mode === 'translate' || mode === 'rotate' || mode === 'scale') {
        this.transformMode = mode;
        this._requestRender();
      }
    }

    setShadingMode(mode) {
      if (mode === 'lit' || mode === 'unlit' || mode === 'wireframe') {
        this.shadingMode = mode;
        this._requestRender();
      }
    }

    setCameraPreset(preset) {
      const center = this._getSelectionOrMapCenter();
      this.orbitTarget = [center[0], center[1], center[2]];

      if (preset === 'top') {
        this.camPos = [center[0], center[1] - 1, center[2] + 1350];
        this.camYaw = 90;
        this.camPitch = -88.5;
      } else if (preset === 'front') {
        this.camPos = [center[0], center[1] - 1100, center[2] + 120];
        this.camYaw = 90;
        this.camPitch = -6;
      } else if (preset === 'side') {
        this.camPos = [center[0] + 1100, center[1], center[2] + 120];
        this.camYaw = 180;
        this.camPitch = -6;
      } else {
        // 'iso' or 'reset'
        this.camPos = [center[0] - 820, center[1] - 820, center[2] + 580];
        this.camYaw = 45;
        this.camPitch = -26;
      }
      this._requestRender();
    }

    focusTarget(pos, size) {
      let targetPos = pos;
      let targetSize = size;
      if (pos && !Array.isArray(pos) && typeof pos === 'object') {
        targetPos = pos.pos || [pos.x || 0, pos.y || 0, pos.z || 0];
        targetSize = pos.size || [128, 128, 128];
      }
      if (!Array.isArray(targetPos)) return;
      const sz = Array.isArray(targetSize) ? targetSize : [128, 128, 128];
      const radius = Math.max(sz[0] || 64, sz[1] || 64, sz[2] || 64, 96) * 1.65;
      const fwd = this._getCameraForward();
      this.orbitTarget = [targetPos[0], targetPos[1], targetPos[2]];
      this.camPos = vec3Sub(this.orbitTarget, vec3Scale(fwd, radius));
      this._requestRender();
    }

    resize() {
      const host = this.container || this.canvas.parentElement || this.canvas;
      const rect = host.getBoundingClientRect();
      const dpr = clamp(window.devicePixelRatio || 1, 1, 2);
      const w = Math.max(1, Math.floor((rect.width || 320) * dpr));
      const h = Math.max(1, Math.floor((rect.height || 240) * dpr));

      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w;
        this.canvas.height = h;
      }
      if (this.gl) {
        this.gl.viewport(0, 0, w, h);
      }
      this._requestRender();
    }

    captureDataURL() {
      this._renderNow();
      try {
        return this.canvas.toDataURL('image/png');
      } catch (_e) {
        return '';
      }
    }

    render() {
      this._requestRender();
    }

    /* -------------------- Gizmo & Object Lookup -------------------- */

    _getSelectionOrMapCenter() {
      const sel = this._getSelectedObjects();
      if (sel.length > 0) {
        let sx = 0, sy = 0, sz = 0;
        for (const item of sel) {
          const p = item.obj.pos || [0, 0, 0];
          sx += p[0]; sy += p[1]; sz += p[2];
        }
        return [sx / sel.length, sy / sel.length, sz / sel.length];
      }
      return [0, 0, 32];
    }

    _getSelectedObjects() {
      if (!this.selectedIds.size) return [];
      const list = [];
      for (const item of this.sceneItems) {
        if (this.selectedIds.has(item.id)) list.push(item);
      }
      return list;
    }

    _getPrimaryGizmoTarget() {
      const sel = this._getSelectedObjects();
      return sel.length > 0 ? sel[sel.length - 1] : null;
    }

    _getGizmoScale(origin) {
      const dist = vec3Len(vec3Sub(origin, this.camPos));
      return clamp(dist * 0.16, 32, 640);
    }

    _hitTestGizmo(ray) {
      const target = this._getPrimaryGizmoTarget();
      if (!target || !ray) return -1;

      const origin = target.obj.pos || [0, 0, 0];
      const L = this._getGizmoScale(origin);

      if (this.transformMode === 'rotate') {
        let bestAxis = -1;
        let bestErr = L * 0.16;
        const normals = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        const ringRad = L * 0.85;
        for (let axis = 0; axis < 3; axis++) {
          const n = normals[axis];
          const denom = vec3Dot(n, ray.dir);
          if (Math.abs(denom) < 0.06) continue;
          const t = vec3Dot(vec3Sub(origin, ray.origin), n) / denom;
          if (t <= 0) continue;
          const hit = vec3Add(ray.origin, vec3Scale(ray.dir, t));
          const r = vec3Len(vec3Sub(hit, origin));
          const err = Math.abs(r - ringRad);
          if (err < bestErr) {
            bestErr = err;
            bestAxis = axis;
          }
        }
        return bestAxis;
      }

      const axes = [
        [origin[0] + L, origin[1], origin[2]],
        [origin[0], origin[1] + L, origin[2]],
        [origin[0], origin[1], origin[2] + L]
      ];
      let bestAxis = -1;
      let bestDist = L * 0.14;
      for (let axis = 0; axis < 3; axis++) {
        const res = raySegmentDistance(ray.origin, ray.dir, origin, axes[axis]);
        if (res.dist < bestDist && res.segT > 0.08) {
          bestDist = res.dist;
          bestAxis = axis;
        }
      }
      return bestAxis;
    }

    _pickSceneObject(ray) {
      if (!ray) return null;
      let bestItem = null;
      let bestT = Infinity;

      for (let i = 0; i < this.sceneItems.length; i++) {
        const item = this.sceneItems[i];
        const g = item.geom;
        const boxT = rayIntersectAABB(ray.origin, ray.dir, g.bmin, g.bmax);
        if (boxT === null || boxT > bestT) continue;

        for (let t = 0; t < g.tris.length; t++) {
          const tri = g.tris[t];
          const hitT = rayIntersectTriangle(ray.origin, ray.dir, tri[0], tri[1], tri[2]);
          if (hitT !== null && hitT < bestT) {
            bestT = hitT;
            bestItem = item;
          }
        }
      }
      return bestItem ? { item: bestItem, t: bestT } : null;
    }

    _axisParamFromRay(ray, origin, axisDir) {
      const b = vec3Dot(axisDir, ray.dir);
      const r = vec3Sub(origin, ray.origin);
      const c = vec3Dot(axisDir, r);
      const f = vec3Dot(ray.dir, r);
      const denom = 1.0 - b * b;
      if (Math.abs(denom) < 1e-5) return 0;
      return (b * f - c) / denom;
    }

    _planeAngleFromRay(ray, origin, axis) {
      const normals = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
      const uBases = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
      const vBases = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];
      const n = normals[axis];
      const denom = vec3Dot(n, ray.dir);
      if (Math.abs(denom) < 1e-5) return null;
      const t = vec3Dot(vec3Sub(origin, ray.origin), n) / denom;
      if (t <= 0) return null;
      const hit = vec3Sub(vec3Add(ray.origin, vec3Scale(ray.dir, t)), origin);
      return Math.atan2(vec3Dot(hit, vBases[axis]), vec3Dot(hit, uBases[axis]));
    }

    /* -------------------- Input & Camera Event Wiring -------------------- */

    _bindEvents() {
      const canvas = this.canvas;

      canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      canvas.addEventListener('mousedown', (e) => {
        canvas.focus();
        this._updateMatrices();

        // RMB -> Hammer WASD Flycam
        if (e.button === 2) {
          e.preventDefault();
          this.isFlying = true;
          this.dragState = {
            mode: 'flylook',
            lastX: e.clientX,
            lastY: e.clientY
          };
          this._startFlyLoop();
          return;
        }

        // MMB or Alt+LMB -> Pan / Orbit
        if (e.button === 1 || (e.button === 0 && e.altKey)) {
          e.preventDefault();
          const isOrbit = e.button === 0 && e.altKey;
          const dist = vec3Len(vec3Sub(this.camPos, this.orbitTarget));
          this.dragState = {
            mode: isOrbit ? 'orbit' : 'pan',
            lastX: e.clientX,
            lastY: e.clientY,
            orbitDist: Math.max(dist, 64)
          };
          return;
        }

        // LMB -> Gizmo Drag or Ray Pick
        if (e.button === 0) {
          this.pointerDownPos = [e.clientX, e.clientY];
          const ray = this._screenToRay(e.clientX, e.clientY);
          const axis = this._hitTestGizmo(ray);

          if (axis >= 0) {
            const selected = this._getSelectedObjects();
            const primary = this._getPrimaryGizmoTarget();
            if (primary && selected.length > 0) {
              const axisVec = axis === 0 ? [1, 0, 0] : axis === 1 ? [0, 1, 0] : [0, 0, 1];
              const origin = [...(primary.obj.pos || [0, 0, 0])];
              const snapshots = selected.map((it) => ({
                kind: it.kind,
                id: it.id,
                pos: [...(it.obj.pos || [0, 0, 0])],
                size: [...(it.obj.size || [32, 32, 32])],
                rot: [...(it.obj.rot || [0, 0, 0])]
              }));

              this.dragState = {
                mode: 'gizmo',
                gizmoMode: this.transformMode,
                axis,
                axisVec,
                origin,
                startT: this._axisParamFromRay(ray, origin, axisVec),
                startAngle: this._planeAngleFromRay(ray, origin, axis),
                snapshots
              };
              e.preventDefault();
              return;
            }
          }
        }
      });

      window.addEventListener('mousemove', (e) => {
        if (this.dragState) {
          this._handleDragMove(e);
          return;
        }

        // Hover check only when cursor is inside canvas
        const rect = this.canvas.getBoundingClientRect();
        if (
          e.clientX >= rect.left &&
          e.clientX <= rect.right &&
          e.clientY >= rect.top &&
          e.clientY <= rect.bottom
        ) {
          this._updateMatrices();
          const ray = this._screenToRay(e.clientX, e.clientY);
          const prevAxis = this.hoveredAxis;
          this.hoveredAxis = this._hitTestGizmo(ray);
          if (this.hoveredAxis !== prevAxis) {
            this.canvas.style.cursor = this.hoveredAxis >= 0 ? 'grab' : 'default';
            this._requestRender();
          }

          if (ray && typeof this.callbacks.onHoverCoords === 'function') {
            const hit = this._pickSceneObject(ray);
            let pt = null;
            if (hit) {
              pt = vec3Add(ray.origin, vec3Scale(ray.dir, hit.t));
            } else if (Math.abs(ray.dir[2]) > 1e-4) {
              const tGround = -ray.origin[2] / ray.dir[2];
              if (tGround > 0 && tGround < 32768) {
                pt = vec3Add(ray.origin, vec3Scale(ray.dir, tGround));
              }
            }
            if (pt) {
              this.callbacks.onHoverCoords([
                Math.round(pt[0]),
                Math.round(pt[1]),
                Math.round(pt[2])
              ]);
            }
          }
        }
      });

      window.addEventListener('mouseup', (e) => {
        if (e.button === 2 && this.isFlying) {
          this.isFlying = false;
          this.keys.clear();
          if (this.dragState && this.dragState.mode === 'flylook') {
            this.dragState = null;
          }
          return;
        }

        if (this.dragState) {
          this.dragState = null;
          this.canvas.style.cursor = this.hoveredAxis >= 0 ? 'grab' : 'default';
          this.pointerDownPos = null;
          this._requestRender();
          return;
        }

        // Click-to-select if LMB released near mousedown without gizmo drag
        if (e.button === 0 && this.pointerDownPos) {
          const moved = Math.hypot(e.clientX - this.pointerDownPos[0], e.clientY - this.pointerDownPos[1]);
          this.pointerDownPos = null;
          if (moved <= 5) {
            this._updateMatrices();
            const ray = this._screenToRay(e.clientX, e.clientY);
            const hit = this._pickSceneObject(ray);
            const ids = hit ? [hit.item.id] : [];
            if (typeof this.callbacks.onSelect === 'function') {
              this.callbacks.onSelect(ids, Boolean(e.shiftKey));
            } else {
              this.setSelection(ids);
            }
          }
        }
      });

      canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const fwd = this._getCameraForward();
        const step = (e.deltaY < 0 ? 1 : -1) * (e.shiftKey ? 240 : 96);
        this.camPos = vec3Add(this.camPos, vec3Scale(fwd, step));
        this._requestRender();
      }, { passive: false });

      // Capture-phase keyboard handler during RMB flycam so W/S/E don't trigger tool shortcuts
      window.addEventListener('keydown', (e) => {
        if (!this.isFlying) return;
        const code = e.code;
        if (
          code === 'KeyW' || code === 'KeyA' || code === 'KeyS' || code === 'KeyD' ||
          code === 'KeyQ' || code === 'KeyE' || code === 'Space' ||
          code === 'ShiftLeft' || code === 'ShiftRight' ||
          code === 'ControlLeft' || code === 'ControlRight'
        ) {
          this.keys.add(code);
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);

      window.addEventListener('keyup', (e) => {
        if (this.keys.has(e.code)) {
          this.keys.delete(e.code);
        }
      }, true);

      window.addEventListener('blur', () => {
        this.isFlying = false;
        this.keys.clear();
        this.dragState = null;
      });

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(this.container || this.canvas);
      } else {
        window.addEventListener('resize', () => this.resize());
      }
    }

    _handleDragMove(e) {
      const ds = this.dragState;
      if (!ds) return;

      if (ds.mode === 'flylook') {
        const dx = e.clientX - ds.lastX;
        const dy = e.clientY - ds.lastY;
        ds.lastX = e.clientX;
        ds.lastY = e.clientY;
        this.camYaw = (this.camYaw - dx * 0.24) % 360;
        this.camPitch = clamp(this.camPitch - dy * 0.24, -89, 89);
        this.orbitTarget = vec3Add(this.camPos, vec3Scale(this._getCameraForward(), 450));
        this._requestRender();
        return;
      }

      if (ds.mode === 'orbit') {
        const dx = e.clientX - ds.lastX;
        const dy = e.clientY - ds.lastY;
        ds.lastX = e.clientX;
        ds.lastY = e.clientY;
        this.camYaw = (this.camYaw - dx * 0.35) % 360;
        this.camPitch = clamp(this.camPitch - dy * 0.35, -89, 89);
        const fwd = this._getCameraForward();
        this.camPos = vec3Sub(this.orbitTarget, vec3Scale(fwd, ds.orbitDist));
        this._requestRender();
        return;
      }

      if (ds.mode === 'pan') {
        const dx = e.clientX - ds.lastX;
        const dy = e.clientY - ds.lastY;
        ds.lastX = e.clientX;
        ds.lastY = e.clientY;
        const right = this._getCameraRight();
        const fwd = this._getCameraForward();
        const up = vec3Norm(vec3Cross(right, fwd));
        const panScale = Math.max(0.4, vec3Len(vec3Sub(this.camPos, this.orbitTarget)) * 0.0016);
        const delta = vec3Add(vec3Scale(right, -dx * panScale), vec3Scale(up, dy * panScale));
        this.camPos = vec3Add(this.camPos, delta);
        this.orbitTarget = vec3Add(this.orbitTarget, delta);
        this._requestRender();
        return;
      }

      if (ds.mode === 'gizmo') {
        this._updateMatrices();
        const ray = this._screenToRay(e.clientX, e.clientY);
        if (!ray) return;
        const grid = e.altKey ? 1 : (this.gridSize || 16);
        const axis = ds.axis;

        if (ds.gizmoMode === 'translate') {
          const curT = this._axisParamFromRay(ray, ds.origin, ds.axisVec);
          const delta = snapVal(curT - ds.startT, grid);
          for (const snap of ds.snapshots) {
            const nextPos = [...snap.pos];
            nextPos[axis] = snapVal(snap.pos[axis] + delta, grid);
            this._emitTransform(snap.kind, snap.id, { pos: nextPos });
          }
        } else if (ds.gizmoMode === 'scale') {
          const curT = this._axisParamFromRay(ray, ds.origin, ds.axisVec);
          const delta = snapVal(curT - ds.startT, grid);
          for (const snap of ds.snapshots) {
            const nextSize = [...snap.size];
            const nextPos = [...snap.pos];
            if (e.shiftKey) {
              nextSize[axis] = Math.max(grid, snapVal(snap.size[axis] + delta * 2, grid));
            } else {
              nextSize[axis] = Math.max(grid, snapVal(snap.size[axis] + delta, grid));
              nextPos[axis] = snap.pos[axis] + (nextSize[axis] - snap.size[axis]) * 0.5;
            }
            this._emitTransform(snap.kind, snap.id, { size: nextSize, pos: nextPos });
          }
        } else if (ds.gizmoMode === 'rotate' && ds.startAngle !== null) {
          const curAng = this._planeAngleFromRay(ray, ds.origin, axis);
          if (curAng === null) return;
          const stepDeg = e.altKey ? 1 : 15;
          const deltaDeg = snapVal((curAng - ds.startAngle) * RAD2DEG, stepDeg);
          for (const snap of ds.snapshots) {
            const nextRot = [...snap.rot];
            let deg = (snap.rot[axis] + deltaDeg) % 360;
            if (deg > 180) deg -= 360;
            if (deg <= -180) deg += 360;
            nextRot[axis] = Math.round(deg * 100) / 100;
            this._emitTransform(snap.kind, snap.id, { rot: nextRot });
          }
        }
      }
    }

    _emitTransform(kind, id, patch) {
      if (kind === 'brush') {
        if (typeof this.callbacks.onTransformBrush === 'function') {
          this.callbacks.onTransformBrush(id, patch);
        }
      } else if (kind === 'entity') {
        if (typeof this.callbacks.onTransformEntity === 'function') {
          this.callbacks.onTransformEntity(id, patch);
        }
      }
    }

    _startFlyLoop() {
      if (this.flyRaf) return;
      this.lastFlyTime = performance.now();
      const step = (now) => {
        if (!this.isFlying) {
          this.flyRaf = 0;
          return;
        }
        const dt = Math.min((now - this.lastFlyTime) / 1000, 0.1);
        this.lastFlyTime = now;

        if (this.keys.size > 0) {
          const fast = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
          const speed = (fast ? 1650 : 580) * dt;
          const fwd = this._getCameraForward();
          const right = this._getCameraRight();
          let move = [0, 0, 0];

          if (this.keys.has('KeyW')) move = vec3Add(move, fwd);
          if (this.keys.has('KeyS')) move = vec3Sub(move, fwd);
          if (this.keys.has('KeyD')) move = vec3Add(move, right);
          if (this.keys.has('KeyA')) move = vec3Sub(move, right);
          if (this.keys.has('KeyE') || this.keys.has('Space')) move = vec3Add(move, [0, 0, 1]);
          if (this.keys.has('KeyQ') || this.keys.has('ControlLeft') || this.keys.has('ControlRight')) {
            move = vec3Sub(move, [0, 0, 1]);
          }

          if (vec3Len(move) > 1e-4) {
            this.camPos = vec3Add(this.camPos, vec3Scale(vec3Norm(move), speed));
            this.orbitTarget = vec3Add(this.camPos, vec3Scale(fwd, 450));
            this._renderNow();
          }
        }
        this.flyRaf = requestAnimationFrame(step);
      };
      this.flyRaf = requestAnimationFrame(step);
    }

    /* -------------------- Render Pipeline -------------------- */

    _requestRender() {
      if (this.renderQueued) return;
      this.renderQueued = true;
      requestAnimationFrame(() => {
        this.renderQueued = false;
        this._renderNow();
      });
    }

    _renderNow() {
      this._updateMatrices();
      if (!this.gl) {
        this._renderFallback2D();
        return;
      }

      const gl = this.gl;
      const world = (this.map && this.map.world) || {};

      // Sky background color tinted slightly by ambient/skyname
      const skyName = (world.skyname || '').toLowerCase();
      let bg = [0.055, 0.075, 0.105];
      if (skyName.includes('night')) bg = [0.025, 0.035, 0.06];
      else if (skyName.includes('dust') || skyName.includes('sand')) bg = [0.11, 0.10, 0.09];
      else if (skyName.includes('cloudy') || skyName.includes('day')) bg = [0.07, 0.095, 0.13];

      gl.clearColor(bg[0], bg[1], bg[2], 1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.CULL_FACE);

      // 1. Draw Ground Reference Grid (Z=0)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progLine);
      gl.uniformMatrix4fv(this.uLine.viewProj, false, this.vpMatrix);
      gl.uniform3fv(this.uLine.camPos, this.camPos);
      gl.uniform1f(this.uLine.fadeDist, 4200.0);
      gl.bindVertexArray(this.gridVao);
      gl.drawArrays(gl.LINES, 0, this.gridVertCount);

      // Prepare Sun + Ambient + Point Lights
      const rawPitch = Number.isFinite(Number(world.sunPitch)) ? Number(world.sunPitch) : -55;
      const elevRad = (rawPitch < 0 ? -rawPitch : rawPitch || 45) * DEG2RAD;
      const yawRad = (Number.isFinite(Number(world.sunYaw)) ? Number(world.sunYaw) : 135) * DEG2RAD;
      const sunDir = vec3Norm([
        Math.cos(elevRad) * Math.cos(yawRad),
        Math.cos(elevRad) * Math.sin(yawRad),
        Math.sin(elevRad)
      ]);
      const sunColor = hexToRgb01(world.sunColor || '#fff1d6', [1.0, 0.95, 0.84]);
      const sunIntensity = Number.isFinite(Number(world.sunIntensity)) ? Number(world.sunIntensity) : 3.2;
      const ambientColor = hexToRgb01(world.ambientColor || '#8fa4bf', [0.56, 0.64, 0.75]);

      const posRadArr = new Float32Array(32);
      const colIntArr = new Float32Array(32);
      let lightCount = 0;
      const entities = (this.map && Array.isArray(this.map.entities)) ? this.map.entities : [];
      for (let i = 0; i < entities.length && lightCount < 8; i++) {
        const ent = entities[i];
        if (!ent || ent.hidden || ent.visible === false) continue;
        const cls = (ent.classname || '').toLowerCase();
        if (cls === 'light_omni2' || cls === 'light_barn' || cls === 'light') {
          const lp = ent.pos || [0, 0, 64];
          const props = ent.properties || {};
          const radius = clamp(Number(props.range || props.radius || 560), 64, 4096);
          const intensity = clamp(Number(props.intensity || props.brightness || 1.6), 0.1, 8.0);
          const lCol = hexToRgb01(props.color || '#ffd89b', [1.0, 0.85, 0.61]);
          posRadArr[lightCount * 4 + 0] = lp[0];
          posRadArr[lightCount * 4 + 1] = lp[1];
          posRadArr[lightCount * 4 + 2] = lp[2];
          posRadArr[lightCount * 4 + 3] = radius;

          colIntArr[lightCount * 4 + 0] = lCol[0];
          colIntArr[lightCount * 4 + 1] = lCol[1];
          colIntArr[lightCount * 4 + 2] = lCol[2];
          colIntArr[lightCount * 4 + 3] = intensity * 0.55;
          lightCount++;
        }
      }

      // Separate opaque vs translucent scene items
      const opaqueItems = [];
      const translucentItems = [];
      for (let i = 0; i < this.sceneItems.length; i++) {
        const it = this.sceneItems[i];
        if (it.translucent) translucentItems.push(it);
        else opaqueItems.push(it);
      }

      // 2. Solid Mesh Pass (skipped in pure wireframe mode)
      if (this.shadingMode !== 'wireframe') {
        gl.useProgram(this.progMesh);
        gl.uniformMatrix4fv(this.uMesh.viewProj, false, this.vpMatrix);
        gl.uniform3fv(this.uMesh.camPos, this.camPos);
        gl.uniform3fv(this.uMesh.sunDir, sunDir);
        gl.uniform3fv(this.uMesh.sunColor, sunColor);
        gl.uniform1f(this.uMesh.sunIntensity, sunIntensity);
        gl.uniform3fv(this.uMesh.ambientColor, ambientColor);
        gl.uniform1i(this.uMesh.shadingMode, this.shadingMode === 'unlit' ? 1 : 0);
        gl.uniform1i(this.uMesh.pointLightCount, lightCount);
        gl.uniform4fv(this.uMesh.pointLightPosRad, posRadArr);
        gl.uniform4fv(this.uMesh.pointLightColInt, colIntArr);
        gl.uniform1i(this.uMesh.fogEnabled, world.fogEnabled ? 1 : 0);
        gl.uniform1f(this.uMesh.fogDensity, Number(world.fogDensity) || 0.0002);
        gl.uniform3fv(this.uMesh.fogColor, bg);
        gl.uniform1i(this.uMesh.tex, 0);

        gl.bindVertexArray(this.meshVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.meshVbo);

        // Opaque objects
        gl.disable(gl.BLEND);
        gl.depthMask(true);
        for (let i = 0; i < opaqueItems.length; i++) {
          this._drawMeshItem(opaqueItems[i]);
        }

        // Translucent objects sorted back-to-front
        if (translucentItems.length > 0) {
          translucentItems.sort((a, b) => {
            const da = vec3Len(vec3Sub(a.pos, this.camPos));
            const db = vec3Len(vec3Sub(b.pos, this.camPos));
            return db - da;
          });
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
          gl.depthMask(false);
          for (let i = 0; i < translucentItems.length; i++) {
            this._drawMeshItem(translucentItems[i]);
          }
          gl.depthMask(true);
        }
      }

      // 3. Architectural Edge Outlines, Selection Highlights & Entity Vectors
      this._drawSceneWireframes();

      // 4. Interactive 3D Transform Gizmo Overlay (on top of scene depth)
      this._drawGizmo();

      gl.bindVertexArray(null);
    }

    _drawMeshItem(item) {
      const gl = this.gl;
      const isSel = this.selectedIds.has(item.id);
      gl.uniform1i(this.uMesh.useTex, item.useTex ? 1 : 0);
      gl.uniform1f(this.uMesh.selected, isSel ? 1.0 : 0.0);
      gl.uniform1f(this.uMesh.opacity, 1.0);

      if (item.useTex) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this._getTexture(item.material));
      }

      gl.bufferData(gl.ARRAY_BUFFER, item.geom.verts, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, item.geom.vertCount);
    }

    _drawSceneWireframes() {
      const gl = this.gl;
      const lines = [];

      function appendEdges(edgeFloat32, r, g, b, a) {
        for (let i = 0; i < edgeFloat32.length; i += 3) {
          lines.push(edgeFloat32[i], edgeFloat32[i + 1], edgeFloat32[i + 2], r, g, b, a);
        }
      }

      const wireAll = this.shadingMode === 'wireframe';

      for (let i = 0; i < this.sceneItems.length; i++) {
        const item = this.sceneItems[i];
        const isSel = this.selectedIds.has(item.id);

        if (isSel) {
          appendEdges(item.geom.edges, 1.0, 0.75, 0.14, 1.0);
        } else if (wireAll) {
          if (item.kind === 'entity' && item.wireColor) {
            appendEdges(item.geom.edges, item.wireColor[0], item.wireColor[1], item.wireColor[2], 0.92);
          } else {
            appendEdges(item.geom.edges, 0.35, 0.76, 0.98, 0.85);
          }
        } else if (item.kind === 'entity') {
          const wc = item.wireColor || [0.38, 0.75, 0.98, 0.85];
          appendEdges(item.geom.edges, wc[0], wc[1], wc[2], 0.82);
        } else {
          // Subtle crisp Hammer brush seam outline
          appendEdges(item.geom.edges, 0.08, 0.11, 0.15, 0.45);
        }

        if (item.extraLines) {
          const ac = isSel ? [1.0, 0.85, 0.25] : (item.wireColor || [0.98, 0.75, 0.2]);
          appendEdges(item.extraLines, ac[0], ac[1], ac[2], 0.98);
        }
      }

      // Draw Entity I/O links in 3D
      const ents = (this.map && Array.isArray(this.map.entities)) ? this.map.entities : [];
      if (ents.length > 1) {
        const byName = new Map();
        for (const e of ents) {
          if (e && e.name) byName.set(e.name, e);
          if (e && e.id) byName.set(e.id, e);
        }
        for (const e of ents) {
          if (!e || !Array.isArray(e.io)) continue;
          const p0 = e.pos || [0, 0, 0];
          for (const link of e.io) {
            const dst = link && link.target ? byName.get(link.target) : null;
            if (!dst) continue;
            const p1 = dst.pos || [0, 0, 0];
            lines.push(
              p0[0], p0[1], p0[2], 0.22, 0.74, 0.97, 0.82,
              p1[0], p1[1], p1[2], 0.96, 0.62, 0.04, 0.82
            );
          }
        }
      }

      if (lines.length === 0) return;

      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(this.progLine);
      gl.uniformMatrix4fv(this.uLine.viewProj, false, this.vpMatrix);
      gl.uniform3fv(this.uLine.camPos, this.camPos);
      gl.uniform1f(this.uLine.fadeDist, 0.0);

      gl.bindVertexArray(this.lineVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.LINES, 0, lines.length / 7);
    }

    _drawGizmo() {
      const target = this._getPrimaryGizmoTarget();
      if (!target) return;

      const gl = this.gl;
      const origin = target.obj.pos || [0, 0, 0];
      const L = this._getGizmoScale(origin);
      const activeAxis = this.dragState && this.dragState.mode === 'gizmo'
        ? this.dragState.axis
        : this.hoveredAxis;

      const axisColors = [
        [0.95, 0.26, 0.26], // X Red
        [0.14, 0.82, 0.38], // Y Green
        [0.24, 0.54, 0.98]  // Z Blue
      ];
      const highlight = [1.0, 0.92, 0.25];

      const lines = [];
      const tris = [];

      function pushLine(a, b, col) {
        lines.push(a[0], a[1], a[2], col[0], col[1], col[2], 1.0);
        lines.push(b[0], b[1], b[2], col[0], col[1], col[2], 1.0);
      }

      function pushSolidTri(p0, p1, p2, col) {
        const n = vec3Norm(vec3Cross(vec3Sub(p1, p0), vec3Sub(p2, p0)));
        tris.push(
          p0[0], p0[1], p0[2], n[0], n[1], n[2], 0, 0, col[0], col[1], col[2], 1.0,
          p1[0], p1[1], p1[2], n[0], n[1], n[2], 0, 0, col[0], col[1], col[2], 1.0,
          p2[0], p2[1], p2[2], n[0], n[1], n[2], 0, 0, col[0], col[1], col[2], 1.0
        );
      }

      if (this.transformMode === 'rotate') {
        const segs = 40;
        const R = L * 0.85;
        const uBases = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
        const vBases = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];

        for (let axis = 0; axis < 3; axis++) {
          const col = activeAxis === axis ? highlight : axisColors[axis];
          const u = uBases[axis];
          const v = vBases[axis];
          for (let s = 0; s < segs; s++) {
            const a0 = (s / segs) * Math.PI * 2;
            const a1 = ((s + 1) / segs) * Math.PI * 2;
            const p0 = vec3Add(origin, vec3Add(vec3Scale(u, Math.cos(a0) * R), vec3Scale(v, Math.sin(a0) * R)));
            const p1 = vec3Add(origin, vec3Add(vec3Scale(u, Math.cos(a1) * R), vec3Scale(v, Math.sin(a1) * R)));
            pushLine(p0, p1, col);
          }
        }
      } else {
        const dirs = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
        const perpA = [[0, 1, 0], [0, 0, 1], [1, 0, 0]];
        const perpB = [[0, 0, 1], [1, 0, 0], [0, 1, 0]];

        for (let axis = 0; axis < 3; axis++) {
          const col = activeAxis === axis ? highlight : axisColors[axis];
          const d = dirs[axis];
          const tip = vec3Add(origin, vec3Scale(d, L));
          const shaftEnd = vec3Add(origin, vec3Scale(d, L * 0.82));
          pushLine(origin, tip, col);
          // Thicken shaft slightly with parallel offset lines
          const off = vec3Scale(perpA[axis], L * 0.008);
          pushLine(vec3Add(origin, off), vec3Add(shaftEnd, off), col);

          const u = perpA[axis];
          const v = perpB[axis];

          if (this.transformMode === 'translate') {
            // Cone arrowhead
            const coneRad = L * 0.065;
            const coneSegs = 10;
            for (let s = 0; s < coneSegs; s++) {
              const a0 = (s / coneSegs) * Math.PI * 2;
              const a1 = ((s + 1) / coneSegs) * Math.PI * 2;
              const r0 = vec3Add(shaftEnd, vec3Add(vec3Scale(u, Math.cos(a0) * coneRad), vec3Scale(v, Math.sin(a0) * coneRad)));
              const r1 = vec3Add(shaftEnd, vec3Add(vec3Scale(u, Math.cos(a1) * coneRad), vec3Scale(v, Math.sin(a1) * coneRad)));
              pushSolidTri(tip, r0, r1, col);
            }
          } else {
            // Scale cube tip
            const hs = L * 0.055;
            const c = tip;
            const corners = [
              vec3Add(c, vec3Add(vec3Scale(d, -hs), vec3Add(vec3Scale(u, -hs), vec3Scale(v, -hs)))),
              vec3Add(c, vec3Add(vec3Scale(d,  hs), vec3Add(vec3Scale(u, -hs), vec3Scale(v, -hs)))),
              vec3Add(c, vec3Add(vec3Scale(d,  hs), vec3Add(vec3Scale(u,  hs), vec3Scale(v, -hs)))),
              vec3Add(c, vec3Add(vec3Scale(d, -hs), vec3Add(vec3Scale(u,  hs), vec3Scale(v, -hs)))),
              vec3Add(c, vec3Add(vec3Scale(d, -hs), vec3Add(vec3Scale(u, -hs), vec3Scale(v,  hs)))),
              vec3Add(c, vec3Add(vec3Scale(d,  hs), vec3Add(vec3Scale(u, -hs), vec3Scale(v,  hs)))),
              vec3Add(c, vec3Add(vec3Scale(d,  hs), vec3Add(vec3Scale(u,  hs), vec3Scale(v,  hs)))),
              vec3Add(c, vec3Add(vec3Scale(d, -hs), vec3Add(vec3Scale(u,  hs), vec3Scale(v,  hs))))
            ];
            const quads = [
              [0, 1, 2, 3], [4, 7, 6, 5],
              [1, 5, 6, 2], [0, 3, 7, 4],
              [3, 2, 6, 7], [0, 4, 5, 1]
            ];
            for (const q of quads) {
              pushSolidTri(corners[q[0]], corners[q[1]], corners[q[2]], col);
              pushSolidTri(corners[q[0]], corners[q[2]], corners[q[3]], col);
            }
          }
        }
      }

      // Clear depth buffer so gizmo renders cleanly on top of geometry
      gl.clear(gl.DEPTH_BUFFER_BIT);

      if (lines.length > 0) {
        gl.useProgram(this.progLine);
        gl.uniformMatrix4fv(this.uLine.viewProj, false, this.vpMatrix);
        gl.uniform3fv(this.uLine.camPos, this.camPos);
        gl.uniform1f(this.uLine.fadeDist, 0.0);
        gl.bindVertexArray(this.lineVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.lineVbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(lines), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.LINES, 0, lines.length / 7);
      }

      if (tris.length > 0) {
        gl.useProgram(this.progMesh);
        gl.uniformMatrix4fv(this.uMesh.viewProj, false, this.vpMatrix);
        gl.uniform1i(this.uMesh.useTex, 0);
        gl.uniform1i(this.uMesh.shadingMode, 1);
        gl.uniform1f(this.uMesh.selected, 0.0);
        gl.uniform1f(this.uMesh.opacity, 1.0);
        gl.bindVertexArray(this.meshVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.meshVbo);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(tris), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, tris.length / 12);
      }
    }

    /* -------------------- Clean 2D Isometric Fallback (No WebGL2) -------------------- */

    _renderFallback2D() {
      const ctx = this.ctx2d;
      if (!ctx) return;
      const w = this.canvas.width;
      const h = this.canvas.height;
      ctx.fillStyle = '#0b1017';
      ctx.fillRect(0, 0, w, h);

      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 1;
      for (const item of this.sceneItems) {
        const isSel = this.selectedIds.has(item.id);
        ctx.strokeStyle = isSel ? '#f59e0b' : (item.kind === 'entity' ? '#38bdf8' : '#586d85');
        ctx.lineWidth = isSel ? 2 : 1;
        const edges = item.geom.edges;
        ctx.beginPath();
        for (let i = 0; i < edges.length; i += 6) {
          const a = projectWorldToScreen([edges[i], edges[i + 1], edges[i + 2]], this.vpMatrix, w, h);
          const b = projectWorldToScreen([edges[i + 3], edges[i + 4], edges[i + 5]], this.vpMatrix, w, h);
          if (a && b) {
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
          }
        }
        ctx.stroke();
      }
    }
  }

  window.CS2Viewport3D = CS2Viewport3D;
})();
