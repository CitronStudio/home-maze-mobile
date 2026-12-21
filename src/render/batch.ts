// 静的なジオメトリをマテリアルごとにまとめて 1 メッシュにする（描画呼び出しを減らす）。
// ver.3 はリアル調なので輪郭線は描かない（line / boxEdges / outline 引数は互換のため残して何もしない）。

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Box } from '../player/collision';
import { lineMat, type Surf } from './materials';
import { IS_TOUCH } from '../ui/device';
import { FLOOR_H } from '../world/constants';

/**
 * スマホでは、まとめたメッシュをさらに区画（CHUNK m 四方 × 階）ごとに分ける。
 * 家全体が 1 つの大きなメッシュだと画面外の部分まで毎回描くことになるので、
 * 区画に分けて「視界の外」「2 階以上離れた階」を描かないようにする（描画の負荷を下げる）。
 */
const CHUNK = IS_TOUCH ? 12 : 0;

export class Batch {
  private groups = new Map<string, Map<THREE.Material, THREE.BufferGeometry[]>>();
  private bands = new Map<string, number>();
  /** true の間に足したもの（庭・隣家など屋外）は、どの階からも窓越しに見えるので階で間引かない */
  outdoor = false;
  private lines: number[] = [];

  add(geo: THREE.BufferGeometry, mat: THREE.Material): void {
    if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    const g = geo.index ? geo.toNonIndexed() : geo;
    let key = '';
    if (CHUNK) {
      g.computeBoundingBox();
      const b = g.boundingBox!;
      const band = Math.floor(((b.min.y + b.max.y) / 2 + 0.05) / FLOOR_H);
      key = `${Math.floor((b.min.x + b.max.x) / 2 / CHUNK)},${band},${Math.floor((b.min.z + b.max.z) / 2 / CHUNK)}`;
      if (this.outdoor) key = `o${key}`;
      else this.bands.set(key, band);
    }
    let byMat = this.groups.get(key);
    if (!byMat) this.groups.set(key, (byMat = new Map()));
    let list = byMat.get(mat);
    if (!list) byMat.set(mat, (list = []));
    list.push(g);
  }

  /** 箱を追加。surf を渡すとワールド座標基準で UV を貼る（テクスチャが継ぎ目なくつながる） */
  box(b: Box, m: THREE.Material | Surf, _outline = false): void {
    const sx = b.maxX - b.minX, sy = b.maxY - b.minY, sz = b.maxZ - b.minZ;
    if (sx <= 1e-5 || sy <= 1e-5 || sz <= 1e-5) return;
    const geo = new THREE.BoxGeometry(sx, sy, sz);
    geo.translate((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2);
    if ('uv' in m) planarUV(geo, m.uv.x, m.uv.y);
    this.add(geo, 'uv' in m ? m.mat : m);
  }

  line(..._p: number[]): void {}

  boxEdges(_b: Box): void {}

  edgesOf(_geo: THREE.BufferGeometry, _angle = 35): void {}

  /** グループ（家具など）を現在の行列のまま取り込む */
  object(obj: THREE.Object3D): void {
    obj.updateMatrixWorld(true);
    obj.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const g = (o.geometry as THREE.BufferGeometry).clone();
      g.applyMatrix4(o.matrixWorld);
      this.add(g, o.material as THREE.Material);
    });
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    for (const [key, byMat] of this.groups) for (const [mat, list] of byMat) {
      const merged = mergeGeometries(list, false);
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.matrixAutoUpdate = false;
      const transparent = (mat as THREE.Material).transparent;
      if (transparent) mesh.renderOrder = 2;
      mesh.castShadow = !transparent && !(mat as THREE.Material).userData.noShadow;
      mesh.receiveShadow = true;
      // 何階の高さにあるか（0 = 1階）。スマホで離れた階を描かないために使う
      if (CHUNK && this.bands.has(key)) mesh.userData.band = this.bands.get(key);
      group.add(mesh);
      for (const g of list) g.dispose();
    }
    if (this.lines.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.lines, 3));
      const ls = new THREE.LineSegments(g, lineMat());
      ls.matrixAutoUpdate = false;
      group.add(ls);
    }
    this.groups.clear();
    this.bands.clear();
    this.lines = [];
    return group;
  }
}

export function planarUV(geo: THREE.BufferGeometry, sx: number, sy: number): void {
  const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (ny > 0.5) uv.setXY(i, x / sx, z / sy);
    else if (nx > 0.5) uv.setXY(i, z / sx, y / sy);
    else uv.setXY(i, x / sx, y / sy);
  }
  uv.needsUpdate = true;
}
