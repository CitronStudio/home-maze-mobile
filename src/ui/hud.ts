// HUD とメニュー画面の DOM 操作

import type { Settings } from './settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class Hud {
  readonly root = $('hud');
  readonly minimap = $<HTMLCanvasElement>('minimap');
  readonly mapFull = $('mapFull');
  readonly mapCanvas = $<HTMLCanvasElement>('mapCanvas');
  private fadeEl = $('fade');
  private toastEl = $('toast');
  private promptEl = $('prompt');
  private queue: { text: string; dur: number }[] = [];
  private toastLeft = 0;
  private fadeValue = 1;

  setRoom(floor: number, name: string): void {
    $('floorLabel').textContent = `${floor}F`;
    $('roomName').textContent = name;
  }

  setRun(seed: string, diffLabel: string): void {
    $('seedInfo').textContent = `SEED ${seed} ／ ${diffLabel}`;
  }

  private timerText = '';
  private tabsKey = '';

  setTimer(sec: number): void {
    const t = formatTime(sec);
    if (t === this.timerText) return;
    this.timerText = t;
    $('timer').textContent = t;
  }

  setPrompt(text: string): void {
    if (this.promptEl.textContent !== text) this.promptEl.textContent = text;
  }

  toast(text: string, dur = 3.2, urgent = false): void {
    if (urgent) {
      this.queue = [];
      this.toastLeft = 0;
    }
    if (this.queue.some((q) => q.text === text)) return;
    this.queue.push({ text, dur });
  }

  clearToasts(): void {
    this.queue = [];
    this.toastLeft = 0;
    this.toastEl.classList.remove('show');
  }

  set fade(v: number) {
    this.fadeValue = v;
    this.fadeEl.style.opacity = String(Math.max(0, Math.min(1, v)));
  }

  get fade(): number {
    return this.fadeValue;
  }

  update(dt: number): void {
    if (this.toastLeft > 0) {
      this.toastLeft -= dt;
      if (this.toastLeft <= 0.5) this.toastEl.classList.remove('show');
    } else if (this.queue.length) {
      const q = this.queue.shift()!;
      this.toastEl.textContent = q.text;
      this.toastEl.classList.add('show');
      this.toastLeft = q.dur + 0.5;
    }
  }

  showMinimap(on: boolean): void {
    this.minimap.classList.toggle('hidden', !on);
  }

  setMapOpen(open: boolean): void {
    this.mapFull.classList.toggle('hidden', !open);
    this.root.classList.toggle('hidden', open);
  }

  setFloorTabs(floors: number[], current: number): void {
    // 毎フレーム呼ばれるので、変わったときだけ作り直す（タップ中の要素が消えないように）
    const key = `${floors.join(',')}|${current}`;
    if (key === this.tabsKey) return;
    this.tabsKey = key;
    $('floorTabs').innerHTML = floors.map((f) => `<span data-floor="${f}" class="${f === current ? 'on' : ''}">${f}F</span>`).join('');
  }

  setMapStats(text: string): void {
    $('mapStats').textContent = text;
  }
}

export function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function show(id: string, on: boolean): void {
  $(id).classList.toggle('hidden', !on);
}

/** 設定画面とのバインド */
export function bindSettings(s: Settings, onChange: () => void): () => void {
  const sens = $<HTMLInputElement>('setSens');
  const fov = $<HTMLInputElement>('setFov');
  const vol = $<HTMLInputElement>('setVol');
  const fx = $<HTMLInputElement>('setFx');
  const mini = $<HTMLInputElement>('setMini');
  const tog = $<HTMLInputElement>('setToggle');
  const inv = $<HTMLInputElement>('setInvert');
  const full = $<HTMLInputElement>('setFull');
  const qual = $<HTMLSelectElement>('setQuality');
  const refresh = () => {
    sens.value = String(s.sensitivity);
    fov.value = String(s.fov);
    vol.value = String(s.volume);
    fx.checked = s.cameraFx;
    mini.checked = s.minimap;
    tog.checked = s.sprintToggle;
    inv.checked = s.invertY;
    full.checked = s.fullscreen;
    qual.value = s.quality;
    $('outSens').textContent = s.sensitivity.toFixed(2);
    $('outFov').textContent = `${s.fov}°`;
    $('outVol').textContent = `${Math.round(s.volume * 100)}`;
  };
  const read = () => {
    s.sensitivity = Number(sens.value);
    s.fov = Number(fov.value);
    s.volume = Number(vol.value);
    s.cameraFx = fx.checked;
    s.minimap = mini.checked;
    s.sprintToggle = tog.checked;
    s.invertY = inv.checked;
    s.fullscreen = full.checked;
    s.quality = qual.value as Settings['quality'];
    refresh();
    onChange();
  };
  for (const el of [sens, fov, vol, fx, mini, tog, inv, full, qual]) el.addEventListener('input', read);
  refresh();
  return refresh;
}
