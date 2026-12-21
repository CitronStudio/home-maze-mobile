// 間取り（ゲームロジック層）の型定義。描画からは独立している。
// 座標：グリッド 1 マス = 半間（0.91 m）。x = 東、z = 南（北 = -z）。階は 1 始まり。

export type Difficulty = 'easy' | 'normal' | 'hard';
export type Side = 'N' | 'E' | 'S' | 'W';
export type Style = 'wa' | 'yo' | 'kitchen' | 'wet' | 'hall';

export type RoomKind =
  | 'rouka' | 'kaidan' | 'genkan' | 'ima' | 'daidokoro' | 'washitsu' | 'kyakuma' | 'butsuma'
  | 'shinshitsu' | 'kodomo' | 'youshitsu' | 'ousetsu' | 'shosai' | 'furo' | 'senmen' | 'toilet' | 'nando';

export type FurnitureKind =
  | 'chabudai' | 'zataku' | 'zabuton' | 'tv' | 'tansu' | 'kakejiku'
  | 'counter' | 'fridge' | 'diningTable' | 'chair' | 'deskChair'
  | 'bathtub' | 'bathStool' | 'toilet' | 'senmenDai' | 'washer'
  | 'bed' | 'desk' | 'bookshelf' | 'sofa' | 'lowTable' | 'piano' | 'plant'
  | 'getabako' | 'umbrellaStand' | 'phoneTable' | 'futon' | 'cardboard' | 'senpuki' | 'trunk' | 'andon';

/** グリッド上の長方形 [x0, x1) × [z0, z1) */
export interface Rect {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
}

export interface FurnitureItem {
  kind: FurnitureKind;
  /** 中心（m、ワールド座標の水平位置） */
  x: number;
  z: number;
  rot: 0 | 90 | 180 | 270;
}

export interface Room {
  id: number;
  floor: number;
  rect: Rect;
  kind: RoomKind;
  style: Style;
  name: string;
  stairId: number | null;
  /** 洋室の壁紙・カーテンの色違い */
  variant: number;
  furniture: FurnitureItem[];
}

/** open = 廊下どうしの分岐（戸のない開口） */
export type DoorKind = 'hinged' | 'fusuma' | 'exit' | 'open';

/**
 * 出入口。部屋 a から見て side 側の壁にある。
 * N/S の壁は横線 z = line 上の x ∈ [along, along + span)、E/W は縦線 x = line 上の z ∈ [along, along + span)。
 */
export interface Door {
  id: number;
  floor: number;
  a: number;
  /** 反対側の部屋。玄関の戸は -1（屋外） */
  b: number;
  side: Side;
  line: number;
  along: number;
  span: 1 | 2;
  kind: DoorKind;
  /** 開き戸が開く側の部屋 */
  swingInto: number;
  /** 蝶番が along の小さい側にあるか */
  hingeLow: boolean;
}

export interface WindowSlot {
  id: number;
  floor: number;
  room: number;
  side: Side;
  line: number;
  along: number;
  sill: number;
  height: number;
}

/**
 * 階段。下の階 lower と上の階 lower+1 で同じ長方形を占める。
 * ローカル座標 (u, v)：u = 0 が階段の列（A）、u = 1 が通路の列（B）。v = 0 が上り切った側。
 */
export interface Stair {
  id: number;
  lower: number;
  rect: Rect;
  /** 上る向き 0:北 1:東 2:南 3:西 */
  o: 0 | 1 | 2 | 3;
  /** 左右反転 */
  m: boolean;
  lowerRoom: number;
  upperRoom: number;
}

export interface House {
  seed: string;
  difficulty: Difficulty;
  attempt: number;
  W: number;
  H: number;
  floors: number;
  rooms: Room[];
  doors: Door[];
  windows: WindowSlot[];
  stairs: Stair[];
  /** 階ごとの各マスの部屋 id（-1 = 屋外・吹き抜けの空き） */
  cells: number[][];
  startRoom: number;
  genkanRoom: number;
  exitDoor: number;
  start: { x: number; z: number; yaw: number };
}
