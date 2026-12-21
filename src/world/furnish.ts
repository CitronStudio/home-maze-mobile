// 家具の自動配置。出入口の前と窓の前をふさがず、部屋の中で全出入口どうしが歩いてつながることを保証する。

import { CATALOG, footprint } from './catalog';
import { PLAYER_R, SIDE_VEC, U, WALL_T } from './constants';
import type { Rng } from './rng';
import type { Door, FurnitureItem, FurnitureKind, House, Room, Side, WindowSlot } from './types';

const OPP: Record<Side, Side> = { N: 'S', S: 'N', E: 'W', W: 'E' };

export interface Box2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** 壁の内側の床面（m） */
export function interior(room: Room): Box2 {
  const r = room.rect;
  return { minX: r.x0 * U + WALL_T / 2, maxX: r.x1 * U - WALL_T / 2, minZ: r.z0 * U + WALL_T / 2, maxZ: r.z1 * U - WALL_T / 2 };
}

/** 部屋 r から見た、開口部のある壁の向き（部屋の外向き） */
export function sideFor(d: Door | WindowSlot, r: number): Side {
  if ('a' in d) return d.a === r ? d.side : OPP[d.side];
  return d.side;
}

/** 開口部の中心（m）と壁沿いの範囲 */
export function openingSpan(d: { side: Side; line: number; along: number }, span: number) {
  const s0 = d.along * U, s1 = (d.along + span) * U;
  const horiz = d.side === 'N' || d.side === 'S';
  const line = d.line * U;
  return { horiz, s0, s1, line, cx: horiz ? (s0 + s1) / 2 : line, cz: horiz ? line : (s0 + s1) / 2 };
}

/** 出入口の前（部屋の内側 depth m）の矩形 */
export function frontZone(d: { side: Side; line: number; along: number }, span: number, side: Side, depth: number, pad = 0.1): Box2 {
  const o = openingSpan(d, span);
  const n = SIDE_VEC[side];
  if (o.horiz) {
    const z1 = o.line - n.z * depth;
    return { minX: o.s0 - pad, maxX: o.s1 + pad, minZ: Math.min(o.line, z1), maxZ: Math.max(o.line, z1) };
  }
  const x1 = o.line - n.x * depth;
  return { minX: Math.min(o.line, x1), maxX: Math.max(o.line, x1), minZ: o.s0 - pad, maxZ: o.s1 + pad };
}

export function roomDoors(house: House, room: Room): Door[] {
  return house.doors.filter((d) => d.floor === room.floor && (d.a === room.id || d.b === room.id));
}

export function roomWindows(house: House, room: Room): WindowSlot[] {
  return house.windows.filter((w) => w.room === room.id);
}

/** 出入口から部屋に少し入った地点 */
export function entryPoint(d: Door, r: number): { x: number; z: number } {
  const side = sideFor(d, r);
  const o = openingSpan(d, d.span);
  const n = SIDE_VEC[side];
  return { x: o.cx - n.x * 0.4, z: o.cz - n.z * 0.4 };
}

const overlap = (a: Box2, b: Box2, pad = 0) =>
  a.minX < b.maxX + pad && a.maxX > b.minX - pad && a.minZ < b.maxZ + pad && a.maxZ > b.minZ - pad;

/** 部屋の中で、全出入口が互いに歩いて行き来できるか（家具・プレイヤー半径を考慮） */
export function roomWalkable(house: House, room: Room, items: FurnitureItem[] = room.furniture): boolean {
  const doors = roomDoors(house, room);
  if (doors.length <= 1 && items.length === 0) return true;
  const box = interior(room);
  const res = 0.08;
  const nx = Math.max(1, Math.round((box.maxX - box.minX) / res));
  const nz = Math.max(1, Math.round((box.maxZ - box.minZ) / res));
  const R = PLAYER_R + 0.01;
  const solids = items.filter((f) => CATALOG[f.kind].collide).map((f) => footprint(f));
  const free = new Uint8Array(nx * nz);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x = box.minX + (i + 0.5) * ((box.maxX - box.minX) / nx);
      const z = box.minZ + (j + 0.5) * ((box.maxZ - box.minZ) / nz);
      let ok = true;
      for (const s of solids) {
        const cx = Math.max(s.minX, Math.min(x, s.maxX));
        const cz = Math.max(s.minZ, Math.min(z, s.maxZ));
        if ((x - cx) ** 2 + (z - cz) ** 2 < R * R) { ok = false; break; }
      }
      free[i * nz + j] = ok ? 1 : 0;
    }
  }
  const cellOf = (p: { x: number; z: number }) => {
    const i = Math.max(0, Math.min(nx - 1, Math.floor(((p.x - box.minX) / (box.maxX - box.minX)) * nx)));
    const j = Math.max(0, Math.min(nz - 1, Math.floor(((p.z - box.minZ) / (box.maxZ - box.minZ)) * nz)));
    return i * nz + j;
  };
  const points = doors.map((d) => cellOf(entryPoint(d, room.id)));
  if (points.some((p) => !free[p])) return false;
  if (points.length <= 1) return true;
  const seen = new Uint8Array(nx * nz);
  const q = [points[0]];
  seen[points[0]] = 1;
  while (q.length) {
    const c = q.pop()!;
    const i = Math.floor(c / nz), j = c % nz;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= nz) continue;
      const k = a * nz + b;
      if (seen[k] || !free[k]) continue;
      seen[k] = 1;
      q.push(k);
    }
  }
  return points.every((p) => seen[p]);
}

/** 家具が出入口・窓の前をふさいでいないか */
export function furnitureBlocks(house: House, room: Room, f: FurnitureItem): boolean {
  const fp = footprint(f);
  const box = interior(room);
  if (fp.minX < box.minX - 1e-6 || fp.maxX > box.maxX + 1e-6 || fp.minZ < box.minZ - 1e-6 || fp.maxZ > box.maxZ + 1e-6) return true;
  if (!CATALOG[f.kind].collide && fp.h < 0.2) return false;
  for (const d of roomDoors(house, room)) {
    if (overlap(fp, frontZone(d, d.span, sideFor(d, room.id), 1.0, 0.12))) return true;
  }
  for (const w of roomWindows(house, room)) {
    if (fp.h > w.sill - 0.05 && overlap(fp, frontZone(w, 1, w.side, 0.35, 0))) return true;
  }
  return false;
}

type Plan = { kind: FurnitureKind; place: 'wall' | 'center'; chance?: number; with?: FurnitureKind[] };

const PLANS: Partial<Record<Room['kind'], Plan[]>> = {
  ima: [
    { kind: 'chabudai', place: 'center', with: ['zabuton', 'zabuton', 'zabuton'] },
    { kind: 'tv', place: 'wall' },
    { kind: 'tansu', place: 'wall' },
    { kind: 'plant', place: 'wall', chance: 0.5 },
  ],
  washitsu: [
    { kind: 'chabudai', place: 'center', chance: 0.5, with: ['zabuton', 'zabuton'] },
    { kind: 'tansu', place: 'wall', chance: 0.7 },
    { kind: 'kakejiku', place: 'wall', chance: 0.4 },
    { kind: 'andon', place: 'wall', chance: 0.3 },
  ],
  kyakuma: [
    { kind: 'zataku', place: 'center', with: ['zabuton', 'zabuton'] },
    { kind: 'kakejiku', place: 'wall' },
    { kind: 'plant', place: 'wall', chance: 0.4 },
  ],
  butsuma: [
    { kind: 'zabuton', place: 'center' },
    { kind: 'tansu', place: 'wall', chance: 0.5 },
  ],
  shinshitsu: [
    { kind: 'futon', place: 'center' },
    { kind: 'tansu', place: 'wall' },
    { kind: 'andon', place: 'wall', chance: 0.7 },
  ],
  kodomo: [
    { kind: 'desk', place: 'wall', with: ['deskChair'] },
    { kind: 'bookshelf', place: 'wall' },
    { kind: 'zabuton', place: 'center', with: ['zabuton'] },
  ],
  youshitsu: [
    { kind: 'bed', place: 'wall', chance: 0.6 },
    { kind: 'bookshelf', place: 'wall' },
    { kind: 'desk', place: 'wall', chance: 0.5, with: ['deskChair'] },
    { kind: 'plant', place: 'wall', chance: 0.5 },
  ],
  ousetsu: [
    { kind: 'sofa', place: 'wall' },
    { kind: 'lowTable', place: 'center' },
    { kind: 'piano', place: 'wall', chance: 0.6 },
    { kind: 'plant', place: 'wall' },
  ],
  shosai: [
    { kind: 'desk', place: 'wall', with: ['deskChair'] },
    { kind: 'bookshelf', place: 'wall' },
    { kind: 'bookshelf', place: 'wall' },
  ],
  daidokoro: [
    { kind: 'counter', place: 'wall' },
    { kind: 'fridge', place: 'wall' },
    { kind: 'diningTable', place: 'center', with: ['chair', 'chair'] },
  ],
  furo: [
    { kind: 'bathtub', place: 'wall' },
    { kind: 'bathStool', place: 'wall' },
  ],
  senmen: [
    { kind: 'senmenDai', place: 'wall' },
    { kind: 'washer', place: 'wall', chance: 0.8 },
  ],
  toilet: [{ kind: 'toilet', place: 'wall' }],
  nando: [
    { kind: 'cardboard', place: 'wall' },
    { kind: 'cardboard', place: 'wall' },
    { kind: 'trunk', place: 'wall', chance: 0.6 },
    { kind: 'senpuki', place: 'wall', chance: 0.5 },
  ],
  genkan: [
    { kind: 'getabako', place: 'wall' },
    { kind: 'umbrellaStand', place: 'wall' },
  ],
  rouka: [
    { kind: 'phoneTable', place: 'wall', chance: 0.25 },
    { kind: 'plant', place: 'wall', chance: 0.2 },
  ],
};

const ROT_FOR_WALL: Record<Side, FurnitureItem['rot']> = { N: 0, S: 180, W: 90, E: 270 };

export function furnishRoom(house: House, room: Room, rng: Rng): FurnitureItem[] {
  const plans = PLANS[room.kind];
  const items: FurnitureItem[] = [];
  if (!plans || room.kind === 'kaidan') return items;
  // 幅 1 マスの廊下には何も置かない（通路が人の幅より狭くなるため）
  if (room.kind === 'rouka' && Math.min(room.rect.x1 - room.rect.x0, room.rect.z1 - room.rect.z0) < 2) return items;
  const box = interior(room);
  const fits = (cand: FurnitureItem[]) => {
    for (const c of cand) {
      if (furnitureBlocks(house, room, c)) return false;
      const fp = footprint(c);
      for (const o of items) {
        if (!CATALOG[o.kind].collide && !CATALOG[c.kind].collide) continue;
        if (overlap(fp, footprint(o), 0.04)) return false;
      }
    }
    return roomWalkable(house, room, [...items, ...cand]);
  };

  for (const plan of plans) {
    if (plan.chance !== undefined && !rng.chance(plan.chance)) continue;
    const spec = CATALOG[plan.kind];
    for (let attempt = 0; attempt < 24; attempt++) {
      let main: FurnitureItem;
      if (plan.place === 'center') {
        const jx = (rng.next() - 0.5) * 0.3, jz = (rng.next() - 0.5) * 0.3;
        const rot: FurnitureItem['rot'] = (box.maxX - box.minX) >= (box.maxZ - box.minZ) ? (spec.w >= spec.d ? 0 : 90) : (spec.w >= spec.d ? 90 : 0);
        main = { kind: plan.kind, x: (box.minX + box.maxX) / 2 + jx, z: (box.minZ + box.maxZ) / 2 + jz, rot };
      } else {
        const side = rng.pick(['N', 'E', 'S', 'W'] as Side[]);
        const rot = ROT_FOR_WALL[side];
        const swap = rot === 90 || rot === 270;
        const w = swap ? spec.d : spec.w, d = swap ? spec.w : spec.d;
        const gap = plan.kind === 'kakejiku' ? 0.005 : 0.02;
        let x: number, z: number;
        if (side === 'N' || side === 'S') {
          x = box.minX + w / 2 + rng.next() * Math.max(0, box.maxX - box.minX - w);
          z = side === 'N' ? box.minZ + d / 2 + gap : box.maxZ - d / 2 - gap;
        } else {
          z = box.minZ + d / 2 + rng.next() * Math.max(0, box.maxZ - box.minZ - d);
          x = side === 'W' ? box.minX + w / 2 + gap : box.maxX - w / 2 - gap;
        }
        main = { kind: plan.kind, x, z, rot };
      }
      const extras = companions(main, plan.with ?? []);
      if (fits([main, ...extras])) {
        items.push(main, ...extras);
        break;
      }
    }
  }
  return items;
}

/** 付属品（机の椅子、卓の座布団など）を本体の周りに置く */
function companions(main: FurnitureItem, kinds: FurnitureKind[]): FurnitureItem[] {
  const out: FurnitureItem[] = [];
  const a = (main.rot * Math.PI) / 180;
  const fx = Math.sin(a), fz = Math.cos(a); // 正面方向
  const rx = Math.cos(a), rz = -Math.sin(a);
  const spec = CATALOG[main.kind];
  kinds.forEach((k, i) => {
    let ox = 0, oz = 0;
    let rot: FurnitureItem['rot'] = ((main.rot + 180) % 360) as FurnitureItem['rot'];
    if (main.kind === 'desk') {
      const off = spec.d / 2 + 0.27;
      ox = fx * off; oz = fz * off;
    } else if (main.kind === 'diningTable') {
      const off = spec.d / 2 + 0.22;
      const lat = (i === 0 ? -0.28 : 0.28);
      ox = fx * off + rx * lat; oz = fz * off + rz * lat;
    } else {
      // 卓の周り：前・後・右
      const dirs = [[0, 1], [0, -1], [1, 0], [-1, 0]];
      const [p, q] = dirs[i % 4];
      const off = (q !== 0 ? spec.d : spec.w) / 2 + 0.3;
      ox = (rx * p + fx * q) * off; oz = (rz * p + fz * q) * off;
      rot = main.rot;
    }
    out.push({ kind: k, x: main.x + ox, z: main.z + oz, rot });
  });
  return out;
}
