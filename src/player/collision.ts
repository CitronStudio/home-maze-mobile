// 箱（AABB）だけで構成された簡易当たり判定。部屋が箱型中心なので自前実装で十分。

export interface Box {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): Box {
  return {
    minX: cx - sx / 2, maxX: cx + sx / 2,
    minY: cy - sy / 2, maxY: cy + sy / 2,
    minZ: cz - sz / 2, maxZ: cz + sz / 2,
  };
}

/** 円（プレイヤーの水平断面）と箱の xz 重なり */
export function circleOverlaps(b: Box, x: number, z: number, r: number): boolean {
  const cx = Math.max(b.minX, Math.min(x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
  const dx = x - cx;
  const dz = z - cz;
  return dx * dx + dz * dz < r * r;
}

/** 円を箱から押し出す。押し出し法線を返す（重なりなしなら null） */
export function pushOut(b: Box, p: { x: number; z: number }, r: number): { nx: number; nz: number } | null {
  const cx = Math.max(b.minX, Math.min(p.x, b.maxX));
  const cz = Math.max(b.minZ, Math.min(p.z, b.maxZ));
  const dx = p.x - cx;
  const dz = p.z - cz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return null;
  if (d2 > 1e-10) {
    const d = Math.sqrt(d2);
    const nx = dx / d;
    const nz = dz / d;
    p.x += nx * (r - d);
    p.z += nz * (r - d);
    return { nx, nz };
  }
  // 中心が箱の中：最短の面から押し出す
  const opts = [
    { pen: p.x - b.minX, nx: -1, nz: 0 },
    { pen: b.maxX - p.x, nx: 1, nz: 0 },
    { pen: p.z - b.minZ, nx: 0, nz: -1 },
    { pen: b.maxZ - p.z, nx: 0, nz: 1 },
  ].sort((a, c) => a.pen - c.pen)[0];
  p.x += opts.nx * (opts.pen + r);
  p.z += opts.nz * (opts.pen + r);
  return { nx: opts.nx, nz: opts.nz };
}
