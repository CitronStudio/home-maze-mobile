// 家全体を 3D に組み立てる（壁・床・天井・屋根・階段・建具・窓・家具・屋外）。
// すべての部屋を実寸の位置に置くので、部屋から部屋へ継ぎ目なく歩ける。

import * as THREE from 'three';
import { CEIL_H, DOOR_H, FLOOR_H, GROUND_Y, U, floorBase } from '../world/constants';
import { STAIR_RISE, STAIR_TREADS, isHole, stairCell, stairFwd, stairLocalRect } from '../world/stairs';
import { CATALOG, footprint } from '../world/catalog';
import type { Door, House, Room, WindowSlot } from '../world/types';
import type { Box } from '../player/collision';
import { Batch } from './batch';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  ceilSurf, color, exteriorSurf, floorSurf, glassMat, metal, pbr, roofSurf, trimMat, trimWaMat, wallSurf,
  type Surf,
} from './materials';
import { doorPbr, fabricPbr, fusumaPbr, genkanPbr, stairWoodPbr, tatamiPbr } from './pbr';
import { buildFurniture } from './furnitureMeshes';
import { buildOutdoor } from './outdoor';
import { fusumaTex } from './textures';
import { layoutTatami } from '../world/tatamiLayout';

const HT = 0.05; // 壁厚の半分
const TATAMI_T = 0.04; // 畳の厚み（上面が床の高さ）
const MAT_GAP = 0.004; // 畳の目地

/** 畳 1 枚（上面だけ畳のテクスチャ。長辺の向きに目と縁を合わせる） */
function addMat(batch: Batch, m: { x: number; z: number; w: number; h: number }, top: number, variant: number) {
  const x0 = m.x * U + MAT_GAP, x1 = (m.x + m.w) * U - MAT_GAP;
  const z0 = m.z * U + MAT_GAP, z1 = (m.z + m.h) * U - MAT_GAP;
  const geo = new THREE.BoxGeometry(x1 - x0, TATAMI_T, z1 - z0);
  geo.translate((x0 + x1) / 2, top - TATAMI_T / 2, (z0 + z1) / 2);
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  const alongX = m.w > m.h; // 長辺が X 向き
  const half = m.w === m.h;
  const longM = half ? 1 : 2; // 長辺が何マスか（半畳は 1 マス＝テクスチャの半分）
  for (let i = 0; i < pos.count; i++) {
    if (nor.getY(i) > 0.5) {
      const fx = (pos.getX(i) - x0) / (x1 - x0), fz = (pos.getZ(i) - z0) / (z1 - z0);
      const across = alongX ? fz : fx, along = alongX ? fx : fz;
      uv.setXY(i, across, 1 - along * (longM / 2));
    } else uv.setXY(i, 0.5, 0.5);
  }
  batch.add(geo, pbr(`tatami${variant}`, tatamiPbr(variant), { normal: 0.7 }));
}

export interface DoorObj {
  door: Door;
  open: boolean;
  openT: number;
  panels: { obj: THREE.Object3D; base: THREE.Vector3; slide: THREE.Vector3; baseRot: number; swing: number }[];
  collider: Box;
  point: THREE.Vector3;
  /** 開き戸の swing を作ったときの開く先の部屋。door.swingInto がこれと違えば逆向きに開く */
  swingRoom0: number;
}

export interface Built {
  group: THREE.Group;
  colliders: Box[];
  doors: DoorObj[];
  windowPoints: { point: THREE.Vector3; room: number }[];
}

type Orient = 'h' | 'v';

/** 壁ローカル（along：壁沿い, across：壁に直交）→ ワールドの箱 */
function wb(o: Orient, a0: number, a1: number, c0: number, c1: number, y0: number, y1: number): Box {
  return o === 'h'
    ? { minX: Math.min(a0, a1), maxX: Math.max(a0, a1), minZ: Math.min(c0, c1), maxZ: Math.max(c0, c1), minY: y0, maxY: y1 }
    : { minX: Math.min(c0, c1), maxX: Math.max(c0, c1), minZ: Math.min(a0, a1), maxZ: Math.max(a0, a1), minY: y0, maxY: y1 };
}

const waLike = (r: Room | undefined) => !!r && (r.style === 'wa' || r.style === 'hall');

export function buildHouse(house: House): Built {
  const { W, H } = house;
  const batch = new Batch();
  const colliders: Box[] = [];
  const doors: DoorObj[] = [];
  const windowPoints: Built['windowPoints'] = [];
  const cell = (f: number, x: number, z: number) => (f < 1 || f > house.floors || x < 0 || z < 0 || x >= W || z >= H ? -1 : house.cells[f - 1][z * W + x]);
  const roomAt = (id: number) => (id >= 0 ? house.rooms[id] : undefined);
  const solid = (b: Box, m: THREE.Material | Surf, outline = false) => {
    batch.box(b, m, outline);
    colliders.push(b);
  };

  // 開口部の索引
  const doorAt = new Map<string, { d: Door; k: number }>();
  for (const d of house.doors) for (let k = 0; k < d.span; k++) doorAt.set(`${d.floor}|${d.side === 'N' || d.side === 'S' ? 'h' : 'v'}|${d.line}|${d.along + k}`, { d, k });
  const winAt = new Map<string, WindowSlot>();
  for (const w of house.windows) winAt.set(`${w.floor}|${w.side === 'N' || w.side === 'S' ? 'h' : 'v'}|${w.line}|${w.along}`, w);

  const stairOfRoom = new Map<number, { s: House['stairs'][number]; upper: boolean }>();
  for (const s of house.stairs) {
    stairOfRoom.set(s.lowerRoom, { s, upper: false });
    stairOfRoom.set(s.upperRoom, { s, upper: true });
  }
  const isHoleCell = (room: Room, x: number, z: number) => {
    const st = stairOfRoom.get(room.id);
    if (!st) return false;
    for (let u = 0; u < 1; u++) for (let v = 1; v <= 3; v++) {
      const c = stairCell(st.s, u, v);
      if (c.x === x && c.z === z) return isHole(u, v);
    }
    return false;
  };

  for (let f = 1; f <= house.floors; f++) {
    const base = floorBase(f);

    // ── 床・天井・屋根 ──
    for (const room of house.rooms.filter((r) => r.floor === f)) {
      const r = room.rect;
      const st = stairOfRoom.get(room.id);
      const fs = floorSurf(room), cs = ceilSurf(room);
      const yFloor0 = f === 1 ? GROUND_Y : base - 0.29;
      if (!st) {
        const roomBox = { minX: r.x0 * U, maxX: r.x1 * U, minZ: r.z0 * U, maxZ: r.z1 * U, minY: yFloor0, maxY: base };
        if (room.style === 'wa') {
          // 畳：下地の上に 1 枚ずつ敷く（畳数に応じた敷き方）
          colliders.push(roomBox);
          batch.box({ ...roomBox, maxY: base - TATAMI_T }, color(0x2c2a20, { roughness: 0.9 }));
          layoutTatami(r).forEach((m, i) => addMat(batch, m, base, ((room.id * 7 + i * 3) % 3 + 3) % 3));
        } else solid(roomBox, fs);
        batch.box({ minX: r.x0 * U, maxX: r.x1 * U, minZ: r.z0 * U, maxZ: r.z1 * U, minY: base + CEIL_H - 0.02, maxY: base + CEIL_H }, cs);
        // 竿縁天井：板と直交する細い竿縁（和室・廊下）
        if (waLike(room)) {
          const zs0 = r.z0 * U + HT, zs1 = r.z1 * U - HT;
          const n = Math.max(1, Math.round((zs1 - zs0) / 0.45));
          for (let k = 1; k < n; k++) {
            const zc = zs0 + ((zs1 - zs0) * k) / n;
            batch.box({ minX: r.x0 * U + HT, maxX: r.x1 * U - HT, minZ: zc - 0.016, maxZ: zc + 0.016, minY: base + CEIL_H - 0.055, maxY: base + CEIL_H - 0.02 }, trimWaMat());
          }
        }
      } else {
        for (let x = r.x0; x < r.x1; x++) for (let z = r.z0; z < r.z1; z++) {
          const hole = isHoleCell(room, x, z);
          const cb = { minX: x * U, maxX: (x + 1) * U, minZ: z * U, maxZ: (z + 1) * U };
          if (!(st.upper && hole)) solid({ ...cb, minY: yFloor0, maxY: base }, fs);
          if (!(!st.upper && hole)) batch.box({ ...cb, minY: base + CEIL_H - 0.02, maxY: base + CEIL_H }, cs);
        }
      }
      for (let x = r.x0; x < r.x1; x++) for (let z = r.z0; z < r.z1; z++) {
        if (f < house.floors && cell(f + 1, x, z) >= 0) continue;
        solid({ minX: x * U - 0.02, maxX: (x + 1) * U + 0.02, minZ: z * U - 0.02, maxZ: (z + 1) * U + 0.02, minY: base + CEIL_H, maxY: base + FLOOR_H }, roofSurf());
      }
    }

    // ── 壁 ──
    const edge = (o: Orient, k: number, i: number, neg: number, pos: number) => {
      const L = k * U, s0 = i * U, s1 = (i + 1) * U;
      const key = `${f}|${o}|${k}|${i}`;
      const dHit = doorAt.get(key);
      if (dHit?.d.kind === 'open') return; // 廊下の分岐：壁ごと無い
      const win = winAt.get(key);
      const exterior = neg < 0 || pos < 0;
      const yLo = base - 0.29;
      const yHi = base + FLOOR_H;
      // 当たり判定
      if (dHit) colliders.push(wb(o, s0 - HT, s1 + HT, L - HT, L + HT, base + DOOR_H, yHi));
      else colliders.push(wb(o, s0 - HT, s1 + HT, L - HT, L + HT, f === 1 && exterior ? GROUND_Y : yLo, yHi));

      for (const [rid, sgn] of [[neg, -1], [pos, 1]] as [number, number][]) {
        const room = roomAt(rid);
        const c0 = L, c1 = L + sgn * HT;
        let surf: Surf, y0: number, y1: number;
        if (room) {
          surf = wallSurf(room);
          y0 = base;
          y1 = base + (stairOfRoom.get(room.id)?.upper === false ? FLOOR_H : CEIL_H);
        } else {
          surf = exteriorSurf();
          y0 = f === 1 ? GROUND_Y + 0.35 : base;
          y1 = yHi;
          if (f === 1) batch.box(wb(o, s0, s1, c0, L + sgn * (HT + 0.02), GROUND_Y, GROUND_Y + 0.35), color(0x9b968d, { roughness: 0.95 }));
        }
        const pieces: [number, number][] = [];
        if (dHit) pieces.push([base + DOOR_H, y1]);
        else if (win) pieces.push([y0, base + win.sill], [base + win.sill + win.height, y1]);
        else pieces.push([y0, y1]);
        for (const [a, b] of pieces) if (b > a) batch.box(wb(o, s0, s1, c0, c1, a, b), surf);

        if (!room) continue;
        const face = L + sgn * HT;
        const inward = sgn; // 部屋の内側へ向かう向き
        // 長押（和室）、回り縁（天井との境）、幅木・畳寄せ（床との境）
        const tm = waLike(room) ? trimWaMat() : trimMat();
        if (room.style === 'wa') batch.box(wb(o, s0, s1, face, face + inward * 0.03, base + DOOR_H + 0.002, base + DOOR_H + 0.085), tm);
        if (room.style !== 'wet') batch.box(wb(o, s0, s1, face, face + inward * 0.022, base + CEIL_H - 0.075, base + CEIL_H - 0.02), tm);
        if (!dHit) {
          if (room.style === 'wet') batch.box(wb(o, s0, s1, face, face + inward * 0.01, base, base + 0.1), color(0xb9c2c4, { roughness: 0.35 }));
          else if (room.style === 'wa') batch.box(wb(o, s0, s1, face, face + inward * 0.012, base, base + 0.035), tm);
          else batch.box(wb(o, s0, s1, face, face + inward * 0.014, base, base + 0.075), tm);
        }
        if (win) addWindow(batch, o, s0, s1, L, inward, base, win, room, windowPoints);
      }
    };
    for (let k = 0; k <= H; k++) for (let x = 0; x < W; x++) {
      const a = cell(f, x, k - 1), b = cell(f, x, k);
      if (a !== b) edge('h', k, x, a, b);
    }
    for (let k = 0; k <= W; k++) for (let z = 0; z < H; z++) {
      const a = cell(f, k - 1, z), b = cell(f, k, z);
      if (a !== b) edge('v', k, z, a, b);
    }

    // 外壁の出隅を埋める柱
    for (let x = 0; x <= W; x++) for (let z = 0; z <= H; z++) {
      const q = [cell(f, x - 1, z - 1), cell(f, x, z - 1), cell(f, x - 1, z), cell(f, x, z)];
      const voids = q.filter((c) => c < 0).length;
      if (voids !== 3) continue;
      // 建物の出隅：部屋のマスと対角の位置に小さな隙間ができるので埋める（室内側の面には触れない）
      const k = q.findIndex((c) => c >= 0);
      const sx = k % 2 === 0 ? 1 : -1, sz = k < 2 ? 1 : -1;
      const ax = x * U, az = z * U;
      batch.box({
        minX: Math.min(ax, ax + sx * HT), maxX: Math.max(ax, ax + sx * HT), minZ: Math.min(az, az + sz * HT), maxZ: Math.max(az, az + sz * HT),
        minY: f === 1 ? GROUND_Y + 0.35 : base, maxY: base + FLOOR_H,
      }, exteriorSurf());
    }

    // 和室・廊下の柱（角と 2 マスおき）
    for (const room of house.rooms.filter((r) => r.floor === f && waLike(r))) addPillars(batch, room, doorAt, winAt, base);
  }

  // ── 建具 ──
  for (const d of house.doors) doors.push(buildDoor(batch, house, d));

  // ── 階段 ──
  const tread: Surf = { mat: pbr('stairTread', stairWoodPbr()), uv: { x: 1.2, y: 1.2 } };
  for (const s of house.stairs) {
    const b = floorBase(s.lower);
    const m = (u0: number, v0: number, u1: number, v1: number) => {
      const r = stairLocalRect(s, u0, v0, u1, v1);
      return { minX: r.x0 * U, maxX: r.x1 * U, minZ: r.z0 * U, maxZ: r.z1 * U };
    };
    const run = 3 / STAIR_TREADS;
    const nose = 0.025 / U, tt = 0.032;
    // 段は真ん中の壁（u 0.95〜1.05）の面で止める（壁の角から段鼻がはみ出さないように）
    const uW = 0.951;
    for (let i = 1; i <= STAIR_TREADS; i++) {
      const v0 = 4 - i * run, v1 = 4 - (i - 1) * run;
      const top = b + i * STAIR_RISE;
      colliders.push({ ...m(0, v0, 1, v1), minY: b - 0.01, maxY: top });
      // 蹴込み（段の正面）と中身
      batch.box({ ...m(0.004, v0, uW, v1 - 0.012 / U), minY: b - 0.01, maxY: top - tt }, trimMat());
      // 踏み板（段鼻が少し張り出す）
      batch.box({ ...m(0, v0, uW, v1 + nose), minY: top - tt, maxY: top }, tread);
    }
    // 最上段から上の階の床へ上がる最後の蹴込みと、床の縁の框（上の階の床の断面が見えないように覆う）
    const ub0 = floorBase(s.lower + 1);
    batch.box({ ...m(0.004, 1 - 0.02 / U, uW, 1 + 0.004 / U), minY: b + STAIR_TREADS * STAIR_RISE - 0.002, maxY: ub0 - tt }, trimMat());
    batch.box({ ...m(0, 1 - 0.08 / U, uW, 1 + nose), minY: ub0 - tt, maxY: ub0 + 0.003 }, tread);
    solid({ ...m(0, 0, 1, 1), minY: b, maxY: b + FLOOR_H - 0.01 }, wallSurf(house.rooms[s.lowerRoom]));
    // A 列と B 列の間の壁（下の階）
    const wall = m(0.95, 0, 1.05, 4);
    solid({ ...wall, minY: b, maxY: b + FLOOR_H - 0.01 }, wallSurf(house.rooms[s.lowerRoom]));
    // 側桁（両側の壁に沿って段の形の板）。壁の面から 2.5cm 出す（壁の中に埋めると端の面が壁と重なってちらつく）。
    // 上端は最後の蹴込みの手前、真ん中の壁側の下端は壁の端よりわずかに奥で止めて、面が重ならないようにする
    // 段鼻を結ぶ線（v=4 で 1 段目の高さ、v=1 で上の階の床の高さ）に沿った、斜めの 1 枚板
    const sw = 0.025 / U;
    for (const [uc, vEnd] of [[HT / U + sw / 2, 4], [0.951 - sw / 2, 4 - 0.01 / U]] as [number, number][]) {
      const vTop = 1 + 0.03 / U;
      const lineY = (v: number) => b + STAIR_RISE + ((4 - v) / run) * STAIR_RISE;
      const p0 = stairFwd(s, uc, vEnd), p1 = stairFwd(s, uc, vTop);
      const dx = (p1.x - p0.x) * U, dz = (p1.z - p0.z) * U, dy = lineY(vTop) - lineY(vEnd);
      const horiz = Math.hypot(dx, dz);
      const g = new THREE.BoxGeometry(Math.hypot(horiz, dy), 0.24, 0.025);
      g.rotateZ(Math.atan2(dy, horiz));
      g.rotateY(Math.atan2(-dz, dx));
      g.translate((p0.x + p1.x) / 2 * U, (lineY(vTop) + lineY(vEnd)) / 2 - 0.05, (p0.z + p1.z) / 2 * U);
      batch.add(boxUV(g), trimMat());
    }
    // 吹き抜けの手すり（上の階）
    const ub = floorBase(s.lower + 1);
    for (const r of [m(0.97, 1, 1.03, 4), m(0, 3.97, 1, 4.03)]) {
      colliders.push({ ...r, minY: ub, maxY: ub + 1.0 });
      const along = r.maxX - r.minX > r.maxZ - r.minZ ? 'x' : 'z';
      const len = along === 'x' ? r.maxX - r.minX : r.maxZ - r.minZ;
      const cxm = (r.minX + r.maxX) / 2, czm = (r.minZ + r.maxZ) / 2;
      // 笠木（丸みのある手すり）と下の横木
      const rail = new RoundedBoxGeometry(along === 'x' ? len + 0.04 : 0.07, 0.05, along === 'z' ? len + 0.04 : 0.07, 2, 0.02);
      rail.translate(cxm, ub + 0.9, czm);
      batch.add(boxUV(rail), trimMat());
      batch.box({ minX: along === 'x' ? r.minX : cxm - 0.022, maxX: along === 'x' ? r.maxX : cxm + 0.022, minZ: along === 'z' ? r.minZ : czm - 0.022, maxZ: along === 'z' ? r.maxZ : czm + 0.022, minY: ub + 0.06, maxY: ub + 0.1 }, trimMat());
      const n = Math.max(2, Math.round(len / 0.12));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const cx = along === 'x' ? r.minX + t * len : cxm;
        const cz = along === 'z' ? r.minZ + t * len : czm;
        const post = k === 0 || k === n;
        const sz = post ? 0.045 : 0.014;
        batch.box({ minX: cx - sz, maxX: cx + sz, minZ: cz - sz, maxZ: cz + sz, minY: post ? ub : ub + 0.1, maxY: post ? ub + 0.97 : ub + 0.875 }, trimMat());
      }
    }
  }

  // ── 家具 ──
  for (const room of house.rooms) {
    const base = floorBase(room.floor);
    for (const f of room.furniture) {
      const g = buildFurniture(f.kind, room.variant + Math.round(f.x * 3));
      g.position.set(f.x, base + (f.kind === 'kakejiku' ? 0.35 : 0), f.z);
      g.rotation.y = (f.rot * Math.PI) / 180;
      batch.object(g);
      if (CATALOG[f.kind].collide) {
        const fp = footprint(f);
        colliders.push({ minX: fp.minX, maxX: fp.maxX, minZ: fp.minZ, maxZ: fp.maxZ, minY: base, maxY: base + fp.h });
      }
    }
  }

  // ── 屋外 ──
  batch.outdoor = true;
  buildOutdoor(batch, house, colliders);

  const group = batch.build();
  for (const d of doors) for (const p of d.panels) group.add(p.obj);
  return { group, colliders, doors, windowPoints };
}

function pt(o: Orient, along: number, y: number, across: number): [number, number, number] {
  return o === 'h' ? [along, y, across] : [across, y, along];
}

function addPillars(
  batch: Batch, room: Room, doorAt: Map<string, { d: Door; k: number }>, winAt: Map<string, WindowSlot>, base: number,
) {
  const r = room.rect;
  const walls: { o: Orient; k: number; from: number; to: number; sgn: number }[] = [
    { o: 'h', k: r.z0, from: r.x0, to: r.x1, sgn: 1 },
    { o: 'h', k: r.z1, from: r.x0, to: r.x1, sgn: -1 },
    { o: 'v', k: r.x0, from: r.z0, to: r.z1, sgn: 1 },
    { o: 'v', k: r.x1, from: r.z0, to: r.z1, sgn: -1 },
  ];
  const opening = (o: Orient, k: number, i: number) => doorAt.has(`${room.floor}|${o}|${k}|${i}`) || winAt.has(`${room.floor}|${o}|${k}|${i}`);
  const openGap = (o: Orient, k: number, i: number) => doorAt.get(`${room.floor}|${o}|${k}|${i}`)?.d.kind === 'open';
  for (const w of walls) {
    for (let i = w.from; i <= w.to; i++) {
      const corner = i === w.from || i === w.to;
      if (!corner && (i - w.from) % 2 !== 0) continue;
      // 廊下の分岐（壁のない開口）の中には柱を立てない
      if (i === w.from && openGap(w.o, w.k, i)) continue;
      if (i === w.to && openGap(w.o, w.k, i - 1)) continue;
      // 襖の 2 枚の間・窓の真ん中には立てない
      const left = i > w.from && opening(w.o, w.k, i - 1);
      const right = i < w.to && opening(w.o, w.k, i);
      if (!corner && left && right) continue;
      const a = i * U;
      const face = w.k * U + w.sgn * HT;
      const a0 = corner ? (i === w.from ? a + HT : a - HT - 0.105) : a - 0.0525;
      const bx = wb(w.o, a0, a0 + 0.105, face, face + w.sgn * 0.032, base, base + CEIL_H - 0.02);
      batch.box(bx, trimWaMat());
    }
  }
}

/** 箱形のジオメトリに、1 m = テクスチャ 1 枚のワールド基準 UV を貼る */
function boxUV(g: THREE.BufferGeometry, sc = 1): THREE.BufferGeometry {
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny > 0.5) uv.setXY(i, x / sc, z / sc);
    else if (nx > 0.5) uv.setXY(i, z / sc, y / sc);
    else uv.setXY(i, x / sc, y / sc);
  }
  return g;
}

/** ひだのあるカーテン 1 枚（a0〜a1 が壁沿いの範囲、face が壁面からの位置） */
function curtain(batch: Batch, o: Orient, a0: number, a1: number, face: number, inward: number, y0: number, y1: number, m: THREE.Material) {
  const w = a1 - a0;
  if (w < 0.05) return;
  const seg = Math.max(8, Math.round(w / 0.02));
  const g = new THREE.PlaneGeometry(w, y1 - y0, seg, 6);
  const pos = g.attributes.position;
  const folds = Math.max(2, Math.round(w / 0.09));
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const t = (x + w / 2) / w;
    // ひだ（上は細かく整い、下に向かって少し広がる）
    const sway = 1 + ((y1 - y0) / 2 - y) / (y1 - y0) * 0.35;
    pos.setZ(i, Math.sin(t * folds * Math.PI * 2) * 0.02 * sway + 0.025);
  }
  g.computeVertexNormals();
  // ローカルの +z（ひだの膨らむ向き）を部屋の内側へ
  if (o === 'h') { if (inward < 0) g.rotateY(Math.PI); } else g.rotateY(inward > 0 ? Math.PI / 2 : -Math.PI / 2);
  g.translate(...pt(o, (a0 + a1) / 2, (y0 + y1) / 2, face));
  batch.add(g, m);
}

const CURTAIN = ['#8d9a84', '#b99a90', '#8fa1ae', '#c8b48c'];

function addWindow(batch: Batch, o: Orient, s0: number, s1: number, L: number, inward: number, base: number, win: WindowSlot, room: Room, points: Built['windowPoints']) {
  const y0 = base + win.sill, y1 = base + win.sill + win.height;
  const wa = room.style === 'wa' || room.style === 'hall';
  // 和室は木の枠、それ以外はアルミサッシ（濃い色の金属）
  const fr = wa ? trimMat() : metal(0x3a3c40, 0.45);
  const sash = wa ? trimWaMat() : metal(0x45484c, 0.4);
  // 部屋の内側の範囲（カーテンなどが隣の部屋へはみ出さないように）
  const r = room.rect;
  const lo = (o === 'h' ? r.x0 : r.z0) * U + HT + 0.005, hi = (o === 'h' ? r.x1 : r.z1) * U - HT - 0.005;
  const cl = (v: number) => Math.max(lo, Math.min(hi, v));
  // 枠（壁の切れ目を覆う）
  batch.box(wb(o, s0, s1, L - HT - 0.014, L + HT + 0.014, y0 - 0.035, y0 + 0.006), fr);
  batch.box(wb(o, s0, s1, L - HT - 0.012, L + HT + 0.012, y1 - 0.006, y1 + 0.035), fr);
  batch.box(wb(o, s0 + 0.002, s0 + 0.04, L - HT - 0.008, L + HT + 0.008, y0, y1), fr);
  batch.box(wb(o, s1 - 0.04, s1 - 0.002, L - HT - 0.008, L + HT + 0.008, y0, y1), fr);
  // 室内側の窓台（洋室・台所など）
  if (!wa) batch.box(wb(o, cl(s0 - 0.03), cl(s1 + 0.03), L + inward * (HT + 0.014), L + inward * (HT + 0.05), y0 - 0.03, y0 + 0.004), trimMat());
  // 引き違いの 2 枚（框＋ガラス）。外側と内側のレールに少しずらして入れる
  const mid = (s0 + s1) / 2, ih = y1 - y0;
  const sashes: [number, number, number][] = [[s0 + 0.04, mid + 0.02, -0.018], [mid - 0.02, s1 - 0.04, 0.018]];
  for (const [a0, a1, off] of sashes) {
    const c = L + off * inward;
    const t = 0.028, d = 0.013;
    batch.box(wb(o, a0, a1, c - d, c + d, y0 + 0.006, y0 + 0.006 + t * 1.4), sash);
    batch.box(wb(o, a0, a1, c - d, c + d, y1 - 0.006 - t, y1 - 0.006), sash);
    batch.box(wb(o, a0, a0 + t, c - d, c + d, y0 + 0.006 + t * 1.4, y1 - 0.006 - t), sash);
    batch.box(wb(o, a1 - t, a1, c - d, c + d, y0 + 0.006 + t * 1.4, y1 - 0.006 - t), sash);
    if (wa) batch.box(wb(o, a0 + t, a1 - t, c - d * 0.7, c + d * 0.7, y0 + ih * 0.55, y0 + ih * 0.55 + 0.022), sash);
    const glass = new THREE.PlaneGeometry(a1 - a0 - t * 2, ih - t * 2.6);
    if (o === 'v') glass.rotateY(Math.PI / 2);
    glass.translate(...pt(o, (a0 + a1) / 2, (y0 + y1) / 2 + t * 0.2, c));
    batch.add(glass, glassMat());
  }
  // クレセント錠
  batch.box(wb(o, mid - 0.012, mid + 0.012, L + inward * 0.032, L + inward * 0.046, y0 + ih * 0.5, y0 + ih * 0.5 + 0.05), metal(0xb8bcc0, 0.3));
  // カーテン（洋室・子供部屋）。ひだのある布と金属のレール
  if (room.style === 'yo' || room.kind === 'kodomo') {
    const v = room.variant % 4;
    const cm = pbr(`curtain${v}`, fabricPbr(`curtain${v}`, CURTAIN[v], 'rgba(0,0,0,0)', 'plain'), { side: THREE.DoubleSide, normal: 0.5 });
    const face = L + inward * (HT + 0.062);
    const cy0 = y0 - 0.12, cy1 = y1 + 0.1;
    curtain(batch, o, cl(s0 - 0.14), cl(s0 + 0.1), face, inward, cy0, cy1, cm);
    curtain(batch, o, cl(s1 - 0.1), cl(s1 + 0.14), face, inward, cy0, cy1, cm);
    const ra = cl(s0 - 0.17), rb = cl(s1 + 0.17);
    const rod = new THREE.CylinderGeometry(0.011, 0.011, rb - ra, 10);
    rod.rotateZ(Math.PI / 2);
    if (o === 'v') rod.rotateY(Math.PI / 2);
    rod.translate(...pt(o, (ra + rb) / 2, cy1 + 0.03, L + inward * (HT + 0.09)));
    batch.add(rod, metal(0x9a9da2, 0.35));
  }
  const p = pt(o, (s0 + s1) / 2, (y0 + y1) / 2, L + inward * 0.1);
  points.push({ point: new THREE.Vector3(...p), room: room.id });
}

function buildDoor(batch: Batch, house: House, d: Door): DoorObj {
  const base = floorBase(d.floor);
  const o: Orient = d.side === 'N' || d.side === 'S' ? 'h' : 'v';
  const L = d.line * U;
  const s0 = d.along * U + HT, s1 = (d.along + d.span) * U - HT;
  if (d.kind === 'open') {
    return { door: d, open: true, openT: 1, panels: [], swingRoom0: d.swingInto, collider: wb(o, s0, s1, L - HT, L + HT, base, base), point: new THREE.Vector3(...pt(o, (s0 + s1) / 2, base + 1.0, L)) };
  }
  const ra = house.rooms[d.a], rb = house.rooms[d.b];
  const waDoor = d.kind === 'fusuma' || (waLike(ra) && waLike(rb));
  const fr = waDoor ? trimWaMat() : trimMat();
  // 枠（壁の切れ目まで覆う）。上枠は左右の縦枠の外側まで通して縦枠の上に載せる（左上・右上で段にならないように）。
  // 縦枠は上枠の下端で止めて、面が重ならないようにする
  batch.box(wb(o, s0 - HT, s0 + 0.035, L - HT - 0.012, L + HT + 0.012, base, base + DOOR_H - 0.006), fr);
  batch.box(wb(o, s1 - 0.035, s1 + HT, L - HT - 0.012, L + HT + 0.012, base, base + DOOR_H - 0.006), fr);
  batch.box(wb(o, s0 - HT, s1 + HT, L - HT - 0.014, L + HT + 0.014, base + DOOR_H - 0.006, base + DOOR_H + 0.047), fr);
  batch.box(wb(o, s0, s1, L - HT, L + HT, base, base + 0.012), fr);
  // 開き戸の額縁（洋風の部屋の側だけ。和室側は長押と重なるので付けない）
  if (d.kind === 'hinged') {
    // d.a 側の壁面の向き：a は辺の負側（N/W）か正側か
    const aSign = cellSideSign(d);
    for (const [room, sgn] of [[ra, aSign], [rb, -aSign]] as [Room, number][]) {
      if (waLike(room)) continue;
      const f0 = L + sgn * (HT + 0.014), f1 = L + sgn * (HT + 0.03);
      batch.box(wb(o, s0 - HT - 0.045, s0 - HT + 0.03, f0, f1, base, base + DOOR_H + 0.075), trimMat());
      batch.box(wb(o, s1 + HT - 0.03, s1 + HT + 0.045, f0, f1, base, base + DOOR_H + 0.075), trimMat());
      batch.box(wb(o, s0 - HT + 0.03, s1 + HT - 0.03, f0, f1, base + DOOR_H + 0.002, base + DOOR_H + 0.075), trimMat());
    }
  }
  const a0 = s0 + 0.035, a1 = s1 - 0.035;
  const width = a1 - a0;
  const rot = o === 'h' ? 0 : -Math.PI / 2;
  const tangent = o === 'h' ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
  const panels: DoorObj['panels'] = [];

  const shadowed = (m: THREE.Object3D) => { m.traverse((c) => { c.castShadow = false; c.receiveShadow = true; }); return m; };
  const panel = (w: number, h: number, t: number, face: THREE.Material, edge: THREE.Material) =>
    new THREE.Mesh(new THREE.BoxGeometry(w, h, t), [edge, edge, edge, edge, face, face]);

  if (d.kind === 'hinged') {
    const into = house.rooms[d.swingInto];
    const nIn = sideNormalInto(d, into.id);
    const hinge = d.hingeLow ? a0 : a1;
    const toLatch = d.hingeLow ? 1 : -1;
    const pivot = new THREE.Group();
    const leaf = panel(width - 0.01, DOOR_H - 0.02, 0.04, pbr('door', doorPbr(), { normal: 1.2 }), trimMat());
    leaf.position.set(toLatch * (width / 2), (DOOR_H - 0.02) / 2 + 0.005, 0);
    pivot.add(leaf);
    // レバーハンドル（縦長の座金＋握り）を両面に、蝶番を 3 か所
    const brass = metal(0xc9a45a, 0.28);
    const hx = toLatch * (width - 0.07);
    for (const side of [1, -1]) {
      const plate = new THREE.Mesh(new RoundedBoxGeometry(0.042, 0.2, 0.008, 2, 0.0035), brass);
      plate.position.set(hx, 0.92, side * 0.024);
      const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.045, 10), brass);
      neck.rotation.x = Math.PI / 2;
      neck.position.set(hx, 0.97, side * 0.045);
      const lever = new THREE.Mesh(new RoundedBoxGeometry(0.115, 0.017, 0.02, 2, 0.008), brass);
      lever.position.set(hx - toLatch * 0.05, 0.97, side * 0.066);
      lever.rotation.z = toLatch * 0.08;
      const key = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.004, 10), color(0x1a1612));
      key.rotation.x = Math.PI / 2;
      key.position.set(hx, 0.86, side * 0.029);
      pivot.add(plate, neck, lever, key);
    }
    for (const hy of [0.22, 0.95, 1.6]) {
      const hingeM = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.09, 10), metal(0x8d8d88, 0.4));
      hingeM.position.set(0, hy, 0);
      pivot.add(hingeM);
    }
    const bpos = new THREE.Vector3(...pt(o, hinge, base, L));
    pivot.position.copy(bpos);
    pivot.rotation.y = rot;
    const tv = { x: tangent.x * toLatch, z: tangent.z * toLatch };
    const phi = (a: { x: number; z: number }) => Math.atan2(-a.z, a.x);
    let sw = phi(nIn) - phi(tv);
    while (sw > Math.PI) sw -= Math.PI * 2;
    while (sw < -Math.PI) sw += Math.PI * 2;
    panels.push({ obj: shadowed(pivot), base: bpos, slide: new THREE.Vector3(), baseRot: rot, swing: sw * 0.9 });
  } else {
    const isExit = d.kind === 'exit';
    const m = isExit
      ? pbr('genkanDoor', genkanPbr())
      : pbr(`fusuma${d.id % 3}`, fusumaPbr(d.id, fusumaTex(d.id).image as HTMLCanvasElement), { normal: 0.8 });
    const edge = isExit ? trimMat() : color(0x1c1714, { roughness: 0.25 });
    const hikite = (mesh: THREE.Mesh, x: number) => {
      for (const side of [1, -1]) {
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.006, 16), metal(0x5a4a36, 0.4));
        h.rotation.x = Math.PI / 2;
        h.position.set(x, 0, side * 0.0115);
        const hole = new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.003, 16), color(0x181410, { roughness: 0.6 }));
        hole.rotation.x = Math.PI / 2;
        hole.position.set(x, 0, side * 0.0145);
        mesh.add(h, hole);
      }
    };
    if (d.span === 2) {
      const pw = width / 2 + 0.02;
      for (const [k, off] of [[0, -0.016], [1, 0.016]] as [number, number][]) {
        const mesh = panel(pw, DOOR_H - 0.015, 0.025, m, edge);
        if (!isExit) hikite(mesh, k === 0 ? pw / 2 - 0.08 : -pw / 2 + 0.08);
        const center = k === 0 ? a0 + pw / 2 : a1 - pw / 2;
        const bpos = new THREE.Vector3(...pt(o, center, base + (DOOR_H - 0.015) / 2, L + off));
        mesh.position.copy(bpos);
        mesh.rotation.y = rot;
        // 右の戸を左の戸に重ねて開ける
        const slide = k === 1 ? tangent.clone().multiplyScalar(-(width - pw)) : new THREE.Vector3();
        panels.push({ obj: shadowed(mesh), base: bpos, slide, baseRot: rot, swing: 0 });
      }
    } else {
      const mesh = panel(width, DOOR_H - 0.015, 0.03, m, edge);
      if (!isExit) hikite(mesh, width / 2 - 0.08);
      const off = isExit ? HT + 0.03 : 0;
      const n = sideNormalInto(d, d.a);
      const bpos = new THREE.Vector3(...pt(o, (a0 + a1) / 2, base + (DOOR_H - 0.015) / 2, L - (o === 'h' ? n.z : n.x) * off));
      mesh.position.copy(bpos);
      mesh.rotation.y = rot;
      panels.push({ obj: shadowed(mesh), base: bpos, slide: tangent.clone().multiplyScalar(-(width + 0.02)), baseRot: rot, swing: 0 });
    }
  }
  return {
    door: d, open: false, openT: 0, panels, swingRoom0: d.swingInto,
    collider: wb(o, s0, s1, L - HT, L + HT, base, base + DOOR_H),
    point: new THREE.Vector3(...pt(o, (s0 + s1) / 2, base + 1.0, L)),
  };
}

/** 部屋 d.a が、辺の線から見て across 座標の正側(+1)か負側(-1)か */
function cellSideSign(d: Door): number {
  const v = sideNormalInto(d, d.a);
  return d.side === 'N' || d.side === 'S' ? Math.sign(v.z) : Math.sign(v.x);
}

/** 出入口の、部屋 r の内側へ向かう向き */
function sideNormalInto(d: Door, r: number): { x: number; z: number } {
  const v = { N: { x: 0, z: -1 }, S: { x: 0, z: 1 }, E: { x: 1, z: 0 }, W: { x: -1, z: 0 } }[d.side];
  return d.a === r ? { x: -v.x, z: -v.z } : v;
}

export function updateDoor(d: DoorObj, dt: number): void {
  const target = d.open ? 1 : 0;
  if (d.openT !== target) d.openT = target > d.openT ? Math.min(1, d.openT + dt * 4) : Math.max(0, d.openT - dt * 4);
  const e = d.openT * d.openT * (3 - 2 * d.openT);
  const dir = d.door.swingInto === d.swingRoom0 ? 1 : -1;
  for (const p of d.panels) {
    if (p.swing) p.obj.rotation.y = p.baseRot + p.swing * dir * e;
    else p.obj.position.copy(p.base).addScaledVector(p.slide, e);
  }
}
