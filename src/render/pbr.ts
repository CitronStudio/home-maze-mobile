// ver.3 のリアル調テクスチャ。色（albedo）・凹凸（法線マップ）・粗さ（ラフネス）の 3 枚を
// 同じ乱数で描き分けて、MeshStandardMaterial に光沢や陰影の差を出させる。外部素材は使わない。

import * as THREE from 'three';
import { Rng } from '../world/rng';

export interface PbrSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

/** 描画先（同じ大きさの 3 枚） */
export interface Layers {
  /** 色 */
  c: CanvasRenderingContext2D;
  /** 高さ（灰色：明るいほど高い） */
  h: CanvasRenderingContext2D;
  /** 粗さ（灰色：明るいほどザラザラ・暗いほどツヤ） */
  r: CanvasRenderingContext2D;
}

type Painter = (L: Layers, w: number, h: number, rng: Rng) => void;

const cache = new Map<string, PbrSet>();

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function seedOf(key: string) {
  let s = 0;
  for (const ch of key) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return s;
}

/**
 * 3 枚 1 組のテクスチャを作る（キャッシュあり）。
 * strength は凹凸の強さ、repeat=false なら端で繰り返さない（建具など 1 枚もの）。
 */
export function pbrSet(key: string, w: number, h: number, paint: Painter, strength = 2, repeat = true): PbrSet {
  const hit = cache.get(key);
  if (hit) return hit;
  const cc = canvas(w, h), hc = canvas(w, h), rc = canvas(w, h);
  const L: Layers = { c: cc.getContext('2d')!, h: hc.getContext('2d', { willReadFrequently: true })!, r: rc.getContext('2d')! };
  L.h.fillStyle = '#808080';
  L.h.fillRect(0, 0, w, h);
  L.r.fillStyle = '#c0c0c0';
  L.r.fillRect(0, 0, w, h);
  paint(L, w, h, new Rng(seedOf(key)));
  const nc = heightToNormal(L.h, w, h, strength, repeat);
  const mk = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  const set = { map: mk(cc, true), normalMap: mk(nc, false), roughnessMap: mk(rc, false) };
  cache.set(key, set);
  return set;
}

/** 高さ（灰色）→ 接空間の法線マップ */
function heightToNormal(g: CanvasRenderingContext2D, w: number, h: number, strength: number, wrap: boolean): HTMLCanvasElement {
  const src = g.getImageData(0, 0, w, h).data;
  const out = canvas(w, h);
  const og = out.getContext('2d')!;
  const img = og.createImageData(w, h);
  const d = img.data;
  const H = (x: number, y: number) => {
    if (wrap) { x = (x + w) % w; y = (y + h) % h; } else { x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y)); }
    return src[(y * w + x) * 4] / 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // Sobel
    const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x - 1, y) + H(x - 1, y + 1));
    const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1)) - (H(x - 1, y - 1) + 2 * H(x, y - 1) + H(x + 1, y - 1));
    // キャンバスの下向き = UV の v が減る向き
    let nx = -dx * strength, ny = dy * strength, nz = 1;
    const l = Math.hypot(nx, ny, nz);
    nx /= l; ny /= l; nz /= l;
    const i = (y * w + x) * 4;
    d[i] = (nx * 0.5 + 0.5) * 255;
    d[i + 1] = (ny * 0.5 + 0.5) * 255;
    d[i + 2] = (nz * 0.5 + 0.5) * 255;
    d[i + 3] = 255;
  }
  og.putImageData(img, 0, 0);
  return out;
}

// ───────── 描画の道具 ─────────

export const gray = (v: number, a = 1) => `rgba(${Math.round(v * 255)},${Math.round(v * 255)},${Math.round(v * 255)},${a})`;

/** 端で繰り返してもつながるように、はみ出した分を反対側にも描く */
export function wrapDraw(w: number, h: number, x: number, y: number, r: number, fn: (x: number, y: number) => void) {
  for (const ox of [0, -w, w]) for (const oy of [0, -h, h]) {
    const xx = x + ox, yy = y + oy;
    if (xx + r < 0 || xx - r > w || yy + r < 0 || yy - r > h) continue;
    fn(xx, yy);
  }
}

/** やわらかいムラ（色・高さ・粗さのどれにも使う） */
export function blotches(g: CanvasRenderingContext2D, w: number, h: number, rng: Rng, n: number, rMin: number, rMax: number, col: (a: number) => string, aMax: number) {
  for (let i = 0; i < n; i++) {
    const x = rng.next() * w, y = rng.next() * h, r = rMin + rng.next() * (rMax - rMin), a = aMax * (0.3 + rng.next() * 0.7);
    wrapDraw(w, h, x, y, r, (xx, yy) => {
      const grd = g.createRadialGradient(xx, yy, 0, xx, yy, r);
      grd.addColorStop(0, col(a));
      grd.addColorStop(1, col(0));
      g.fillStyle = grd;
      g.fillRect(xx - r, yy - r, r * 2, r * 2);
    });
  }
}

/** 細かな粒（左官壁の砂・石の斑点など） */
export function speckle(g: CanvasRenderingContext2D, w: number, h: number, rng: Rng, n: number, size: number, col: (a: number) => string, aMax: number) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = col(aMax * rng.next());
    const s = size * (0.5 + rng.next());
    g.fillRect(rng.next() * w, rng.next() * h, s, s);
  }
}

/** 木目（板の中に年輪の筋を描く）。vertical=true なら縦方向に流れる */
export function grain(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rng: Rng, col: (a: number) => string, vertical: boolean, density = 1) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const across = vertical ? w : h, along = vertical ? h : w;
  const n = Math.max(3, Math.round((across / 2.2) * density));
  // 板目の山形（中央付近に入れる）
  const archC = rng.next() * across, archAmp = along * (0.25 + rng.next() * 0.4);
  for (let i = 0; i < n; i++) {
    g.strokeStyle = col(0.06 + rng.next() * 0.22);
    g.lineWidth = 0.4 + rng.next() * 1.6;
    g.beginPath();
    const o = rng.next() * across;
    const amp = 0.6 + rng.next() * 2.5, f = 0.008 + rng.next() * 0.02, ph = rng.next() * 6;
    const arch = Math.abs(o - archC) < across * 0.25 ? (1 - Math.abs(o - archC) / (across * 0.25)) * archAmp : 0;
    for (let t = -4; t <= along + 4; t += 6) {
      const tt = t / along;
      const d = o + Math.sin(t * f + ph) * amp + (arch ? Math.sin(tt * Math.PI) * (arch / along) * across * 0.08 : 0);
      if (vertical) (t === -4 ? g.moveTo(x + d, y + t) : g.lineTo(x + d, y + t));
      else (t === -4 ? g.moveTo(x + t, y + d) : g.lineTo(x + t, y + d));
    }
    g.stroke();
  }
  g.restore();
}

/** 色を少し明るく・暗く（-1〜1）、彩度はそのまま */
export function shade(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, gg = (n >> 8) & 255, b = n & 255;
  if (k >= 0) { r += (255 - r) * k; gg += (255 - gg) * k; b += (255 - b) * k; } else { r *= 1 + k; gg *= 1 + k; b *= 1 + k; }
  return `rgb(${Math.round(r)},${Math.round(gg)},${Math.round(b)})`;
}

/** 面取りした長方形の高さ（縁が下がる）。目地・板の継ぎ目に使う */
export function bevelHeight(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, bevel: number, top = 0.62, low = 0.25) {
  g.fillStyle = gray(low);
  g.fillRect(x, y, w, h);
  for (let i = 0; i < bevel; i++) {
    const t = (i + 1) / bevel;
    g.fillStyle = gray(low + (top - low) * Math.sin((t * Math.PI) / 2));
    g.fillRect(x + i + 0.5, y + i + 0.5, w - i * 2 - 1, h - i * 2 - 1);
  }
}

// ───────── 面の素材 ─────────

/** フローリング（1 枚 = 1.2 m 四方）。幅 15 cm の板を乱尺で張り、継ぎ目は面取りで溝になる。ツヤあり */
export function woodFloorPbr(key = 'floor', tones = ['#a2643c', '#b0703f', '#985c37', '#b87a48', '#8f5634']) {
  return pbrSet(`pf-${key}`, 512, 512, (L, w, h, rng) => {
    const rows = 8, pw = w / rows;
    for (let i = 0; i < rows; i++) {
      const x = i * pw;
      let y = -rng.next() * h;
      while (y < h) {
        const len = h * (0.35 + rng.next() * 0.55);
        const tone = tones[Math.floor(rng.next() * tones.length)];
        const segs: [number, number][] = [[y, len]];
        if (y < 0) segs.push([y + h, len]);
        if (y + len > h) segs.push([y - h, len]);
        const k = (rng.next() - 0.5) * 0.12;
        const roughBase = 0.28 + rng.next() * 0.12;
        for (const [yy, ll] of segs) {
          L.c.fillStyle = shade(tone, k);
          L.c.fillRect(x, yy, pw, ll);
          grain(L.c, x, yy, pw, ll, rng, (a) => `rgba(60,30,12,${a})`, true, 1.3);
          grain(L.c, x, yy, pw, ll, rng, (a) => `rgba(255,220,180,${a * 0.5})`, true, 0.5);
          // 板の両端を少し暗く（使い込んだ感じ）
          const sh = L.c.createLinearGradient(x, 0, x + pw, 0);
          sh.addColorStop(0, 'rgba(40,20,8,0.18)');
          sh.addColorStop(0.15, 'rgba(40,20,8,0)');
          sh.addColorStop(0.85, 'rgba(40,20,8,0)');
          sh.addColorStop(1, 'rgba(40,20,8,0.18)');
          L.c.fillStyle = sh;
          L.c.fillRect(x, yy, pw, ll);
          bevelHeight(L.h, x, yy, pw, ll, 3, 0.62, 0.2);
          L.r.fillStyle = gray(roughBase);
          L.r.fillRect(x + 2, yy + 2, pw - 4, ll - 4);
          grain(L.r, x, yy, pw, ll, rng, (a) => gray(0.6, a), true, 0.5);
        }
        y += len;
      }
      // 板と板の溝（暗い線）
      L.c.fillStyle = 'rgba(35,18,8,0.75)';
      L.c.fillRect(x, 0, 1.2, h);
    }
    blotches(L.r, w, h, rng, 30, 20, 60, (a) => gray(0.55, a), 0.25);
  }, 3.2);
}

/** 階段の踏み板・框（明るめの木、板目は流れ方向） */
export const stairWoodPbr = () => furnitureWoodPbr('stairTread', '#8e5a36', 'rgba(45,22,8,A)', 0.32);

/** 左官・クロス壁（1 枚 = 1.6 m 四方）。細かな凹凸と、ところどころの小さな斑点 */
export function plasterPbr(key: string, base: string, opt: { speck?: number; sand?: number; pattern?: 'none' | 'dots' | 'stripe' | 'weave' } = {}) {
  return pbrSet(`pw-${key}`, 512, 512, (L, w, h, rng) => {
    L.c.fillStyle = base;
    L.c.fillRect(0, 0, w, h);
    blotches(L.c, w, h, rng, 50, 30, 120, (a) => `rgba(120,100,70,${a})`, 0.06);
    blotches(L.c, w, h, rng, 30, 30, 120, (a) => `rgba(255,255,250,${a})`, 0.08);
    // 砂粒（高さにも）
    const sand = opt.sand ?? 1;
    speckle(L.c, w, h, rng, 9000 * sand, 1.2, (a) => `rgba(90,75,55,${a})`, 0.12);
    speckle(L.c, w, h, rng, 6000 * sand, 1.2, (a) => `rgba(255,255,255,${a})`, 0.15);
    speckle(L.h, w, h, rng, 14000 * sand, 1.5, (a) => gray(rng.next() < 0.5 ? 0.35 : 0.85, a), 0.35);
    blotches(L.h, w, h, rng, 60, 10, 50, (a) => gray(rng.next() < 0.5 ? 0.3 : 0.75, a), 0.25);
    // 小さな斑点（参考画像の白い点）
    for (let i = 0; i < (opt.speck ?? 40); i++) {
      const x = rng.next() * w, y = rng.next() * h, r = 0.5 + rng.next() * 0.8;
      L.c.fillStyle = `rgba(255,255,250,${0.25 + rng.next() * 0.3})`;
      L.c.beginPath(); L.c.ellipse(x, y, r * 1.6, r, rng.next() * 3, 0, Math.PI * 2); L.c.fill();
      L.h.fillStyle = gray(0.9, 0.8);
      L.h.beginPath(); L.h.ellipse(x, y, r * 1.6, r, 0, 0, Math.PI * 2); L.h.fill();
    }
    // 壁紙の控えめな柄（エンボス）
    const p = opt.pattern ?? 'none';
    if (p === 'stripe') {
      for (let x = 0; x < w; x += 32) { L.h.fillStyle = gray(0.6, 0.35); L.h.fillRect(x, 0, 10, h); L.c.fillStyle = 'rgba(255,255,255,0.03)'; L.c.fillRect(x, 0, 10, h); }
    } else if (p === 'dots') {
      for (let y = 0; y < h; y += 32) for (let x = (y / 32) % 2 ? 16 : 0; x < w; x += 32) {
        L.h.fillStyle = gray(0.6, 0.35); L.h.beginPath(); L.h.arc(x + 8, y + 8, 3, 0, Math.PI * 2); L.h.fill();
        L.c.fillStyle = 'rgba(0,0,0,0.04)'; L.c.beginPath(); L.c.arc(x + 8, y + 8, 3.5, 0, Math.PI * 2); L.c.fill();
      }
    } else if (p === 'weave') {
      for (let y = 0; y < h; y += 4) { L.h.fillStyle = gray(0.62, 0.35); L.h.fillRect(0, y, w, 1.5); }
      for (let x = 0; x < w; x += 4) { L.h.fillStyle = gray(0.4, 0.25); L.h.fillRect(x, 0, 1.5, h); }
    }
    L.r.fillStyle = gray(0.88);
    L.r.fillRect(0, 0, w, h);
    blotches(L.r, w, h, rng, 30, 20, 80, (a) => gray(0.7, a), 0.3);
  }, 1.6);
}

/** タイル（1 枚の画像に n×n 枚）。目地は溝、表面はツヤ。marble=true で大理石の市松 */
export function tilePbr(key: string, n: number, base: string, alt: string | null, grout: string, opt: { marble?: boolean; rough?: number; bevel?: number } = {}) {
  return pbrSet(`pt-${key}`, 512, 512, (L, w, h, rng) => {
    const s = w / n;
    L.c.fillStyle = grout;
    L.c.fillRect(0, 0, w, h);
    L.h.fillStyle = gray(0.15);
    L.h.fillRect(0, 0, w, h);
    L.r.fillStyle = gray(0.85);
    L.r.fillRect(0, 0, w, h);
    const gw = Math.max(2, s * 0.045);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const x = i * s + gw / 2, y = j * s + gw / 2, ts = s - gw;
      const col = alt && (i + j) % 2 ? alt : base;
      L.c.fillStyle = shade(col, (rng.next() - 0.5) * 0.06);
      L.c.fillRect(x, y, ts, ts);
      if (opt.marble) {
        // 大理石の筋
        L.c.save();
        L.c.beginPath(); L.c.rect(x, y, ts, ts); L.c.clip();
        const dark = col === alt && alt !== null && parseInt(alt.slice(1), 16) < 0x666666;
        for (let k = 0; k < 6; k++) {
          L.c.strokeStyle = dark ? `rgba(200,200,205,${0.08 + rng.next() * 0.15})` : `rgba(90,90,100,${0.1 + rng.next() * 0.2})`;
          L.c.lineWidth = 0.6 + rng.next() * 1.8;
          L.c.beginPath();
          let px = x + rng.next() * ts, py = y;
          L.c.moveTo(px, py);
          while (py < y + ts) { px += (rng.next() - 0.5) * 18; py += 6 + rng.next() * 10; L.c.lineTo(px, py); }
          L.c.stroke();
        }
        L.c.restore();
      } else {
        // 釉薬のムラ（縁が少し濃い）
        const grd = L.c.createRadialGradient(x + ts / 2, y + ts / 2, ts * 0.2, x + ts / 2, y + ts / 2, ts * 0.75);
        grd.addColorStop(0, 'rgba(255,255,255,0.06)');
        grd.addColorStop(1, 'rgba(0,0,0,0.08)');
        L.c.fillStyle = grd;
        L.c.fillRect(x, y, ts, ts);
      }
      bevelHeight(L.h, x, y, ts, ts, opt.bevel ?? Math.max(2, Math.round(s * 0.06)), 0.7, 0.2);
      L.r.fillStyle = gray(opt.rough ?? 0.22);
      L.r.fillRect(x + 1, y + 1, ts - 2, ts - 2);
    }
    blotches(L.r, w, h, rng, 20, 20, 60, (a) => gray(0.5, a), 0.2);
  }, 2.6);
}

/** 天井板（杉の板目、幅 45 cm の板を突き付け） */
export function ceilBoardPbr() {
  return pbrSet('pc-board', 512, 512, (L, w, h, rng) => {
    const n = 4, bw = w / n;
    for (let i = 0; i < n; i++) {
      const x = i * bw;
      L.c.fillStyle = shade('#c9a77c', (rng.next() - 0.5) * 0.16);
      L.c.fillRect(x, 0, bw, h);
      grain(L.c, x, 0, bw, h, rng, (a) => `rgba(110,70,35,${a})`, true, 0.9);
      L.c.fillStyle = 'rgba(60,35,15,0.5)';
      L.c.fillRect(x, 0, 1.5, h);
      bevelHeight(L.h, x, -10, bw, h + 20, 2, 0.6, 0.35);
    }
    L.r.fillStyle = gray(0.7);
    L.r.fillRect(0, 0, w, h);
  }, 1.5);
}

/** 洋室の天井（石膏ボードに塗装、細かな凹凸） */
export const ceilPaintPbr = () => plasterPbr('ceilYo', '#d9d5cb', { speck: 0, sand: 0.6 });

/** 柱・長押・幅木・枠などの造作材（濃い茶の木、縦の木目） */
export function trimPbr(key = 'trim', base = '#5e3c26') {
  return pbrSet(`pr-${key}`, 256, 512, (L, w, h, rng) => {
    L.c.fillStyle = base;
    L.c.fillRect(0, 0, w, h);
    grain(L.c, 0, 0, w, h, rng, (a) => `rgba(25,12,5,${a * 1.2})`, true, 1.4);
    grain(L.c, 0, 0, w, h, rng, (a) => `rgba(200,150,110,${a * 0.35})`, true, 0.6);
    grain(L.h, 0, 0, w, h, rng, (a) => gray(0.35, a * 1.5), true, 1);
    L.r.fillStyle = gray(0.48);
    L.r.fillRect(0, 0, w, h);
    grain(L.r, 0, 0, w, h, rng, (a) => gray(0.7, a), true, 0.6);
  }, 1.2);
}

/** 家具の木（板目が横に流れる 1 m 四方） */
export function furnitureWoodPbr(key: string, base: string, ink: string, rough = 0.45) {
  return pbrSet(`pfw-${key}`, 512, 512, (L, w, h, rng) => {
    L.c.fillStyle = base;
    L.c.fillRect(0, 0, w, h);
    blotches(L.c, w, h, rng, 20, 40, 120, (a) => `rgba(0,0,0,${a})`, 0.06);
    grain(L.c, 0, 0, w, h, rng, (a) => ink.replace('A', String(a)), false, 1.2);
    grain(L.c, 0, 0, w, h, rng, (a) => `rgba(255,235,200,${a * 0.3})`, false, 0.5);
    grain(L.h, 0, 0, w, h, rng, (a) => gray(0.3, a * 1.4), false, 0.9);
    L.r.fillStyle = gray(rough);
    L.r.fillRect(0, 0, w, h);
    grain(L.r, 0, 0, w, h, rng, (a) => gray(rough + 0.25, a), false, 0.5);
  }, 1.1);
}

/** 布（織り目の凹凸＋柄）。1 枚 = 0.5 m 四方 */
export type FabricPattern = 'plain' | 'asanoha' | 'stripe' | 'flower' | 'check' | 'tartan';
export function fabricPbr(key: string, base: string, ink: string, pattern: FabricPattern) {
  return pbrSet(`pfb-${key}`, 256, 256, (L, w, h, rng) => {
    L.c.fillStyle = base;
    L.c.fillRect(0, 0, w, h);
    // 織り目
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
      const up = ((x >> 1) + (y >> 1)) % 2 === 0;
      L.h.fillStyle = gray(up ? 0.62 : 0.4);
      L.h.fillRect(x, y, 2, 2);
    }
    speckle(L.c, w, h, rng, 3000, 1.5, (a) => `rgba(0,0,0,${a})`, 0.06);
    speckle(L.c, w, h, rng, 2000, 1.5, (a) => `rgba(255,255,255,${a})`, 0.07);
    L.c.fillStyle = ink;
    L.c.strokeStyle = ink;
    L.c.lineWidth = 2;
    if (pattern === 'asanoha') {
      const s = 42;
      for (let y = 0; y <= h + s; y += s) for (let x = 0; x <= w + s; x += s) for (let k = 0; k < 6; k++) {
        const a = (k * Math.PI) / 3;
        L.c.beginPath(); L.c.moveTo(x, y); L.c.lineTo(x + Math.cos(a) * s * 0.5, y + Math.sin(a) * s * 0.5); L.c.stroke();
      }
    } else if (pattern === 'stripe') {
      for (let x = 0; x < w; x += 32) L.c.fillRect(x, 0, 10, h);
    } else if (pattern === 'check' || pattern === 'tartan') {
      L.c.globalAlpha = 0.45;
      for (let x = 0; x < w; x += 32) L.c.fillRect(x, 0, 12, h);
      for (let y = 0; y < h; y += 32) L.c.fillRect(0, y, w, 12);
      if (pattern === 'tartan') {
        L.c.globalAlpha = 0.6;
        L.c.fillStyle = 'rgba(255,255,255,0.8)';
        for (let x = 20; x < w; x += 32) L.c.fillRect(x, 0, 1.5, h);
        for (let y = 20; y < h; y += 32) L.c.fillRect(0, y, w, 1.5);
      }
      L.c.globalAlpha = 1;
    } else if (pattern === 'flower') {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const x = i * 64 + (j % 2) * 32 + 32, y = j * 64 + 32;
        for (let k = 0; k < 5; k++) { L.c.beginPath(); L.c.arc(x + Math.cos(k * 1.256) * 8, y + Math.sin(k * 1.256) * 8, 6, 0, Math.PI * 2); L.c.fill(); }
      }
    }
    L.r.fillStyle = gray(0.92);
    L.r.fillRect(0, 0, w, h);
  }, 1.4);
}

/** 畳表（い草の目と織りの凹凸。長辺の縁は布） */
export function tatamiPbr(variant: number) {
  return pbrSet(`ptm-${variant}`, 256, 512, (L, w, h, rng) => {
    const tones = ['#aab577', '#a3b072', '#b0b97f'];
    L.c.fillStyle = tones[variant % 3];
    L.c.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 2) {
      const a = 0.05 + rng.next() * 0.14;
      L.c.fillStyle = rng.chance(0.5) ? `rgba(90,110,45,${a})` : `rgba(240,240,180,${a})`;
      L.c.fillRect(x, 0, 1, h);
    }
    // 織り目（横の段）：高さにも入れる
    for (let y = 0; y < h; y += 4) {
      L.c.fillStyle = `rgba(70,85,35,${0.05 + rng.next() * 0.05})`;
      L.c.fillRect(0, y, w, 1);
      L.h.fillStyle = gray(0.38);
      L.h.fillRect(0, y, w, 1.2);
    }
    for (let x = 0; x < w; x += 2) { L.h.fillStyle = gray(rng.next() < 0.5 ? 0.55 : 0.6, 0.6); L.h.fillRect(x, 0, 1, h); }
    blotches(L.c, w, h, rng, 30, 20, 70, (a) => `rgba(150,140,70,${a})`, 0.12);
    const heri = (x: number, ww: number) => {
      L.c.fillStyle = '#2f4a2c';
      L.c.fillRect(x, 0, ww, h);
      for (let y = 0; y < h; y += 3) { L.c.fillStyle = `rgba(0,0,0,${0.08 + rng.next() * 0.08})`; L.c.fillRect(x, y, ww, 1); }
      L.c.fillStyle = 'rgba(210,200,150,0.25)';
      L.c.fillRect(x + (x === 0 ? ww - 2 : 1), 0, 1.2, h);
      L.h.fillStyle = gray(0.5);
      L.h.fillRect(x, 0, ww, h);
      L.r.fillStyle = gray(0.6);
      L.r.fillRect(x, 0, ww, h);
    };
    L.r.fillStyle = gray(0.72);
    L.r.fillRect(0, 0, w, h);
    heri(0, 16);
    heri(w - 16, 16);
  }, 1.8);
}

/** 外壁（モルタルのリシン吹き付け、1 枚 = 2 m） */
export const exteriorPbr = () => plasterPbr('exterior', '#ddd3bd', { speck: 0, sand: 1.6 });

/** 瓦屋根（波形の桟瓦。1 枚 = 1 m） */
export function roofPbr() {
  return pbrSet('proof', 256, 256, (L, w, h, rng) => {
    const cols = 4, rows = 4, cw = w / cols, rh = h / rows;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      const x = i * cw, y = j * rh;
      L.c.fillStyle = shade('#56606b', (rng.next() - 0.5) * 0.12);
      L.c.fillRect(x, y, cw, rh);
      // 波形（明暗）
      const grd = L.c.createLinearGradient(x, 0, x + cw, 0);
      grd.addColorStop(0, 'rgba(255,255,255,0.12)');
      grd.addColorStop(0.5, 'rgba(0,0,0,0.18)');
      grd.addColorStop(1, 'rgba(255,255,255,0.12)');
      L.c.fillStyle = grd;
      L.c.fillRect(x, y, cw, rh);
      const hg = L.h.createLinearGradient(x, 0, x + cw, 0);
      hg.addColorStop(0, gray(0.75));
      hg.addColorStop(0.5, gray(0.3));
      hg.addColorStop(1, gray(0.75));
      L.h.fillStyle = hg;
      L.h.fillRect(x, y, cw, rh);
      // 下端の重なり（影）
      L.c.fillStyle = 'rgba(0,0,0,0.35)';
      L.c.fillRect(x, y + rh - 4, cw, 4);
      L.h.fillStyle = gray(0.1);
      L.h.fillRect(x, y + rh - 3, cw, 3);
    }
    L.r.fillStyle = gray(0.45);
    L.r.fillRect(0, 0, w, h);
  }, 2.5);
}

/** 芝生 */
export function grassPbr() {
  return pbrSet('pgrass', 512, 512, (L, w, h, rng) => {
    L.c.fillStyle = '#5f8a3e';
    L.c.fillRect(0, 0, w, h);
    blotches(L.c, w, h, rng, 60, 30, 110, (a) => `rgba(140,150,60,${a})`, 0.25);
    blotches(L.c, w, h, rng, 60, 30, 110, (a) => `rgba(30,60,20,${a})`, 0.25);
    for (let i = 0; i < 16000; i++) {
      const x = rng.next() * w, y = rng.next() * h, l = 3 + rng.next() * 6, a = (rng.next() - 0.5) * 0.8;
      L.c.strokeStyle = rng.chance(0.5) ? `rgba(150,190,90,${0.2 + rng.next() * 0.3})` : `rgba(30,60,20,${0.2 + rng.next() * 0.3})`;
      L.c.lineWidth = 1;
      L.c.beginPath(); L.c.moveTo(x, y); L.c.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l); L.c.stroke();
      L.h.strokeStyle = gray(rng.next(), 0.5);
      L.h.beginPath(); L.h.moveTo(x, y); L.h.lineTo(x + Math.sin(a) * l, y - Math.cos(a) * l); L.h.stroke();
    }
    L.r.fillStyle = gray(0.9);
    L.r.fillRect(0, 0, w, h);
  }, 2);
}

/** 砂利（白っぽい玉砂利） */
export function gravelPbr() {
  return pbrSet('pgravel', 256, 256, (L, w, h, rng) => {
    L.c.fillStyle = '#8f887b';
    L.c.fillRect(0, 0, w, h);
    L.h.fillStyle = gray(0.1);
    L.h.fillRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const x = rng.next() * w, y = rng.next() * h, r = 2 + rng.next() * 4;
      const v = 0.75 + rng.next() * 0.25;
      wrapDraw(w, h, x, y, r, (xx, yy) => {
        L.c.fillStyle = `rgb(${Math.round(220 * v)},${Math.round(214 * v)},${Math.round(200 * v)})`;
        L.c.beginPath(); L.c.ellipse(xx, yy, r, r * 0.8, rng.next() * 3, 0, Math.PI * 2); L.c.fill();
        const grd = L.h.createRadialGradient(xx, yy, 0, xx, yy, r);
        grd.addColorStop(0, gray(0.95));
        grd.addColorStop(1, gray(0.3));
        L.h.fillStyle = grd;
        L.h.beginPath(); L.h.arc(xx, yy, r, 0, Math.PI * 2); L.h.fill();
      });
    }
    L.r.fillStyle = gray(0.75);
    L.r.fillRect(0, 0, w, h);
  }, 2.5);
}

/** コンクリートブロック塀（39×19 cm、1 枚 = 1.6 m） */
export function blockPbr() {
  return pbrSet('pblock', 256, 256, (L, w, h, rng) => {
    L.c.fillStyle = '#8e8a82';
    L.c.fillRect(0, 0, w, h);
    L.h.fillStyle = gray(0.25);
    L.h.fillRect(0, 0, w, h);
    const bw = w / 4, bh = h / 8;
    for (let j = 0; j < 8; j++) for (let i = -1; i < 4; i++) {
      const x = i * bw + (j % 2) * (bw / 2), y = j * bh;
      L.c.fillStyle = shade('#b9b5ac', (rng.next() - 0.5) * 0.12);
      L.c.fillRect(x + 1.5, y + 1.5, bw - 3, bh - 3);
      bevelHeight(L.h, x + 1.5, y + 1.5, bw - 3, bh - 3, 2, 0.65, 0.3);
    }
    speckle(L.c, w, h, rng, 5000, 1.2, (a) => `rgba(60,60,60,${a})`, 0.2);
    speckle(L.h, w, h, rng, 6000, 1.2, (a) => gray(0.4, a), 0.4);
    blotches(L.c, w, h, rng, 15, 10, 50, (a) => `rgba(70,80,60,${a})`, 0.15);
    L.r.fillStyle = gray(0.92);
    L.r.fillRect(0, 0, w, h);
  }, 2);
}

/** アスファルト */
export function asphaltPbr() {
  return pbrSet('pasphalt', 256, 256, (L, w, h, rng) => {
    L.c.fillStyle = '#56585a';
    L.c.fillRect(0, 0, w, h);
    speckle(L.c, w, h, rng, 9000, 1.5, (a) => `rgba(20,20,20,${a})`, 0.4);
    speckle(L.c, w, h, rng, 6000, 1.5, (a) => `rgba(200,200,200,${a})`, 0.25);
    speckle(L.h, w, h, rng, 12000, 1.5, (a) => gray(rng.next(), a), 0.6);
    blotches(L.c, w, h, rng, 10, 20, 70, (a) => `rgba(0,0,0,${a})`, 0.12);
    L.r.fillStyle = gray(0.85);
    L.r.fillRect(0, 0, w, h);
  }, 1.5);
}

/** 土間（洗い出し・石張り：30 cm の石を目地で） */
export const domaPbr = () => tilePbr('doma', 4, '#78736a', '#807a70', '#4f4b45', { rough: 0.55, bevel: 3 });

// ───────── 建具 ─────────

/** 洋室ドア（縦長の鏡板の上端がアーチ、中段に横長、下段に鏡板の 3 枚。浮き彫りの框組み） */
export function doorPbr() {
  return pbrSet('pdoor', 256, 512, (L, w, h, rng) => {
    const base = '#6a3c22';
    L.c.fillStyle = base;
    L.c.fillRect(0, 0, w, h);
    grain(L.c, 0, 0, w, h, rng, (a) => `rgba(25,10,4,${a})`, true, 1.3);
    grain(L.c, 0, 0, w, h, rng, (a) => `rgba(220,150,100,${a * 0.3})`, true, 0.5);
    L.h.fillStyle = gray(0.7);
    L.h.fillRect(0, 0, w, h);
    L.r.fillStyle = gray(0.38);
    L.r.fillRect(0, 0, w, h);
    const sx = 40, x0 = sx, x1 = w - sx;
    // 鏡板の形（inset で内側へ縮める）
    const panel = (y0: number, y1: number, arch: number) => (k: number) => {
      L.h.beginPath();
      const a = Math.max(0, arch - k * 0.3);
      L.h.moveTo(x0 + k, y0 + k + a);
      L.h.quadraticCurveTo(w / 2, y0 + k - a * 0.9, x1 - k, y0 + k + a);
      L.h.lineTo(x1 - k, y1 - k);
      L.h.lineTo(x0 + k, y1 - k);
      L.h.closePath();
    };
    const panels: [number, number, number][] = [[44, 252, 22], [276, 318, 0], [342, 462, 0]];
    for (const [y0, y1, arch] of panels) {
      const shape = panel(y0, y1, arch);
      // 溝（框との境）→ 面取り → 平らな中央
      const steps: [number, number][] = [[0, 0.32], [3, 0.38], [5, 0.44], [7, 0.5], [9, 0.56], [11, 0.62], [13, 0.66]];
      for (const [k, v] of steps) { shape(k); L.h.fillStyle = gray(v); L.h.fill(); }
      // 色：溝を暗く、面取りの上側を明るく
      const cshape = (k: number) => {
        L.c.beginPath();
        const a = Math.max(0, arch - k * 0.3);
        L.c.moveTo(x0 + k, y0 + k + a);
        L.c.quadraticCurveTo(w / 2, y0 + k - a * 0.9, x1 - k, y0 + k + a);
        L.c.lineTo(x1 - k, y1 - k);
        L.c.lineTo(x0 + k, y1 - k);
        L.c.closePath();
      };
      cshape(0); L.c.strokeStyle = 'rgba(20,8,3,0.75)'; L.c.lineWidth = 3; L.c.stroke();
      cshape(12); L.c.strokeStyle = 'rgba(20,8,3,0.35)'; L.c.lineWidth = 1.5; L.c.stroke();
      cshape(13); L.c.fillStyle = 'rgba(255,200,150,0.05)'; L.c.fill();
      // 框の飾り彫り（外側の細い線）
      cshape(-6); L.c.strokeStyle = 'rgba(20,8,3,0.35)'; L.c.lineWidth = 1.5; L.c.stroke();
      L.h.lineWidth = 2; panel(y0, y1, arch)(-6); L.h.strokeStyle = gray(0.55); L.h.stroke();
    }
    // 外周（戸の小口側の面取り）
    L.c.strokeStyle = 'rgba(20,8,3,0.6)';
    L.c.lineWidth = 3;
    L.c.strokeRect(1.5, 1.5, w - 3, h - 3);
  }, 3, false);
}

/** 襖（和紙の繊維と黒い縁。柄は textures.ts の fusumaTex を色に使う） */
export function fusumaPbr(variant: number, art: HTMLCanvasElement) {
  return pbrSet(`pfusuma${variant % 3}`, 256, 512, (L, w, h, rng) => {
    L.c.drawImage(art, 0, 0, w, h);
    speckle(L.h, w, h, rng, 6000, 1.2, (a) => gray(rng.next() < 0.5 ? 0.4 : 0.7, a), 0.3);
    for (let i = 0; i < 500; i++) {
      L.h.strokeStyle = gray(0.7, 0.4);
      L.h.lineWidth = 0.7;
      const x = rng.next() * w, y = rng.next() * h, a = rng.next() * Math.PI;
      L.h.beginPath(); L.h.moveTo(x, y); L.h.lineTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8); L.h.stroke();
    }
    L.r.fillStyle = gray(0.9);
    L.r.fillRect(0, 0, w, h);
    // 漆の縁（ツヤあり・一段高い）
    L.h.strokeStyle = gray(0.85);
    L.h.lineWidth = 16;
    L.h.strokeRect(0, 0, w, h);
    L.r.strokeStyle = gray(0.25);
    L.r.lineWidth = 16;
    L.r.strokeRect(0, 0, w, h);
  }, 1.6, false);
}

/** 玄関の格子戸（木の格子＋型板ガラス） */
export function genkanPbr() {
  return pbrSet('pgenkan', 256, 512, (L, w, h, rng) => {
    const glass = L.c.createLinearGradient(0, 0, w, h);
    glass.addColorStop(0, '#dfe6e4');
    glass.addColorStop(1, '#c1cdca');
    L.c.fillStyle = glass;
    L.c.fillRect(0, 0, w, h);
    L.h.fillStyle = gray(0.3);
    L.h.fillRect(0, 0, w, h);
    L.r.fillStyle = gray(0.12);
    L.r.fillRect(0, 0, w, h);
    // 型板ガラスの粒
    for (let i = 0; i < 900; i++) {
      const x = rng.next() * w, y = rng.next() * h, r = 1 + rng.next() * 2.5;
      L.c.fillStyle = `rgba(255,255,255,${rng.next() * 0.3})`;
      L.c.beginPath(); L.c.arc(x, y, r, 0, Math.PI * 2); L.c.fill();
      const grd = L.h.createRadialGradient(x, y, 0, x, y, r);
      grd.addColorStop(0, gray(0.45));
      grd.addColorStop(1, gray(0.3, 0));
      L.h.fillStyle = grd;
      L.h.fillRect(x - r, y - r, r * 2, r * 2);
    }
    const bar = (x: number, y: number, bw: number, bh: number) => {
      L.c.fillStyle = '#6e4329';
      L.c.fillRect(x, y, bw, bh);
      grain(L.c, x, y, bw, bh, rng, (a) => `rgba(30,12,4,${a})`, bh > bw);
      bevelHeight(L.h, x, y, bw, bh, 2, 0.85, 0.5);
      L.r.fillStyle = gray(0.45);
      L.r.fillRect(x, y, bw, bh);
    };
    for (let j = 1; j < 14; j++) bar(0, (j * h) / 14 - 2, w, 4);
    for (let i = 1; i < 4; i++) bar((i * w) / 4 - 3, 0, 6, h);
    bar(0, 0, 18, h);
    bar(w - 18, 0, 18, h);
    bar(0, 0, w, 16);
    bar(0, h - 46, w, 46);
  }, 2.5, false);
}

/** 曇りガラス（浴室・トイレの窓） */
export function frostedPbr() {
  return pbrSet('pfrost', 128, 128, (L, w, h, rng) => {
    L.c.fillStyle = '#e8eef0';
    L.c.fillRect(0, 0, w, h);
    speckle(L.h, w, h, rng, 4000, 1.5, (a) => gray(rng.next(), a), 0.6);
    L.r.fillStyle = gray(0.35);
    L.r.fillRect(0, 0, w, h);
  }, 1.5);
}
