// 階段のローカル座標 ⇔ グリッド座標の変換と、出入口を設けてよい辺。
//
// ローカル（2 × 5 マス）:   v=0 [A0][B0]   A0：上の階の踊り場（下の階では階段下の物入れ＝壁）
//                           v=1 [A1][B1]   A1〜A3：階段（上の階では吹き抜け＋手すり）
//                           v=2 [A2][B2]
//                           v=3 [A3][B3]
//                           v=4 [A4][B4]   A4：上り口
// B 列は両方の階で普通に歩ける通路。

import type { Rect, Stair } from './types';
import { FLOOR_H } from './constants';

export const STAIR_TREADS = 13;
export const STAIR_RISE = FLOOR_H / (STAIR_TREADS + 1);

export function stairDims(o: number): { w: number; h: number } {
  return o % 2 === 0 ? { w: 2, h: 5 } : { w: 5, h: 2 };
}

export function stairRect(x0: number, z0: number, o: number): Rect {
  const d = stairDims(o);
  return { x0, z0, x1: x0 + d.w, z1: z0 + d.h };
}

type S = Pick<Stair, 'rect' | 'o' | 'm'>;

/** ローカル連続座標 → グリッド連続座標 */
export function stairFwd(s: S, fu: number, fv: number): { x: number; z: number } {
  const { x0, z0 } = s.rect;
  switch (s.o) {
    case 0: return { x: x0 + (s.m ? 2 - fu : fu), z: z0 + fv };
    case 2: return { x: x0 + (s.m ? fu : 2 - fu), z: z0 + (5 - fv) };
    case 1: return { x: x0 + (5 - fv), z: z0 + (s.m ? 2 - fu : fu) };
    case 3: return { x: x0 + fv, z: z0 + (s.m ? fu : 2 - fu) };
  }
}

/** グリッド連続座標 → ローカル連続座標 */
export function stairInv(s: S, gx: number, gz: number): { u: number; v: number } {
  const x = gx - s.rect.x0;
  const z = gz - s.rect.z0;
  switch (s.o) {
    case 0: return { u: s.m ? 2 - x : x, v: z };
    case 2: return { u: s.m ? x : 2 - x, v: 5 - z };
    case 1: return { u: s.m ? 2 - z : z, v: 5 - x };
    case 3: return { u: s.m ? z : 2 - z, v: x };
  }
}

export function stairCell(s: S, u: number, v: number): { x: number; z: number } {
  const p = stairFwd(s, u + 0.5, v + 0.5);
  return { x: Math.floor(p.x), z: Math.floor(p.z) };
}

/** ローカル長方形 [u0,u1]×[v0,v1] → グリッド長方形（連続値） */
export function stairLocalRect(s: S, u0: number, v0: number, u1: number, v1: number) {
  const a = stairFwd(s, u0, v0);
  const b = stairFwd(s, u1, v1);
  return { x0: Math.min(a.x, b.x), z0: Math.min(a.z, b.z), x1: Math.max(a.x, b.x), z1: Math.max(a.z, b.z) };
}

export const isHole = (u: number, v: number) => u === 0 && v >= 1 && v <= 3;

const NEI: Record<string, [number, number]> = { top: [0, -1], bottom: [0, 1], left: [-1, 0], right: [1, 0] };

/** 出入口を設けてよい辺（[マス, 隣のマス]） */
export function stairAllowedEdges(s: S, upper: boolean): [number, number, number, number][] {
  const list: [number, number, keyof typeof NEI][] = [];
  for (let v = 0; v < 5; v++) list.push([1, v, 'right']);
  list.push([1, 0, 'top'], [1, 4, 'bottom'], [0, 4, 'bottom'], [0, 4, 'left']);
  if (upper) list.push([0, 0, 'top'], [0, 0, 'left']);
  return list.map(([u, v, side]) => {
    const c = stairCell(s, u, v);
    const [du, dv] = NEI[side];
    const n = stairCell(s, u + du, v + dv);
    return [c.x, c.z, n.x, n.z];
  });
}
