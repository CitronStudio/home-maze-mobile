// 見取り図（2D Canvas）。入ったことのある部屋だけを、実際の間取りどおり方眼紙に描く。

import { U, tatami } from '../world/constants';
import { isHole, stairCell, stairFwd } from '../world/stairs';
import type { House } from '../world/types';

export interface MapView {
  floor: number;
  cx: number;
  cz: number;
  scale: number;
  mini: boolean;
}

export interface PlayerMark {
  x: number;
  z: number;
  yaw: number;
  floor: number;
}

const INK = '#2f2a22';
const PAPER = '#f3eedf';
const RED = '#b4442c';
const UNSEEN = '#e3dfd3';
const FILL: Record<string, string> = { wa: '#e3ecc8', yo: '#f1e2c8', kitchen: '#efe6c6', wet: '#dce9ee', hall: '#efe2c6' };

/** reveal = true で未踏の部屋も含めて家全体を描く（クリア後用。未踏の部屋は灰色） */
export function drawMap(g: CanvasRenderingContext2D, w: number, h: number, house: House, visited: Set<number>, view: MapView, player: PlayerMark | null, reveal = false): void {
  const s = view.scale;
  const X = (x: number) => w / 2 + (x - view.cx) * s;
  const Y = (z: number) => h / 2 + (z - view.cz) * s;
  const { W, H } = house;
  const f = view.floor;
  const cell = (x: number, z: number) => (x < 0 || z < 0 || x >= W || z >= H ? -1 : house.cells[f - 1][z * W + x]);
  const seen = (id: number) => id >= 0 && (reveal || visited.has(id));

  g.save();
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);

  // 方眼（半間、1 間ごとに太線）
  const step = U * s;
  if (step > 4) {
    const x0 = Math.floor((view.cx - w / 2 / s) / U) - 1, x1 = Math.ceil((view.cx + w / 2 / s) / U) + 1;
    const z0 = Math.floor((view.cz - h / 2 / s) / U) - 1, z1 = Math.ceil((view.cz + h / 2 / s) / U) + 1;
    g.lineWidth = 1;
    for (let i = x0; i <= x1; i++) {
      g.strokeStyle = i % 2 === 0 ? 'rgba(70,120,130,0.22)' : 'rgba(70,120,130,0.09)';
      g.beginPath(); g.moveTo(X(i * U), 0); g.lineTo(X(i * U), h); g.stroke();
    }
    for (let i = z0; i <= z1; i++) {
      g.strokeStyle = i % 2 === 0 ? 'rgba(70,120,130,0.22)' : 'rgba(70,120,130,0.09)';
      g.beginPath(); g.moveTo(0, Y(i * U)); g.lineTo(w, Y(i * U)); g.stroke();
    }
  }

  const rooms = house.rooms.filter((r) => r.floor === f && seen(r.id));
  for (const r of rooms) {
    g.fillStyle = visited.has(r.id) ? FILL[r.style] : UNSEEN;
    g.fillRect(X(r.rect.x0 * U), Y(r.rect.z0 * U), (r.rect.x1 - r.rect.x0) * U * s, (r.rect.z1 - r.rect.z0) * U * s);
  }

  // 階段
  for (const st of house.stairs) {
    for (const [rid, upper] of [[st.lowerRoom, false], [st.upperRoom, true]] as [number, boolean][]) {
      if (house.rooms[rid].floor !== f || !seen(rid)) continue;
      g.strokeStyle = 'rgba(47,42,34,0.6)';
      g.lineWidth = 1;
      for (let v = 1; v <= 3; v++) {
        const c = stairCell(st, 0, v);
        g.fillStyle = upper && isHole(0, v) ? 'rgba(47,42,34,0.12)' : 'rgba(47,42,34,0.05)';
        g.fillRect(X(c.x * U), Y(c.z * U), U * s, U * s);
      }
      for (let k = 0; k <= 13; k++) {
        const a = stairFwd(st, 0, 4 - (k * 3) / 13), b = stairFwd(st, 1, 4 - (k * 3) / 13);
        g.beginPath(); g.moveTo(X(a.x * U), Y(a.z * U)); g.lineTo(X(b.x * U), Y(b.z * U)); g.stroke();
      }
      const a = stairFwd(st, 0.5, 3.8), b = stairFwd(st, 0.5, 1.2);
      arrow(g, X(a.x * U), Y(a.z * U), X(b.x * U), Y(b.z * U), RED, view.mini ? 5 : 8);
      const lbl = stairFwd(st, 0.5, upper ? 0.5 : 4.5);
      label(g, upper ? `↓${st.lower}F` : `↑${st.lower + 1}F`, X(lbl.x * U), Y(lbl.z * U), view.mini ? 9 : 12, RED, true);
    }
  }

  // 壁・開口部
  const doorKey = new Map<string, { kind: string; k: number; span: number; hingeLow: boolean; into: number; a: number }>();
  for (const d of house.doors) if (d.floor === f) for (let k = 0; k < d.span; k++) doorKey.set(`${d.side === 'N' || d.side === 'S' ? 'h' : 'v'}|${d.line}|${d.along + k}`, { kind: d.kind, k, span: d.span, hingeLow: d.hingeLow, into: d.swingInto, a: d.a });
  const winKey = new Set(house.windows.filter((wd) => wd.floor === f).map((wd) => `${wd.side === 'N' || wd.side === 'S' ? 'h' : 'v'}|${wd.line}|${wd.along}`));
  const lw = view.mini ? 2 : 3;
  const seg = (x1: number, z1: number, x2: number, z2: number) => { g.beginPath(); g.moveTo(X(x1), Y(z1)); g.lineTo(X(x2), Y(z2)); g.stroke(); };
  const edge = (o: 'h' | 'v', k: number, i: number, a: number, b: number) => {
    if (!seen(a) && !seen(b)) return;
    const key = `${o}|${k}|${i}`;
    const L = k * U, s0 = i * U, s1 = (i + 1) * U;
    const P = (along: number, across: number): [number, number] => (o === 'h' ? [along, across] : [across, along]);
    const door = doorKey.get(key);
    g.strokeStyle = INK;
    if (door?.kind === 'open') return; // 廊下の分岐は線を描かない
    if (door) {
      g.lineWidth = 1.2;
      if (door.kind === 'hinged') {
        const hingeAt = door.hingeLow ? s0 + 0.05 : s1 - 0.05;
        const latch = door.hingeLow ? s1 - 0.05 : s0 + 0.05;
        const r = house.rooms[door.into];
        const intoSign = o === 'h' ? (r.rect.z0 * U >= L - 1e-6 ? 1 : -1) : (r.rect.x0 * U >= L - 1e-6 ? 1 : -1);
        const leafEnd = P(hingeAt, L + intoSign * (s1 - s0 - 0.1));
        const hp = P(hingeAt, L);
        seg(hp[0], hp[1], leafEnd[0], leafEnd[1]);
        const lp = P(latch, L);
        g.beginPath();
        g.moveTo(X(leafEnd[0]), Y(leafEnd[1]));
        g.quadraticCurveTo(X(lp[0] + (leafEnd[0] - hp[0])), Y(lp[1] + (leafEnd[1] - hp[1])), X(lp[0]), Y(lp[1]));
        g.stroke();
      } else {
        g.lineWidth = door.kind === 'exit' ? 3 : 1.6;
        g.strokeStyle = door.kind === 'exit' ? RED : INK;
        const off = (door.k === 0 ? -1 : 1) * 0.04;
        const p1 = P(s0, L + off), p2 = P(s1, L + off);
        seg(p1[0], p1[1], p2[0], p2[1]);
        if (door.kind === 'exit' && door.k === 0) {
          const c = P((s0 + s1) / 2 + (door.span === 2 ? U / 2 : 0), L);
          const n = house.rooms[door.a];
          const out = o === 'h' ? (n.rect.z0 * U >= L - 1e-6 ? -1 : 1) : (n.rect.x0 * U >= L - 1e-6 ? -1 : 1);
          const lp = o === 'h' ? [c[0], c[1] + out * 0.6] : [c[0] + out * 0.6, c[1]];
          label(g, '出口', X(lp[0]), Y(lp[1]), view.mini ? 9 : 13, RED, true);
        }
      }
      return;
    }
    const p1 = P(s0, L), p2 = P(s1, L);
    g.lineWidth = lw;
    seg(p1[0], p1[1], p2[0], p2[1]);
    if (winKey.has(key)) {
      g.strokeStyle = PAPER;
      g.lineWidth = lw - 1.2;
      const q1 = P(s0 + 0.08, L), q2 = P(s1 - 0.08, L);
      seg(q1[0], q1[1], q2[0], q2[1]);
    }
  };
  for (let k = 0; k <= H; k++) for (let x = 0; x < W; x++) {
    const a = cell(x, k - 1), b = cell(x, k);
    if (a !== b) edge('h', k, x, a, b);
  }
  for (let k = 0; k <= W; k++) for (let z = 0; z < H; z++) {
    const a = cell(k - 1, z), b = cell(k, z);
    if (a !== b) edge('v', k, z, a, b);
  }

  // 部屋名
  for (const r of rooms) {
    if (r.kind === 'kaidan') continue;
    const cx = ((r.rect.x0 + r.rect.x1) / 2) * U, cz = ((r.rect.z0 + r.rect.z1) / 2) * U;
    const wcell = r.rect.x1 - r.rect.x0, dcell = r.rect.z1 - r.rect.z0;
    const fs = view.mini ? 9 : Math.max(10, Math.min(15, s * 0.36));
    if (wcell * U * s < fs * 1.6 && dcell * U * s < fs * 1.6) continue;
    const showMat = r.style === 'wa' && !view.mini;
    const ink = visited.has(r.id) ? INK : 'rgba(47,42,34,0.45)';
    label(g, r.name, X(cx), Y(cz) - (showMat ? fs * 0.55 : 0), fs, ink, false, visited.has(r.id) ? 'rgba(243,238,223,0.75)' : 'rgba(225,221,210,0.8)');
    if (showMat) label(g, `${tatami(wcell, dcell)}畳`, X(cx), Y(cz) + fs * 0.6, fs * 0.8, 'rgba(47,42,34,0.55)', false, visited.has(r.id) ? 'rgba(243,238,223,0.75)' : 'rgba(225,221,210,0.8)');
  }

  // 現在地
  if (player && player.floor === f) {
    const px = X(player.x), py = Y(player.z);
    const ang = Math.atan2(-Math.cos(player.yaw), -Math.sin(player.yaw));
    const L = view.mini ? 9 : 13;
    g.fillStyle = '#d23a2a';
    g.strokeStyle = '#fff';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(px + Math.cos(ang) * L, py + Math.sin(ang) * L);
    g.lineTo(px + Math.cos(ang + 2.5) * L * 0.7, py + Math.sin(ang + 2.5) * L * 0.7);
    g.lineTo(px + Math.cos(ang + Math.PI) * L * 0.25, py + Math.sin(ang + Math.PI) * L * 0.25);
    g.lineTo(px + Math.cos(ang - 2.5) * L * 0.7, py + Math.sin(ang - 2.5) * L * 0.7);
    g.closePath();
    g.stroke();
    g.fill();
  }
  g.restore();
}

function label(g: CanvasRenderingContext2D, text: string, x: number, y: number, fs: number, colour: string, bold: boolean, bg = 'rgba(243,238,223,0.75)') {
  g.font = `${bold ? 700 : 600} ${fs}px "Yu Mincho", "Hiragino Mincho ProN", "MS Mincho", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const tw = g.measureText(text).width;
  g.fillStyle = bg;
  g.fillRect(x - tw / 2 - 2, y - fs / 2 - 1, tw + 4, fs + 2);
  g.fillStyle = colour;
  g.fillText(text, x, y);
}

function arrow(g: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, colour: string, size: number) {
  g.strokeStyle = colour;
  g.fillStyle = colour;
  g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  const a = Math.atan2(y2 - y1, x2 - x1);
  g.beginPath();
  g.moveTo(x2, y2);
  g.lineTo(x2 - Math.cos(a - 0.45) * size, y2 - Math.sin(a - 0.45) * size);
  g.lineTo(x2 - Math.cos(a + 0.45) * size, y2 - Math.sin(a + 0.45) * size);
  g.closePath();
  g.fill();
}

export function fitView(house: House, visited: Set<number>, floor: number, w: number, h: number, margin = 50, reveal = false): MapView {
  const rooms = house.rooms.filter((r) => r.floor === floor && (reveal || visited.has(r.id)));
  if (!rooms.length) return { floor, cx: (house.W * U) / 2, cz: (house.H * U) / 2, scale: 30, mini: false };
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of rooms) {
    x0 = Math.min(x0, r.rect.x0 * U); x1 = Math.max(x1, r.rect.x1 * U);
    z0 = Math.min(z0, r.rect.z0 * U); z1 = Math.max(z1, r.rect.z1 * U);
  }
  x0 -= 1.5; x1 += 1.5; z0 -= 1.5; z1 += 1.5;
  const scale = Math.max(8, Math.min(reveal ? 400 : 70, Math.min((w - margin * 2) / (x1 - x0), (h - margin * 2) / (z1 - z0))));
  return { floor, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, scale, mini: false };
}
