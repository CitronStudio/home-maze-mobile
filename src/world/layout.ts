// 迷宮のように広がる家の間取りを生成する。
// 1. 階段の位置を先に決める（上下の階で同じ場所）
// 2. 階ごとに長方形を再帰分割（BSP）して部屋と廊下に分ける。一部は中庭・屋外の空きにする
// 3. 隣り合う部屋の間に、迷路（全域木）＋少しの回り道になるよう出入口（ドア・襖）を付ける
// 4. 1 階の外に面した小部屋を玄関に、そこから最も遠い 2 階の部屋をスタート（子供部屋）にする
// 窓は外に面した壁だけ。窓・押入れからは移動できない。

import { Rng, hashString } from './rng';
import { KIND_INFO } from './constants';
import { stairAllowedEdges, stairDims, stairRect } from './stairs';
import { furnishRoom, interior, roomDoors, entryPoint } from './furnish';
import { validateHouse } from './validate';
import type { Difficulty, Door, House, Rect, Room, RoomKind, Side, Stair, WindowSlot } from './types';

export interface Params {
  W: number;
  H: number;
  floors: number;
  /** 階の組ごとの階段の数（[1⇔2階, 2⇔3階]） */
  stairsPerPair: number[];
  /**
   * 上り下りの鎖：各階を扉でつながらない区画に分け、区画どうしを階段だけでつなぐ。
   * 2階(スタート)→A↓1階→B↑2階→C↓1階(玄関) のように、降りて上ってまた降りないと玄関に着かない
   */
  chain: boolean;
  maxSide: number;
  maxArea: number;
  stopChance: number;
  corridorChance: number;
  /** 大きな区画で廊下が入る確率の上乗せ */
  corridorBoost: number;
  /** 廊下を入れる区画の最小の長さ（マス） */
  corridorMin: number;
  voidBorder: number;
  voidInner: number;
  voidUpper: number[];
  loopRate: number;
  hallLoop: number;
  minDist: number;
}

export const PARAMS: Record<Difficulty, Params> = {
  easy: {
    W: 16, H: 13, floors: 2, stairsPerPair: [1], chain: false, maxSide: 5, maxArea: 20, stopChance: 0.35, corridorChance: 0.8, corridorBoost: 0.3, corridorMin: 7,
    voidBorder: 0.2, voidInner: 0.04, voidUpper: [0, 0, 0.2], loopRate: 0.25, hallLoop: 0.7, minDist: 5,
  },
  normal: {
    W: 22, H: 18, floors: 2, stairsPerPair: [3], chain: true, maxSide: 5, maxArea: 20, stopChance: 0.3, corridorChance: 0.85, corridorBoost: 0.3, corridorMin: 7,
    voidBorder: 0.22, voidInner: 0.06, voidUpper: [0, 0, 0.2], loopRate: 0.1, hallLoop: 0.75, minDist: 9,
  },
  hard: {
    W: 28, H: 22, floors: 3, stairsPerPair: [3, 1], chain: true, maxSide: 5, maxArea: 20, stopChance: 0.3, corridorChance: 0.85, corridorBoost: 0.3, corridorMin: 7,
    voidBorder: 0.22, voidInner: 0.07, voidUpper: [0, 0, 0.2, 0.3], loopRate: 0.06, hallLoop: 0.65, minDist: 14,
  },
};

/** 廊下の長さ・多さ（1=短め／改修前、5=長め／現在）。段階ごとに廊下の入りやすさと最小の長さを変える */
export type CorridorLevel = 1 | 2 | 3 | 4 | 5;
export const DEFAULT_CORRIDOR: CorridorLevel = 5;
const CORRIDOR_MULT = [0.4, 0.6, 0.78, 0.9, 1];
const CORRIDOR_BOOST = [0, 0.08, 0.16, 0.24, 0.3];
const CORRIDOR_MIN = [10, 9, 8, 7, 7];

function withCorridor(P: Params, level: CorridorLevel): Params {
  const i = level - 1;
  return { ...P, corridorChance: P.corridorChance * CORRIDOR_MULT[i], corridorBoost: CORRIDOR_BOOST[i], corridorMin: CORRIDOR_MIN[i] };
}

class GenFail extends Error {}

/** 生成の失敗理由の集計（調整用） */
export const genStats: Record<string, number> = {};

export function generateHouse(seed: string, difficulty: Difficulty, corridor: CorridorLevel = DEFAULT_CORRIDOR): House {
  for (let attempt = 0; attempt < 1000; attempt++) {
    const rng = new Rng(hashString(`v2|${seed}|${difficulty}|${attempt}${corridor === DEFAULT_CORRIDOR ? '' : '|c' + corridor}`));
    try {
      const h = build(rng, seed, difficulty, attempt, corridor);
      const v = validateHouse(h);
      if (v.ok) return h;
      for (const r of v.reasons) { const k = 'invalid:' + r.replace(/[0-9]+/g, '#'); genStats[k] = (genStats[k] ?? 0) + 1; }
    } catch (e) {
      if (!(e instanceof GenFail)) throw e;
      genStats[e.message] = (genStats[e.message] ?? 0) + 1;
    }
  }
  throw new Error(`家の生成に失敗しました (seed=${seed})`);
}

// ───────── BSP ─────────

interface Leaf {
  rect: Rect;
  stair: number | null;
  corridor: boolean;
}

const contains = (a: Rect, b: Rect) => b.x0 >= a.x0 && b.x1 <= a.x1 && b.z0 >= a.z0 && b.z1 <= a.z1;
const same = (a: Rect, b: Rect) => a.x0 === b.x0 && a.x1 === b.x1 && a.z0 === b.z0 && a.z1 === b.z1;
const rectsOverlap = (a: Rect, b: Rect, gap = 0) =>
  a.x0 < b.x1 + gap && a.x1 > b.x0 - gap && a.z0 < b.z1 + gap && a.z1 > b.z0 - gap;

function bsp(rect: Rect, fixed: { rect: Rect; id: number }[], rng: Rng, P: Params, out: Leaf[]): void {
  const inside = fixed.filter((f) => contains(rect, f.rect));
  const exact = inside.find((f) => same(f.rect, rect));
  if (exact) { out.push({ rect, stair: exact.id, corridor: false }); return; }
  const w = rect.x1 - rect.x0, h = rect.z1 - rect.z0;
  const must = inside.length > 0 || w > P.maxSide || h > P.maxSide || w * h > P.maxArea;
  if (!must) {
    if (w < 4 && h < 4) { out.push({ rect, stair: null, corridor: false }); return; }
    if (rng.chance(P.stopChance)) { out.push({ rect, stair: null, corridor: false }); return; }
  }

  // 廊下（幅 1 マス）を差し込む
  // 大きな区画ほど廊下が入りやすい（家全体を貫く長い廊下と、そこから枝分かれする廊下ができる）
  const cchance = Math.max(w, h) >= 12 ? Math.min(0.95, P.corridorChance + P.corridorBoost) : P.corridorChance;
  if (Math.max(w, h) >= P.corridorMin && Math.min(w, h) >= 4 && rng.chance(cchance)) {
    const prefVertical = w >= h ? rng.chance(0.75) : rng.chance(0.25);
    for (const vertical of [prefVertical, !prefVertical]) {
      const lo = vertical ? rect.x0 : rect.z0, len = vertical ? w : h;
      if (len < P.corridorMin) continue;
      // 階段の区画を横切らない位置だけ
      const ks: number[] = [];
      for (let k = 2; k <= len - 3; k++) {
        const c = lo + k;
        if (inside.every((f) => (vertical ? f.rect.x1 <= c || f.rect.x0 >= c + 1 : f.rect.z1 <= c || f.rect.z0 >= c + 1))) ks.push(c);
      }
      if (!ks.length) continue;
      const c = rng.pick(ks);
      if (vertical) {
        out.push({ rect: { ...rect, x0: c, x1: c + 1 }, stair: null, corridor: true });
        bsp({ ...rect, x1: c }, fixed, rng, P, out);
        bsp({ ...rect, x0: c + 1 }, fixed, rng, P, out);
      } else {
        out.push({ rect: { ...rect, z0: c, z1: c + 1 }, stair: null, corridor: true });
        bsp({ ...rect, z1: c }, fixed, rng, P, out);
        bsp({ ...rect, z0: c + 1 }, fixed, rng, P, out);
      }
      return;
    }
  }

  type Cand = { axis: 'x' | 'z'; k: number; min: number };
  const cands: Cand[] = [];
  for (let k = rect.x0 + 1; k < rect.x1; k++) {
    if (inside.some((f) => f.rect.x0 < k && k < f.rect.x1)) continue;
    cands.push({ axis: 'x', k, min: Math.min(k - rect.x0, rect.x1 - k) });
  }
  for (let k = rect.z0 + 1; k < rect.z1; k++) {
    if (inside.some((f) => f.rect.z0 < k && k < f.rect.z1)) continue;
    cands.push({ axis: 'z', k, min: Math.min(k - rect.z0, rect.z1 - k) });
  }
  // 部屋はおおむね 3 マス（4.5 畳）以上、たまに 2 マスの小部屋
  const minPart = rng.chance(0.2) ? 2 : 3;
  let pool = cands.filter((c) => c.min >= minPart);
  if (!pool.length) pool = cands.filter((c) => c.min >= 2);
  if (inside.length === 0) {
    const longer: 'x' | 'z' = w >= h ? 'x' : 'z';
    const pref = pool.filter((c) => c.axis === longer);
    if (pref.length && rng.chance(0.8)) pool = pref;
  }
  if (!pool.length && inside.length) pool = cands;
  if (!pool.length) { out.push({ rect, stair: null, corridor: false }); return; }
  const c = rng.pick(pool);
  if (c.axis === 'x') {
    bsp({ ...rect, x1: c.k }, fixed, rng, P, out);
    bsp({ ...rect, x0: c.k }, fixed, rng, P, out);
  } else {
    bsp({ ...rect, z1: c.k }, fixed, rng, P, out);
    bsp({ ...rect, z0: c.k }, fixed, rng, P, out);
  }
}

// ───────── 辺 ─────────

export const edgeKey = (f: number, ax: number, az: number, bx: number, bz: number) =>
  ax < bx || (ax === bx && az < bz) ? `${f}:${ax},${az}|${bx},${bz}` : `${f}:${bx},${bz}|${ax},${az}`;

interface Edge {
  floor: number;
  cx: number;
  cz: number;
  nx: number;
  nz: number;
}

/** マス c から隣 n への辺を、c の部屋から見た Door/Window 用の値に */
export function edgeToSlot(e: { cx: number; cz: number; nx: number; nz: number }): { side: Side; line: number; along: number } {
  if (e.nz === e.cz - 1) return { side: 'N', line: e.cz, along: e.cx };
  if (e.nz === e.cz + 1) return { side: 'S', line: e.cz + 1, along: e.cx };
  if (e.nx === e.cx + 1) return { side: 'E', line: e.cx + 1, along: e.cz };
  return { side: 'W', line: e.cx, along: e.cz };
}

// ───────── 本体 ─────────

function build(rng: Rng, seed: string, difficulty: Difficulty, attempt: number, corridor: CorridorLevel): House {
  const P = withCorridor(PARAMS[difficulty], corridor);
  const { W, H, floors } = P;

  // 1. 階段
  const stairs: Stair[] = [];
  for (let f = 1; f < floors; f++) {
    for (let k = 0; k < P.stairsPerPair[f - 1]; k++) {
      let placed = false;
      for (let t = 0; t < 200 && !placed; t++) {
        const o = rng.int(4) as Stair['o'];
        const d = stairDims(o);
        const x0 = 1 + rng.int(W - d.w - 1);
        const z0 = 1 + rng.int(H - d.h - 1);
        const rect = stairRect(x0, z0, o);
        if (stairs.some((s) => rectsOverlap(s.rect, rect, 2))) continue;
        stairs.push({ id: stairs.length, lower: f, rect, o, m: rng.chance(0.5), lowerRoom: -1, upperRoom: -1 });
        placed = true;
      }
      if (!placed) throw new GenFail('stair-place');
    }
  }

  // 2. 階ごとの分割
  type Cand = { floor: number; rect: Rect; stair: number | null; corridor: boolean; alive: boolean };
  const cands: Cand[] = [];
  const cellCand: number[][] = [];
  for (let f = 1; f <= floors; f++) {
    const fixed = stairs.filter((s) => s.lower === f || s.lower === f - 1).map((s) => ({ rect: s.rect, id: s.id }));
    const leaves: Leaf[] = [];
    bsp({ x0: 0, z0: 0, x1: W, z1: H }, fixed, rng, P, leaves);
    const grid = new Array(W * H).fill(-1);
    for (const l of leaves) {
      const w = l.rect.x1 - l.rect.x0, h = l.rect.z1 - l.rect.z0;
      const border = l.rect.x0 === 0 || l.rect.z0 === 0 || l.rect.x1 === W || l.rect.z1 === H;
      let alive = true;
      // 上の階の階段が真上に載る区画は、坪庭・吹き抜けにしない（階段が宙に浮くのを防ぐ）
      // 2 階より上では、階段の出入口に面した区画も空けない（階段が孤立するのを防ぐ）
      const inLeaf = (x: number, z: number) => x >= l.rect.x0 && x < l.rect.x1 && z >= l.rect.z0 && z < l.rect.z1;
      const holdsStair = stairs.some((s) => s.lower > f && rectsOverlap(s.rect, l.rect)) ||
        (f > 1 && stairs.some((s) => s.lower + 1 === f && stairAllowedEdges(s, true).some(([, , c, d]) => inLeaf(c, d))));
      if (l.stair === null) {
        // 分割の余りでできた細切れ（幅 1・長さ 3 以下）は廊下にせず坪庭（空き）にする
        if (w * h <= 1 || (Math.min(w, h) === 1 && Math.max(w, h) <= 3 && !l.corridor)) alive = false;
        else if (holdsStair) alive = true;
        else if (f === 1 && !l.corridor && rng.chance(border ? P.voidBorder : P.voidInner)) alive = false;
        else if (f > 1 && rng.chance(P.voidUpper[f] ?? 0.3)) alive = false;
      }
      const id = cands.length;
      cands.push({ floor: f, rect: l.rect, stair: l.stair, corridor: l.corridor || (Math.min(w, h) === 1), alive });
      for (let x = l.rect.x0; x < l.rect.x1; x++) for (let z = l.rect.z0; z < l.rect.z1; z++) grid[z * W + x] = id;
    }
    cellCand.push(grid);
  }

  // 階段の部屋の、出入口を付けてよい辺
  const allowed = new Map<number, Set<string>>();
  for (const s of stairs) {
    for (const [f, upper] of [[s.lower, false], [s.lower + 1, true]] as [number, boolean][]) {
      const cid = cellCand[f - 1][s.rect.z0 * W + s.rect.x0];
      allowed.set(cid, new Set(stairAllowedEdges(s, upper).map(([a, b, c, d]) => edgeKey(f, a, b, c, d))));
    }
  }

  const at = (f: number, x: number, z: number) => (x < 0 || z < 0 || x >= W || z >= H ? -1 : cellCand[f - 1][z * W + x]);
  const aliveAt = (f: number, x: number, z: number) => {
    const c = at(f, x, z);
    return c >= 0 && cands[c].alive ? c : -1;
  };

  /** 隣り合う部屋の組と、その間で出入口を付けられる辺 */
  const pairEdges = () => {
    const m = new Map<string, Edge[]>();
    for (let f = 1; f <= floors; f++) {
      for (let z = 0; z < H; z++) for (let x = 0; x < W; x++) {
        const a = aliveAt(f, x, z);
        if (a < 0) continue;
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const b = aliveAt(f, x + dx, z + dz);
          if (b < 0 || b === a) continue;
          const key = edgeKey(f, x, z, x + dx, z + dz);
          if (allowed.has(a) && !allowed.get(a)!.has(key)) continue;
          if (allowed.has(b) && !allowed.get(b)!.has(key)) continue;
          const pk = a < b ? `${a}-${b}` : `${b}-${a}`;
          const e: Edge = a < b ? { floor: f, cx: x, cz: z, nx: x + dx, nz: z + dz } : { floor: f, cx: x + dx, cz: z + dz, nx: x, nz: z };
          if (!m.has(pk)) m.set(pk, []);
          m.get(pk)!.push(e);
        }
      }
    }
    return m;
  };

  // 3. 孤立した部屋・宙に浮いた部屋を取り除く
  for (let iter = 0; iter < 20; iter++) {
    let changed = false;
    const uf = new UnionFind(cands.length);
    for (const pk of pairEdges().keys()) {
      const [a, b] = pk.split('-').map(Number);
      uf.union(a, b);
    }
    for (const s of stairs) uf.union(cellCand[s.lower - 1][s.rect.z0 * W + s.rect.x0], cellCand[s.lower][s.rect.z0 * W + s.rect.x0]);
    const root = uf.find(cellCand[stairs[0].lower - 1][stairs[0].rect.z0 * W + stairs[0].rect.x0]);
    for (const s of stairs) {
      for (const f of [s.lower, s.lower + 1]) if (uf.find(cellCand[f - 1][s.rect.z0 * W + s.rect.x0]) !== root) throw new GenFail('stair-disconnected');
    }
    cands.forEach((c, i) => {
      if (c.alive && uf.find(i) !== root) { c.alive = false; changed = true; }
    });
    cands.forEach((c) => {
      if (!c.alive || c.floor === 1) return;
      for (let x = c.rect.x0; x < c.rect.x1 && c.alive; x++) for (let z = c.rect.z0; z < c.rect.z1; z++) {
        if (aliveAt(c.floor - 1, x, z) < 0) {
          if (c.stair !== null) throw new GenFail('stair-floating');
          c.alive = false;
          changed = true;
          break;
        }
      }
    });
    if (!changed) break;
  }
  for (let f = 1; f <= floors; f++) {
    const n = cands.filter((c) => c.alive && c.floor === f).length;
    if (n < (f === 1 ? 8 : 4)) throw new GenFail('too-few');
  }

  // 4. 部屋の確定
  const rooms: Room[] = [];
  const idOf = new Map<number, number>();
  cands.forEach((c, i) => {
    if (!c.alive) return;
    idOf.set(i, rooms.length);
    rooms.push({
      id: rooms.length, floor: c.floor, rect: c.rect, kind: 'washitsu', style: 'wa', name: '', stairId: c.stair,
      variant: rng.int(4), furniture: [],
    });
  });
  for (const s of stairs) {
    s.lowerRoom = idOf.get(cellCand[s.lower - 1][s.rect.z0 * W + s.rect.x0])!;
    s.upperRoom = idOf.get(cellCand[s.lower][s.rect.z0 * W + s.rect.x0])!;
  }
  const cells: number[][] = cellCand.map((g) => g.map((c) => (c >= 0 && cands[c].alive ? idOf.get(c)! : -1)));
  const corridorOf = (r: Room) => {
    const c = cands[[...idOf.entries()].find(([, v]) => v === r.id)![0]];
    return c.corridor;
  };
  assignKinds(rooms, rng, corridorOf);

  // 5. 出入口（迷路＝全域木＋回り道）
  const allPairs = [...pairEdges().entries()].map(([pk, edges]) => {
    const [a, b] = pk.split('-').map((n) => idOf.get(Number(n))!);
    return { a: Math.min(a, b), b: Math.max(a, b), edges };
  });
  // 上り下りの鎖：区画が違う部屋どうしには扉を付けない
  const region = P.chain ? chainRegions(rooms, stairs, allPairs, rng) : null;
  const pairs = region ? allPairs.filter((p) => region[p.a] === region[p.b]) : allPairs;
  const doors: Door[] = [];
  const used = new Set<string>();
  const uf = new UnionFind(rooms.length);
  for (const s of stairs) uf.union(s.lowerRoom, s.upperRoom);
  // 廊下どうしは戸を付けずにそのままつなぐ（T 字・十字の分岐になる）
  for (const p of pairs) {
    if (rooms[p.a].kind !== 'rouka' || rooms[p.b].kind !== 'rouka') continue;
    const free = p.edges.filter((e) => !used.has(edgeKey(e.floor, e.cx, e.cz, e.nx, e.nz)));
    for (const e of free.length <= 2 ? free : [rng.pick(free)]) {
      const fromA = inRect(rooms[p.a].rect, e.cx, e.cz);
      const slot = edgeToSlot(fromA ? e : { floor: e.floor, cx: e.nx, cz: e.nz, nx: e.cx, nz: e.cz });
      doors.push({ id: doors.length, floor: e.floor, a: p.a, b: p.b, side: slot.side, line: slot.line, along: slot.along, span: 1, kind: 'open', swingInto: p.a, hingeLow: true });
      used.add(edgeKey(e.floor, e.cx, e.cz, e.nx, e.nz));
    }
    if (free.length) uf.union(p.a, p.b);
  }
  // 廊下に面した組を先に（廊下が家の背骨になり、そこから部屋へ枝分かれする）
  const order = rng.shuffle(pairs)
    .map((p) => ({ p, k: rng.next() + (rooms[p.a].kind === 'rouka' || rooms[p.b].kind === 'rouka' ? 0 : 0.6) }))
    .sort((x, y) => x.k - y.k)
    .map((x) => x.p);
  // 戸どうしが近づきすぎないよう、まず十分離せる組だけでつなぎ、足りなければ条件をゆるめる
  for (const gapReq of [2.2, 1.5, 0]) {
    for (const p of order) {
      if (uf.find(p.a) === uf.find(p.b)) continue;
      if (placeDoor(p, rooms, doors, used, rng, gapReq)) uf.union(p.a, p.b);
    }
  }
  for (let i = 1; i < rooms.length; i++) if (uf.find(i) !== uf.find(0)) throw new GenFail('tree');
  const hasDoor = new Set(doors.map((d) => `${d.a}-${d.b}`));
  for (const p of order) {
    if (hasDoor.has(`${p.a}-${p.b}`)) continue;
    const hall = rooms[p.a].style === 'hall' || rooms[p.b].style === 'hall';
    // 回り道の戸は、既存の戸から十分離れた場所に置けるときだけ
    if (rng.chance(hall ? P.hallLoop : P.loopRate)) placeDoor(p, rooms, doors, used, rng, hall ? 2.1 : 2.6);
  }

  // 通り抜けに使う小部屋は「控えの間」（2〜3 畳の和室）に
  const doorCount = new Map<number, number>();
  for (const d of doors) for (const r of [d.a, d.b]) doorCount.set(r, (doorCount.get(r) ?? 0) + 1);
  for (const r of rooms) {
    if ((r.kind === 'nando' || r.kind === 'toilet') && (doorCount.get(r.id) ?? 0) >= 2) {
      setKind(r, 'washitsu');
      r.name = '控えの間';
    }
  }

  // 6. 玄関（外に面した 1 階の部屋）
  const outside = outsideMask(cells[0], W, H);
  const isOut = (x: number, z: number) => x < 0 || z < 0 || x >= W || z >= H || outside[z * W + x] === 1;
  // 玄関から入れる部屋は 1 つだけにする（扉が複数あると、玄関を見つけたあと別の扉へ入る理由がなくなるため）。
  // 家全体のつながりを保ったまま、玄関の扉を 1 つに絞れる部屋だけを候補にする。
  const connectedWithout = (skip: Set<Door>) => {
    const u = new UnionFind(rooms.length);
    for (const s of stairs) u.union(s.lowerRoom, s.upperRoom);
    for (const d of doors) if (!skip.has(d)) u.union(d.a, d.b);
    return rooms.every((_, i) => u.find(i) === u.find(0));
  };
  /** 玄関にしたとき取り除く扉の一覧。1 つに絞れなければ null */
  const doorsToCut = (rid: number): Door[] | null => {
    const mine = doors.filter((d) => d.a === rid || d.b === rid);
    if (mine.length <= 1) return [];
    const cut = new Set<Door>();
    // 隣の部屋どうしが他の経路でつながっている扉から順に外す（毎回つながりを確かめる）
    for (const d of mine) {
      if (mine.length - cut.size <= 1) break;
      cut.add(d);
      if (!connectedWithout(cut)) cut.delete(d);
    }
    return mine.length - cut.size === 1 ? [...cut] : null;
  };
  const genkanCands = rooms.filter((r) => {
    if (r.floor !== 1 || r.stairId !== null || r.kind === 'rouka') return false;
    const a = (r.rect.x1 - r.rect.x0) * (r.rect.z1 - r.rect.z0);
    if (region && region[r.id] !== CHAIN_GENKAN_REGION) return false;
    return a >= 4 && a <= 12 && outsideEdges(r, isOut, used).length > 0 && doorsToCut(r.id) !== null;
  });
  if (!genkanCands.length) throw new GenFail('genkan');
  // 玄関は、1 階に降りる階段（どの階段でも）からなるべく遠い部屋にする。
  // 階段のすぐ近くに玄関があると、1 階の大半を通らずに脱出できてしまうため。
  const arrivals = stairs.filter((s) => s.lower === 1).map((s) => s.lowerRoom);
  const scoreOf = (rid: number) => {
    const cut = new Set(doorsToCut(rid)!);
    const dist = roomDistances(doors.filter((d) => !cut.has(d)), stairs, rid);
    return Math.min(...arrivals.map((a) => dist.get(a) ?? 0));
  };
  const scored = genkanCands.map((r) => ({ r, s: scoreOf(r.id) })).sort((a, b) => b.s - a.s);
  // 最も遠い組（同点を含む）から選ぶ。遠さが 1 違いまでは同格にして、毎回同じ場所にならないようにする
  const topScore = scored[0].s;
  // どの候補も階段から 3 部屋未満なら、玄関が近すぎるので作り直す
  if (topScore < 3) throw new GenFail('genkan-near');
  const genkan = rng.pick(scored.filter((x) => x.s >= topScore - 1).map((x) => x.r));
  const cutDoors = new Set(doorsToCut(genkan.id)!);
  if (cutDoors.size) {
    const kept = doors.filter((d) => !cutDoors.has(d));
    doors.length = 0;
    kept.forEach((d, i) => { d.id = i; doors.push(d); });
  }
  setKind(genkan, 'genkan');
  const outs = outsideEdges(genkan, isOut, used);
  const gMids = doors.filter((d) => d.a === genkan.id || d.b === genkan.id).map(doorMid);
  const far = (e: Edge) => (gMids.length ? Math.min(...gMids.map((m) => Math.hypot(m.x - edgeMid(e).x, m.z - edgeMid(e).z))) : 99);
  const runsOut = outs.filter((e) => outs.some((o) => sameLineNext(e, o))).sort((a, b) => far(b) - far(a));
  const pairRun = runsOut.length && far(runsOut[0]) >= 1.5 ? runsOut[0] : undefined;
  const e0 = pairRun ?? [...outs].sort((a, b) => far(b) - far(a))[0];
  const slot = edgeToSlot(e0);
  const exitDoor: Door = {
    id: doors.length, floor: 1, a: genkan.id, b: -1, side: slot.side, line: slot.line, along: slot.along,
    span: pairRun ? 2 : 1, kind: 'exit', swingInto: genkan.id, hingeLow: true,
  };
  doors.push(exitDoor);
  used.add(edgeKey(1, e0.cx, e0.cz, e0.nx, e0.nz));
  if (pairRun) {
    const e1 = outs.find((o) => sameLineNext(e0, o))!;
    used.add(edgeKey(1, e1.cx, e1.cz, e1.nx, e1.nz));
  }

  // 7. スタート（最上階のうち、玄関から最も遠い部屋。むずかしいは 3 階）
  const dist = roomDistances(doors, stairs, genkan.id);
  const startCands = rooms
    .filter((r) => r.floor === P.floors && r.stairId === null && (!region || region[r.id] === CHAIN_START_REGION) && r.style !== 'hall' && r.style !== 'wet' && (r.rect.x1 - r.rect.x0) >= 3 && (r.rect.z1 - r.rect.z0) >= 3)
    .sort((a, b) => (dist.get(b.id) ?? 0) - (dist.get(a.id) ?? 0));
  if (!startCands.length || (dist.get(startCands[0].id) ?? 0) < P.minDist) throw new GenFail('start');
  const start = rng.pick(startCands.slice(0, Math.min(3, startCands.filter((r) => (dist.get(r.id) ?? 0) >= P.minDist).length)));
  setKind(start, 'kodomo');

  // 8. 窓（外に面した壁だけ）
  const windows: WindowSlot[] = [];
  for (const r of rooms) {
    if (r.stairId !== null) continue;
    const p = r.style === 'wet' ? 0.35 : r.style === 'hall' ? 0.2 : 0.4;
    for (const e of boundaryEdges(r)) {
      const other = e.nx < 0 || e.nz < 0 || e.nx >= W || e.nz >= H ? -1 : cells[r.floor - 1][e.nz * W + e.nx];
      if (other !== -1) continue;
      if (used.has(edgeKey(r.floor, e.cx, e.cz, e.nx, e.nz))) continue;
      if (!rng.chance(p)) continue;
      const s = edgeToSlot(e);
      const wet = r.style === 'wet';
      windows.push({ id: windows.length, floor: r.floor, room: r.id, side: s.side, line: s.line, along: s.along, sill: wet ? 1.25 : 0.8, height: wet ? 0.5 : 1.0 });
      used.add(edgeKey(r.floor, e.cx, e.cz, e.nx, e.nz));
    }
  }

  const house: House = {
    seed, difficulty, attempt, W, H, floors, rooms, doors, windows, stairs, cells,
    startRoom: start.id, genkanRoom: genkan.id, exitDoor: exitDoor.id, start: { x: 0, z: 0, yaw: 0 },
  };

  // 9. 家具
  for (const r of rooms) r.furniture = furnishRoom(house, r, rng);

  // 10. 開始位置：子供部屋の空いている所から、出入口の方を向く
  const box = interior(start);
  const sd = roomDoors(house, start)[0];
  const target = entryPoint(sd, start.id);
  let best = { x: (box.minX + box.maxX) / 2, z: (box.minZ + box.maxZ) / 2 };
  for (let i = 0; i < 60; i++) {
    const p = { x: box.minX + 0.4 + rng.next() * (box.maxX - box.minX - 0.8), z: box.minZ + 0.4 + rng.next() * (box.maxZ - box.minZ - 0.8) };
    if (freeOfFurniture(start, p) && Math.hypot(p.x - target.x, p.z - target.z) > 1.2) { best = p; break; }
  }
  house.start = { x: best.x, z: best.z, yaw: Math.atan2(-(target.x - best.x), -(target.z - best.z)) };
  return house;
}

function freeOfFurniture(room: Room, p: { x: number; z: number }): boolean {
  return room.furniture.every((f) => Math.abs(f.x - p.x) > 0.75 || Math.abs(f.z - p.z) > 0.75);
}

function sameLineNext(a: Edge, b: Edge): boolean {
  if (a.cz === a.nz) return b.cz === b.nz && b.cx === a.cx && b.nx === a.nx && b.cz === a.cz + 1;
  return b.cx === b.nx && b.cz === a.cz && b.nz === a.nz && b.cx === a.cx + 1;
}

function boundaryEdges(r: Room): Edge[] {
  const out: Edge[] = [];
  const { x0, z0, x1, z1 } = r.rect;
  for (let x = x0; x < x1; x++) {
    out.push({ floor: r.floor, cx: x, cz: z0, nx: x, nz: z0 - 1 });
    out.push({ floor: r.floor, cx: x, cz: z1 - 1, nx: x, nz: z1 });
  }
  for (let z = z0; z < z1; z++) {
    out.push({ floor: r.floor, cx: x0, cz: z, nx: x0 - 1, nz: z });
    out.push({ floor: r.floor, cx: x1 - 1, cz: z, nx: x1, nz: z });
  }
  return out;
}

function outsideEdges(r: Room, isOut: (x: number, z: number) => boolean, used: Set<string>): Edge[] {
  return boundaryEdges(r).filter((e) => isOut(e.nx, e.nz) && !used.has(edgeKey(r.floor, e.cx, e.cz, e.nx, e.nz)));
}

/** 1 階で、外周につながる空きマス（中庭は含まない） */
export function outsideMask(cells: number[], W: number, H: number): Uint8Array {
  const out = new Uint8Array(W * H);
  const q: number[] = [];
  for (let x = 0; x < W; x++) for (const z of [0, H - 1]) if (cells[z * W + x] < 0) q.push(z * W + x);
  for (let z = 0; z < H; z++) for (const x of [0, W - 1]) if (cells[z * W + x] < 0) q.push(z * W + x);
  for (const i of q) out[i] = 1;
  while (q.length) {
    const i = q.pop()!;
    const x = i % W, z = Math.floor(i / W);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = x + dx, b = z + dz;
      if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const k = b * W + a;
      if (out[k] || cells[k] >= 0) continue;
      out[k] = 1;
      q.push(k);
    }
  }
  return out;
}

/** 辺の中点（マス単位） */
const edgeMid = (e: Edge) => ({ x: (e.cx + e.nx + 1) / 2, z: (e.cz + e.nz + 1) / 2 });

/** 出入口の中心（マス単位） */
export function doorMid(d: Door): { x: number; z: number } {
  const a = d.along + d.span / 2;
  return d.side === 'N' || d.side === 'S' ? { x: a, z: d.line } : { x: d.line, z: a };
}

/**
 * 出入口を置く。同じ部屋の既存の出入口から、なるべく離れた場所を選ぶ。
 * minGap（マス）より近くにしか置けないときは置かない（0 なら必ず置く）。
 */
function placeDoor(
  p: { a: number; b: number; edges: Edge[] }, rooms: Room[], doors: Door[], used: Set<string>, rng: Rng, minGap: number,
): boolean {
  const free = p.edges.filter((e) => !used.has(edgeKey(e.floor, e.cx, e.cz, e.nx, e.nz)));
  if (!free.length) return false;
  const ra = rooms[p.a], rb = rooms[p.b];
  const waLike = (r: Room) => r.style === 'wa' || r.style === 'hall';
  const wantFusuma = waLike(ra) && waLike(rb) && (ra.style === 'wa' || rb.style === 'wa') && rng.chance(0.8);
  const runs = free.filter((e) => free.some((o) => sameLineNext(e, o)));
  const others = doors.filter((d) => d.floor === free[0].floor && (d.a === p.a || d.b === p.a || d.a === p.b || d.b === p.b)).map(doorMid);
  const gapOf = (m: { x: number; z: number }) => (others.length ? Math.min(...others.map((o) => Math.hypot(o.x - m.x, o.z - m.z))) : 99);
  const choose = (cands: Edge[], span: 1 | 2) => {
    const scored = cands.map((e) => {
      const m = edgeMid(e);
      const mid = span === 2 ? { x: m.x + (e.cz === e.nz ? 0 : 0.5), z: m.z + (e.cz === e.nz ? 0.5 : 0) } : m;
      return { e, g: gapOf(mid) };
    });
    const best = Math.max(...scored.map((s) => s.g));
    return { best, pick: rng.pick(scored.filter((s) => s.g >= best - 0.6)).e };
  };
  let span: 1 | 2 = 1;
  let e: Edge;
  let gap: number;
  if (wantFusuma && runs.length) {
    const c = choose(runs, 2);
    e = c.pick; gap = c.best; span = 2;
  } else {
    const c = choose(free, 1);
    e = c.pick; gap = c.best;
  }
  if (minGap > 0 && gap < minGap) return false;
  // e は「a 側のマス → b 側のマス」とは限らないので向きをそろえる
  const fromA = rooms[p.a].floor === e.floor && inRect(rooms[p.a].rect, e.cx, e.cz);
  const ee = fromA ? e : { floor: e.floor, cx: e.nx, cz: e.nz, nx: e.cx, nz: e.cz };
  const slot = edgeToSlot(ee);
  let along = slot.along;
  if (span === 2) {
    const e2 = free.find((o) => sameLineNext(e, o))!;
    used.add(edgeKey(e2.floor, e2.cx, e2.cz, e2.nx, e2.nz));
    along = Math.min(slot.along, edgeToSlot(fromA ? e2 : { floor: e2.floor, cx: e2.nx, cz: e2.nz, nx: e2.cx, nz: e2.cz }).along);
  }
  used.add(edgeKey(e.floor, e.cx, e.cz, e.nx, e.nz));
  const swingInto = ra.style === 'hall' && rb.style !== 'hall' ? rb.id : rb.style === 'hall' && ra.style !== 'hall' ? ra.id : rng.chance(0.5) ? ra.id : rb.id;
  doors.push({
    id: doors.length, floor: e.floor, a: p.a, b: p.b, side: slot.side, line: slot.line, along, span,
    kind: span === 2 ? 'fusuma' : 'hinged', swingInto, hingeLow: rng.chance(0.5),
  });
  return true;
}

const inRect = (r: Rect, x: number, z: number) => x >= r.x0 && x < r.x1 && z >= r.z0 && z < r.z1;

/** 部屋の種類を決める（大きさと階から） */
function assignKinds(rooms: Room[], rng: Rng, corridorOf: (r: Room) => boolean): void {
  const free: Room[] = [];
  for (const r of rooms) {
    if (r.stairId !== null) setKind(r, 'kaidan');
    else if (corridorOf(r)) setKind(r, 'rouka');
    else free.push(r);
  }
  const area = (r: Room) => (r.rect.x1 - r.rect.x0) * (r.rect.z1 - r.rect.z0);
  const minSide = (r: Room) => Math.min(r.rect.x1 - r.rect.x0, r.rect.z1 - r.rect.z0);
  const uniques: Record<number, [RoomKind, (a: number, m: number) => boolean][]> = {
    1: [
      ['ima', (a, m) => a >= 12 && m >= 3], ['daidokoro', (a, m) => a >= 6 && a <= 16 && m >= 2], ['kyakuma', (a, m) => a >= 6 && m >= 3],
      ['ousetsu', (a, m) => a >= 8 && m >= 3], ['butsuma', (a, m) => a >= 4 && m >= 2], ['furo', (a, m) => a >= 4 && a <= 6 && m >= 2],
      ['senmen', (a) => a >= 3 && a <= 6], ['toilet', (a) => a >= 2 && a <= 4],
    ],
    2: [
      ['shinshitsu', (a, m) => a >= 8 && m >= 3], ['shosai', (a, m) => a >= 4 && a <= 10 && m >= 2], ['toilet', (a) => a >= 2 && a <= 4],
      ['youshitsu', (a, m) => a >= 6 && m >= 3],
    ],
    3: [['nando', (a) => a <= 6]],
  };
  for (const f of [1, 2, 3]) {
    const pool = free.filter((r) => r.floor === f);
    for (const [kind, ok] of uniques[f] ?? []) {
      const c = pool.filter((r) => r.name === '' && ok(area(r), minSide(r)));
      if (!c.length) continue;
      const big = kind === 'ima';
      const pick = big ? c.sort((a, b) => area(b) - area(a))[0] : rng.pick(c);
      setKind(pick, kind);
    }
    for (const r of pool) {
      if (r.name !== '') continue;
      const a = area(r);
      const toilets = pool.filter((o) => o.kind === 'toilet' && o.name !== '').length;
      if (a <= 4) setKind(r, toilets < 2 && rng.chance(0.4) ? 'toilet' : 'nando');
      else setKind(r, rng.chance(0.62) ? 'washitsu' : 'youshitsu');
    }
  }
}

function setKind(r: Room, k: RoomKind): void {
  r.kind = k;
  r.style = KIND_INFO[k].style;
  r.name = KIND_INFO[k].name;
}

// ───────── 上り下りの鎖 ─────────

/** 1 階で玄関を置く区画、最上階でスタートを置く区画 */
const CHAIN_GENKAN_REGION = 1;
const CHAIN_START_REGION = 0;

/**
 * 各階の部屋を、扉でつながらない区画（同じ階の中の番号）に分ける。
 * 1⇔2 階の階段を A, B, C（作った順）として：
 *   1 階：区画0 = A・B の下、区画1 = C の下（玄関）
 *   2 階：区画0 = A の上（＋2⇔3 階の階段の下）、区画1 = B・C の上
 *   3 階：区画0 = すべて
 * 鎖は 2階0 →A↓ 1階0 →B↑ 2階1 →C↓ 1階1（玄関）となり、同じ階の中だけでは近道できない。
 * 区画は、階段の部屋を種にして、つながったまま広げていく（種どうしは先に最短路で結ぶ）。
 */
function chainRegions(rooms: Room[], stairs: Stair[], pairs: { a: number; b: number }[], rng: Rng): number[] {
  const region = new Array<number>(rooms.length).fill(-1);
  const low12 = stairs.filter((s) => s.lower === 1);
  if (low12.length < 3) throw new GenFail('chain-stairs');
  const [, B, C] = low12;
  const lowerRegion = (s: Stair) => (s === C ? 1 : 0);
  const upperRegion = (s: Stair) => (s.lower === 1 && (s === B || s === C) ? 1 : 0);

  const adj = new Map<number, number[]>();
  for (const p of pairs) {
    (adj.get(p.a) ?? adj.set(p.a, []).get(p.a)!).push(p.b);
    (adj.get(p.b) ?? adj.set(p.b, []).get(p.b)!).push(p.a);
  }
  const floors = Math.max(...rooms.map((r) => r.floor));
  for (let f = 1; f <= floors; f++) {
    // 種（階段の部屋）
    const seeds = new Map<number, number[]>();
    const addSeed = (room: number, reg: number) => {
      if (region[room] !== -1 && region[room] !== reg) throw new GenFail('chain-seed');
      region[room] = reg;
      (seeds.get(reg) ?? seeds.set(reg, []).get(reg)!).push(room);
    };
    for (const s of stairs) {
      if (s.lower === f) addSeed(s.lowerRoom, lowerRegion(s));
      if (s.lower + 1 === f) addSeed(s.upperRoom, upperRegion(s));
    }
    // 同じ区画の種どうしを、ほかの区画を通らない最短路で結ぶ
    for (const [reg, list] of seeds) {
      const comp = new Set([list[0]]);
      for (const target of list.slice(1)) {
        if (comp.has(target)) continue;
        const prev = new Map<number, number>();
        const q = [...comp];
        for (const c of q) prev.set(c, -1);
        let found = false;
        while (q.length && !found) {
          const r = q.shift()!;
          for (const n of rng.shuffle([...(adj.get(r) ?? [])])) {
            if (prev.has(n) || (region[n] !== -1 && region[n] !== reg)) continue;
            prev.set(n, r);
            if (n === target) { found = true; break; }
            q.push(n);
          }
        }
        if (!found) throw new GenFail('chain-link');
        for (let r = target; r !== -1; r = prev.get(r)!) { region[r] = reg; comp.add(r); }
      }
    }
    // 残りの部屋は、いちばん狭い区画から 1 部屋ずつ広げて割り当てる（区画の広さをそろえる）
    const area = (id: number) => (rooms[id].rect.x1 - rooms[id].rect.x0) * (rooms[id].rect.z1 - rooms[id].rect.z0);
    const regs = [...seeds.keys()];
    const size = new Map<number, number>(regs.map((g) => [g, 0]));
    const front = new Map<number, number[]>(regs.map((g) => [g, []]));
    for (const r of rooms) {
      if (r.floor !== f || region[r.id] === -1) continue;
      size.set(region[r.id], size.get(region[r.id])! + area(r.id));
      front.get(region[r.id])!.push(r.id);
    }
    for (const g of regs) front.set(g, rng.shuffle(front.get(g)!));
    for (;;) {
      // 広げられる区画のうち最も狭いもの
      let g = -1;
      for (const k of regs) {
        const fr = front.get(k)!;
        while (fr.length && !(adj.get(fr[0]) ?? []).some((n) => region[n] === -1)) fr.shift();
        if (fr.length && (g < 0 || size.get(k)! < size.get(g)!)) g = k;
      }
      if (g < 0) break;
      const fr = front.get(g)!;
      const cand = rng.shuffle((adj.get(fr[0]) ?? []).filter((n) => region[n] === -1));
      const n = cand[0];
      region[n] = g;
      size.set(g, size.get(g)! + area(n));
      fr.push(n);
    }
    if (rooms.some((r) => r.floor === f && region[r.id] === -1)) throw new GenFail('chain-orphan');
  }
  return region;
}

/** 部屋どうしの距離（出入口と階段でつながる回数） */
export function roomDistances(doors: Door[], stairs: Stair[], from: number): Map<number, number> {
  const adj = new Map<number, number[]>();
  const link = (a: number, b: number) => {
    if (a < 0 || b < 0) return;
    (adj.get(a) ?? adj.set(a, []).get(a)!).push(b);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push(a);
  };
  for (const d of doors) link(d.a, d.b);
  for (const s of stairs) link(s.lowerRoom, s.upperRoom);
  const dist = new Map<number, number>([[from, 0]]);
  const q = [from];
  while (q.length) {
    const r = q.shift()!;
    for (const n of adj.get(r) ?? []) {
      if (dist.has(n)) continue;
      dist.set(n, dist.get(r)! + 1);
      q.push(n);
    }
  }
  return dist;
}

class UnionFind {
  private p: number[];
  constructor(n: number) { this.p = Array.from({ length: n }, (_, i) => i); }
  find(a: number): number { while (this.p[a] !== a) { this.p[a] = this.p[this.p[a]]; a = this.p[a]; } return a; }
  union(a: number, b: number): void { this.p[this.find(a)] = this.find(b); }
}

