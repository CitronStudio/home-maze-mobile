// イラスト調（ベタ塗り＋ほんのりムラ）のプロシージャルテクスチャ。外部素材は使わない。

import * as THREE from 'three';
import { Rng } from '../world/rng';

type Painter = (g: CanvasRenderingContext2D, w: number, h: number, rng: Rng) => void;
const cache = new Map<string, THREE.CanvasTexture>();

export function makeTex(key: string, w: number, h: number, paint: Painter, repeat = true): THREE.CanvasTexture {
  const hit = cache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  let seed = 0;
  for (const ch of key) seed = (seed * 31 + ch.charCodeAt(0)) >>> 0;
  paint(g, w, h, new Rng(seed));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  cache.set(key, tex);
  return tex;
}

/** 水彩のようなやわらかいムラ */
function mottle(g: CanvasRenderingContext2D, w: number, h: number, rng: Rng, color: string, n: number, alpha: number) {
  for (let i = 0; i < n; i++) {
    const x = rng.next() * w, y = rng.next() * h, r = 8 + rng.next() * 40;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, color.replace('A', String(alpha * (0.4 + rng.next() * 0.6))));
    grd.addColorStop(1, color.replace('A', '0'));
    g.fillStyle = grd;
    // タイル状に繰り返してもつなぎ目が出ないよう 4 方向にも描く
    for (const [ox, oy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
      g.save();
      g.translate(ox, oy);
      g.fillRect(x - r, y - r, r * 2, r * 2);
      g.restore();
    }
  }
}

export function flat(key: string, base: string, mot: string, alpha = 0.12) {
  return makeTex(key, 256, 256, (g, w, h, rng) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, rng, mot, 70, alpha);
  });
}

export const tatamiTex = () => flat('tatami', '#a8cf8c', 'rgba(70,120,60,A)', 0.16);

export function woodFloorTex() {
  return makeTex('woodFloor', 256, 256, (g, w, h, rng) => {
    g.fillStyle = '#dba46c';
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, rng, 'rgba(150,90,40,A)', 50, 0.12);
    g.fillStyle = 'rgba(140,85,40,0.55)';
    for (let i = 0; i < 8; i++) g.fillRect(0, (i * h) / 8, w, 1.5);
    for (let i = 0; i < 8; i++) g.fillRect(((i * 97) % w), (i * h) / 8, 1.5, h / 8);
  });
}

export function tileTex(key: string, base: string, line: string, n: number) {
  return makeTex(key, 256, 256, (g, w, h, rng) => {
    g.fillStyle = base;
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, rng, 'rgba(255,255,255,A)', 30, 0.2);
    g.fillStyle = line;
    for (let i = 0; i < n; i++) {
      g.fillRect(0, (i * h) / n, w, 2);
      g.fillRect((i * w) / n, 0, 2, h);
    }
  });
}

export function linoTex() {
  return makeTex('lino', 256, 256, (g, w, h, rng) => {
    g.fillStyle = '#f0e2b8';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#e4cf98';
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) g.fillRect((i * w) / 4, (j * h) / 4, w / 4, h / 4);
    mottle(g, w, h, rng, 'rgba(160,120,60,A)', 30, 0.08);
  });
}

export const waWallTex = () => flat('waWall', '#f4ebcf', 'rgba(190,160,100,A)', 0.1);

const YO = [
  { base: '#f7efcd', ink: 'rgba(220,170,80,0.35)' },
  { base: '#dfeaf4', ink: 'rgba(110,150,200,0.3)' },
  { base: '#f6e2e2', ink: 'rgba(210,120,130,0.3)' },
  { base: '#e2f1e3', ink: 'rgba(110,170,120,0.3)' },
];
export function yoWallTex(v: number) {
  const c = YO[v % YO.length];
  return makeTex(`yoWall${v}`, 128, 128, (g, w, h, rng) => {
    g.fillStyle = c.base;
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, rng, 'rgba(255,255,255,A)', 20, 0.25);
    g.fillStyle = c.ink;
    if (v % 4 === 1) {
      for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 6, h);
    } else {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        const x = i * 32 + (j % 2) * 16 + 16, y = j * 32 + 16;
        g.beginPath();
        if (v % 4 === 2) for (let k = 0; k < 5; k++) g.arc(x + Math.cos(k * 1.256) * 4, y + Math.sin(k * 1.256) * 4, 3, 0, Math.PI * 2);
        else g.arc(x, y, 3.5, 0, Math.PI * 2);
        g.fill();
      }
    }
  });
}

export function ceilWaTex() {
  return makeTex('ceilWa', 256, 256, (g, w, h, rng) => {
    g.fillStyle = '#f7e9c8';
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, rng, 'rgba(170,120,60,A)', 40, 0.08);
    g.fillStyle = 'rgba(160,115,60,0.6)';
    for (let i = 0; i < 4; i++) g.fillRect((i * w) / 4, 0, 3, h);
  });
}

export const ceilYoTex = () => flat('ceilYo', '#f8f5ec', 'rgba(200,190,170,A)', 0.08);
export const exteriorTex = () =>
  makeTex('exterior', 128, 128, (g, w, h, rng) => {
    g.fillStyle = '#efe2c2';
    g.fillRect(0, 0, w, h);
    mottle(g, w, h, rng, 'rgba(170,140,90,A)', 20, 0.1);
    g.fillStyle = 'rgba(160,130,90,0.45)';
    for (let i = 0; i < 6; i++) g.fillRect(0, (i * h) / 6, w, 2);
  });

export function roofTex() {
  return makeTex('roof', 128, 128, (g, w, h) => {
    g.fillStyle = '#6f8094';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#56667a';
    g.lineWidth = 3;
    for (let y = 0; y < h; y += 16) {
      g.beginPath();
      for (let x = 0; x <= w; x += 16) g.arc(x + 8, y + 2, 8, 0, Math.PI, false);
      g.stroke();
    }
  });
}

export const grassTex = () => flat('grass', '#9ccb78', 'rgba(60,120,50,A)', 0.2);
export const gravelTex = () =>
  makeTex('gravel', 128, 128, (g, w, h, rng) => {
    g.fillStyle = '#ddd6c6';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 600; i++) {
      g.fillStyle = `rgba(120,110,95,${0.15 + rng.next() * 0.3})`;
      g.fillRect(rng.next() * w, rng.next() * h, 2, 2);
    }
  });

export function blockWallTex() {
  return makeTex('block', 128, 128, (g, w, h) => {
    g.fillStyle = '#c9c5bb';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#9d9a92';
    for (let y = 0; y < h; y += 32) {
      g.fillRect(0, y, w, 2);
      for (let x = ((y / 32) % 2) * 32; x < w; x += 64) g.fillRect(x, y, 2, 32);
    }
  });
}

/** 木目（板目）を描く */
export function woodGrain(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, rng: Rng, ink: string, vertical = true) {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const n = Math.round((vertical ? w : h) / 3);
  for (let i = 0; i < n; i++) {
    g.strokeStyle = ink.replace('A', String(0.05 + rng.next() * 0.14));
    g.lineWidth = 0.5 + rng.next() * 1.4;
    g.beginPath();
    const o = rng.next() * (vertical ? w : h);
    const amp = 1 + rng.next() * 4, f = 0.01 + rng.next() * 0.02, ph = rng.next() * 6;
    for (let t = 0; t <= (vertical ? h : w); t += 8) {
      const d = o + Math.sin(t * f + ph) * amp;
      if (vertical) (t === 0 ? g.moveTo(x + d, y + t) : g.lineTo(x + d, y + t));
      else (t === 0 ? g.moveTo(x + t, y + d) : g.lineTo(x + t, y + d));
    }
    g.stroke();
  }
  g.restore();
}

/** 浮き彫りのパネル（左上が明るく、右下が暗い面取り） */
function bevelPanel(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, b: number) {
  g.fillStyle = 'rgba(255,240,215,0.28)';
  g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w - b, y + b); g.lineTo(x + b, y + b); g.lineTo(x + b, y + h - b); g.lineTo(x, y + h); g.fill();
  g.fillStyle = 'rgba(60,30,10,0.32)';
  g.beginPath(); g.moveTo(x + w, y); g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.lineTo(x + b, y + h - b); g.lineTo(x + w - b, y + h - b); g.lineTo(x + w - b, y + b); g.fill();
  g.strokeStyle = 'rgba(50,25,10,0.45)';
  g.lineWidth = 1.5;
  g.strokeRect(x, y, w, h);
  g.strokeRect(x + b, y + b, w - b * 2, h - b * 2);
}

/** 襖：和紙の質感＋オリジナル柄（遠山・霞・雲取り） */
export function fusumaTex(variant: number) {
  return makeTex(`fusuma${variant % 3}`, 256, 512, (g, w, h, rng) => {
    const v = variant % 3;
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#f7f2e4');
    bg.addColorStop(1, '#efe7d2');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    // 和紙の繊維
    for (let i = 0; i < 900; i++) {
      g.strokeStyle = `rgba(${rng.next() < 0.5 ? '170,150,110' : '255,255,255'},${0.08 + rng.next() * 0.15})`;
      g.lineWidth = 0.6;
      g.beginPath();
      const x = rng.next() * w, y = rng.next() * h, a = rng.next() * Math.PI;
      g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4 + 2, x + Math.cos(a) * 9, y + Math.sin(a) * 9);
      g.stroke();
    }
    if (v === 0) {
      // 遠山
      for (const [col, base, amp] of [['rgba(150,185,150,0.55)', 0.66, 0.12], ['rgba(110,155,115,0.7)', 0.76, 0.1]] as [string, number, number][]) {
        g.fillStyle = col;
        g.beginPath();
        g.moveTo(0, h);
        for (let x = 0; x <= w; x += 8) g.lineTo(x, h * (base - amp * Math.abs(Math.sin(x * 0.018 + base * 9)) - rng.next() * 0.005));
        g.lineTo(w, h);
        g.fill();
      }
      const mist = g.createLinearGradient(0, h * 0.6, 0, h * 0.8);
      mist.addColorStop(0, 'rgba(247,242,228,0)');
      mist.addColorStop(0.5, 'rgba(247,242,228,0.7)');
      mist.addColorStop(1, 'rgba(247,242,228,0)');
      g.fillStyle = mist;
      g.fillRect(0, h * 0.6, w, h * 0.2);
    } else if (v === 1) {
      // 金の霞（すやり霞）
      for (let i = 0; i < 3; i++) {
        const y = h * (0.22 + i * 0.22);
        const grd = g.createLinearGradient(0, y - 14, 0, y + 14);
        grd.addColorStop(0, 'rgba(222,190,110,0)');
        grd.addColorStop(0.5, 'rgba(222,190,110,0.75)');
        grd.addColorStop(1, 'rgba(222,190,110,0)');
        g.fillStyle = grd;
        g.beginPath();
        g.ellipse(w * (0.35 + (i % 2) * 0.3), y, w * 0.45, 14, 0, 0, Math.PI * 2);
        g.fill();
      }
      for (let i = 0; i < 160; i++) {
        g.fillStyle = `rgba(210,175,90,${0.3 + rng.next() * 0.4})`;
        g.fillRect(rng.next() * w, rng.next() * h, 2, 2);
      }
    } else {
      // 雲取りと青海波
      g.strokeStyle = 'rgba(110,150,180,0.35)';
      g.lineWidth = 1.5;
      for (let y = h * 0.78; y < h + 20; y += 11) {
        for (let x = ((y / 11) % 2) * 20; x < w + 20; x += 40) for (let k = 1; k <= 3; k++) { g.beginPath(); g.arc(x, y, k * 6, Math.PI, 0); g.stroke(); }
      }
      g.fillStyle = 'rgba(190,210,225,0.5)';
      g.beginPath(); g.ellipse(w * 0.4, h * 0.2, w * 0.5, h * 0.05, 0, 0, Math.PI * 2); g.fill();
    }
    // 縁（漆の木枠）
    g.strokeStyle = '#4a2e1c';
    g.lineWidth = 16;
    g.strokeRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,230,190,0.25)';
    g.lineWidth = 2;
    g.strokeRect(3, 3, w - 6, h - 6);
    g.strokeStyle = 'rgba(30,15,5,0.6)';
    g.strokeRect(9, 9, w - 18, h - 18);
  }, false);
}

/** 洋室の木製ドア（木目＋浮き彫りの 4 枚パネル） */
export function doorTex() {
  return makeTex('door', 256, 512, (g, w, h, rng) => {
    g.fillStyle = '#c99561';
    g.fillRect(0, 0, w, h);
    woodGrain(g, 0, 0, w, h, rng, 'rgba(90,50,20,A)', true);
    const shade = g.createLinearGradient(0, 0, w, 0);
    shade.addColorStop(0, 'rgba(255,255,255,0.06)');
    shade.addColorStop(1, 'rgba(0,0,0,0.08)');
    g.fillStyle = shade;
    g.fillRect(0, 0, w, h);
    const m = 30, gap = 22;
    const pw = (w - m * 2 - gap) / 2;
    bevelPanel(g, m, 36, pw, h * 0.4, 9);
    bevelPanel(g, m + pw + gap, 36, pw, h * 0.4, 9);
    bevelPanel(g, m, h * 0.52, pw, h * 0.42, 9);
    bevelPanel(g, m + pw + gap, h * 0.52, pw, h * 0.42, 9);
    g.strokeStyle = 'rgba(50,25,10,0.7)';
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, w - 3, h - 3);
  }, false);
}

/** 玄関の格子戸（木の格子＋型板ガラス） */
export function genkanDoorTex() {
  return makeTex('genkanDoor', 256, 512, (g, w, h, rng) => {
    const glass = g.createLinearGradient(0, 0, w, h);
    glass.addColorStop(0, '#eef4f3');
    glass.addColorStop(1, '#d3e0de');
    g.fillStyle = glass;
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(255,255,255,${rng.next() * 0.35})`;
      g.beginPath();
      g.arc(rng.next() * w, rng.next() * h, 1 + rng.next() * 2, 0, Math.PI * 2);
      g.fill();
    }
    const bar = (x: number, y: number, bw: number, bh: number) => {
      g.fillStyle = '#8a5a34';
      g.fillRect(x, y, bw, bh);
      woodGrain(g, x, y, bw, bh, rng, 'rgba(50,25,10,A)', bh > bw);
      g.fillStyle = 'rgba(255,230,190,0.25)';
      if (bh > bw) g.fillRect(x, y, 2, bh); else g.fillRect(x, y, bw, 2);
    };
    for (let i = 1; i < 4; i++) bar((i * w) / 4 - 3, 0, 6, h);
    for (let j = 1; j < 14; j++) bar(0, (j * h) / 14 - 2, w, 4);
    bar(0, 0, 18, h);
    bar(w - 18, 0, 18, h);
    bar(0, 0, w, 16);
    bar(0, h - 46, w, 46);
  }, false);
}

/** 空（球の内側に貼る。上端が天頂、中央の高さが地平線）。地平線の上に雲を浮かべる */
export function skyTexture(): THREE.CanvasTexture {
  return makeTex('sky', 1024, 512, (g, w, h, rng) => {
    const grd = g.createLinearGradient(0, 0, 0, h);
    grd.addColorStop(0, '#2f6fbf');
    grd.addColorStop(0.3, '#6fa6dc');
    grd.addColorStop(0.47, '#bcd6ea');
    grd.addColorStop(0.5, '#d4e2ea');
    grd.addColorStop(1, '#d4e2ea');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    // 積雲：やわらかい白い丸を重ね、下側に少し影
    for (let i = 0; i < 34; i++) {
      const cx = rng.next() * w, cy = h * (0.18 + rng.next() * 0.26), s = 14 + rng.next() * 26;
      const n = 5 + Math.floor(rng.next() * 6);
      for (let k = 0; k < n; k++) {
        const x = cx + (k - n / 2) * s * 0.7 + (rng.next() - 0.5) * s * 0.4, y = cy - Math.sin((k / n) * Math.PI) * s * 0.6;
        const r = s * (0.6 + rng.next() * 0.5);
        for (const ox of [0, w, -w]) {
          const c = g.createRadialGradient(x + ox, y, 0, x + ox, y, r);
          c.addColorStop(0, 'rgba(255,255,255,0.95)');
          c.addColorStop(0.7, 'rgba(255,255,255,0.75)');
          c.addColorStop(1, 'rgba(255,255,255,0)');
          g.fillStyle = c;
          g.beginPath(); g.arc(x + ox, y, r, 0, Math.PI * 2); g.fill();
        }
      }
      g.fillStyle = 'rgba(170,190,210,0.18)';
      g.beginPath(); g.ellipse(cx, cy + s * 0.3, s * n * 0.35, s * 0.25, 0, 0, Math.PI * 2); g.fill();
    }
  }, false);
}

/** 畳 1 枚ぶん（0.91×1.82 m）のテクスチャ。長辺に沿って縁（へり）、い草の目は縦。 */
export function tatamiMatTex(variant: number) {
  return makeTex(`tatamiMat${variant}`, 256, 512, (g, w, h, rng) => {
    const tones = ['#b9d08a', '#b2cb84', '#bfd493'];
    g.fillStyle = tones[variant % 3];
    g.fillRect(0, 0, w, h);
    // い草の目（縦の細い筋）
    for (let x = 0; x < w; x += 2) {
      const a = 0.05 + rng.next() * 0.12;
      g.fillStyle = rng.chance(0.5) ? `rgba(90,120,50,${a})` : `rgba(235,240,170,${a})`;
      g.fillRect(x, 0, 1, h);
    }
    // 織り目（横の細かい段）
    for (let y = 0; y < h; y += 3) {
      g.fillStyle = `rgba(80,100,40,${0.04 + rng.next() * 0.05})`;
      g.fillRect(0, y, w, 1);
    }
    mottle(g, w, h, rng, 'rgba(120,150,70,A)', 40, 0.1);
    // 縁（長辺の両側）
    const heri = (x: number, ww: number) => {
      g.fillStyle = '#3d5e35';
      g.fillRect(x, 0, ww, h);
      g.fillStyle = 'rgba(255,255,255,0.14)';
      g.fillRect(x + (x === 0 ? ww - 2 : 0), 0, 2, h);
      g.fillStyle = 'rgba(0,0,0,0.12)';
      for (let y = 0; y < h; y += 6) g.fillRect(x, y, ww, 1);
    };
    heri(0, 18);
    heri(w - 18, 18);
  });
}
