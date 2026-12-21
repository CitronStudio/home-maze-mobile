// 家具の外形（rot=0 で w = x 方向、d = z 方向、正面 = +z）。見た目は render/furnitureMeshes.ts

import type { FurnitureItem, FurnitureKind } from './types';

export interface FurnitureSpec {
  w: number;
  d: number;
  h: number;
  collide: boolean;
}

export const CATALOG: Record<FurnitureKind, FurnitureSpec> = {
  chabudai: { w: 0.9, d: 0.9, h: 0.33, collide: true },
  zataku: { w: 1.0, d: 0.6, h: 0.35, collide: true },
  zabuton: { w: 0.5, d: 0.5, h: 0.08, collide: false },
  tv: { w: 0.75, d: 0.45, h: 0.95, collide: true },
  tansu: { w: 0.9, d: 0.45, h: 1.2, collide: true },
  kakejiku: { w: 0.45, d: 0.04, h: 1.3, collide: false },
  counter: { w: 1.8, d: 0.6, h: 0.85, collide: true },
  fridge: { w: 0.65, d: 0.65, h: 1.65, collide: true },
  diningTable: { w: 1.1, d: 0.75, h: 0.72, collide: true },
  chair: { w: 0.42, d: 0.42, h: 0.85, collide: true },
  deskChair: { w: 0.48, d: 0.48, h: 0.9, collide: true },
  bathtub: { w: 0.75, d: 1.3, h: 0.6, collide: true },
  bathStool: { w: 0.3, d: 0.3, h: 0.25, collide: false },
  toilet: { w: 0.4, d: 0.65, h: 0.75, collide: true },
  senmenDai: { w: 0.75, d: 0.5, h: 1.7, collide: true },
  washer: { w: 0.6, d: 0.6, h: 0.95, collide: true },
  bed: { w: 1.0, d: 1.95, h: 0.5, collide: true },
  desk: { w: 1.0, d: 0.55, h: 0.72, collide: true },
  bookshelf: { w: 0.8, d: 0.3, h: 1.6, collide: true },
  sofa: { w: 1.6, d: 0.75, h: 0.8, collide: true },
  lowTable: { w: 0.9, d: 0.5, h: 0.4, collide: true },
  piano: { w: 1.4, d: 0.6, h: 1.25, collide: true },
  plant: { w: 0.35, d: 0.35, h: 0.9, collide: true },
  getabako: { w: 1.1, d: 0.35, h: 0.9, collide: true },
  umbrellaStand: { w: 0.25, d: 0.25, h: 0.5, collide: true },
  phoneTable: { w: 0.5, d: 0.35, h: 0.75, collide: true },
  futon: { w: 1.0, d: 1.95, h: 0.12, collide: false },
  cardboard: { w: 0.5, d: 0.45, h: 0.45, collide: true },
  senpuki: { w: 0.35, d: 0.35, h: 1.0, collide: true },
  trunk: { w: 0.75, d: 0.45, h: 0.45, collide: true },
  andon: { w: 0.3, d: 0.3, h: 0.7, collide: true },
};

export interface Footprint {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  h: number;
}

export function footprint(f: Pick<FurnitureItem, 'kind' | 'x' | 'z' | 'rot'>): Footprint {
  const s = CATALOG[f.kind];
  const swap = f.rot === 90 || f.rot === 270;
  const w = swap ? s.d : s.w;
  const d = swap ? s.w : s.d;
  return { minX: f.x - w / 2, maxX: f.x + w / 2, minZ: f.z - d / 2, maxZ: f.z + d / 2, h: s.h };
}
