// 当たり判定の空間分割（1 m 格子）。数千個の箱から、プレイヤーの近くだけを取り出す。

import type { Box } from './collision';

export class CollisionWorld {
  private grid = new Map<number, number[]>();
  private stamp: Uint32Array;
  private frame = 1;

  constructor(private boxes: Box[]) {
    this.stamp = new Uint32Array(boxes.length);
    boxes.forEach((b, i) => {
      const huge = (b.maxX - b.minX) * (b.maxZ - b.minZ) > 400;
      if (huge) { this.bucket(1e9).push(i); return; }
      for (let x = Math.floor(b.minX); x <= Math.floor(b.maxX); x++) {
        for (let z = Math.floor(b.minZ); z <= Math.floor(b.maxZ); z++) this.bucket(key(x, z)).push(i);
      }
    });
  }

  private bucket(k: number): number[] {
    let a = this.grid.get(k);
    if (!a) this.grid.set(k, (a = []));
    return a;
  }

  query(x: number, z: number, r: number, out: Box[] = []): Box[] {
    out.length = 0;
    this.frame++;
    const push = (i: number) => {
      if (this.stamp[i] === this.frame) return;
      this.stamp[i] = this.frame;
      out.push(this.boxes[i]);
    };
    for (let gx = Math.floor(x - r); gx <= Math.floor(x + r); gx++) {
      for (let gz = Math.floor(z - r); gz <= Math.floor(z + r); gz++) for (const i of this.grid.get(key(gx, gz)) ?? []) push(i);
    }
    for (const i of this.grid.get(1e9) ?? []) push(i);
    return out;
  }
}

const key = (x: number, z: number) => (x + 2048) * 4096 + (z + 2048);
