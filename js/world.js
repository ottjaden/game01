// Welt: Gelände (echte Höhendaten), Piste, Netze, Bäume, Häuser, Start/Ziel
import * as THREE from 'three';
import * as TX from './textures.js';

const smooth = t => t * t * (3 - 2 * t);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ------------------------------------------------------------------ Laden */
export async function loadTrack(id, onProgress) {
  const base = 'data/' + id;
  const step = (p) => onProgress && onProgress(p);
  const meta = await (await fetch(base + '.json')).json(); step(0.25);
  const bin = async (f) => new Uint16Array(await (await fetch('data/' + f)).arrayBuffer());
  const near = await bin(meta.near.file); step(0.5);
  const far = await bin(meta.far.file); step(0.7);
  const trees = new Float32Array(await (await fetch(base + '_trees.bin')).arrayBuffer()); step(0.85);
  return { meta, near, far, trees };
}

/* ------------------------------------------------------------------ Strecke */
export class Course {
  constructor(meta) {
    const c = meta.course;
    this.step = meta.step;
    this.x = Float32Array.from(c.x); this.z = Float32Array.from(c.z); this.y = Float32Array.from(c.y);
    this.w = Float32Array.from(c.w); this.bank = Float32Array.from(c.bank);
    this.n = this.x.length;
    this.length = (this.n - 1) * this.step;
    // Tangenten und Krümmung
    this.tx = new Float32Array(this.n); this.tz = new Float32Array(this.n); this.curv = new Float32Array(this.n);
    for (let i = 0; i < this.n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(this.n - 1, i + 1);
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l; this.tz[i] = dz / l;
    }
    for (let i = 0; i < this.n; i++) {
      const a = Math.max(0, i - 5), b = Math.min(this.n - 1, i + 5);
      const h1 = Math.atan2(this.tz[a], this.tx[a]), h2 = Math.atan2(this.tz[b], this.tx[b]);
      let d = h2 - h1; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      this.curv[i] = d / ((b - a) * this.step);
    }
  }
  idx(s) { return clamp(s / this.step, 0, this.n - 1.001); }
  // Interpolation eines Arrays bei Laufmeter s
  at(arr, s) { const f = this.idx(s), i = Math.floor(f), t = f - i; return arr[i] + (arr[i + 1] - arr[i]) * t; }
  heading(s) { return Math.atan2(this.at(this.tz, s), this.at(this.tx, s)); }
  // Projektion eines Punktes auf die Mittellinie (lokale Suche um hint)
  project(x, z, hint = 0) {
    let best = 1e18, bi = 0, bt = 0;
    const i0 = Math.max(0, hint - 12), i1 = Math.min(this.n - 2, hint + 12);
    for (let i = i0; i <= i1; i++) {
      const ax = this.x[i], az = this.z[i], bx = this.x[i + 1], bz = this.z[i + 1];
      const vx = bx - ax, vz = bz - az, l2 = vx * vx + vz * vz;
      let t = ((x - ax) * vx + (z - az) * vz) / l2; t = clamp(t, 0, 1);
      const px = ax + vx * t - x, pz = az + vz * t - z, d2 = px * px + pz * pz;
      if (d2 < best) { best = d2; bi = i; bt = t; }
    }
    const s = (bi + bt) * this.step;
    const cx = this.x[bi] + (this.x[bi + 1] - this.x[bi]) * bt, cz = this.z[bi] + (this.z[bi + 1] - this.z[bi]) * bt;
    const tx = this.tx[bi], tz = this.tz[bi];
    const d = (x - cx) * -tz + (z - cz) * tx;   // + = rechts
    return { i: bi, s, d };
  }
  // Pistenoberfläche
  surface(s, d) { return this.at(this.y, s) + this.at(this.bank, s) * d; }
  point(s, d = 0) {
    const f = this.idx(s), i = Math.floor(f), t = f - i;
    const x = this.x[i] + (this.x[i + 1] - this.x[i]) * t, z = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    const tx = this.tx[i], tz = this.tz[i];
    return new THREE.Vector3(x - tz * d, this.surface(s, d), z + tx * d);
  }
}

/* ------------------------------------------------------------------ Höhengitter */
export class Grid {
  constructor(info, data) { Object.assign(this, info); this.h = data; }
  height(x, z) {
    const fx = clamp((x - this.x0) / this.dx, 0, this.nx - 1.001), fz = clamp((z - this.z0) / this.dx, 0, this.nz - 1.001);
    const ix = Math.floor(fx), iz = Math.floor(fz), ax = fx - ix, az = fz - iz, n = this.nx, H = this.h;
    const a = H[iz * n + ix], b = H[iz * n + ix + 1], c = H[(iz + 1) * n + ix], d = H[(iz + 1) * n + ix + 1];
    return ((a * (1 - ax) + b * ax) * (1 - az) + (c * (1 - ax) + d * ax) * az) * 0.1;
  }
}

/* ------------------------------------------------------------------ Gelände-Mesh */
function terrainMesh(grid, stride, opts) {
  const nx = Math.floor((grid.nx - 1) / stride) + 1, nz = Math.floor((grid.nz - 1) / stride) + 1;
  const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
  const H = grid.h, gn = grid.nx;
  const hAt = (ix, iz) => H[clamp(iz, 0, grid.nz - 1) * gn + clamp(ix, 0, grid.nx - 1)] * 0.1;
  const snow = [0.94, 0.96, 1.0], shade = [0.80, 0.85, 0.93], rock = [0.42, 0.40, 0.39], forest = opts.forestColor;
  let k = 0;
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const gi = i * stride, gj = j * stride;
    const x = grid.x0 + gi * grid.dx, z = grid.z0 + gj * grid.dx, y = hAt(gi, gj);
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    uv[k * 2] = x / opts.uvScale; uv[k * 2 + 1] = z / opts.uvScale;
    const gx = (hAt(gi + 1, gj) - hAt(gi - 1, gj)) / (2 * grid.dx), gz = (hAt(gi, gj + 1) - hAt(gi, gj - 1)) / (2 * grid.dx);
    const sl = Math.hypot(gx, gz);
    let c = snow.slice();
    // Schattenseiten etwas bläulicher (Himmelslicht)
    const nwFacing = clamp(0.5 + (gx * 0.6 - gz * 0.4), 0, 1);
    for (let q = 0; q < 3; q++) c[q] = c[q] * (1 - nwFacing * 0.12) + shade[q] * nwFacing * 0.12;
    // Wald (nur ferne Landschaft eingefärbt)
    if (forest && y < opts.treeline) {
      const f = clamp((opts.treeline - y) / 250, 0, 1) * (sl < 1.0 ? 0.85 : 0.4);
      for (let q = 0; q < 3; q++) c[q] = c[q] * (1 - f) + forest[q] * f;
    }
    // Felsen in steilem Gelände
    const r = smooth(clamp((sl - opts.rockSlope) / 0.5, 0, 1));
    for (let q = 0; q < 3; q++) c[q] = c[q] * (1 - r) + rock[q] * r;
    col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
    k++;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6); let t = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    idx[t++] = a; idx[t++] = c; idx[t++] = b; idx[t++] = b; idx[t++] = c; idx[t++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ Piste */
function pisteGeometry(course, s0, s1) {
  // Querprofil: Schulter, Rand, blaue Linie, Mitte ... (vertex colors)
  const prof = (w) => {
    const h = w / 2;
    return [
      [-h - 7, 0.90, -0.55], [-h - 0.2, 0.97, -0.05], [-h + 1.1, 1, 0], [-h + 1.2, 2, 0], [-h + 1.6, 2, 0], [-h + 1.7, 1, 0],
      [-h * 0.5, 1, 0], [0, 1, 0], [h * 0.5, 1, 0],
      [h - 1.7, 1, 0], [h - 1.6, 2, 0], [h - 1.2, 2, 0], [h - 1.1, 1, 0], [h + 0.2, 0.97, -0.05], [h + 7, 0.90, -0.55],
    ];
  };
  const P = 15;
  const i0 = Math.max(0, Math.floor(s0 / course.step)), i1 = Math.min(course.n - 1, Math.ceil(s1 / course.step));
  const rows = i1 - i0 + 1;
  const pos = new Float32Array(rows * P * 3), col = new Float32Array(rows * P * 3), uv = new Float32Array(rows * P * 2);
  const blue = [0.12, 0.35, 0.95];
  let k = 0;
  for (let i = i0; i <= i1; i++) {
    const s = i * course.step, w = course.w[i], tx = course.tx[i], tz = course.tz[i];
    for (const [d, type, dy] of prof(w)) {
      const x = course.x[i] - tz * d, z = course.z[i] + tx * d;
      const y = course.y[i] + course.bank[i] * d + dy + 0.02;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      uv[k * 2] = d / 7; uv[k * 2 + 1] = s / 7;
      let c = type === 2 ? blue : [type, type, type];
      if (type < 1) c = [type * 0.99, type, type * 1.02];
      col[k * 3] = c[0]; col[k * 3 + 1] = c[1]; col[k * 3 + 2] = c[2];
      k++;
    }
  }
  const idx = []; for (let r = 0; r < rows - 1; r++) for (let q = 0; q < P - 1; q++) {
    const a = r * P + q, b = a + 1, c = a + P, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* Netzband entlang einer Seite */
function netGeometry(course, side, s0, s1, height, offset) {
  const pos = [], uv = [], idx = [];
  let k = 0, acc = 0, px = null, pz = null;
  for (let i = Math.max(0, Math.floor(s0 / course.step)); i <= Math.min(course.n - 1, s1 / course.step); i++) {
    const w = course.w[i], d = side * (w / 2 + offset), tx = course.tx[i], tz = course.tz[i];
    const x = course.x[i] - tz * d, z = course.z[i] + tx * d, y = course.y[i] + course.bank[i] * d - 0.3;
    if (px !== null) acc += Math.hypot(x - px, z - pz);
    px = x; pz = z;
    pos.push(x, y, z, x, y + height, z); uv.push(acc / 6, 0, acc / 6, 1);
    if (k > 0) { const a = (k - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    k++;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ Baum-Geometrie */
function treeGeometry() {
  const parts = [];
  const add = (geo, color, y) => {
    geo.translate(0, y, 0);
    const n = geo.attributes.position.count, c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const yy = geo.attributes.position.getY(i), nyv = geo.attributes.normal.getY(i);
      // Schnee auf den oberen Flächen der Äste
      const snowy = color === 'tier' && nyv > 0.35 && ((yy * 7.3) % 1) > 0.25;
      const cc = color === 'trunk' ? [0.30, 0.20, 0.13] : snowy ? [0.93, 0.95, 0.98] : [0.10, 0.23, 0.15];
      c[i * 3] = cc[0]; c[i * 3 + 1] = cc[1]; c[i * 3 + 2] = cc[2];
    }
    geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
    parts.push(geo.index ? geo.toNonIndexed() : geo);
  };
  add(new THREE.CylinderGeometry(0.18, 0.28, 3, 5), 'trunk', 1.5);
  const tiers = [[3.2, 5.2, 2.2], [2.6, 4.6, 4.6], [2.0, 4.0, 6.8], [1.3, 3.2, 8.9], [0.7, 2.4, 10.6]];
  for (const [r, h, y] of tiers) add(new THREE.ConeGeometry(r, h, 7, 1), 'tier', y);
  // zusammenführen
  let total = 0; for (const p of parts) total += p.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) {
    pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3);
    o += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function mergeColored(list) {
  // list: [geometry, [r,g,b]]
  const parts = list.map(([g, c]) => {
    const ng = g.index ? g.toNonIndexed() : g; const n = ng.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set(c, i * 3);
    ng.setAttribute('color', new THREE.BufferAttribute(a, 3)); return ng;
  });
  let total = 0; for (const p of parts) total += p.attributes.position.count;
  const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let o = 0;
  for (const p of parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); col.set(p.attributes.color.array, o * 3); o += p.attributes.position.count; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

function chaletGeometry() {
  const wall = new THREE.BoxGeometry(10, 5, 8); wall.translate(0, 2.5, 0);
  const base = new THREE.BoxGeometry(10.2, 1.6, 8.2); base.translate(0, 0.8, 0);
  // Satteldach mit Schnee
  const roof = new THREE.BufferGeometry();
  const v = [-6.5, 5, -5, 6.5, 5, -5, 0, 8.5, -5, -6.5, 5, 5, 6.5, 5, 5, 0, 8.5, 5];
  const ids = [0, 2, 1, 3, 4, 5, 0, 3, 5, 0, 5, 2, 1, 2, 5, 1, 5, 4];
  roof.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); roof.setIndex(ids); roof.computeVertexNormals();
  const win = new THREE.BoxGeometry(10.3, 1.2, 1.2); win.translate(0, 3.2, 0);
  return mergeColored([[base, [0.85, 0.83, 0.78]], [wall, [0.48, 0.30, 0.17]], [roof, [0.95, 0.96, 0.99]], [win, [0.12, 0.12, 0.16]]]);
}

/* ------------------------------------------------------------------ Welt bauen */
export function buildWorld(scene, data, Q) {
  const { meta } = data;
  const course = new Course(meta);
  const near = new Grid(meta.near, data.near);
  const far = new Grid(meta.far, data.far);
  const group = new THREE.Group(); scene.add(group);
  const T = { snow: TX.snowTexture(), piste: TX.pisteTexture(), net: TX.netTexture(), rock: TX.rockTexture(), wood: TX.woodTexture() };

  // Gelände
  const nearGeo = terrainMesh(near, Q.terrainStride, { uvScale: 24, rockSlope: 1.05, treeline: meta.treeline || 1900, forestColor: null });
  const terrainMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: T.snow });
  const nearMesh = new THREE.Mesh(nearGeo, terrainMat); nearMesh.receiveShadow = true; group.add(nearMesh);
  const farGeo = terrainMesh(far, 1, { uvScale: 200, rockSlope: 0.75, treeline: (meta.id === 'kitz' ? 1650 : 1850), forestColor: [0.30, 0.36, 0.33] });
  const farMesh = new THREE.Mesh(farGeo, new THREE.MeshLambertMaterial({ vertexColors: true, map: T.snow }));
  group.add(farMesh);

  // Piste
  const pisteMat = new THREE.MeshLambertMaterial({ vertexColors: true, map: T.piste, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const pisteMesh = new THREE.Mesh(pisteGeometry(course, 0, course.length), pisteMat);
  pisteMesh.receiveShadow = true; group.add(pisteMesh);

  // Fangnetze (A-Netze) und Stangen
  const netMat = new THREE.MeshLambertMaterial({ map: T.net, transparent: true, alphaTest: 0.35, side: THREE.DoubleSide });
  const finishS = meta.finish;
  for (const side of [-1, 1]) {
    group.add(new THREE.Mesh(netGeometry(course, side, meta.start - 30, finishS + 40, 3.4, 1.4), netMat));
    group.add(new THREE.Mesh(netGeometry(course, side, meta.start - 30, finishS + 40, 1.6, 4.0), netMat)); // zweite Reihe (B-Netz)
  }
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 3.6, 5); poleGeo.translate(0, 1.6, 0);
  const nPoles = Math.ceil((finishS + 70 - meta.start) / 8) * 2;
  const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshLambertMaterial({ color: 0x333a44 }), nPoles);
  const m4 = new THREE.Matrix4(); let pi = 0;
  for (let s = meta.start - 30; s < finishS + 40 && pi < nPoles - 1; s += 8) for (const side of [-1, 1]) {
    const w = course.at(course.w, s); const p = course.point(s, side * (w / 2 + 1.4)); p.y -= 0.3;
    m4.makeTranslation(p.x, p.y, p.z); poles.setMatrixAt(pi++, m4);
  }
  poles.count = pi; group.add(poles);

  // Torflaggen in den Kurven (rot)
  const flagGroup = new THREE.Group(); group.add(flagGroup);
  const flagMat = new THREE.MeshLambertMaterial({ color: 0xd8202c, side: THREE.DoubleSide });
  const stickMat = new THREE.MeshLambertMaterial({ color: 0xeeeeee });
  const flagGeo = new THREE.PlaneGeometry(0.8, 0.6); flagGeo.translate(0.4, 1.55, 0);
  const stickGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.9, 5); stickGeo.translate(0, 0.95, 0);
  const gateAt = (s, side) => {
    const w = course.at(course.w, s); const h = course.heading(s);
    for (const dd of [w / 2 - 2.5, w / 2 - 9.5]) {
      if (dd < 1) continue;
      const p = course.point(s, side * dd);
      const g = new THREE.Group(); g.position.copy(p); g.rotation.y = -h + Math.PI / 2;
      for (const off of [-0.4, 0.4]) { const st = new THREE.Mesh(stickGeo, stickMat); st.position.x = off; g.add(st); }
      const fl = new THREE.Mesh(flagGeo, flagMat); fl.position.x = -0.4; g.add(fl);
      flagGroup.add(g);
    }
  };
  let lastGate = -999;
  for (let i = 10; i < course.n - 10; i++) {
    const s = i * course.step; if (s < meta.start + 40 || s > finishS - 20) continue;
    const c = course.curv[i];
    if (Math.abs(c) > 1 / 260 && Math.abs(c) >= Math.abs(course.curv[i - 1]) && Math.abs(c) >= Math.abs(course.curv[i + 1]) && s - lastGate > 60) {
      gateAt(s, c > 0 ? 1 : -1); lastGate = s;   // Torflagge an der Kurveninnenseite
    }
  }

  // Bäume
  const treeCount = Math.min(Q.trees, data.trees.length / 4);
  const trees = new THREE.InstancedMesh(treeGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), treeCount);
  const q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < treeCount; i++) {
    const x = data.trees[i * 4], z = data.trees[i * 4 + 2], s = data.trees[i * 4 + 3];
    const y = near.height(x, z);
    q.setFromAxisAngle(up, (i * 2.399) % (Math.PI * 2));
    sc.set(s, s * (0.9 + ((i * 7) % 5) * 0.06), s); ps.set(x, y - 0.3, z);
    m4.compose(ps, q, sc); trees.setMatrixAt(i, m4);
  }
  trees.castShadow = Q.treeShadows; trees.receiveShadow = false;
  group.add(trees);

  // Chalets / Dörfer
  if (meta.houses && meta.houses.length) {
    const houses = new THREE.InstancedMesh(chaletGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), meta.houses.length);
    meta.houses.forEach((h, i) => {
      const y = near.height(h[0], h[2]);
      q.setFromAxisAngle(up, h[3]); sc.setScalar(h[4]); ps.set(h[0], y - 1, h[2]); m4.compose(ps, q, sc); houses.setMatrixAt(i, m4);
    });
    group.add(houses);
  }

  // Besonderheiten
  for (const f of meta.features || []) {
    if (f.type === 'bridge') group.add(bridge(course, f.s, meta.id === 'wengen'));
    if (f.type === 'rocks') group.add(rocks(course, f.s, f.side, T.rock));
  }

  // Start und Ziel
  group.add(startHouse(course, meta.start, T.wood));
  const finishObj = finishArea(course, finishS, meta, Q);
  group.add(finishObj);

  // Streckenbanner entlang der Netze
  const banners = [meta.name.toUpperCase(), meta.place.toUpperCase(), meta.id === 'wengen' ? 'LAUBERHORNRENNEN' : 'HAHNENKAMM-RENNEN', 'SKI WELTCUP'];
  const bannerMats = banners.map((t, i) => new THREE.MeshLambertMaterial({ map: TX.bannerTexture(t, ['#d81e2c', '#0a2a66', '#ffffff', '#111111'][i], i === 2 ? '#d81e2c' : '#ffffff'), side: THREE.DoubleSide }));
  const bGeo = new THREE.PlaneGeometry(8, 1.25);
  let bi = 0;
  for (let s = meta.start + 60; s < finishS + 30; s += (s > finishS - 350 ? 12 : 110)) {
    for (const side of [-1, 1]) {
      const w = course.at(course.w, s); const p = course.point(s, side * (w / 2 + 1.1)); p.y += 0.62;
      const m = new THREE.Mesh(bGeo, bannerMats[bi++ % bannerMats.length]);
      m.position.copy(p); m.rotation.y = -course.heading(s) + (side > 0 ? Math.PI : 0);
      group.add(m);
    }
  }

  // Abschnitts-Schilder
  for (const sec of meta.sections) {
    if (sec.s < meta.start + 10 || sec.name === 'Ziel') continue;
    const tex = TX.bannerTexture(sec.name.toUpperCase(), '#0a2a66', '#ffffff', 1024, 180, '900 96px Arial');
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.6), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    const w = course.at(course.w, sec.s - 15); const side = course.at(course.curv, sec.s) > 0 ? -1 : 1;
    const p = course.point(sec.s - 15, side * (w / 2 + 1.2)); p.y += 4.2;
    m.position.copy(p); m.rotation.y = -course.heading(sec.s - 15) + (side > 0 ? Math.PI : 0);
    group.add(m);
  }

  // Bodenhöhe (Physik): Piste innerhalb des Korridors, sonst Gelände
  const groundAt = (x, z, hint) => {
    const p = course.project(x, z, hint);
    const w = course.at(course.w, p.s);
    if (Math.abs(p.d) <= w / 2 + 6) return { h: course.surface(p.s, p.d), p, w };
    return { h: near.height(x, z), p, w };
  };

  return { group, course, near, far, groundAt, finishObj, dispose() { scene.remove(group); group.traverse(o => { if (o.geometry) o.geometry.dispose(); }); } };
}

function bridge(course, s, railway) {
  const g = new THREE.Group();
  const w = course.at(course.w, s); const p = course.point(s, 0); const h = course.heading(s);
  const len = w + 40;
  const mat = new THREE.MeshLambertMaterial({ color: railway ? 0x8a8478 : 0x7a5230 });
  const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 1.6, railway ? 6 : 3), mat);
  deck.position.y = 7.5; g.add(deck);
  for (const sx of [-1, 1]) {
    const pier = new THREE.Mesh(new THREE.BoxGeometry(4, 9, railway ? 6 : 3), mat);
    pier.position.set(sx * (w / 2 + 4), 3.5, 0); g.add(pier);
  }
  const snowTop = new THREE.Mesh(new THREE.BoxGeometry(len, 0.3, railway ? 6.2 : 3.2), new THREE.MeshLambertMaterial({ color: 0xf2f5fb }));
  snowTop.position.y = 8.4; g.add(snowTop);
  if (railway) {
    const rail = new THREE.MeshLambertMaterial({ color: 0x3a3a3a });
    for (const rz of [-0.7, 0.7]) { const r = new THREE.Mesh(new THREE.BoxGeometry(len, 0.15, 0.1), rail); r.position.set(0, 8.6, rz); g.add(r); }
    // Fahrleitung
    for (const sx of [-len / 2 + 3, 0, len / 2 - 3]) { const m = new THREE.Mesh(new THREE.BoxGeometry(0.2, 5, 0.2), rail); m.position.set(sx, 11, -2.5); g.add(m); }
  }
  g.position.copy(p); g.rotation.y = -h + Math.PI / 2;  // Brücke quer zur Fahrtrichtung
  return g;
}

function rocks(course, s, side, tex) {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ map: tex, color: 0xb0aaa4 });
  const w = course.at(course.w, s);
  for (let k = 0; k < 7; k++) {
    const r = 2 + (k * 37 % 5);
    const m = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
    const p = course.point(s + (k - 3) * 6, side * (w / 2 + 3 + r * 0.6 + (k % 3) * 2));
    m.position.copy(p); m.position.y += r * 0.3; m.rotation.set(k, k * 2, k * 3); m.scale.set(1, 0.8, 1.2);
    g.add(m);
  }
  return g;
}

function startHouse(course, s, wood) {
  const g = new THREE.Group();
  const p = course.point(s - 6, 0); const h = course.heading(s);
  const wm = new THREE.MeshLambertMaterial({ map: wood });
  const back = new THREE.Mesh(new THREE.BoxGeometry(8, 4.5, 0.4), wm); back.position.set(0, 2.25, -3); g.add(back);
  for (const sx of [-4, 4]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.4, 4.5, 6), wm); w.position.set(sx, 2.25, 0); g.add(w); }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(9.5, 0.5, 7.5), new THREE.MeshLambertMaterial({ color: 0xf4f6fb })); roof.position.set(0, 4.7, 0); g.add(roof);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 1.3), new THREE.MeshLambertMaterial({ map: TX.bannerTexture('START', '#0a2a66') }));
  sign.position.set(0, 3.9, 3.05); g.add(sign);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.06), new THREE.MeshLambertMaterial({ color: 0xffcc00 })); bar.position.set(0, 0.55, 3.1); g.add(bar);
  g.position.copy(p); g.rotation.y = -h + Math.PI / 2;
  return g;
}

function finishArea(course, s, meta, Q) {
  const g = new THREE.Group();
  const w = course.at(course.w, s); const p = course.point(s, 0); const h = course.heading(s);
  const red = new THREE.MeshLambertMaterial({ color: 0xd81e2c });
  // Zielbogen
  const arch = new THREE.Group();
  for (const sx of [-1, 1]) { const col = new THREE.Mesh(new THREE.BoxGeometry(1.4, 9, 1.4), red); col.position.set(sx * (w / 2 + 1), 4.5, 0); arch.add(col); }
  const beam = new THREE.Mesh(new THREE.BoxGeometry(w + 3.4, 2.4, 1.2), new THREE.MeshLambertMaterial({ map: TX.bannerTexture('ZIEL  ·  ' + meta.place.toUpperCase(), '#d81e2c') }));
  beam.position.y = 9.5; arch.add(beam);
  arch.position.copy(p); arch.rotation.y = -h + Math.PI / 2; g.add(arch);
  // Ziellinie
  const line = new THREE.Mesh(new THREE.BoxGeometry(w + 2, 0.05, 0.6), new THREE.MeshBasicMaterial({ color: 0xd81e2c }));
  line.position.copy(p); line.position.y += 0.05; line.rotation.y = -h + Math.PI / 2; g.add(line);
  // Tribünen + Zuschauer
  const crowdN = Q.crowd;
  const body = new THREE.CapsuleGeometry(0.25, 0.8, 2, 6); body.translate(0, 0.65, 0);
  const crowd = new THREE.InstancedMesh(body, new THREE.MeshLambertMaterial(), crowdN);
  const cols = [0xd81e2c, 0x1d4ed8, 0xfacc15, 0x111827, 0x16a34a, 0xf97316, 0xffffff, 0x7c3aed];
  const color = new THREE.Color(); const m4 = new THREE.Matrix4();
  const standMat = new THREE.MeshLambertMaterial({ color: 0x5a6270 });
  let ci = 0;
  for (const side of [-1, 1]) {
    // Tribüne nach dem Ziel
    const sp = course.point(s + 45, side * (course.at(course.w, s + 45) / 2 + 14));
    const stand = new THREE.Group();
    for (let r = 0; r < 8; r++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(60, 0.8 * (r + 1), 1.6), standMat);
      step.position.set(0, 0.4 * (r + 1), r * 1.6); stand.add(step);
    }
    const roofS = new THREE.Mesh(new THREE.BoxGeometry(62, 0.4, 14), new THREE.MeshLambertMaterial({ color: 0xffffff }));
    roofS.position.set(0, 10.5, 6); stand.add(roofS);
    stand.position.copy(sp); stand.rotation.y = -course.heading(s + 45) + (side > 0 ? 0 : Math.PI);
    g.add(stand);
    stand.updateMatrixWorld(true);
    // Zuschauer auf der Tribüne
    for (let r = 0; r < 8; r++) for (let k = 0; k < 40 && ci < crowdN * 0.6; k++) {
      const v = new THREE.Vector3(-29 + k * 1.45 + (r % 2) * 0.5, 0.8 * (r + 1), r * 1.6);
      stand.localToWorld(v);
      m4.makeTranslation(v.x, v.y, v.z); crowd.setMatrixAt(ci, m4); crowd.setColorAt(ci, color.set(cols[(ci * 7 + r) % cols.length])); ci++;
    }
  }
  // Zuschauer entlang des Zielhangs hinter den Netzen
  for (let k = 0; ci < crowdN; k++) {
    const ss = s - 320 + (k * 3.7) % 360, side = k % 2 ? 1 : -1;
    const ww = course.at(course.w, ss); const pp = course.point(ss, side * (ww / 2 + 6 + (k * 13 % 7)));
    pp.y = course.surface(ss, side * (ww / 2 + 6)) - 0.5;
    m4.makeTranslation(pp.x, pp.y, pp.z); crowd.setMatrixAt(ci, m4); crowd.setColorAt(ci, color.set(cols[(k * 5) % cols.length])); ci++;
  }
  g.add(crowd);
  // Anzeigetafel
  const board = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), new THREE.MeshBasicMaterial({ map: TX.scoreboardTexture([meta.name.toUpperCase(), meta.place]) }));
  const bp = course.point(s + 90, 0); bp.y += 9; board.position.copy(bp); board.rotation.y = -course.heading(s) - Math.PI / 2;
  g.add(board); g.userData.board = board;
  return g;
}
