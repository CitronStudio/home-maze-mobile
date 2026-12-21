// 屋外（窓の外に実際に見える景色）：庭木・中庭・ブロック塀・道路・電柱・近所の家並み・遠くの山。
// ver.3：物理ベースの素材、葉のかたまりを細かく、電線は立体に。木や植え込みは家の壁から離して置き、室内に突き抜けないようにする。

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GROUND_Y, U } from '../world/constants';
import type { House } from '../world/types';
import type { Box } from '../player/collision';
import { Batch, planarUV } from './batch';
import { blockSurf, color, grassSurf, gravelSurf, metal, pbr } from './materials';
import { asphaltPbr, blotches, grain, gray, pbrSet, roofPbr, speckle } from './pbr';

type Rnd = () => number;

export function buildOutdoor(batch: Batch, house: House, colliders: Box[]): void {
  const W = house.W * U, H = house.H * U;
  const cx = W / 2, cz = H / 2;
  const rnd = mulberry(house.W * 131 + house.H + house.seed.length * 7);

  // 地面
  const R = 220;
  const ground: Box = { minX: cx - R, maxX: cx + R, minZ: cz - R, maxZ: cz + R, minY: GROUND_Y - 1, maxY: GROUND_Y };
  batch.box(ground, grassSurf());
  colliders.push(ground);

  // 家の壁からの距離（木や植え込みが壁を突き抜けて室内に見えないよう、葉の広がりをこれより小さくする）
  const cells0 = house.cells[0];
  const clearance = (x: number, z: number) => {
    let d = 99;
    const gx = Math.floor(x / U), gz = Math.floor(z / U);
    for (let zz = gz - 4; zz <= gz + 4; zz++) for (let xx = gx - 4; xx <= gx + 4; xx++) {
      if (xx < 0 || zz < 0 || xx >= house.W || zz >= house.H || cells0[zz * house.W + xx] < 0) continue;
      const dx = Math.max(xx * U - 0.06 - x, 0, x - (xx + 1) * U - 0.06);
      const dz = Math.max(zz * U - 0.06 - z, 0, z - (zz + 1) * U - 0.06);
      d = Math.min(d, Math.hypot(dx, dz));
    }
    return d;
  };
  type Plant = (batch: Batch, x: number, z: number, s: number, rnd: Rnd) => void;
  /** 植物を置く。ext = 大きさ 1 のときの葉の広がり（半径 m）。壁に近ければ小さくし、それでも入らなければ置かない */
  const plant = (fn: Plant, ext: number, x: number, z: number, s: number, minS: number) => {
    const fit = (clearance(x, z) - 0.08) / ext;
    const ss = Math.min(s, fit);
    if (ss >= minS) fn(batch, x, z, ss, rnd);
  };

  // 中庭（建物に囲まれた空き）は砂利敷きに植え込みと灯籠
  const isOutside = outsideCells(house);
  const courts: [number, number][] = [];
  for (let z = 0; z < house.H; z++) for (let x = 0; x < house.W; x++) {
    if (cells0[z * house.W + x] >= 0) continue;
    const court = !isOutside[z * house.W + x];
    batch.box({ minX: x * U, maxX: (x + 1) * U, minZ: z * U, maxZ: (z + 1) * U, minY: GROUND_Y, maxY: GROUND_Y + 0.02 }, court ? gravelSurf() : grassSurf());
    if (court) courts.push([x, z]);
  }
  courts.forEach(([x, z], i) => {
    const px = (x + 0.5) * U, pz = (z + 0.5) * U;
    if (i % 6 === 0) { if (clearance(px, pz) > 0.3) lantern(batch, px, pz); }
    else if (i % 6 === 3) { if (rnd() < 0.5) plant(pine, EXT.pine, px, pz, 0.6 + rnd() * 0.3, 0.35); else plant(broadleaf, EXT.broadleaf, px, pz, 0.6 + rnd() * 0.3, 0.35); }
    else if (i % 3 === 1) plant(shrub, EXT.shrub, px, pz, 0.35 + rnd() * 0.2, 0.18);
  });

  // ブロック塀（笠木付き）
  const m = 2.8, wallH = 1.3;
  for (const b of [
    { minX: -m, maxX: W + m, minZ: -m - 0.15, maxZ: -m },
    { minX: -m, maxX: W + m, minZ: H + m, maxZ: H + m + 0.15 },
    { minX: -m - 0.15, maxX: -m, minZ: -m, maxZ: H + m },
    { minX: W + m, maxX: W + m + 0.15, minZ: -m, maxZ: H + m },
  ]) {
    batch.box({ ...b, minY: GROUND_Y, maxY: GROUND_Y + wallH }, blockSurf());
    batch.box({ minX: b.minX - 0.02, maxX: b.maxX + 0.02, minZ: b.minZ - 0.02, maxZ: b.maxZ + 0.02, minY: GROUND_Y + wallH, maxY: GROUND_Y + wallH + 0.05 }, color(0x8f8b84, { roughness: 0.85 }));
  }

  // 庭木（家と塀の間）
  for (let i = 0; i < 30; i++) {
    const t = rnd();
    const side = Math.floor(rnd() * 4);
    const off = 0.9 + rnd() * 1.3;
    const x = side < 2 ? t * W : side === 2 ? -off : W + off;
    const z = side >= 2 ? t * H : side === 0 ? -off : H + off;
    const k = rnd();
    if (k < 0.35) plant(broadleaf, EXT.broadleaf, x, z, 0.9 + rnd() * 0.8, 0.5);
    else if (k < 0.55) plant(pine, EXT.pine, x, z, 0.9 + rnd() * 0.6, 0.5);
    else if (k < 0.7) plant(cedar, EXT.cedar, x, z, 0.8 + rnd() * 0.7, 0.5);
    else plant(shrub, EXT.shrub, x, z, 0.4 + rnd() * 0.35, 0.2);
  }

  // 塀の外の道路と電柱
  const r0 = m + 0.6, r1 = m + 4.6;
  const asphalt = pbr('asphalt', asphaltPbr());
  const road = (b: Omit<Box, 'minY' | 'maxY'>) => batch.box({ ...b, minY: GROUND_Y, maxY: GROUND_Y + 0.015 }, { mat: asphalt, uv: { x: 3, y: 3 } });
  road({ minX: -r1, maxX: W + r1, minZ: -r1, maxZ: -r0 });
  road({ minX: -r1, maxX: W + r1, minZ: H + r0, maxZ: H + r1 });
  road({ minX: -r1, maxX: -r0, minZ: -r0, maxZ: H + r0 });
  road({ minX: W + r0, maxX: W + r1, minZ: -r0, maxZ: H + r0 });
  const line = color(0xe8e8e2, { roughness: 0.7 });
  for (const [a, b2, zz, horiz] of [[-r1, W + r1, -r1 + 0.15, true], [-r1, W + r1, H + r1 - 0.25, true], [-r1, H + r1, -r1 + 0.15, false], [-r1, H + r1, W + r1 - 0.25, false]] as [number, number, number, boolean][]) {
    const bx = horiz ? { minX: a, maxX: b2, minZ: zz, maxZ: zz + 0.1 } : { minX: zz, maxX: zz + 0.1, minZ: a, maxZ: b2 };
    batch.box({ ...bx, minY: GROUND_Y + 0.015, maxY: GROUND_Y + 0.02 }, line);
  }
  const poles: [number, number][] = [];
  const pr = m + 4.2;
  for (let x = -pr; x <= W + pr; x += 11) poles.push([x, -pr]);
  for (let z = -pr + 11; z <= H + pr; z += 11) poles.push([W + pr, z]);
  for (let x = W + pr - 11; x >= -pr; x -= 11) poles.push([x, H + pr]);
  for (let z = H + pr - 11; z > -pr; z -= 11) poles.push([-pr, z]);
  poles.forEach(([x, z], i) => utilityPole(batch, x, z, i % 4 === 1));
  for (let i = 0; i < poles.length; i++) {
    const [ax, az] = poles[i], [bx, bz] = poles[(i + 1) % poles.length];
    for (let k = 0; k < 3; k++) wire(batch, ax, az, bx, bz, GROUND_Y + 7.65, k);
  }

  // 近所の家並み（道路の向こうに 2 列）
  for (let row = 0; row < 2; row++) {
    const off = r1 + 1.5 + row * 12;
    const along = (len: number, place: (t: number, w: number) => void) => {
      let t = -off + 1;
      while (t < len + off - 6) {
        const w = 7 + rnd() * 3.5;
        place(t + w / 2, w);
        t += w + 1.5 + rnd() * 2;
      }
    };
    const d = () => 6.5 + rnd() * 2.5;
    along(W, (t, w) => { const dd = d(); neighborHouse(batch, t, -off - dd / 2, w, dd, 0, rnd); });
    along(W, (t, w) => { const dd = d(); neighborHouse(batch, t, H + off + dd / 2, w, dd, 0, rnd); });
    along(H, (t, w) => { const dd = d(); neighborHouse(batch, -off - dd / 2, t, w, dd, 1, rnd); });
    along(H, (t, w) => { const dd = d(); neighborHouse(batch, W + off + dd / 2, t, w, dd, 1, rnd); });
    // 家の間の木
    for (let i = 0; i < 18; i++) {
      const a = rnd() * Math.PI * 2;
      const dist = Math.max(W, H) / 2 + off + 4 + rnd() * 6;
      broadleaf(batch, cx + Math.cos(a) * dist, cz + Math.sin(a) * dist, 1.1 + rnd() * 0.8, rnd, true);
    }
  }

  // 遠くの山なみ
  for (let i = 0; i < 34; i++) {
    const a = (i / 34) * Math.PI * 2 + rnd() * 0.15;
    const dist = 170 + rnd() * 30;
    const hgt = 14 + rnd() * 20, rad = 40 + rnd() * 30;
    const g = mergeVertices(new THREE.ConeGeometry(rad, hgt, 20, 5).deleteAttribute('uv').deleteAttribute('normal'));
    // 尾根のうねり
    const pp = g.attributes.position;
    for (let k = 0; k < pp.count; k++) {
      const yy = pp.getY(k), t = (yy + hgt / 2) / hgt;
      const sq = 1 - 0.35 * Math.sin(t * Math.PI);
      pp.setXYZ(k, pp.getX(k) * sq, yy, pp.getZ(k) * sq);
    }
    jitter(g, 3.5, rnd);
    g.translate(cx + Math.cos(a) * dist, GROUND_Y + hgt / 2 - 2, cz + Math.sin(a) * dist);
    batch.add(g, color(i % 2 ? 0x5f7f6a : 0x6c8a74, { roughness: 1 }));
  }
}

// ───────── 部品 ─────────

/** 頂点を少しずらして、葉のかたまり・山の形を自然にする */
function jitter(g: THREE.BufferGeometry, amt: number, rnd: Rnd): THREE.BufferGeometry {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) + (rnd() - 0.5) * amt, p.getY(i) + (rnd() - 0.5) * amt * 0.6, p.getZ(i) + (rnd() - 0.5) * amt);
  g.computeVertexNormals();
  return g;
}

/** 葉のかたまりの表面（細かい葉の凹凸と明暗） */
function leafMat(c: number) {
  const set = pbrSet('pleaf', 256, 256, (L, w, h, rng) => {
    L.c.fillStyle = '#ffffff';
    L.c.fillRect(0, 0, w, h);
    L.h.fillStyle = gray(0.2);
    L.h.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const x = rng.next() * w, y = rng.next() * h, r = 3 + rng.next() * 5, a = rng.next() * Math.PI;
      const v = 0.55 + rng.next() * 0.55;
      L.c.fillStyle = `rgb(${Math.round(200 * v)},${Math.round(225 * v)},${Math.round(190 * v)})`;
      L.c.beginPath(); L.c.ellipse(x, y, r, r * 0.45, a, 0, Math.PI * 2); L.c.fill();
      L.h.fillStyle = gray(0.4 + rng.next() * 0.6);
      L.h.beginPath(); L.h.ellipse(x, y, r, r * 0.45, a, 0, Math.PI * 2); L.h.fill();
    }
    L.r.fillStyle = gray(0.7);
    L.r.fillRect(0, 0, w, h);
  }, 3);
  return pbr(`leaf-${c}`, set, { color: c, normal: 1 });
}

/** 球に近い形に、位置から UV を付ける（葉の模様用） */
function blobUV(g: THREE.BufferGeometry, k: number) {
  const p = g.attributes.position, n = g.attributes.normal;
  const uv = new Float32Array(p.count * 2);
  // 面の向きに近い軸で投影（三方向投影）。模様が一方向に引き伸ばされないようにする
  for (let i = 0; i < p.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ay >= ax && ay >= az) { uv[i * 2] = x * k; uv[i * 2 + 1] = z * k; }
    else if (ax >= az) { uv[i * 2] = z * k; uv[i * 2 + 1] = y * k; }
    else { uv[i * 2] = x * k; uv[i * 2 + 1] = y * k; }
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

function blob(batch: Batch, x: number, y: number, z: number, r: number, sx: number, sy: number, sz: number, c: number, rnd: Rnd, far = false) {
  const g = mergeVertices(new THREE.IcosahedronGeometry(r, far ? 1 : 2).deleteAttribute('uv').deleteAttribute('normal'));
  jitter(g, r * 0.22, rnd);
  g.scale(sx, sy, sz);
  g.translate(x, y, z);
  blobUV(g, 1.2);
  batch.add(g, leafMat(c));
}

const BARK = () => pbr('bark', pbrSet('pbark', 128, 256, (L, w, h, rng) => {
  L.c.fillStyle = '#5a4434';
  L.c.fillRect(0, 0, w, h);
  grain(L.c, 0, 0, w, h, rng, (a) => `rgba(20,12,6,${a * 2})`, true, 2);
  grain(L.h, 0, 0, w, h, rng, (a) => gray(0.1, a * 2.5), true, 2);
  speckle(L.c, w, h, rng, 600, 2, (a) => `rgba(140,140,120,${a})`, 0.3);
  L.r.fillStyle = gray(0.95);
  L.r.fillRect(0, 0, w, h);
}, 3), { normal: 1.2 });

function trunk(batch: Batch, x: number, z: number, h: number, r: number, lean = 0, dir = 0) {
  const g = new THREE.CylinderGeometry(r * 0.65, r, h, 9);
  g.translate(0, h / 2, 0);
  g.rotateZ(lean);
  g.rotateY(dir);
  g.translate(x, GROUND_Y, z);
  batch.add(g, BARK());
}

/** 葉の広がり（大きさ 1 のときの半径 m）。壁との間隔の計算に使う */
const EXT = { broadleaf: 1.55, pine: 1.45, cedar: 0.85, shrub: 1.25 };

/** 広葉樹：幹と枝、葉のかたまりを大小重ねる */
function broadleaf(batch: Batch, x: number, z: number, s: number, rnd: Rnd, far = false) {
  trunk(batch, x, z, 1.9 * s, 0.11 * s);
  for (let i = 0; i < 3; i++) trunk(batch, x, z, 1.2 * s, 0.045 * s, 0.6, rnd() * Math.PI * 2);
  const greens = [0x5f8c45, 0x6f9b50, 0x4f7a3c, 0x7aa356];
  const n = far ? 6 : 11;
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = rnd() * 0.65 * s;
    const r = (far ? 0.6 : 0.42 + rnd() * 0.3) * s;
    blob(batch, x + Math.cos(a) * d, GROUND_Y + (2.0 + rnd() * 1.1) * s, z + Math.sin(a) * d, r, 1, 0.82, 1, greens[i % 4], rnd, far);
  }
}

/** 松：傾いた幹と、平たく広がる葉の段 */
function pine(batch: Batch, x: number, z: number, s: number, rnd: Rnd) {
  const dir = rnd() * Math.PI * 2;
  trunk(batch, x, z, 1.4 * s, 0.1 * s, 0.25, dir);
  const tx = x + Math.cos(dir) * 0.35 * s, tz = z - Math.sin(dir) * 0.35 * s;
  trunk(batch, tx, tz, 1.3 * s, 0.07 * s, -0.35, dir);
  for (let i = 0; i < 7; i++) {
    const a = dir + (i - 3) * 0.9;
    const d = (0.3 + rnd() * 0.45) * s;
    blob(batch, tx + Math.cos(a) * d, GROUND_Y + (1.25 + i * 0.22) * s, tz + Math.sin(a) * d, (0.38 + rnd() * 0.18) * s, 1.35, 0.36, 1.1, i % 2 ? 0x34573a : 0x40683f, rnd);
  }
}

/** 杉・檜：細い円錐を重ねた形 */
function cedar(batch: Batch, x: number, z: number, s: number, rnd: Rnd) {
  trunk(batch, x, z, 0.8 * s, 0.08 * s);
  for (let i = 0; i < 5; i++) {
    const r = (0.75 - i * 0.13) * s, h = (1.2 - i * 0.12) * s;
    const g = mergeVertices(new THREE.ConeGeometry(r, h, 12, 3).deleteAttribute('uv').deleteAttribute('normal'));
    jitter(g, 0.07 * s, rnd);
    g.translate(x, GROUND_Y + (0.7 + i * 0.55) * s + h / 2, z);
    blobUV(g, 1.5);
    batch.add(g, leafMat(i % 2 ? 0x335a3a : 0x3e6a44));
  }
}

function shrub(batch: Batch, x: number, z: number, s: number, rnd: Rnd) {
  for (let i = 0; i < 4; i++) blob(batch, x + (rnd() - 0.5) * s * 0.9, GROUND_Y + s * 0.55, z + (rnd() - 0.5) * s * 0.9, s * (0.55 + rnd() * 0.25), 1, 0.75, 1, i % 2 ? 0x527f40 : 0x45703a, rnd);
}

/** 石灯籠 */
function lantern(batch: Batch, x: number, z: number) {
  const st = pbr('stone', pbrSet('pstone', 128, 128, (L, w, h, rng) => {
    L.c.fillStyle = '#9a968c';
    L.c.fillRect(0, 0, w, h);
    blotches(L.c, w, h, rng, 30, 6, 30, (a) => `rgba(60,70,50,${a})`, 0.25);
    speckle(L.c, w, h, rng, 2500, 1.5, (a) => `rgba(40,40,40,${a})`, 0.3);
    speckle(L.h, w, h, rng, 4000, 2, (a) => gray(rng.next(), a), 0.6);
    L.r.fillStyle = gray(0.92);
    L.r.fillRect(0, 0, w, h);
  }, 2.5));
  const parts: [number, number, number][] = [[0.36, 0.08, 0], [0.12, 0.45, 0.08], [0.32, 0.07, 0.53], [0.24, 0.24, 0.6], [0.44, 0.08, 0.84]];
  for (const [w, h, y] of parts) batch.box({ minX: x - w / 2, maxX: x + w / 2, minZ: z - w / 2, maxZ: z + w / 2, minY: GROUND_Y + y, maxY: GROUND_Y + y + h }, st, true);
  batch.box({ minX: x - 0.08, maxX: x + 0.08, minZ: z - 0.13, maxZ: z + 0.13, minY: GROUND_Y + 0.66, maxY: GROUND_Y + 0.78 }, color(0x2a2824, { roughness: 1 }));
  const top = new THREE.ConeGeometry(0.28, 0.2, 4);
  top.rotateY(Math.PI / 4);
  top.translate(x, GROUND_Y + 1.02, z);
  batch.add(top, st);
}

/** 電柱（たまに変圧器付き） */
function utilityPole(batch: Batch, x: number, z: number, transformer: boolean) {
  const c = color(0x9c9b95, { roughness: 0.9 });
  const g = new THREE.CylinderGeometry(0.11, 0.16, 9, 12);
  g.translate(x, GROUND_Y + 4.5, z);
  batch.add(g, c);
  const arm = metal(0x6e7174, 0.6);
  batch.box({ minX: x - 0.7, maxX: x + 0.7, minZ: z - 0.04, maxZ: z + 0.04, minY: GROUND_Y + 7.7, maxY: GROUND_Y + 7.78 }, arm);
  batch.box({ minX: x - 0.04, maxX: x + 0.04, minZ: z - 0.7, maxZ: z + 0.04 + 0.66, minY: GROUND_Y + 7.7, maxY: GROUND_Y + 7.78 }, arm);
  // 碍子
  for (const k of [-0.55, 0, 0.55]) {
    const ins = new THREE.CylinderGeometry(0.03, 0.04, 0.09, 10);
    ins.translate(x + k, GROUND_Y + 7.83, z);
    batch.add(ins, color(0xe8e6de, { roughness: 0.2 }));
  }
  // 足場ボルト
  for (let i = 0; i < 10; i++) {
    const b = new THREE.CylinderGeometry(0.012, 0.012, 0.28, 6);
    b.rotateZ(Math.PI / 2);
    b.rotateY(i * 1.57);
    b.translate(x, GROUND_Y + 2.4 + i * 0.45, z);
    batch.add(b, arm);
  }
  if (transformer) {
    const t = new THREE.CylinderGeometry(0.22, 0.22, 0.7, 16);
    t.translate(x + 0.3, GROUND_Y + 6.4, z + 0.3);
    batch.add(t, metal(0x8c9196, 0.5));
  }
}

/** たるんだ電線（細い管） */
function wire(batch: Batch, ax: number, az: number, bx: number, bz: number, y: number, k: number) {
  const sag = 0.5 + k * 0.1;
  const off = (k - 1) * 0.55;
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
  const ox = (-dz / len) * off, oz = (dx / len) * off;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 10; i++) {
    const t = i / 10;
    pts.push(new THREE.Vector3(ax + dx * t + ox, y - sag * 4 * t * (1 - t), az + dz * t + oz));
  }
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.012, 4, false);
  batch.add(g, color(0x222222, { roughness: 0.6 }));
}

const WALLS = [0xe9e2d4, 0xdcd6ca, 0xefe9de, 0xd9ccb4, 0xcfd3d2, 0x9a8f80];
const ROOFS = [0x5c6672, 0x7a5444, 0x56625a, 0x434b55];

/** 近所の家：窓のある外壁（サイディング）、基礎、切妻屋根（軒の出・破風板あり） */
function neighborHouse(batch: Batch, x: number, z: number, w: number, d: number, rot: 0 | 1, rnd: Rnd) {
  const two = rnd() < 0.6;
  const h = two ? 5.4 : 2.9;
  const ww = rot ? d : w, dd = rot ? w : d;
  const wc = WALLS[Math.floor(rnd() * WALLS.length)];
  const wm = pbr(`nwall-${wc}`, houseWallPbr(), { color: wc });
  batch.box({ minX: x - ww / 2, maxX: x + ww / 2, minZ: z - dd / 2, maxZ: z + dd / 2, minY: GROUND_Y, maxY: GROUND_Y + h }, { mat: wm, uv: { x: 2.7, y: 2.7 } });
  batch.box({ minX: x - ww / 2 - 0.03, maxX: x + ww / 2 + 0.03, minZ: z - dd / 2 - 0.03, maxZ: z + dd / 2 + 0.03, minY: GROUND_Y, maxY: GROUND_Y + 0.4 }, color(0x8e8a82, { roughness: 0.95 }));
  if (two) batch.box({ minX: x - ww / 2 - 0.05, maxX: x + ww / 2 + 0.05, minZ: z - dd / 2 - 0.05, maxZ: z + dd / 2 + 0.05, minY: GROUND_Y + 2.72, maxY: GROUND_Y + 2.82 }, color(0x6f6a62, { roughness: 0.7 }));
  const rc = ROOFS[Math.floor(rnd() * ROOFS.length)];
  const rh = 1.5 + rnd() * 0.6;
  const roof = gableRoof(w, d, rh, 0.5);
  if (rot) roof.rotateY(Math.PI / 2);
  roof.translate(x, GROUND_Y + h, z);
  planarUV(roof, 1, 1);
  batch.add(roof, pbr(`nroof-${rc}`, roofPbr(), { color: rc, side: THREE.DoubleSide }));
  // 妻壁（屋根の下の三角）
  const gab = gableEnds(w, d, rh * 0.98);
  if (rot) gab.rotateY(Math.PI / 2);
  gab.translate(x, GROUND_Y + h, z);
  batch.add(gab, color(wc, { side: THREE.DoubleSide, roughness: 0.9 }));
}

function gableRoof(w: number, d: number, rh: number, o: number): THREE.BufferGeometry {
  // 軒先の高さ：屋根面が壁の上端（y=0）をちょうど通るように延ばす
  const x0 = -w / 2 - o, x1 = w / 2 + o, z0 = -d / 2 - o, z1 = d / 2 + o, y0 = (-rh * o) / (d / 2) + 0.02;
  const v = [
    x0, y0, z0, x1, y0, z0, x1, rh, 0, x0, y0, z0, x1, rh, 0, x0, rh, 0,
    x0, rh, 0, x1, rh, 0, x1, y0, z1, x0, rh, 0, x1, y0, z1, x0, y0, z1,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

function gableEnds(w: number, d: number, rh: number): THREE.BufferGeometry {
  const v: number[] = [];
  for (const x of [-w / 2, w / 2]) v.push(x, 0, -d / 2, x, 0, d / 2, x, rh, 0);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((v.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

/** 近所の家の外壁（横張りサイディングと窓。1 枚 = 2.7 m 四方＝1 階分）。窓ガラスはツヤを出す */
function houseWallPbr() {
  return pbrSet('pnwall', 256, 256, (L, w, h, rng) => {
    L.c.fillStyle = '#ffffff';
    L.c.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 12) {
      L.c.fillStyle = 'rgba(110,100,85,0.16)';
      L.c.fillRect(0, y, w, 1.5);
      const grd = L.h.createLinearGradient(0, y, 0, y + 12);
      grd.addColorStop(0, gray(0.35));
      grd.addColorStop(1, gray(0.7));
      L.h.fillStyle = grd;
      L.h.fillRect(0, y, w, 12);
    }
    speckle(L.c, w, h, rng, 1500, 2, (a) => `rgba(110,100,85,${a})`, 0.06);
    blotches(L.c, w, h, rng, 12, 10, 50, (a) => `rgba(80,80,70,${a})`, 0.08);
    L.r.fillStyle = gray(0.85);
    L.r.fillRect(0, 0, w, h);
    // 窓（アルミサッシ・ガラス・カーテン・雨戸の戸袋）
    const wx = w * 0.28, wy = h * 0.22, ww = w * 0.44, wh = h * 0.38;
    L.c.fillStyle = '#9ea4a8';
    L.c.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
    L.h.fillStyle = gray(0.5);
    L.h.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
    const glass = L.c.createLinearGradient(wx, wy, wx + ww, wy + wh);
    glass.addColorStop(0, '#7f97a4');
    glass.addColorStop(1, '#3f525c');
    L.c.fillStyle = glass;
    L.c.fillRect(wx, wy, ww, wh);
    L.h.fillStyle = gray(0.3);
    L.h.fillRect(wx, wy, ww, wh);
    L.r.fillStyle = gray(0.08);
    L.r.fillRect(wx, wy, ww, wh);
    L.c.fillStyle = 'rgba(232,224,204,0.85)';
    L.c.fillRect(wx, wy, ww * 0.18, wh);
    L.c.fillRect(wx + ww * 0.82, wy, ww * 0.18, wh);
    L.c.fillStyle = '#9ea4a8';
    L.c.fillRect(wx + ww / 2 - 2, wy, 4, wh);
    L.c.fillStyle = '#8a8f93';
    L.c.fillRect(wx + ww + 8, wy - 6, ww * 0.3, wh + 12);
    L.h.fillStyle = gray(0.6);
    L.h.fillRect(wx + ww + 8, wy - 6, ww * 0.3, wh + 12);
    L.c.fillStyle = '#80868a';
    L.c.fillRect(wx - 10, wy + wh + 6, ww + 20, 5);
  }, 2);
}

export function outsideCells(house: House): Uint8Array {
  const { W, H } = house;
  const cells = house.cells[0];
  const out = new Uint8Array(W * H);
  const q: number[] = [];
  for (let i = 0; i < W * H; i++) {
    const x = i % W, z = Math.floor(i / W);
    if ((x === 0 || z === 0 || x === W - 1 || z === H - 1) && cells[i] < 0) { out[i] = 1; q.push(i); }
  }
  while (q.length) {
    const i = q.pop()!;
    const x = i % W, z = Math.floor(i / W);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = x + dx, b = z + dz;
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const k = b * W + a;
      if (!out[k] && cells[k] < 0) { out[k] = 1; q.push(k); }
    }
  }
  return out;
}

function mulberry(seed: number): Rnd {
  let s = seed >>> 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
