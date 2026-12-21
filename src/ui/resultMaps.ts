// クリア後の見取り図：家全体の間取り（未踏の部屋は灰色）を表示し、大きく見たり画像で保存したりできる。

import { IS_TOUCH } from './device';
import { U } from '../world/constants';
import type { House } from '../world/types';
import { drawMap, fitView } from '../map/mapRenderer';

const EXPORT_SCALE = 48; // 保存画像の縮尺（px / m）
const EXPORT_DPR = 2; // 保存画像はさらに 2 倍の解像度で描く
const HEADER = 64;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

let current: { house: House; visited: Set<number>; floor: number } | null = null;

export function showResultMaps(house: House, visited: Set<number>): void {
  current = { house, visited, floor: 1 };
  const box = $('resultMaps');
  box.innerHTML = '';
  for (let f = 1; f <= house.floors; f++) {
    const fig = document.createElement('figure');
    fig.innerHTML = `<figcaption>${f}階<span>${IS_TOUCH ? 'タップで拡大' : 'クリックで拡大'}</span></figcaption>`;
    const cv = document.createElement('canvas');
    cv.width = 520;
    cv.height = 400;
    drawMap(cv.getContext('2d')!, cv.width, cv.height, house, visited, fitView(house, visited, f, cv.width, cv.height, 14, true), null, true);
    cv.addEventListener('click', () => openViewer(f));
    fig.appendChild(cv);
    box.appendChild(fig);
  }
}

function openViewer(floor: number): void {
  if (!current) return;
  current.floor = floor;
  $('mapViewer').classList.remove('hidden');
  renderViewer();
}

function closeViewer(): void {
  $('mapViewer').classList.add('hidden');
}

function renderViewer(): void {
  if (!current) return;
  const { house, visited, floor } = current;
  $('viewerTabs').innerHTML = Array.from({ length: house.floors }, (_, i) => i + 1)
    .map((f) => `<button data-floor="${f}" class="${f === floor ? 'on' : ''}">${f}階</button>`)
    .join('');
  const cv = $<HTMLCanvasElement>('viewerCanvas');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cv.clientWidth, h = cv.clientHeight;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d')!;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawMap(g, w, h, house, visited, fitView(house, visited, floor, w, h, 30, true), null, true);
}

/** 1 つの階を高解像度の画像に描く */
function floorImage(house: House, visited: Set<number>, floor: number): HTMLCanvasElement {
  const rooms = house.rooms.filter((r) => r.floor === floor);
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const r of rooms) {
    x0 = Math.min(x0, r.rect.x0 * U); x1 = Math.max(x1, r.rect.x1 * U);
    z0 = Math.min(z0, r.rect.z0 * U); z1 = Math.max(z1, r.rect.z1 * U);
  }
  const pad = 1.5;
  const w = Math.round((x1 - x0 + pad * 2) * EXPORT_SCALE);
  const h = Math.round((z1 - z0 + pad * 2) * EXPORT_SCALE) + HEADER;
  const cv = document.createElement('canvas');
  cv.width = w * EXPORT_DPR;
  cv.height = h * EXPORT_DPR;
  const g = cv.getContext('2d')!;
  g.setTransform(EXPORT_DPR, 0, 0, EXPORT_DPR, 0, 0);
  g.save();
  g.translate(0, HEADER);
  drawMap(g, w, h - HEADER, house, visited, { floor, cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, scale: EXPORT_SCALE, mini: false }, null, true);
  g.restore();
  // 見出しと凡例
  g.fillStyle = '#f3eedf';
  g.fillRect(0, 0, w, HEADER);
  g.fillStyle = '#2f2a22';
  g.font = '700 26px "Yu Mincho", "Hiragino Mincho ProN", serif';
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillText(`${floor}階`, 24, HEADER / 2);
  g.font = '600 15px "Yu Gothic", "Hiragino Sans", sans-serif';
  g.fillText(`HOME MAZE ver.3　SEED ${house.seed}`, 90, HEADER / 2);
  const lx = w - 300;
  g.fillStyle = '#e3ecc8';
  g.fillRect(lx, HEADER / 2 - 8, 22, 16);
  g.fillStyle = '#e3dfd3';
  g.fillRect(lx + 140, HEADER / 2 - 8, 22, 16);
  g.strokeStyle = '#2f2a22';
  g.lineWidth = 1;
  g.strokeRect(lx, HEADER / 2 - 8, 22, 16);
  g.strokeRect(lx + 140, HEADER / 2 - 8, 22, 16);
  g.fillStyle = '#2f2a22';
  g.fillText('歩いた部屋', lx + 30, HEADER / 2);
  g.fillText('行かなかった部屋', lx + 170, HEADER / 2);
  g.fillStyle = 'rgba(47,42,34,0.35)';
  g.fillRect(0, HEADER - 1, w, 1);
  return cv;
}

function download(cv: HTMLCanvasElement, name: string): void {
  cv.toBlob((blob) => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, 'image/png');
}

function saveFloor(): void {
  if (!current) return;
  const { house, visited, floor } = current;
  download(floorImage(house, visited, floor), `homemaze_${house.seed}_${floor}F.png`);
}

/** 全階を横に並べて 1 枚に */
function saveAll(): void {
  if (!current) return;
  const { house, visited } = current;
  const imgs = Array.from({ length: house.floors }, (_, i) => floorImage(house, visited, i + 1));
  const gap = 24 * EXPORT_DPR;
  const cv = document.createElement('canvas');
  cv.width = imgs.reduce((a, c) => a + c.width, 0) + gap * (imgs.length - 1);
  cv.height = Math.max(...imgs.map((c) => c.height));
  const g = cv.getContext('2d')!;
  g.fillStyle = '#d8d0bc';
  g.fillRect(0, 0, cv.width, cv.height);
  let x = 0;
  for (const c of imgs) {
    g.drawImage(c, x, 0);
    x += c.width + gap;
  }
  download(cv, `homemaze_${house.seed}_all.png`);
}

export function bindResultMaps(): void {
  $('viewerTabs').addEventListener('click', (e) => {
    const f = Number((e.target as HTMLElement).dataset.floor);
    if (f && current) { current.floor = f; renderViewer(); }
  });
  $('viewerClose').addEventListener('click', closeViewer);
  $('viewerSave').addEventListener('click', saveFloor);
  $('viewerSaveAll').addEventListener('click', saveAll);
  $('resultSaveAll').addEventListener('click', saveAll);
  $('resultZoom').addEventListener('click', () => openViewer(1));
  window.addEventListener('resize', () => { if (!$('mapViewer').classList.contains('hidden')) renderViewer(); });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeViewer(); });
}
