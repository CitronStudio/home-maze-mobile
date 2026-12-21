// 生成した家の検証（生成時とテストの両方で使う）

import { PARAMS, roomDistances } from './layout';
import { CATALOG, footprint } from './catalog';
import { furnitureBlocks, roomWalkable } from './furnish';
import type { House } from './types';

export interface Validation {
  ok: boolean;
  reasons: string[];
}

export function validateHouse(h: House): Validation {
  const reasons: string[] = [];
  const { W, H } = h;
  const cellAt = (f: number, x: number, z: number) => (x < 0 || z < 0 || x >= W || z >= H ? -1 : h.cells[f - 1][z * W + x]);

  // 部屋とマスの対応
  for (const r of h.rooms) {
    for (let x = r.rect.x0; x < r.rect.x1; x++) for (let z = r.rect.z0; z < r.rect.z1; z++) {
      if (cellAt(r.floor, x, z) !== r.id) reasons.push(`部屋 ${r.id} のマス不一致`);
      if (r.floor > 1 && cellAt(r.floor - 1, x, z) < 0) reasons.push(`部屋 ${r.id} が宙に浮いている`);
    }
  }
  // 階段は上下で同じ位置
  for (const s of h.stairs) {
    const lo = h.rooms[s.lowerRoom], up = h.rooms[s.upperRoom];
    if (!lo || !up || lo.floor !== s.lower || up.floor !== s.lower + 1) reasons.push(`階段 ${s.id} の階が不正`);
    else if (JSON.stringify(lo.rect) !== JSON.stringify(s.rect) || JSON.stringify(up.rect) !== JSON.stringify(s.rect)) reasons.push(`階段 ${s.id} の位置ずれ`);
  }
  // 出入口が本当に 2 部屋の境目にある
  for (const d of h.doors) {
    for (let k = 0; k < d.span; k++) {
      let c: [number, number], n: [number, number];
      const a = d.along + k;
      switch (d.side) {
        case 'N': c = [a, d.line]; n = [a, d.line - 1]; break;
        case 'S': c = [a, d.line - 1]; n = [a, d.line]; break;
        case 'E': c = [d.line - 1, a]; n = [d.line, a]; break;
        case 'W': c = [d.line, a]; n = [d.line - 1, a]; break;
      }
      if (cellAt(d.floor, c[0], c[1]) !== d.a) reasons.push(`出入口 ${d.id} の部屋 a 不一致`);
      if (cellAt(d.floor, n[0], n[1]) !== d.b) reasons.push(`出入口 ${d.id} の部屋 b 不一致`);
    }
  }
  const exit = h.doors[h.exitDoor];
  if (!exit || exit.kind !== 'exit' || exit.a !== h.genkanRoom || exit.floor !== 1) reasons.push('玄関の戸が不正');

  // どの部屋にもスタートから行ける
  const dist = roomDistances(h.doors, h.stairs, h.startRoom);
  for (const r of h.rooms) if (!dist.has(r.id)) reasons.push(`部屋 ${r.id}（${r.name}）に行けない`);
  const gd = dist.get(h.genkanRoom);
  if (gd === undefined || gd < PARAMS[h.difficulty].minDist) reasons.push(`玄関が近すぎる (${gd})`);

  // 家具
  for (const r of h.rooms) {
    for (const f of r.furniture) {
      if (furnitureBlocks(h, r, f)) reasons.push(`${r.name}${r.id} の ${f.kind} が出入口・窓をふさぐ`);
    }
    const solids = r.furniture.filter((f) => CATALOG[f.kind].collide).map(footprint);
    for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
      const a = solids[i], b = solids[j];
      if (a.minX < b.maxX && a.maxX > b.minX && a.minZ < b.maxZ && a.maxZ > b.minZ) reasons.push(`${r.name}${r.id} の家具が重なる`);
    }
    if (!roomWalkable(h, r)) reasons.push(`${r.name}${r.id} の中で出入口どうしがつながらない`);
  }
  return { ok: reasons.length === 0, reasons };
}
