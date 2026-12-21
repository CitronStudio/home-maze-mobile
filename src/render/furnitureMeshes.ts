// 家具・什器の見た目。ver.3 は物理ベースの素材（木目・布の織り目の凹凸、金属・ガラス・陶器のツヤ）でリアル調に。
// 原点 = 外形の中心・床面、正面 = +z。外形（当たり判定）は world/catalog.ts と一致させる。
// 後からモデル素材に差し替えるときは buildFurniture の中身を GLTF 読み込みに置き換える。

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { FurnitureKind } from '../world/types';
import { OFFSET, color, metal, pbr, tex } from './materials';
import { fabricPbr, furnitureWoodPbr, type FabricPattern } from './pbr';
import { makeTex } from './textures';

// ───────── テクスチャ ─────────

type Pattern = 'plain' | 'asanoha' | 'stripe' | 'flower' | 'check';

/** 掛け軸の絵（水墨画 4 種：山水・竹・日の出と鶴・梅） */
function paintingTex(v: number) {
  return makeTex(`ff-sumie${v}`, 256, 768, (g, w, h, rng) => {
    const paper = g.createLinearGradient(0, 0, 0, h);
    paper.addColorStop(0, '#f2ead6');
    paper.addColorStop(1, '#e8dcc0');
    g.fillStyle = paper;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(150,120,70,${rng.next() * 0.08})`; g.fillRect(rng.next() * w, rng.next() * h, 1, 2); }
    const ink = (a: number) => `rgba(28,28,30,${a})`;
    const wash = (y0: number, y1: number, pts: (x: number) => number, a: number) => {
      const grd = g.createLinearGradient(0, y0, 0, y1);
      grd.addColorStop(0, ink(a));
      grd.addColorStop(1, ink(0));
      g.fillStyle = grd;
      g.beginPath();
      g.moveTo(0, y1);
      for (let x = 0; x <= w; x += 6) g.lineTo(x, pts(x));
      g.lineTo(w, y1);
      g.fill();
    };
    const brush = (x0: number, y0: number, x1: number, y1: number, wd: number, a: number) => {
      g.strokeStyle = ink(a);
      g.lineCap = 'round';
      g.lineWidth = wd;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo((x0 + x1) / 2 + (rng.next() - 0.5) * 10, (y0 + y1) / 2 + (rng.next() - 0.5) * 10, x1, y1);
      g.stroke();
    };
    let words = '';
    switch (v % 4) {
      case 0: { // 山水：重なる山と霞、松と小舟
        wash(200, 420, (x) => 260 - Math.abs(Math.sin(x * 0.02)) * 120 - Math.sin(x * 0.05) * 15, 0.55);
        wash(330, 520, (x) => 400 - Math.abs(Math.sin(x * 0.03 + 1)) * 80, 0.45);
        wash(470, 640, (x) => 520 - Math.abs(Math.sin(x * 0.025 + 2)) * 50, 0.6);
        for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(242,234,214,0.55)'; g.fillRect(0, 330 + i * 40, w, 14); }
        brush(60, 640, 80, 520, 5, 0.85);
        for (let i = 0; i < 5; i++) { g.fillStyle = ink(0.75); g.beginPath(); g.ellipse(80 + (i % 2 ? 18 : -14), 530 + i * 18, 26 - i * 2, 6, 0, 0, Math.PI * 2); g.fill(); }
        brush(170, 600, 205, 600, 3, 0.7); brush(186, 600, 186, 585, 1.5, 0.7);
        words = '山高月小';
        break;
      }
      case 1: { // 竹
        for (const [x, a] of [[90, 0.8], [140, 0.45], [180, 0.65]] as [number, number][]) {
          for (let y = 140; y < 720; y += 70) { brush(x, y, x + 2, y + 64, 9, a); g.fillStyle = ink(a); g.fillRect(x - 6, y + 64, 14, 3); }
        }
        for (let i = 0; i < 26; i++) {
          const x = 70 + rng.next() * 130, y = 180 + rng.next() * 420, d = rng.next() < 0.5 ? -1 : 1;
          g.fillStyle = ink(0.4 + rng.next() * 0.45);
          g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + d * 22, y + 4, x + d * 44, y + 14); g.quadraticCurveTo(x + d * 20, y + 10, x, y); g.fill();
        }
        words = '竹林清風';
        break;
      }
      case 2: { // 日の出と鶴
        g.fillStyle = 'rgba(200,60,40,0.85)';
        g.beginPath(); g.arc(150, 300, 52, 0, Math.PI * 2); g.fill();
        wash(560, 700, (x) => 600 + Math.sin(x * 0.06) * 10, 0.4);
        for (let k = 0; k < 2; k++) {
          const cx = 90 + k * 70, cy = 410 + k * 50;
          g.fillStyle = ink(0.85);
          g.beginPath(); g.moveTo(cx - 40, cy - 14); g.quadraticCurveTo(cx - 10, cy - 30, cx, cy); g.quadraticCurveTo(cx + 10, cy - 30, cx + 40, cy - 16); g.quadraticCurveTo(cx + 10, cy - 8, cx, cy + 4); g.quadraticCurveTo(cx - 10, cy - 8, cx - 40, cy - 14); g.fill();
          brush(cx, cy, cx + 30, cy + 18, 2, 0.8);
          g.fillStyle = 'rgba(200,60,40,0.9)'; g.beginPath(); g.arc(cx - 2, cy - 2, 2.5, 0, Math.PI * 2); g.fill();
        }
        words = '旭日昇天';
        break;
      }
      default: { // 梅
        brush(40, 700, 120, 520, 12, 0.85); brush(120, 520, 200, 380, 7, 0.8); brush(120, 520, 70, 420, 5, 0.75); brush(200, 380, 230, 300, 3, 0.7);
        for (let i = 0; i < 22; i++) {
          const t = rng.next();
          const x = 60 + t * 170 + (rng.next() - 0.5) * 40, y = 680 - t * 360 + (rng.next() - 0.5) * 40;
          for (let p = 0; p < 5; p++) { g.fillStyle = 'rgba(214,120,140,0.75)'; g.beginPath(); g.arc(x + Math.cos(p * 1.256) * 5, y + Math.sin(p * 1.256) * 5, 4, 0, Math.PI * 2); g.fill(); }
          g.fillStyle = 'rgba(230,190,80,0.9)'; g.fillRect(x - 1, y - 1, 2, 2);
        }
        words = '梅花香';
      }
    }
    // 賛（縦書き）と落款
    g.fillStyle = ink(0.85);
    g.font = '600 26px "HG行書体", "HGP行書体", "Yu Mincho", "Hiragino Mincho ProN", serif';
    g.textAlign = 'center';
    [...words].forEach((c, i) => g.fillText(c, w - 34, 70 + i * 32));
    g.fillStyle = 'rgba(190,40,30,0.9)';
    g.fillRect(w - 46, 80 + words.length * 32, 22, 22);
    g.strokeStyle = 'rgba(255,230,220,0.8)';
    g.lineWidth = 1.5;
    g.strokeRect(w - 42, 84 + words.length * 32, 14, 14);
  }, false);
}

/** 表装の金襴（裂地） */
function brocadeTex() {
  const t = makeTex('ff-kinran', 64, 64, (g, w, h) => {
    g.fillStyle = '#3f5a52';
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(214,180,100,0.7)';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const x = i * 16 + (j % 2) * 8 + 4, y = j * 16 + 4;
      g.beginPath(); g.moveTo(x, y - 3); g.lineTo(x + 3, y); g.lineTo(x, y + 3); g.lineTo(x - 3, y); g.fill();
    }
  });
  t.repeat.set(4, 11);
  return t;
}

// ───────── マテリアル ─────────

const WOOD = {
  light: () => pbr('fw-light', furnitureWoodPbr('light', '#c49a68', 'rgba(110,65,30,A)', 0.42)),
  mid: () => pbr('fw-mid', furnitureWoodPbr('mid', '#8c5a34', 'rgba(50,25,10,A)', 0.4)),
  dark: () => pbr('fw-dark', furnitureWoodPbr('dark', '#4e3020', 'rgba(20,8,3,A)', 0.38)),
  kiri: () => pbr('fw-kiri', furnitureWoodPbr('kiri', '#d6b992', 'rgba(130,90,55,A)', 0.55)),
};
const FABRIC = (key: string, base: string, ink: string, p: Pattern | FabricPattern) =>
  pbr(`ff-${key}`, fabricPbr(key, base, ink, p as FabricPattern), { normal: 0.6 });

const M = {
  white: () => color(0xefede7, { roughness: 0.45 }),
  porcelain: () => color(0xf7f6f2, { roughness: 0.1 }),
  steel: () => metal(0xc4c9ce, 0.32),
  chrome: () => metal(0xe5e8eb, 0.1),
  black: () => color(0x1c1c1e, { roughness: 0.3 }),
  gold: () => metal(0xd4a940, 0.3),
  brass: () => metal(0xc79a44, 0.28),
  dark: () => color(0x2e2e30, { roughness: 0.45 }),
  rubber: () => color(0x3a3a3a, { roughness: 0.9 }),
  screen: () => color(0x0c1216, { roughness: 0.06, metalness: 0.3 }),
  glass: () => color(0x9cc4d6, { roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.45 }),
  water: () => color(0x7fb8cc, { roughness: 0.03, metalness: 0.2 }),
  paper: () => color(0xfff4d6, { roughness: 0.9 }),
  mirror: () => metal(0xdfe7ea, 0.03),
  stone: () => color(0xecebe7, { roughness: 0.18 }),
  lacquer: () => color(0x111113, { roughness: 0.12 }),
  cardboard: () => tex('ff-card', makeTex('ff-card', 128, 128, (g, w, h, rng) => {
    g.fillStyle = '#c99c64';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(90,60,30,${rng.next() * 0.12})`; g.fillRect(rng.next() * w, rng.next() * h, 1, 3); }
    g.strokeStyle = 'rgba(60,40,20,0.5)';
    g.strokeRect(40, 50, 48, 28);
    g.fillStyle = 'rgba(60,40,20,0.5)';
    g.fillRect(48, 58, 32, 4);
  }), { roughness: 0.9 }),
};

// ───────── 部品 ─────────

/** 箱の UV を、ローカル座標から（sc m = テクスチャ 1 枚）で貼り直す。細長い板でも木目が伸びない */
function localUV(g: THREE.BufferGeometry, sc: number) {
  const pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv;
  g.computeBoundingBox();
  const s = new THREE.Vector3();
  g.boundingBox!.getSize(s);
  // 木目（テクスチャの横方向）が、その面の長い辺に沿うように向きを選ぶ
  const set = (i: number, a: number, b: number, la: number, lb: number) => (la >= lb ? uv.setXY(i, a / sc, b / sc) : uv.setXY(i, b / sc, a / sc));
  for (let i = 0; i < pos.count; i++) {
    const nx = Math.abs(nor.getX(i)), ny = Math.abs(nor.getY(i));
    const x = pos.getX(i) + 0.37, y = pos.getY(i) + 0.21, z = pos.getZ(i) + 0.13;
    if (ny > 0.5) set(i, x, z, s.x, s.z);
    else if (nx > 0.5) set(i, z, y, s.z, s.y);
    else set(i, x, y, s.x, s.y);
  }
}

/** 葉 1 枚（切れ込みのある楕円を、縦に反らせ横に丸めた面）。根元が原点で +y へ伸びる */
function leafGeo(len: number, wid: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.bezierCurveTo(wid * 0.6, len * 0.05, wid * 0.62, len * 0.75, 0, len);
  s.bezierCurveTo(-wid * 0.62, len * 0.75, -wid * 0.6, len * 0.05, 0, 0);
  // 切れ込み（左右に数本）
  for (const side of [1, -1]) for (const t of [0.35, 0.55, 0.75]) {
    const hole = new THREE.Path();
    const x0 = side * wid * 0.12, y0 = len * t;
    hole.moveTo(x0, y0);
    hole.lineTo(side * wid * 0.42, y0 + len * 0.05);
    hole.lineTo(side * wid * 0.42, y0 + len * 0.075);
    hole.lineTo(x0, y0 + len * 0.02);
    s.holes.push(hole);
  }
  const g = new THREE.ShapeGeometry(s, 6);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i);
    p.setZ(i, -((y / len) ** 2) * len * 0.35 - (x / wid) ** 2 * wid * 0.3);
  }
  g.computeVertexNormals();
  return g;
}

class B {
  readonly g = new THREE.Group();

  private put(geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, outline: boolean): THREE.Mesh {
    if (geo instanceof THREE.BoxGeometry || geo instanceof RoundedBoxGeometry) localUV(geo, 0.7);
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    if (!outline) mesh.userData.noOutline = true;
    this.g.add(mesh);
    return mesh;
  }

  /** 箱（y は底面） */
  box(w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, outline = true): THREE.Mesh {
    return this.put(new THREE.BoxGeometry(w, h, d), m, x, y + h / 2, z, outline);
  }

  /** 角を丸めた箱（y は底面） */
  rbox(w: number, h: number, d: number, r: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh {
    const rr = Math.min(r, w / 2 - 1e-3, h / 2 - 1e-3, d / 2 - 1e-3);
    return this.put(new RoundedBoxGeometry(w, h, d, 2, rr), m, x, y + h / 2, z, false);
  }

  cyl(rt: number, rb: number, h: number, x: number, y: number, z: number, m: THREE.Material, seg = 14): THREE.Mesh {
    return this.put(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y + h / 2, z, false);
  }

  sphere(r: number, x: number, y: number, z: number, m: THREE.Material, sx = 1, sy = 1, sz = 1): THREE.Mesh {
    const mesh = this.put(new THREE.SphereGeometry(r, 10, 8), m, x, y, z, false);
    mesh.scale.set(sx, sy, sz);
    return mesh;
  }

  torus(r: number, t: number, x: number, y: number, z: number, m: THREE.Material, arc = Math.PI * 2): THREE.Mesh {
    return this.put(new THREE.TorusGeometry(r, t, 8, 24, arc), m, x, y, z, false);
  }

  /** 回転体（points は [半径, 高さ]、y は底面） */
  lathe(points: [number, number][], x: number, y: number, z: number, m: THREE.Material, seg = 20): THREE.Mesh {
    const geo = new THREE.LatheGeometry(points.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    return this.put(geo, m, x, y, z, false);
  }

  /** 引き出しの取っ手（金属の小さな棒） */
  pull(x: number, y: number, z: number, w = 0.08) {
    this.rbox(w, 0.016, 0.018, 0.007, x, y - 0.008, z, M.brass());
  }

  /** 先細りの脚 */
  leg(x: number, z: number, h: number, m: THREE.Material, top = 0.022, bottom = 0.016) {
    this.cyl(top, bottom, h, x, 0, z, m, 10);
  }
}

// ───────── 家具 ─────────

export function buildFurniture(kind: FurnitureKind, variant = 0): THREE.Group {
  const b = new B();
  switch (kind) {
    case 'chabudai': {
      const w = WOOD.mid();
      b.cyl(0.45, 0.45, 0.03, 0, 0.3, 0, w, 40);
      b.cyl(0.44, 0.43, 0.012, 0, 0.288, 0, w, 40);
      b.cyl(0.38, 0.38, 0.05, 0, 0.24, 0, WOOD.dark(), 32);
      for (const [x, z] of [[0.24, 0.24], [-0.24, 0.24], [0.24, -0.24], [-0.24, -0.24]]) b.leg(x, z, 0.26, WOOD.dark(), 0.024, 0.018);
      // 急須と湯のみ
      b.lathe([[0, 0], [0.045, 0], [0.06, 0.04], [0.05, 0.08], [0.02, 0.085], [0, 0.09]], 0.08, 0.33, -0.06, color(0x7a6a58));
      b.cyl(0.006, 0.01, 0.06, 0.15, 0.36, -0.06, color(0x7a6a58), 8).rotation.z = -1.0;
      b.lathe([[0, 0], [0.026, 0], [0.032, 0.06], [0.03, 0.062], [0, 0.062]], -0.1, 0.33, 0.06, color(0xe8e0cc));
      break;
    }
    case 'zataku': {
      const w = WOOD.dark();
      b.rbox(1.0, 0.045, 0.6, 0.012, 0, 0.305, 0, w);
      b.box(0.9, 0.06, 0.5, 0, 0.245, 0, w);
      for (const sx of [-1, 1]) b.rbox(0.08, 0.25, 0.5, 0.02, sx * 0.42, 0, 0, w);
      break;
    }
    case 'zabuton': {
      const f = FABRIC(`zabuton${variant % 4}`, ['#5e86b3', '#b5574d', '#6f9a5e', '#b8923e'][((variant % 4) + 4) % 4], 'rgba(255,255,255,0.35)', 'asanoha');
      b.rbox(0.5, 0.075, 0.5, 0.034, 0, 0, 0, f);
      b.sphere(0.012, 0, 0.078, 0, color(0xe8d8a8));
      for (const [x, z] of [[0.23, 0.23], [-0.23, 0.23], [0.23, -0.23], [-0.23, -0.23]]) {
        b.sphere(0.014, x * 1.04, 0.038, z * 1.04, color(0xe8d8a8));
        b.cyl(0.006, 0.012, 0.035, x * 1.07, 0.02, z * 1.07, color(0xe8d8a8), 6);
      }
      break;
    }
    case 'tv': {
      const w = WOOD.dark();
      b.rbox(0.75, 0.42, 0.44, 0.015, 0, 0, 0, w);
      b.box(0.33, 0.28, 0.01, -0.17, 0.08, 0.22, M.glass());
      b.box(0.33, 0.28, 0.01, 0.17, 0.08, 0.22, M.glass());
      b.pull(-0.03, 0.22, 0.228, 0.03); b.pull(0.03, 0.22, 0.228, 0.03);
      // ブラウン管テレビ
      b.rbox(0.6, 0.46, 0.42, 0.04, 0, 0.42, -0.01, color(0x7d7b76));
      b.rbox(0.5, 0.36, 0.02, 0.03, -0.04, 0.47, 0.2, M.screen());
      b.box(0.07, 0.3, 0.012, 0.25, 0.5, 0.205, color(0x5e5c58));
      for (let i = 0; i < 4; i++) b.cyl(0.012, 0.012, 0.012, 0.25, 0.53 + i * 0.06, 0.212, color(0xb8b5ae), 10).rotation.x = Math.PI / 2;
      b.cyl(0.004, 0.004, 0.32, -0.1, 0.88, -0.05, M.chrome(), 6).rotation.z = 0.5;
      b.cyl(0.004, 0.004, 0.32, 0.08, 0.88, -0.05, M.chrome(), 6).rotation.z = -0.5;
      break;
    }
    case 'tansu': {
      const w = WOOD.kiri();
      b.rbox(0.9, 1.15, 0.45, 0.01, 0, 0.05, 0, w);
      b.box(0.86, 0.05, 0.41, 0, 0, 0, WOOD.dark());
      b.rbox(0.92, 0.03, 0.47, 0.01, 0, 1.19, 0, WOOD.mid());
      const rows = [0.12, 0.38, 0.62, 0.86];
      rows.forEach((y, i) => {
        const hh = i === 0 ? 0.24 : 0.22;
        if (i === 3) {
          b.box(0.4, hh, 0.012, -0.21, y, 0.226, w);
          b.box(0.4, hh, 0.012, 0.21, y, 0.226, w);
          b.torus(0.022, 0.004, -0.21, y + hh / 2, 0.236, M.dark());
          b.torus(0.022, 0.004, 0.21, y + hh / 2, 0.236, M.dark());
        } else {
          b.box(0.82, hh, 0.012, 0, y, 0.226, w);
          for (const sx of [-0.24, 0.24]) {
            b.box(0.09, 0.05, 0.004, sx, y + hh / 2 - 0.025, 0.233, M.dark(), false);
            b.torus(0.03, 0.004, sx, y + hh / 2 - 0.02, 0.238, M.dark(), Math.PI).rotation.z = Math.PI;
          }
        }
      });
      break;
    }
    case 'kakejiku': {
      // 表装（天地は金襴、中廻しは淡い裂）
      b.box(0.45, 1.2, 0.006, 0, 0.6, 0, tex('ff-kinran', brocadeTex()), false);
      b.box(0.39, 0.98, 0.007, 0, 0.71, 0, color(0xd8cdb0), false);
      const v = ((variant % 4) + 4) % 4;
      const art = new THREE.Mesh(new THREE.PlaneGeometry(0.33, 0.9), new THREE.MeshLambertMaterial({ map: paintingTex(v), ...OFFSET }));
      art.position.set(0, 1.18, 0.008);
      art.userData.noOutline = true;
      b.g.add(art);
      // 八双（上）と軸棒（下）。cyl の y は底面なので、横倒しにする前に高さの半分だけ下げる
      b.cyl(0.012, 0.012, 0.47, 0, 1.8 - 0.235, 0.006, WOOD.dark(), 10).rotation.z = Math.PI / 2;
      b.cyl(0.015, 0.015, 0.54, 0, 0.6 - 0.27, 0.008, WOOD.dark(), 10).rotation.z = Math.PI / 2;
      b.cyl(0.002, 0.002, 0.3, 0, 1.8, 0.004, color(0x6a5a40), 4);
      for (const sx of [-0.28, 0.28]) b.sphere(0.02, sx, 0.615, 0.006, color(0xe6dcc0));
      break;
    }
    case 'counter': {
      const cab = color(0xe4e1da, { roughness: 0.5 });
      b.box(1.8, 0.1, 0.52, 0, 0, -0.03, color(0x2c2b29, { roughness: 0.6 }));
      b.box(1.8, 0.72, 0.58, 0, 0.1, -0.01, cab);
      for (let i = 0; i < 4; i++) {
        const cx = -0.675 + i * 0.45;
        if (i === 3) {
          // 引き出し 3 段
          for (let k = 0; k < 3; k++) {
            const y = 0.14 + k * 0.205;
            b.box(0.43, 0.19, 0.016, cx, y, 0.287, cab);
            b.box(0.37, 0.13, 0.008, cx, y + 0.03, 0.299, cab);
            b.cyl(0.012, 0.009, 0.025, cx, y + 0.095, 0.3, M.brass(), 10).rotation.x = Math.PI / 2;
          }
        } else {
          b.box(0.43, 0.62, 0.016, cx, 0.14, 0.287, cab);
          b.box(0.35, 0.5, 0.008, cx, 0.2, 0.299, cab);
          b.cyl(0.012, 0.009, 0.025, cx + (i % 2 ? -0.17 : 0.17), 0.68, 0.3, M.brass(), 10).rotation.x = Math.PI / 2;
        }
      }
      b.rbox(1.82, 0.04, 0.62, 0.008, 0, 0.82, 0, M.stone());
      // シンク（ステンレスの槽）と水栓
      b.box(0.56, 0.004, 0.38, -0.4, 0.86, 0.02, M.steel());
      b.box(0.5, 0.003, 0.32, -0.4, 0.8605, 0.02, metal(0x8a9096, 0.35));
      b.cyl(0.018, 0.022, 0.03, -0.4, 0.86, -0.22, M.chrome(), 14);
      b.cyl(0.011, 0.011, 0.24, -0.4, 0.89, -0.22, M.chrome(), 12);
      const neck = b.torus(0.07, 0.011, -0.4, 1.13, -0.15, M.chrome(), Math.PI);
      neck.rotation.y = Math.PI / 2;
      b.cyl(0.011, 0.011, 0.07, -0.4, 1.06, -0.08, M.chrome(), 12);
      b.rbox(0.014, 0.012, 0.06, 0.005, -0.37, 1.1, -0.22, M.chrome());
      // ガスこんろ（黒いガラスの天板と鋳物の五徳）
      b.rbox(0.58, 0.05, 0.48, 0.012, 0.45, 0.86, 0, M.lacquer());
      for (const sx of [-0.13, 0.13]) {
        b.cyl(0.06, 0.065, 0.02, 0.45 + sx, 0.91, -0.02, metal(0x4a4a4c, 0.5), 18);
        b.cyl(0.035, 0.035, 0.012, 0.45 + sx, 0.93, -0.02, color(0x1a1a1a, { roughness: 0.6 }), 16);
        for (let k = 0; k < 4; k++) {
          const bar = b.box(0.2, 0.012, 0.012, 0.45 + sx, 0.94, -0.02, color(0x1d1d1f, { roughness: 0.55 }));
          bar.rotation.y = (k * Math.PI) / 4;
        }
      }
      for (const sx of [-0.15, 0, 0.15]) b.cyl(0.016, 0.016, 0.022, 0.45 + sx, 0.875, 0.245, M.chrome(), 12).rotation.x = Math.PI / 2;
      b.lathe([[0, 0], [0.09, 0], [0.1, 0.1], [0.1, 0.11], [0, 0.11]], 0.32, 0.95, -0.02, metal(0xc9cdd1, 0.25));
      break;
    }
    case 'fridge': {
      const body = color(0xc9cdcf, { roughness: 0.3, metalness: 0.55 });
      b.rbox(0.65, 1.65, 0.63, 0.04, 0, 0, -0.01, body);
      b.box(0.62, 0.006, 0.02, 0, 1.06, 0.31, color(0xb5bcb8), false);
      b.box(0.62, 0.006, 0.02, 0, 0.55, 0.31, color(0xb5bcb8), false);
      b.rbox(0.03, 0.3, 0.035, 0.012, 0.27, 1.15, 0.33, color(0xc8cec9));
      b.rbox(0.03, 0.22, 0.035, 0.012, 0.27, 0.72, 0.33, color(0xc8cec9));
      b.rbox(0.2, 0.025, 0.035, 0.01, 0, 0.45, 0.33, color(0xc8cec9));
      b.box(0.1, 0.08, 0.004, -0.15, 1.35, 0.322, color(0xe8c34a), false);
      b.box(0.08, 0.1, 0.004, -0.02, 1.3, 0.322, color(0xd9706a), false);
      break;
    }
    case 'diningTable': {
      const w = WOOD.light();
      b.rbox(1.1, 0.035, 0.75, 0.012, 0, 0.685, 0, w);
      b.box(0.98, 0.07, 0.63, 0, 0.615, 0, w);
      for (const [x, z] of [[0.49, 0.31], [-0.49, 0.31], [0.49, -0.31], [-0.49, -0.31]]) b.leg(x, z, 0.62, w, 0.026, 0.02);
      break;
    }
    case 'chair': {
      const w = WOOD.light();
      b.rbox(0.42, 0.035, 0.4, 0.012, 0, 0.42, 0.01, w);
      b.rbox(0.38, 0.03, 0.36, 0.012, 0, 0.455, 0.01, FABRIC('seat', '#c9a46a', 'rgba(0,0,0,0.12)', 'check'));
      for (const [x, z] of [[0.17, 0.17], [-0.17, 0.17]]) b.leg(x, z, 0.42, w, 0.018, 0.014);
      for (const x of [0.17, -0.17]) b.cyl(0.018, 0.016, 0.86, x, 0, -0.18, w, 10);
      for (let i = 0; i < 3; i++) b.rbox(0.36, 0.035, 0.02, 0.008, 0, 0.6 + i * 0.1, -0.18, w);
      break;
    }
    case 'deskChair': {
      const f = FABRIC(`chair${variant % 4}`, ['#5b84ad', '#c26b5e', '#6f9a5e', '#b8923e'][((variant % 4) + 4) % 4], 'rgba(0,0,0,0.1)', 'plain');
      b.rbox(0.46, 0.08, 0.44, 0.035, 0, 0.42, 0.01, f);
      b.rbox(0.42, 0.34, 0.06, 0.03, 0, 0.56, -0.2, f);
      b.box(0.04, 0.12, 0.03, 0, 0.47, -0.22, M.dark());
      b.cyl(0.025, 0.03, 0.36, 0, 0.07, 0, M.chrome(), 12);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const arm = b.rbox(0.03, 0.025, 0.22, 0.01, Math.sin(a) * 0.1, 0.05, Math.cos(a) * 0.1, M.dark());
        arm.rotation.y = a;
        b.sphere(0.022, Math.sin(a) * 0.21, 0.025, Math.cos(a) * 0.21, M.black());
      }
      break;
    }
    case 'bathtub': {
      // 槽は中が見えるように縁と側面で組み、湯を張る。半分に風呂ふた
      const shell = color(0xdbe8ec, { roughness: 0.12 });
      b.rbox(0.75, 0.12, 1.3, 0.03, 0, 0, 0, shell);
      for (const sx of [-1, 1]) b.rbox(0.07, 0.6, 1.3, 0.025, sx * 0.34, 0, 0, shell);
      for (const sz of [-1, 1]) b.rbox(0.75, 0.6, 0.07, 0.025, 0, 0, sz * 0.615, shell);
      b.box(0.62, 0.004, 1.16, 0, 0.47, 0, color(0x9fc9d6, { roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.7 }), false);
      b.box(0.6, 0.3, 1.14, 0, 0.12, 0, color(0xb9d6de, { roughness: 0.2 }), false);
      for (let k = 0; k < 3; k++) b.rbox(0.72, 0.025, 0.2, 0.01, 0, 0.6, -0.56 + k * 0.205, color(0xe9eef0, { roughness: 0.35 }));
      b.cyl(0.015, 0.015, 0.12, 0.25, 0.6, -0.64, M.chrome(), 10);
      b.lathe([[0, 0], [0.11, 0], [0.12, 0.1], [0.12, 0.105], [0, 0.105]], -0.15, 0.6, -0.62, color(0xe8c66a));
      break;
    }
    case 'bathStool': {
      const y = color(0xe8c66a);
      b.rbox(0.3, 0.04, 0.24, 0.015, 0, 0.2, 0, y);
      for (const sx of [-1, 1]) b.rbox(0.03, 0.2, 0.22, 0.01, sx * 0.12, 0, 0, y);
      b.lathe([[0, 0], [0.09, 0], [0.12, 0.11], [0.12, 0.115], [0, 0.115]], 0.32, 0, 0.06, color(0xc9a46a));
      break;
    }
    case 'toilet': {
      const p = M.porcelain();
      // 便器：外側から縁を回って内側へ下がる断面（内側も見えるよう両面）
      b.lathe([[0.001, 0], [0.12, 0], [0.11, 0.1], [0.14, 0.25], [0.18, 0.36], [0.18, 0.385], [0.15, 0.38], [0.1, 0.3], [0.05, 0.24], [0.001, 0.23]], 0, 0, 0.06, color(0xf7f6f2, { side: THREE.DoubleSide }));
      b.cyl(0.075, 0.075, 0.004, 0, 0.255, 0.06, M.water(), 20);
      const seat = b.torus(0.15, 0.025, 0, 0.405, 0.07, color(0xf1efe8));
      seat.rotation.x = Math.PI / 2;
      seat.scale.set(1, 1.2, 1);
      const lid = b.rbox(0.36, 0.025, 0.42, 0.012, 0, 0, 0, color(0xf1efe8));
      lid.position.set(0, 0.6, -0.15);
      lid.rotation.x = -1.35;
      b.rbox(0.38, 0.36, 0.17, 0.035, 0, 0.36, -0.235, p);
      b.rbox(0.4, 0.03, 0.19, 0.012, 0, 0.72, -0.235, p);
      b.rbox(0.05, 0.015, 0.02, 0.006, 0.15, 0.66, -0.14, M.chrome());
      break;
    }
    case 'senmenDai': {
      const cab = color(0xf3f1ea);
      b.rbox(0.75, 0.78, 0.48, 0.015, 0, 0, 0, cab);
      b.box(0.34, 0.62, 0.01, -0.18, 0.08, 0.24, cab);
      b.box(0.34, 0.62, 0.01, 0.18, 0.08, 0.24, cab);
      b.pull(-0.03, 0.62, 0.25, 0.01); b.pull(0.03, 0.62, 0.25, 0.01);
      b.rbox(0.77, 0.06, 0.5, 0.02, 0, 0.78, 0, M.porcelain());
      b.rbox(0.48, 0.012, 0.3, 0.06, 0, 0.836, 0.04, color(0xd7e6ee));
      b.cyl(0.013, 0.016, 0.16, 0, 0.84, -0.17, M.chrome(), 10);
      b.cyl(0.01, 0.01, 0.1, 0, 0.94, -0.12, M.chrome(), 8).rotation.x = Math.PI / 2;
      // 三面鏡
      b.rbox(0.72, 0.68, 0.12, 0.012, 0, 0.98, -0.18, cab);
      b.box(0.62, 0.56, 0.004, 0, 1.04, -0.118, M.mirror(), false);
      b.rbox(0.72, 0.06, 0.14, 0.015, 0, 1.64, -0.17, color(0xfff8e6));
      b.lathe([[0, 0], [0.025, 0], [0.025, 0.12], [0.012, 0.15], [0, 0.15]], 0.25, 0.84, -0.1, color(0x8fc4a8));
      break;
    }
    case 'washer': {
      b.rbox(0.6, 0.95, 0.6, 0.04, 0, 0, 0, color(0xf4f6f6));
      b.torus(0.17, 0.025, 0, 0.45, 0.305, color(0xd8dddf));
      const glass = b.cyl(0.15, 0.15, 0.02, 0, 0.45, 0.3, color(0x5d7580, { roughness: 0.05, metalness: 0.4 }), 28);
      glass.rotation.x = Math.PI / 2;
      b.box(0.56, 0.12, 0.01, 0, 0.8, 0.3, color(0xe1e6e8), false);
      b.cyl(0.03, 0.03, 0.02, 0.2, 0.86, 0.305, color(0xb8bec1), 16).rotation.x = Math.PI / 2;
      b.box(0.12, 0.04, 0.004, -0.12, 0.84, 0.306, color(0x3a5560), false);
      break;
    }
    case 'bed': {
      // 木のフレーム（鏡板のヘッド・フットボード、挽き物の脚）、マットレス、チェックの掛け布団、縞の毛布、枕
      const w = WOOD.dark();
      b.rbox(0.96, 0.16, 1.86, 0.01, 0, 0.12, 0, w);
      for (const [x, z] of [[0.46, 0.93], [-0.46, 0.93], [0.46, -0.93], [-0.46, -0.93]]) b.lathe([[0, 0], [0.025, 0], [0.03, 0.04], [0.022, 0.08], [0.03, 0.12], [0, 0.12]], x, 0, z, w, 12);
      for (const [zc, hh] of [[-0.95, 0.95], [0.95, 0.62]] as [number, number][]) {
        for (const sx of [-1, 1]) b.rbox(0.06, hh, 0.06, 0.01, sx * 0.47, 0.1, zc, w);
        b.box(0.88, hh - 0.32, 0.025, 0, 0.26, zc, w);
        b.rbox(1.0, 0.05, 0.07, 0.015, 0, 0.1 + hh - 0.05, zc, w);
        // 鏡板（浮き彫り）
        for (let k = 0; k < 3; k++) {
          const px = -0.28 + k * 0.28;
          for (const side of [1, -1]) b.box(0.22, hh - 0.44, 0.012, px, 0.32, zc + side * 0.018, WOOD.mid());
        }
      }
      b.rbox(0.92, 0.2, 1.84, 0.06, 0, 0.26, 0, FABRIC('mattress', '#e9e6de', 'rgba(0,0,0,0)', 'plain'));
      const duvet = FABRIC(`duvet${variant % 4}`, ['#b3443e', '#3f5f86', '#6c7d4e', '#b8863a'][((variant % 4) + 4) % 4], 'rgba(250,240,230,0.85)', 'tartan');
      b.rbox(0.99, 0.08, 1.3, 0.035, 0, 0.44, 0.27, duvet);
      for (const sx of [-1, 1]) b.rbox(0.02, 0.2, 1.3, 0.01, sx * 0.49, 0.28, 0.27, duvet);
      b.rbox(0.025, 0.2, 0.99, 0.01, 0, 0.28, 0.93, duvet).rotation.y = Math.PI / 2;
      b.rbox(1.0, 0.05, 0.34, 0.025, 0, 0.5, -0.32, FABRIC('blanket', '#e6dccb', 'rgba(40,50,70,0.75)', 'stripe'));
      for (const sx of [-0.22, 0.22]) b.rbox(0.42, 0.12, 0.3, 0.055, sx, 0.46, -0.74, FABRIC(`pillow${variant % 4}`, ['#a8443e', '#45638a', '#6c7d4e', '#b8863a'][((variant % 4) + 4) % 4], 'rgba(0,0,0,0)', 'plain'));
      break;
    }
    case 'desk': {
      const w = WOOD.light();
      b.rbox(1.0, 0.035, 0.55, 0.008, 0, 0.685, 0, w);
      b.box(0.36, 0.67, 0.52, 0.3, 0.015, 0, w);
      b.box(0.03, 0.67, 0.52, -0.475, 0.015, 0, w);
      b.box(0.6, 0.1, 0.5, -0.15, 0.575, 0, w);
      for (let i = 0; i < 3; i++) {
        b.box(0.34, 0.19, 0.012, 0.3, 0.05 + i * 0.205, 0.262, w);
        b.pull(0.3, 0.16 + i * 0.205, 0.272);
      }
      b.box(0.56, 0.08, 0.012, -0.15, 0.585, 0.262, w);
      b.pull(-0.15, 0.625, 0.272, 0.12);
      // 本立てと卓上ライト
      // 本立て（前が開いた棚）
      b.box(0.5, 0.285, 0.015, -0.15, 0.72, -0.262, w);
      for (const sx of [-0.393, 0.093]) b.box(0.015, 0.285, 0.2, sx, 0.72, -0.17, w);
      b.box(0.5, 0.015, 0.2, -0.15, 1.005, -0.17, w);
      ([0xd9534f, 0x5b8fd1, 0x6fb35b, 0xe8c66a, 0xefeadd] as number[]).forEach((c, i) => b.box(0.035, 0.24 - (i % 3) * 0.02, 0.16, -0.36 + i * 0.042, 0.72, -0.17, color(c), false));
      b.cyl(0.06, 0.07, 0.025, 0.35, 0.72, -0.15, M.white(), 16);
      b.cyl(0.008, 0.008, 0.32, 0.35, 0.745, -0.15, M.chrome(), 8);
      b.cyl(0.06, 0.04, 0.09, 0.3, 1.02, -0.1, M.white(), 16).rotation.z = 0.6;
      b.rbox(0.32, 0.01, 0.23, 0.003, -0.1, 0.72, 0.08, color(0xf7f4ec));
      break;
    }
    case 'bookshelf': {
      const w = WOOD.mid();
      b.box(0.8, 0.03, 0.3, 0, 1.57, 0, w);
      for (const sx of [-1, 1]) b.box(0.025, 1.57, 0.3, sx * 0.3875, 0, 0, w);
      b.box(0.75, 1.57, 0.012, 0, 0, -0.144, w);
      b.box(0.75, 0.06, 0.29, 0, 0, 0, w);
      // 落ち着いた布・革装の色（紺・栗・えんじ・青緑・深緑・茶・くすんだ紫・生成り）
      const cols = [0x2c3f6a, 0x6e3b2c, 0x7d2f2f, 0x3a6670, 0x44633c, 0x5e432b, 0x55486a, 0xa08a5c];
      const bookMats = cols.map((c) => color(c, { roughness: 0.62 }));
      const spineMat = color(0x14202e, { roughness: 0.5 });
      const gold = M.gold();
      const labelMat = color(0xe3d6b2);
      const hash = (n: number) => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
      for (let s = 0; s < 4; s++) {
        const y = 0.06 + s * 0.38;
        if (s > 0) b.box(0.75, 0.02, 0.28, 0, y - 0.02, 0, w);
        let x = -0.36;
        let set = s * 7 + variant * 3;
        while (x < 0.3) {
          // 同じ装丁の本を 3〜6 冊まとめて並べる（全集・シリーズ本のイメージ）
          const run = 3 + Math.floor(hash(set + 0.5) * 4);
          const ci = Math.floor(hash(set + 1.5) * cols.length);
          const bw = 0.034 + Math.floor(hash(set + 2.5) * 3) * 0.008;
          const bh = 0.25 + Math.floor(hash(set + 3.5) * 4) * 0.02;
          const bd = 0.2 - Math.floor(hash(set + 4.5) * 3) * 0.01;
          const bh5 = hash(set + 5.5);
          const bands = bh5 < 0.18 ? 0 : bh5 < 0.55 ? 1 : 2; // 0: 帯なし 1: 上下に1本 2: 上に2本+下に1本
          const lean = hash(set + 6.5) < 0.18 && x < 0.1 && s > 0;
          for (let k = 0; k < run && x < 0.3; k++) {
            if (lean && k === run - 1) {
              // 最後の1冊だけ寄りかかる
              const lb = b.box(bw, bh, bd, 0, 0, 0, bookMats[ci], false);
              lb.position.set(x + 0.06, y + bh / 2 * Math.cos(0.3), 0.01);
              lb.rotation.z = -0.3;
              x += 0.1;
              break;
            }
            const cx = x + bw / 2, front = 0.02 + bd / 2;
            // 本は数が多いので角丸にせず単純な箱（描画負荷対策）
            b.box(bw, bh, bd, cx, y, 0.02, bookMats[ci], false);
            if (bands > 0) {
              b.box(bw + 0.002, 0.007, 0.004, cx, y + bh * 0.88, front, gold, false);
              if (bands === 2) b.box(bw + 0.002, 0.007, 0.004, cx, y + bh * 0.82, front, gold, false);
              b.box(bw + 0.002, 0.007, 0.004, cx, y + bh * 0.12, front, gold, false);
            }
            // 背表紙のラベル（題名札）
            b.box(bw * 0.5, bh * 0.13, 0.004, cx, y + bh * 0.52, front, bands === 0 ? labelMat : spineMat, false);
            x += bw + 0.002;
          }
          set++;
        }
      }
      break;
    }
    case 'sofa': {
      const f = FABRIC(`sofa${variant % 4}`, ['#6f8fb0', '#b9776c', '#7f9f6f', '#b39a62'][((variant % 4) + 4) % 4], 'rgba(0,0,0,0.08)', 'plain');
      b.rbox(1.6, 0.2, 0.75, 0.04, 0, 0.08, 0, f);
      b.rbox(0.68, 0.14, 0.58, 0.06, -0.36, 0.27, 0.07, f);
      b.rbox(0.68, 0.14, 0.58, 0.06, 0.36, 0.27, 0.07, f);
      b.rbox(1.6, 0.48, 0.18, 0.07, 0, 0.27, -0.285, f);
      for (const sx of [-1, 1]) b.rbox(0.16, 0.36, 0.75, 0.07, sx * 0.72, 0.2, 0, f);
      for (const [x, z] of [[0.7, 0.3], [-0.7, 0.3], [0.7, -0.3], [-0.7, -0.3]]) b.cyl(0.02, 0.015, 0.08, x, 0, z, WOOD.dark(), 8);
      b.rbox(0.36, 0.3, 0.12, 0.06, -0.5, 0.42, -0.15, FABRIC('cushion', '#efe6cf', 'rgba(150,110,60,0.3)', 'flower'));
      break;
    }
    case 'lowTable': {
      const w = WOOD.dark();
      b.rbox(0.9, 0.035, 0.5, 0.01, 0, 0.365, 0, w);
      b.box(0.8, 0.02, 0.42, 0, 0.12, 0, w);
      for (const [x, z] of [[0.4, 0.2], [-0.4, 0.2], [0.4, -0.2], [-0.4, -0.2]]) b.leg(x, z, 0.365, w, 0.02, 0.016);
      b.lathe([[0, 0], [0.05, 0], [0.06, 0.03], [0.05, 0.12], [0.02, 0.18], [0, 0.18]], 0.25, 0.4, 0, color(0x5f8fa8));
      break;
    }
    case 'piano': {
      const lac = M.lacquer();
      b.rbox(1.4, 1.22, 0.42, 0.02, 0, 0.03, -0.14, lac);
      b.rbox(1.3, 0.1, 0.24, 0.01, 0, 0.66, 0.15, lac);
      b.box(1.2, 0.02, 0.15, 0, 0.75, 0.17, M.white());
      for (let i = 0; i < 28; i++) {
        if (i % 7 === 2 || i % 7 === 6) continue; // 黒鍵の並び（2 本・3 本）
        b.box(0.025, 0.02, 0.09, -0.58 + i * 0.043, 0.765, 0.13, lac, false);
      }
      b.box(1.3, 0.2, 0.02, 0, 0.8, 0.07, lac);
      b.box(0.36, 0.22, 0.012, 0, 0.84, 0.085, color(0xf5efdf), false);
      for (const sx of [-0.06, 0, 0.06]) b.rbox(0.03, 0.01, 0.07, 0.004, sx, 0.05, 0.12, M.gold());
      for (const sx of [-1, 1]) b.rbox(0.05, 0.62, 0.06, 0.01, sx * 0.6, 0.03, 0.24, lac);
      break;
    }
    case 'plant': {
      // 角形の陶器の鉢と、切れ込みのある大きな葉（何枚も重ねる）
      const pot = new THREE.CylinderGeometry(0.155, 0.12, 0.42, 4, 1);
      pot.rotateY(Math.PI / 4);
      const potMesh = new THREE.Mesh(pot, color(0x6f7478, { roughness: 0.35 }));
      potMesh.position.set(0, 0.21, 0);
      b.g.add(potMesh);
      b.cyl(0.1, 0.1, 0.01, 0, 0.4, 0, color(0x3a2a1c, { roughness: 1 }), 12);
      const greens = [0x2f6a2c, 0x3b7a33, 0x285c26];
      const stemM = color(0x4a6a32, { roughness: 0.6 });
      for (let i = 0; i < 13; i++) {
        const a = i * 2.399, up = 0.5 + (i / 13) * 0.42, out = 0.05 + (1 - i / 13) * 0.1;
        const top = new THREE.Vector3(Math.sin(a) * out, up, Math.cos(a) * out);
        const base = new THREE.Vector3(0, 0.4, 0);
        const dir = top.clone().sub(base);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.006, dir.length(), 6), stemM);
        stem.position.copy(base).addScaledVector(dir, 0.5);
        stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
        b.g.add(stem);
        const len = 0.17 + ((i * 7) % 5) * 0.02;
        const leaf = new THREE.Mesh(leafGeo(len, len * 0.8), color(greens[i % 3], { roughness: 0.4, side: THREE.DoubleSide }));
        leaf.position.copy(top);
        leaf.rotation.order = 'YXZ';
        leaf.rotation.y = a;
        leaf.rotation.x = 0.7 + (1 - i / 13) * 0.6;
        b.g.add(leaf);
      }
      break;
    }
    case 'getabako': {
      const w = WOOD.mid();
      b.rbox(1.1, 0.86, 0.35, 0.012, 0, 0.04, 0, w);
      b.box(1.06, 0.04, 0.31, 0, 0, 0, WOOD.dark());
      for (const sx of [-1, 1]) {
        b.box(0.53, 0.8, 0.01, sx * 0.27, 0.07, 0.176, w);
        b.pull(sx * 0.04, 0.6, 0.184, 0.012);
      }
      b.rbox(1.12, 0.03, 0.37, 0.008, 0, 0.9, 0, WOOD.dark());
      b.lathe([[0, 0], [0.05, 0], [0.07, 0.08], [0.03, 0.2], [0.035, 0.24], [0, 0.24]], 0.33, 0.93, 0, color(0x6f9ab0));
      b.sphere(0.04, 0.33, 1.2, 0, color(0xd9534f));
      b.rbox(0.18, 0.12, 0.12, 0.03, -0.3, 0.93, 0, color(0xe8dcc0));
      break;
    }
    case 'umbrellaStand': {
      b.lathe([[0, 0], [0.1, 0], [0.12, 0.45], [0.115, 0.46], [0, 0.46]], 0, 0, 0, color(0x6f8a9a));
      for (const [x, z, c, r] of [[0.03, 0.02, 0x4f7fbf, 0.1], [-0.04, -0.02, 0xc9493f, -0.12], [0.0, -0.04, 0x3c4a5a, 0.05]] as [number, number, number, number][]) {
        const shaft = b.cyl(0.012, 0.03, 0.75, x, 0.15, z, color(c), 10);
        shaft.rotation.z = r;
        const handle = b.torus(0.03, 0.007, x + r * 0.9, 0.95, z, color(0x6b4a30), Math.PI);
        handle.rotation.y = Math.PI / 2;
      }
      break;
    }
    case 'phoneTable': {
      const w = WOOD.dark();
      b.rbox(0.5, 0.03, 0.35, 0.008, 0, 0.7, 0, w);
      b.box(0.44, 0.1, 0.3, 0, 0.6, 0, w);
      b.pull(0, 0.65, 0.155, 0.06);
      for (const [x, z] of [[0.21, 0.14], [-0.21, 0.14], [0.21, -0.14], [-0.21, -0.14]]) b.leg(x, z, 0.6, w, 0.016, 0.012);
      b.box(0.4, 0.015, 0.26, 0, 0.18, 0, w);
      // 黒電話
      b.rbox(0.2, 0.08, 0.2, 0.04, 0, 0.73, 0, M.black());
      b.cyl(0.055, 0.055, 0.012, 0, 0.8, 0.03, color(0x3a3a3a), 20).rotation.x = -0.25;
      b.rbox(0.22, 0.035, 0.05, 0.017, 0, 0.82, -0.05, M.black());
      break;
    }
    case 'futon': {
      b.rbox(1.0, 0.08, 1.95, 0.03, 0, 0, 0, M.white());
      b.rbox(1.0, 0.07, 1.4, 0.034, 0, 0.07, 0.28, FABRIC(`kakebuton${variant % 4}`, ['#c9637a', '#5e86b3', '#d9a050', '#7aa36a'][((variant % 4) + 4) % 4], 'rgba(255,255,255,0.45)', 'flower'));
      b.rbox(0.42, 0.09, 0.26, 0.04, 0, 0.07, -0.76, FABRIC('makura', '#e9e4d6', 'rgba(0,0,0,0.08)', 'check'));
      break;
    }
    case 'cardboard': {
      const m = M.cardboard();
      b.box(0.5, 0.44, 0.45, 0, 0, 0, m);
      b.box(0.51, 0.006, 0.07, 0, 0.44, 0, color(0xd9c293), false);
      b.box(0.07, 0.2, 0.452, 0.0, 0.25, 0, color(0xd9c293), false);
      break;
    }
    case 'senpuki': {
      const m = color(0xe6eef1);
      b.cyl(0.15, 0.17, 0.05, 0, 0, 0, m, 24);
      b.cyl(0.018, 0.022, 0.6, 0, 0.05, 0, m, 10);
      b.rbox(0.12, 0.12, 0.16, 0.05, 0, 0.6, -0.06, m);
      b.torus(0.17, 0.008, 0, 0.68, 0.05, color(0xb9c6cc));
      b.torus(0.17, 0.008, 0, 0.68, 0.11, color(0xb9c6cc));
      for (let i = 0; i < 3; i++) {
        const blade = b.sphere(0.13, 0, 0.68, 0.08, color(0x8fbcd0), 0.4, 1, 0.08);
        blade.rotation.z = (i * Math.PI * 2) / 3;
        blade.position.set(Math.sin((i * Math.PI * 2) / 3) * 0.07, 0.68 + Math.cos((i * Math.PI * 2) / 3) * 0.07, 0.08);
      }
      b.cyl(0.03, 0.03, 0.03, 0, 0.68, 0.12, m, 12).rotation.x = Math.PI / 2;
      break;
    }
    case 'trunk': {
      const m = color(0x7e5236);
      b.rbox(0.75, 0.4, 0.45, 0.03, 0, 0, 0, m);
      b.rbox(0.77, 0.07, 0.47, 0.03, 0, 0.38, 0, color(0x5e3c26));
      for (const sx of [-0.22, 0.22]) b.box(0.05, 0.46, 0.46, sx, 0, 0, color(0x4a3020), false);
      b.rbox(0.08, 0.06, 0.02, 0.01, 0, 0.32, 0.235, M.brass());
      b.torus(0.05, 0.008, 0, 0.47, 0, color(0x4a3020), Math.PI);
      break;
    }
    case 'andon': {
      const w = WOOD.dark();
      b.box(0.3, 0.06, 0.3, 0, 0, 0, w);
      for (const [x, z] of [[0.13, 0.13], [-0.13, 0.13], [0.13, -0.13], [-0.13, -0.13]]) b.box(0.02, 0.62, 0.02, x, 0.06, z, w);
      b.box(0.25, 0.5, 0.25, 0, 0.12, 0, color(0xfff3d2, { emissive: 0xffc070, emissiveIntensity: 1.2, roughness: 0.9 }));
      b.box(0.3, 0.02, 0.3, 0, 0.66, 0, w);
      break;
    }
  }
  return b.g;
}
