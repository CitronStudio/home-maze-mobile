// 設定（localStorage に保存。使えない環境では既定値で動く）

import { IS_TOUCH } from './device';

export interface Settings {
  sensitivity: number;
  fov: number;
  cameraFx: boolean;
  volume: number;
  minimap: boolean;
  sprintToggle: boolean;
  invertY: boolean;
  /** ゲーム開始時にフルスクリーンにする */
  fullscreen: boolean;
  /** 画質（高：影＋環境遮蔽、標準：影のみ、軽量：影なし・低解像度） */
  quality: 'high' | 'standard' | 'low';
}

export const DEFAULT_SETTINGS: Settings = {
  sensitivity: 1,
  fov: 95,
  cameraFx: true,
  volume: 0.7,
  minimap: true,
  sprintToggle: false,
  invertY: false,
  fullscreen: true,
  quality: 'high',
};

// タッチ端末（スマホ縦持ち）用の既定値：縦長画面なので視野角は少し広め、画質は「標準」から
export const TOUCH_SETTINGS: Settings = {
  ...DEFAULT_SETTINGS,
  fov: 100,
  fullscreen: false,
  sprintToggle: false,
  quality: 'standard',
};

const KEY = IS_TOUCH ? 'homemaze.settings.m1' : 'homemaze.settings.v3';
const BASE = IS_TOUCH ? TOUCH_SETTINGS : DEFAULT_SETTINGS;

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...BASE, ...JSON.parse(raw) };
  } catch {
    /* noop */
  }
  return { ...BASE };
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* noop */
  }
}
