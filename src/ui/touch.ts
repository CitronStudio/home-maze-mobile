// スマホ（縦持ち）用のタッチ操作。
//   左下のレバー：移動（倒した量で速さが変わり、前にいっぱいまで倒すとダッシュ）
//   右下のボタン：調べる（開ける・閉める）／ジャンプ
//   それ以外の場所をなぞる：視点移動
//   右上の小さな地図をタップ：見取り図を拡大／右上のボタン：一時停止
//   レバーは、最初にレバーの上を触ったときだけ反応する（なぞる操作の途中で誤って動かないように）
// Pointer Events で実装しているので、PC でも ?touch=1 を付ければマウスで動作確認できる。

import type { Input } from '../player/input';

/** 指 1px あたりの視点の回り方（マウスの何倍か）。最終的な感度は設定の「視点の感度」で調整 */
const LOOK_K = 3.0;
/** レバーの可動半径（px） */
const STICK_R = 52;
/** この量より倒すと動き始める */
const DEAD = 0.12;

/** 要素が見えていて、点 (x, y) がその矩形（各辺 pad だけ広げる）の中にあるか */
function hitRect(el: HTMLElement, x: number, y: number, pad: number): boolean {
  const r = el.getBoundingClientRect();
  if (r.width === 0 || r.height === 0 || getComputedStyle(el).visibility === 'hidden') return false;
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export class TouchControls {
  private root = $('touch');
  private zone = $('stickZone');
  private base = $('stick');
  private knob = $('stickKnob');
  private act = $('tAct');
  private actLabel = $('tActLabel');
  private stickId = -1;
  private lookId = -1;
  private lookX = 0;
  private lookY = 0;
  private wake: { release(): Promise<void> } | null = null;

  constructor(private input: Input, onPause: () => void) {
    const opt = { passive: false } as const;

    // ── レバー ──
    this.zone.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (this.stickId !== -1) return;
      this.stickId = e.pointerId;
      this.zone.setPointerCapture(e.pointerId);
      this.moveStick(e.clientX, e.clientY);
    }, opt);
    this.zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.stickId) this.moveStick(e.clientX, e.clientY);
    });
    const endStick = (e: PointerEvent) => { if (e.pointerId === this.stickId) this.releaseStick(); };
    this.zone.addEventListener('pointerup', endStick);
    this.zone.addEventListener('pointercancel', endStick);

    // ── 視点（ボタン・レバー以外の場所） ──
    const pad = $('lookPad');
    const minimap = $('minimap');
    pad.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      // 小さな地図に触れたら見取り図を開く（地図は視点用の面の下にあるので、ここで位置を見て判定する）
      if (hitRect(minimap, e.clientX, e.clientY, 8)) {
        this.input.simulate('KeyM', true);
        this.input.simulate('KeyM', false);
        return;
      }
      if (this.lookId !== -1) return;
      this.lookId = e.pointerId;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
      pad.setPointerCapture(e.pointerId);
    }, opt);
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      // 1 フレームに複数回来ても足し込むだけ（フレームの最後に消費される）
      this.input.mouseDX += (e.clientX - this.lookX) * LOOK_K;
      this.input.mouseDY += (e.clientY - this.lookY) * LOOK_K;
      this.lookX = e.clientX;
      this.lookY = e.clientY;
    });
    const endLook = (e: PointerEvent) => { if (e.pointerId === this.lookId) this.lookId = -1; };
    pad.addEventListener('pointerup', endLook);
    pad.addEventListener('pointercancel', endLook);

    // ── ボタン ──
    this.holdButton(this.act, 'KeyE');
    this.holdButton($('tJump'), 'Space');
    this.tapButton($('tMapClose'), () => this.input.simulate('KeyM', true), () => this.input.simulate('KeyM', false));
    this.tapButton($('tPause'), onPause);

    // 見取り図の階の切り替え（タブをタップ）
    $('floorTabs').addEventListener('pointerdown', (e) => {
      const f = (e.target as HTMLElement).closest<HTMLElement>('[data-floor]')?.dataset.floor;
      if (!f) return;
      e.preventDefault();
      this.input.simulate(`Digit${f}`, true);
      this.input.simulate(`Digit${f}`, false);
    }, opt);

    // ピンチでの拡大（iOS は user-scalable=no を無視する）を止める
    document.addEventListener('gesturestart', (e) => e.preventDefault(), opt);
    // 画面が消えないようにする（対応している端末だけ）。アプリを切り替えると外れるので戻ったら付け直す
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState !== 'visible' || this.root.classList.contains('hidden')) return;
      this.wake = null;
      void this.keepAwake(true);
    });
  }

  /** 押している間だけキーを押したことにする */
  private holdButton(el: HTMLElement, code: string) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      el.classList.add('down');
      this.input.simulate(code, true);
    }, { passive: false });
    const up = () => { el.classList.remove('down'); this.input.simulate(code, false); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  }

  private tapButton(el: HTMLElement, fn: () => void, after?: () => void) {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      fn();
      after?.();
    }, { passive: false });
  }

  private moveStick(x: number, y: number) {
    const r = this.base.getBoundingClientRect();
    let dx = (x - (r.left + r.width / 2)) / STICK_R;
    let dy = (y - (r.top + r.height / 2)) / STICK_R;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    const l = Math.min(1, len);
    this.knob.style.transform = `translate(${dx * STICK_R}px, ${dy * STICK_R}px)`;
    // 遊び（DEAD）を引いて 0〜1 に付け直す
    const k = l < DEAD ? 0 : (l - DEAD) / (1 - DEAD) / l;
    this.input.moveX = dx * k;
    this.input.moveY = -dy * k;
    // 前方向にいっぱいまで倒したらダッシュ
    const sprint = l > 0.94 && -dy / (l || 1) > 0.6;
    this.input.stickSprint = sprint;
    this.base.classList.toggle('sprint', sprint);
    this.base.classList.add('active');
  }

  private releaseStick() {
    this.stickId = -1;
    this.input.moveX = 0;
    this.input.moveY = 0;
    this.input.stickSprint = false;
    this.knob.style.transform = '';
    this.base.classList.remove('sprint', 'active');
  }

  /** 調べられる物を見ているときはボタンを光らせ、何をするかを書く */
  setAction(label: string | null): void {
    const ready = !!label;
    if (this.act.classList.contains('ready') !== ready) this.act.classList.toggle('ready', ready);
    const text = label ?? '調べる';
    if (this.actLabel.textContent !== text) this.actLabel.textContent = text;
  }

  setMapOpen(open: boolean): void {
    this.root.classList.toggle('mapOpen', open);
  }

  /** 操作の表示・非表示。隠すときは押しっぱなしの状態も消す */
  setVisible(on: boolean): void {
    this.root.classList.toggle('hidden', !on);
    if (!on) {
      this.reset();
      this.setMapOpen(false);
    }
    void this.keepAwake(on);
  }

  reset(): void {
    this.releaseStick();
    this.lookId = -1;
    for (const code of ['KeyE', 'Space', 'KeyM']) this.input.simulate(code, false);
    this.act.classList.remove('down');
  }

  private async keepAwake(on: boolean) {
    try {
      if (on && !this.wake) {
        const wl = (navigator as unknown as { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
        if (wl) this.wake = await wl.request('screen');
      } else if (!on && this.wake) {
        const w = this.wake;
        this.wake = null;
        await w.release();
      }
    } catch {
      this.wake = null;
    }
  }
}
