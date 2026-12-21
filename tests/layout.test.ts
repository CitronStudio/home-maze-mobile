import { describe, expect, it } from 'vitest';
import { generateHouse, PARAMS, doorMid, roomDistances } from '../src/world/layout';
import { validateHouse } from '../src/world/validate';
import { stairCell, stairFwd, stairInv } from '../src/world/stairs';
import type { Difficulty } from '../src/world/types';

const DIFFS: Difficulty[] = ['easy', 'normal', 'hard'];
const SEEDS = Array.from({ length: 25 }, (_, i) => `T${i}`);

describe('階段の座標変換', () => {
  it('ローカル⇔グリッドが往復で一致し、2×5 マスに収まる', () => {
    for (const o of [0, 1, 2, 3] as const) for (const m of [false, true]) {
      const s = { rect: o % 2 ? { x0: 3, z0: 4, x1: 8, z1: 6 } : { x0: 3, z0: 4, x1: 5, z1: 9 }, o, m };
      const seen = new Set<string>();
      for (let u = 0; u < 2; u++) for (let v = 0; v < 5; v++) {
        const c = stairCell(s, u, v);
        expect(c.x).toBeGreaterThanOrEqual(s.rect.x0);
        expect(c.x).toBeLessThan(s.rect.x1);
        expect(c.z).toBeGreaterThanOrEqual(s.rect.z0);
        expect(c.z).toBeLessThan(s.rect.z1);
        seen.add(`${c.x},${c.z}`);
        const g = stairFwd(s, u + 0.3, v + 0.7);
        const l = stairInv(s, g.x, g.z);
        expect(l.u).toBeCloseTo(u + 0.3);
        expect(l.v).toBeCloseTo(v + 0.7);
      }
      expect(seen.size).toBe(10);
    }
  });
});

describe('間取りの生成', () => {
  for (const diff of DIFFS) {
    it(`${diff}: どのシードでも検証に通る`, () => {
      for (const seed of SEEDS.slice(0, 10)) {
        const h = generateHouse(seed, diff);
        expect(validateHouse(h).reasons, seed).toEqual([]);
        expect(h.floors).toBe(PARAMS[diff].floors);
        expect(h.stairs.length).toBe(PARAMS[diff].stairsPerPair.reduce((a, b) => a + b, 0));
        expect(h.rooms[h.startRoom].floor).toBe(diff === 'hard' ? 3 : 2);
        expect(h.rooms[h.genkanRoom].floor).toBe(1);
      }
    });
  }

  it('同じシードなら同じ家になる', () => {
    for (const diff of DIFFS) {
      expect(JSON.stringify(generateHouse('SAME', diff))).toBe(JSON.stringify(generateHouse('SAME', diff)));
    }
  });

  it('シードが違えば間取りも変わる', () => {
    const set = new Set(SEEDS.map((s) => JSON.stringify(generateHouse(s, 'normal').cells)));
    expect(set.size).toBe(SEEDS.length);
  });

  it('迷宮と呼べる規模がある', () => {
    for (const seed of SEEDS.slice(0, 8)) {
      expect(generateHouse(seed, 'normal').rooms.length).toBeGreaterThanOrEqual(25);
      expect(generateHouse(seed, 'hard').rooms.length).toBeGreaterThanOrEqual(45);
    }
  });
});

describe('出入口と廊下', () => {
  it('同じ部屋の戸どうしが近すぎる組は 1 割未満', () => {
    let near = 0, total = 0;
    for (const seed of SEEDS.slice(0, 10)) {
      const h = generateHouse(seed, 'normal');
      for (const r of h.rooms) {
        const ds = h.doors.filter((d) => d.kind !== 'open' && (d.a === r.id || d.b === r.id)).map(doorMid);
        for (let i = 0; i < ds.length; i++) for (let j = i + 1; j < ds.length; j++) {
          total++;
          if (Math.hypot(ds[i].x - ds[j].x, ds[i].z - ds[j].z) < 1.6) near++;
        }
      }
    }
    expect(near / total).toBeLessThan(0.1);
  });

  it('廊下は長めで、分岐（戸のない開口）がある', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const h = generateHouse(seed, 'normal');
      const rouka = h.rooms.filter((r) => r.kind === 'rouka');
      const avg = rouka.reduce((a, r) => a + Math.max(r.rect.x1 - r.rect.x0, r.rect.z1 - r.rect.z0), 0) / rouka.length;
      expect(avg, seed).toBeGreaterThanOrEqual(6);
      expect(h.doors.filter((d) => d.kind === 'open').length, seed).toBeGreaterThan(5);
      for (const d of h.doors.filter((x) => x.kind === 'open')) {
        expect(h.rooms[d.a].kind).toBe('rouka');
        expect(h.rooms[d.b].kind).toBe('rouka');
      }
    }
  });
});

describe('廊下の段階（1〜5）', () => {
  const avgLen = (lv: 1 | 2 | 3 | 4 | 5) => {
    let sum = 0, n = 0;
    for (const seed of SEEDS.slice(0, 10)) {
      const h = generateHouse(seed, 'normal', lv);
      expect(validateHouse(h).reasons, `${seed}/${lv}`).toEqual([]);
      for (const r of h.rooms.filter((x) => x.kind === 'rouka')) { sum += Math.max(r.rect.x1 - r.rect.x0, r.rect.z1 - r.rect.z0); n++; }
    }
    return { total: sum, avg: sum / Math.max(1, n) };
  };
  it('どの段階でも検証に通り、段階が上がるほど廊下が増える', () => {
    const r = ([1, 2, 3, 4, 5] as const).map(avgLen);
    console.log(r.map((x) => `${x.total}/${x.avg.toFixed(1)}`).join('  '));
    expect(r[4].total).toBeGreaterThan(r[0].total);
  });
});

describe('玄関の扉', () => {
  it('玄関から入れる扉（外への戸を除く）は必ず 1 つだけで、家全体がつながっている', () => {
    for (const diff of DIFFS) for (const corr of [1, 3, 5] as const) for (const seed of SEEDS.slice(0, 8)) {
      const h = generateHouse(seed, diff, corr);
      const inner = h.doors.filter((d) => d.kind !== 'exit' && (d.a === h.genkanRoom || d.b === h.genkanRoom));
      expect(inner.length, `${diff}/${corr}/${seed}`).toBe(1);
      h.doors.forEach((d, i) => expect(d.id).toBe(i));
      expect(validateHouse(h).reasons).toEqual([]);
    }
  }, 120000);
});

describe('玄関の位置', () => {
  it('玄関は、1 階に降りるどの階段からも 3 部屋以上離れている', () => {
    for (const diff of DIFFS) for (const seed of SEEDS.slice(0, 12)) {
      const h = generateHouse(seed, diff);
      const arrivals = h.stairs.filter((s) => s.lower === 1).map((s) => s.lowerRoom);
      const dist = roomDistances(h.doors, h.stairs, h.genkanRoom);
      const near = Math.min(...arrivals.map((a) => dist.get(a) ?? 0));
      expect(near, `${diff}/${seed}`).toBeGreaterThanOrEqual(3);
    }
  }, 120000);
});

/** スタートから玄関まで、階段を最低何回通るか（扉は 0、階段は 1 の重みで最短路） */
function minStairUses(h: ReturnType<typeof generateHouse>): number {
  const adj = new Map<number, [number, number][]>();
  const link = (a: number, b: number, w: number) => {
    if (a < 0 || b < 0) return;
    (adj.get(a) ?? adj.set(a, []).get(a)!).push([b, w]);
    (adj.get(b) ?? adj.set(b, []).get(b)!).push([a, w]);
  };
  for (const d of h.doors) link(d.a, d.b, 0);
  for (const s of h.stairs) link(s.lowerRoom, s.upperRoom, 1);
  const dist = new Map<number, number>([[h.startRoom, 0]]);
  const dq = [h.startRoom];
  while (dq.length) {
    const r = dq.shift()!;
    for (const [n, w] of adj.get(r) ?? []) {
      const nd = dist.get(r)! + w;
      if (dist.has(n) && dist.get(n)! <= nd) continue;
      dist.set(n, nd);
      if (w === 0) dq.unshift(n); else dq.push(n);
    }
  }
  return dist.get(h.genkanRoom) ?? Infinity;
}

describe('上り下りの鎖（ふつう以上）', () => {
  it('ふつうは 2階→1階→2階→1階、むずかしいは 3階→2階→1階→2階→1階 を通らないと玄関に着かない', () => {
    const need = { easy: 1, normal: 3, hard: 4 } as const;
    for (const diff of DIFFS) for (const corr of [1, 5] as const) for (const seed of SEEDS.slice(0, 8)) {
      const h = generateHouse(seed, diff, corr);
      expect(minStairUses(h), `${diff}/${corr}/${seed}`).toBeGreaterThanOrEqual(need[diff]);
      expect(validateHouse(h).reasons).toEqual([]);
    }
  }, 300000);
});
