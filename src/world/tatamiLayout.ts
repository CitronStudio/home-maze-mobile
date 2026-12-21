// 畳の敷き方（祝儀敷き：4 枚の角が 1 点に集まらない並べ方）。
// 1 畳 = 1×2 マス。半畳 = 1×1 マス。
// 4.5 畳は風車、6・8 畳は外周に長辺を並べて中央に 2 枚、10 畳はそれに縦 2 枚、という伝統的な形になる。

export interface Mat { x: number; z: number; w: number; h: number }
export interface MRect { x0: number; z0: number; x1: number; z1: number }

export function layoutTatami(r: MRect): Mat[] {
  const out: Mat[] = [];
  const hRow = (x0: number, x1: number, z: number) => {
    let x = x0;
    for (; x + 2 <= x1; x += 2) out.push({ x, z, w: 2, h: 1 });
    if (x < x1) out.push({ x, z, w: 1, h: 1 });
  };
  const vCol = (x: number, z0: number, z1: number) => {
    let z = z0;
    for (; z + 2 <= z1; z += 2) out.push({ x, z, w: 1, h: 2 });
    if (z < z1) out.push({ x, z, w: 1, h: 1 });
  };
  const fill = (a: MRect) => {
    const w = a.x1 - a.x0, h = a.z1 - a.z0;
    if (w <= 0 || h <= 0) return;
    if (h === 1) return hRow(a.x0, a.x1, a.z0);
    if (w === 1) return vCol(a.x0, a.z0, a.z1);
    if (w === 3 && h === 3) {
      // 風車（中央が半畳）
      out.push({ x: a.x0, z: a.z0, w: 2, h: 1 }, { x: a.x0 + 2, z: a.z0, w: 1, h: 2 },
        { x: a.x0 + 1, z: a.z0 + 2, w: 2, h: 1 }, { x: a.x0, z: a.z0 + 1, w: 1, h: 2 },
        { x: a.x0 + 1, z: a.z0 + 1, w: 1, h: 1 });
      return;
    }
    if (w % 2 === 1 && h % 2 === 0) { vCol(a.x1 - 1, a.z0, a.z1); return fill({ ...a, x1: a.x1 - 1 }); }
    if (w % 2 === 0 && h % 2 === 1) { hRow(a.x0, a.x1, a.z0); return fill({ ...a, z0: a.z0 + 1 }); }
    if (w % 2 === 1 && h % 2 === 1) {
      // 上の段と右の列を回して、右下の角だけ半畳にする
      hRow(a.x0, a.x1 - 1, a.z0);
      vCol(a.x1 - 1, a.z0, a.z1 - 1);
      out.push({ x: a.x1 - 1, z: a.z1 - 1, w: 1, h: 1 });
      return fill({ x0: a.x0, z0: a.z0 + 1, x1: a.x1 - 1, z1: a.z1 });
    }
    // 縦横とも偶数
    if (h >= 4) {
      hRow(a.x0, a.x1, a.z0);
      hRow(a.x0, a.x1, a.z1 - 1);
      return fill({ ...a, z0: a.z0 + 1, z1: a.z1 - 1 });
    }
    if (w >= 4) {
      vCol(a.x0, a.z0, a.z1);
      vCol(a.x1 - 1, a.z0, a.z1);
      return fill({ ...a, x0: a.x0 + 1, x1: a.x1 - 1 });
    }
    // 2×2：横長 2 枚を縦に重ねる
    hRow(a.x0, a.x1, a.z0);
    hRow(a.x0, a.x1, a.z0 + 1);
  };
  fill(r);
  return out;
}
