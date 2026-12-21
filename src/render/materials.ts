// 共有マテリアル。ver.3 は物理ベース（MeshStandardMaterial）で、床のツヤ・壁の凹凸・金属の映り込みを出す。

import * as THREE from 'three';
import type { Room } from '../world/types';
import {
  blockPbr, ceilBoardPbr, ceilPaintPbr, domaPbr, exteriorPbr, grassPbr, gravelPbr, plasterPbr, roofPbr, tilePbr, trimPbr,
  woodFloorPbr, type PbrSet,
} from './pbr';

const cache = new Map<string, THREE.Material>();

function get<T extends THREE.Material>(key: string, make: () => T): T {
  let m = cache.get(key) as T | undefined;
  if (!m) {
    m = make();
    cache.set(key, m);
  }
  return m;
}

/** ver.2 の輪郭線用のずらし。ver.3 は輪郭線を描かないので空 */
export const OFFSET = {} as const;

export type MatOpts = THREE.MeshStandardMaterialParameters;

/** 色テクスチャ 1 枚の素材 */
export const tex = (key: string, map: THREE.Texture, opts: MatOpts = {}) =>
  get(`t-${key}-${JSON.stringify(opts)}`, () => new THREE.MeshStandardMaterial({ map, roughness: 0.75, metalness: 0, ...opts }));

/** 単色の素材（roughness / metalness を opts で） */
export const color = (c: number, opts: MatOpts = {}) =>
  get(`c${c}-${JSON.stringify(opts)}`, () => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, metalness: 0, ...opts }));

/** 色・凹凸・粗さの 3 枚がそろった素材 */
export const pbr = (key: string, set: PbrSet, opts: MatOpts & { normal?: number } = {}) => {
  const { normal = 1, ...rest } = opts;
  return get(`p-${key}-${JSON.stringify(opts)}`, () => new THREE.MeshStandardMaterial({
    map: set.map, normalMap: set.normalMap, roughnessMap: set.roughnessMap,
    normalScale: new THREE.Vector2(normal, normal), roughness: 1, metalness: 0, ...rest,
  }));
};

/** 金属（ステンレス・真鍮・アルミなど） */
export const metal = (c: number, roughness = 0.3) => color(c, { metalness: 1, roughness });

/** テクスチャ 1 枚が何 m か（ワールド UV 用） */
export interface Surf {
  mat: THREE.Material;
  uv: { x: number; y: number };
}

/** 造作材（柱・長押・幅木・枠）の濃い茶の木 */
export const trimMat = () => pbr('trim', trimPbr(), { normal: 0.6 });
/** 少し明るい造作材（和室の柱・長押） */
export const trimWaMat = () => pbr('trimWa', trimPbr('trimWa', '#7a5234'), { normal: 0.6 });

export const PILLAR = 0x6b4630;
export const FRAME = 0x5a3a26;
export const LINE = 0x4b3a2a;

const floorWood = () => pbr('floorWood', woodFloorPbr(), { normal: 1 });

export function floorSurf(room: Room): Surf {
  switch (room.style) {
    case 'wa': return { mat: floorWood(), uv: { x: 1.2, y: 1.2 } };
    case 'wet': return { mat: pbr('tileFloor', tilePbr('wetFloor', 8, '#c8d3d6', null, '#8d989b', { rough: 0.35 })), uv: { x: 1.2, y: 1.2 } };
    case 'kitchen': return { mat: pbr('kitchenFloor', tilePbr('kitchenFloor', 4, '#e9e7e2', '#26272a', '#55565a', { marble: true, rough: 0.18 })), uv: { x: 1.2, y: 1.2 } };
    default:
      if (room.kind === 'genkan') return { mat: pbr('doma', domaPbr()), uv: { x: 1.2, y: 1.2 } };
      return { mat: floorWood(), uv: { x: 1.2, y: 1.2 } };
  }
}

const YO_WALL: [string, 'none' | 'dots' | 'stripe' | 'weave'][] = [
  ['#cfc3aa', 'weave'], ['#c4c6c4', 'stripe'], ['#cdbfb4', 'dots'], ['#c6c8b6', 'weave'],
];

export function wallSurf(room: Room): Surf {
  switch (room.style) {
    case 'yo': {
      const [c, p] = YO_WALL[room.variant % YO_WALL.length];
      return { mat: pbr(`yoWall${room.variant % 4}`, plasterPbr(`yo${room.variant % 4}`, c, { pattern: p, speck: 18 }), { normal: 0.5 }), uv: { x: 1.6, y: 1.6 } };
    }
    case 'wet': return { mat: pbr('tileWall', tilePbr('wetWall', 12, '#d3dbdd', null, '#9aa6a9', { rough: 0.2 })), uv: { x: 1.5, y: 1.5 } };
    case 'kitchen': return { mat: pbr('kitchenWall', tilePbr('kitchenWall', 12, '#cdcfd0', null, '#8f9294', { rough: 0.25 })), uv: { x: 1.2, y: 1.2 } };
    default: return { mat: pbr('waWall', plasterPbr('wa', '#c9b998', { speck: 22, sand: 1.3 }), { normal: 0.55 }), uv: { x: 1.6, y: 1.6 } };
  }
}

export function ceilSurf(room: Room): Surf {
  return room.style === 'wa' || room.style === 'hall'
    ? { mat: pbr('ceilWa', ceilBoardPbr(), { normal: 0.6 }), uv: { x: 1.8, y: 1.8 } }
    : { mat: pbr('ceilYo', ceilPaintPbr(), { normal: 0.4 }), uv: { x: 1.6, y: 1.6 } };
}

export const exteriorSurf = (): Surf => ({ mat: pbr('exterior', exteriorPbr(), { normal: 0.7 }), uv: { x: 2, y: 2 } });
export const roofSurf = (): Surf => ({ mat: pbr('roof', roofPbr()), uv: { x: 1, y: 1 } });
export const grassSurf = (): Surf => ({ mat: pbr('grass', grassPbr(), { normal: 0.8 }), uv: { x: 3, y: 3 } });
export const gravelSurf = (): Surf => ({ mat: pbr('gravel', gravelPbr()), uv: { x: 1.2, y: 1.2 } });
export const blockSurf = (): Surf => ({ mat: pbr('block', blockPbr()), uv: { x: 1.6, y: 1.6 } });

/** 窓ガラス：わずかに青く、空や部屋が映り込む */
export const glassMat = () =>
  get('glass', () => new THREE.MeshStandardMaterial({
    color: 0xd8ecf4, transparent: true, opacity: 0.16, roughness: 0.04, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide,
  }));

export const lineMat = () => get('line', () => new THREE.LineBasicMaterial({ color: LINE, transparent: true, opacity: 0.55 }));
