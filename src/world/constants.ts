// 寸法（m）。ver.3 は廊下の窮屈さを減らすため、1 マスを半間（910 mm）より少し広い 1.1 m にしている。

import type { RoomKind, Side, Style } from './types';

export const U = 1.1;
export const FLOOR_H = 2.7;
export const CEIL_H = 2.4;
export const WALL_T = 0.1;
export const DOOR_H = 1.8;
export const PLAYER_R = 0.25;
/** 地面の高さ（1 階の床は 0） */
export const GROUND_Y = -0.45;

export const SIDES: Side[] = ['N', 'E', 'S', 'W'];
export const SIDE_VEC: Record<Side, { x: number; z: number }> = {
  N: { x: 0, z: -1 },
  E: { x: 1, z: 0 },
  S: { x: 0, z: 1 },
  W: { x: -1, z: 0 },
};

export const KIND_INFO: Record<RoomKind, { name: string; style: Style }> = {
  rouka: { name: '廊下', style: 'hall' },
  kaidan: { name: '階段', style: 'hall' },
  genkan: { name: '玄関', style: 'hall' },
  ima: { name: '居間', style: 'wa' },
  daidokoro: { name: '台所', style: 'kitchen' },
  washitsu: { name: '和室', style: 'wa' },
  kyakuma: { name: '客間', style: 'wa' },
  butsuma: { name: '仏間', style: 'wa' },
  shinshitsu: { name: '寝室', style: 'wa' },
  kodomo: { name: '子供部屋', style: 'wa' },
  youshitsu: { name: '洋室', style: 'yo' },
  ousetsu: { name: '応接間', style: 'yo' },
  shosai: { name: '書斎', style: 'yo' },
  furo: { name: '浴室', style: 'wet' },
  senmen: { name: '洗面所', style: 'wet' },
  toilet: { name: 'トイレ', style: 'wet' },
  nando: { name: '納戸', style: 'hall' },
};

export const floorBase = (floor: number) => (floor - 1) * FLOOR_H;

/** 畳の枚数（1 畳 = 1×2 マス、半畳 = 1 マス） */
export function tatami(w: number, d: number): number {
  return (w * d) / 2;
}
