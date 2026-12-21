import { describe, expect, it } from 'vitest';
import { layoutTatami } from '../src/world/tatamiLayout';

describe('畳の敷き方', () => {
  it('どの大きさでも隙間・重なりなく敷き詰め、半畳は奇数面積のときだけ', () => {
    for (let w = 1; w <= 8; w++) for (let h = 1; h <= 8; h++) {
      const mats = layoutTatami({ x0: 2, z0: 3, x1: 2 + w, z1: 3 + h });
      const seen = new Set<string>();
      for (const m of mats) for (let x = 0; x < m.w; x++) for (let z = 0; z < m.h; z++) {
        const k = `${m.x + x},${m.z + z}`;
        expect(seen.has(k), `重なり ${w}x${h}`).toBe(false);
        seen.add(k);
        expect(m.x + x).toBeGreaterThanOrEqual(2); expect(m.x + x).toBeLessThan(2 + w);
        expect(m.z + z).toBeGreaterThanOrEqual(3); expect(m.z + z).toBeLessThan(3 + h);
      }
      expect(seen.size, `${w}x${h}`).toBe(w * h);
      expect(mats.filter((m) => m.w === m.h).length, `${w}x${h}`).toBe((w * h) % 2);
    }
  });

  it('4.5・6・8・10 畳は図の形（枚数）になる', () => {
    expect(layoutTatami({ x0: 0, z0: 0, x1: 3, z1: 3 }).length).toBe(5);
    expect(layoutTatami({ x0: 0, z0: 0, x1: 4, z1: 3 }).length).toBe(6);
    expect(layoutTatami({ x0: 0, z0: 0, x1: 4, z1: 4 }).length).toBe(8);
    expect(layoutTatami({ x0: 0, z0: 0, x1: 5, z1: 4 }).length).toBe(10);
  });

  it('6・8・10 畳は 4 枚の角が 1 点に集まらない', () => {
    for (const [w, h] of [[4, 3], [4, 4], [5, 4]]) {
      const mats = layoutTatami({ x0: 0, z0: 0, x1: w, z1: h });
      const count = new Map<string, number>();
      for (const m of mats) for (const [cx, cz] of [[m.x, m.z], [m.x + m.w, m.z], [m.x, m.z + m.h], [m.x + m.w, m.z + m.h]]) {
        if (cx > 0 && cx < w && cz > 0 && cz < h) count.set(`${cx},${cz}`, (count.get(`${cx},${cz}`) ?? 0) + 1);
      }
      expect(Math.max(...count.values()), `${w}x${h}`).toBeLessThan(4);
    }
  });
});
