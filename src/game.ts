// ゲーム本体：状態遷移、移動、建具の開閉、見取り図、演出。
// 家全体が実寸で建っているので、部屋の移動に切り替え処理はない（シームレス）。

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { generateHouse, PARAMS, type CorridorLevel } from './world/layout';
import { CEIL_H, FLOOR_H, U, floorBase } from './world/constants';
import { entryPoint } from './world/furnish';
import { stairFwd } from './world/stairs';
import type { Difficulty, House } from './world/types';
import { buildHouse, updateDoor, type Built, type DoorObj } from './render/houseBuilder';
import { skyTexture } from './render/textures';
import { drawMap, fitView } from './map/mapRenderer';
import { PlayerController } from './player/controller';
import { CollisionWorld } from './player/world';
import { Input } from './player/input';
import type { Box } from './player/collision';
import { AudioEngine } from './audio/audio';
import { Hud, formatTime, show } from './ui/hud';
import { saveSettings, type Settings } from './ui/settings';
import { toggleFullscreen } from './ui/fullscreen';
import { showResultMaps } from './ui/resultMaps';
import { IS_TOUCH } from './ui/device';
import { TouchControls } from './ui/touch';

type State = 'title' | 'playing' | 'paused' | 'result';
type Target = { type: 'door'; d: DoorObj } | { type: 'window'; point: THREE.Vector3 };

/** 視線（o から向き d）が箱（各辺を pad だけ広げる）に当たるまでの距離。当たらなければ null */
function rayBox(o: THREE.Vector3, d: THREE.Vector3, b: Box, pad: number): number | null {
  let t0 = 0, t1 = Infinity;
  const axes: [number, number, number, number][] = [
    [o.x, d.x, b.minX - pad, b.maxX + pad],
    [o.y, d.y, b.minY - pad, b.maxY + pad],
    [o.z, d.z, b.minZ - pad, b.maxZ + pad],
  ];
  for (const [p, v, lo, hi] of axes) {
    if (Math.abs(v) < 1e-9) {
      if (p < lo || p > hi) return null;
      continue;
    }
    let a = (lo - p) / v, c = (hi - p) / v;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return null;
  }
  return t0;
}

const DIFF_LABEL: Record<Difficulty, string> = { easy: 'やさしい', normal: 'ふつう', hard: 'むずかしい' };
const WINDOW_LINES = [
  '窓は開かない。鍵がかかっているみたいだ。',
  'ガタガタ……びくともしない。',
  '外は見えるのに、ここからは出られそうにない。',
];

export class Game {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(95, 1, 0.05, 400);
  readonly input: Input;
  readonly audio = new AudioEngine();
  readonly hud = new Hud();
  readonly player = new PlayerController();

  state: State = 'title';
  house!: House;
  built: Built | null = null;
  private world!: CollisionWorld;
  private near: Box[] = [];
  private visited = new Set<number>();
  private currentRoom = -1;
  private currentFloor = 1;
  private playTime = 0;
  private last = performance.now();
  private nextFrame = 0;
  private lastRaf = performance.now();
  private rafPeriod = 1000 / 60;
  private mapOpen = false;
  private mapFloor = 1;
  private target: Target | null = null;
  private seenFloors = new Set<number>();
  private flags = { genkan: false, dusk: 0 };
  private lastFsToggle = -1e9;
  private sky: THREE.Mesh;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  /** 近くの部屋の天井の明かり（数を固定して使い回す） */
  private roomLights: { light: THREE.PointLight; room: number; cur: number; power: number }[] = [];
  private lightTimer = 0;
  private composer: EffectComposer | null = null;
  private quality: Settings['quality'] | '' = '';
  /** スマホ用のタッチ操作（PC では null） */
  readonly touch: TouchControls | null;
  private miniTimer = 0;
  /** 階ごとに分けたメッシュ（スマホのみ）。離れた階は描かない */
  private bandMeshes: THREE.Object3D[] = [];
  private bandFloor = -1;

  constructor(container: HTMLElement, readonly settings: Settings) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // ver.3：映画的なトーンマッピング＋影（影は家を建てたときに 1 回だけ描く）
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    container.appendChild(this.renderer.domElement);
    this.input = new Input(this.renderer.domElement);
    this.touch = IS_TOUCH ? new TouchControls(this.input, () => this.pause()) : null;
    // アプリを切り替えたり画面を消したりしたら一時停止する
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') this.pause();
    });

    // 映り込み用の環境光（床のツヤ・金属・ガラスに周りが映る）
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.42;
    pmrem.dispose();

    this.hemi = new THREE.HemisphereLight(0xeef2f8, 0x6b5844, 0.85);
    this.sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
    this.sun.position.set(0.55, 0.85, 0.35);
    this.sun.castShadow = true;
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.hemi, this.sun, this.sun.target, this.camera);
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffdcae, 0, 9, 1.6);
      this.scene.add(light);
      this.roomLights.push({ light, room: -1, cur: 0, power: 0 });
    }
    this.sky = new THREE.Mesh(
      new THREE.SphereGeometry(300, 32, 16),
      new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false, depthWrite: false }),
    );
    this.sky.renderOrder = -1;
    this.scene.add(this.sky);
    this.scene.background = new THREE.Color(0xd8e6ee);
    // 遠くの家並み・山がかすむ
    this.scene.fog = new THREE.Fog(0xc6d6e2, 60, 420);

    window.addEventListener('resize', () => this.resize());
    document.addEventListener('fullscreenchange', () => {
      this.resize();
      // フルスクリーン切替でマウスの固定が外れたら付け直す
      if (this.state === 'playing' && !this.input.locked) this.input.requestLock();
    });
    this.resize();
    this.renderer.domElement.addEventListener('click', () => {
      if (this.state === 'playing' && !this.input.locked) this.input.requestLock();
    });
    document.addEventListener('pointerlockchange', () => {
      if (this.input.locked || this.state !== 'playing') return;
      // F キーでのフルスクリーン切替に伴って外れた場合は、一時停止せずに固定し直す
      if (performance.now() - this.lastFsToggle < 1500) this.input.requestLock();
      else this.pause();
    });
    this.applySettings();
    requestAnimationFrame(() => this.frame());
  }

  applySettings(): void {
    this.applyQuality();
    this.audio.setVolume(this.settings.volume);
    this.hud.showMinimap(this.settings.minimap);
    saveSettings(this.settings);
  }

  /** 画質：高＝影＋環境遮蔽（GTAO）＋高解像度、標準＝影のみ、軽量＝影なし・低解像度 */
  private applyQuality(): void {
    const q = this.settings.quality;
    if (q === this.quality) return;
    this.quality = q;
    const dpr = window.devicePixelRatio;
    if (IS_TOUCH) {
      // スマホ：環境遮蔽（GTAO）は重いので使わず、解像度と影だけで段階をつける。
      // 画面が小さいので、端末の解像度（iPhone は 3 倍）より下げても粗さは目立ちにくい
      this.renderer.setPixelRatio(Math.min(dpr, q === 'high' ? 2 : q === 'standard' ? 1.5 : 1.15));
    } else {
      this.renderer.setPixelRatio(q === 'high' ? Math.min(dpr, 1.5) : q === 'standard' ? Math.min(dpr, 1) : Math.min(dpr, 1) * 0.75);
    }
    this.sun.castShadow = q !== 'low';
    const size = IS_TOUCH ? 2048 : q === 'high' ? 4096 : 2048;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.composer?.dispose();
    this.composer = null;
    if (q === 'high' && !IS_TOUCH) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
      const c = new EffectComposer(this.renderer, rt);
      c.addPass(new RenderPass(this.scene, this.camera));
      const ao = new GTAOPass(this.scene, this.camera, 1, 1);
      ao.updateGtaoMaterial({ radius: 0.8, distanceExponent: 1.2, thickness: 1.5, scale: 1.2, samples: 16 });
      ao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 12 });
      ao.blendIntensity = 1.0;
      c.addPass(ao);
      c.addPass(new OutputPass());
      this.composer = c;
    }
    this.resize();
  }

  private resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setSize(w, h);
    if (this.composer) {
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(w, h);
    }
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ───────── 状態遷移 ─────────

  start(seed: string, difficulty: Difficulty, corridor: CorridorLevel = 5): void {
    this.audio.init();
    if (this.built) {
      this.scene.remove(this.built.group);
      this.built.group.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) o.geometry.dispose();
      });
    }
    this.house = generateHouse(seed, difficulty, corridor);
    this.built = buildHouse(this.house);
    this.scene.add(this.built.group);
    this.bandMeshes = [];
    this.bandFloor = -1;
    this.built.group.traverse((o) => { if (typeof o.userData.band === 'number') this.bandMeshes.push(o); });
    this.world = new CollisionWorld(this.built.colliders);
    const cx = (this.house.W * U) / 2, cz = (this.house.H * U) / 2;
    this.sky.position.set(cx, 0, cz);
    // 太陽の影：家と庭が収まる範囲を 1 回だけ描く
    const half = Math.max(this.house.W, this.house.H) * U * 0.5 + 7;
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position.set(cx + 0.55 * 60, 0.85 * 60, cz + 0.35 * 60);
    const sc = this.sun.shadow.camera;
    sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half;
    sc.near = 1; sc.far = 140;
    sc.updateProjectionMatrix();
    this.sun.target.updateMatrixWorld();
    this.renderer.shadowMap.needsUpdate = true;
    for (const l of this.roomLights) { l.room = -1; l.cur = 0; l.light.intensity = 0; }
    this.lightTimer = 0;

    this.visited.clear();
    this.seenFloors.clear();
    this.currentRoom = -1;
    this.playTime = 0;
    this.flags = { genkan: false, dusk: 0 };
    this.mapOpen = false;
    this.hud.clearToasts();
    this.hud.setRun(seed, DIFF_LABEL[difficulty]);
    const st = this.house.start;
    const startRoom = this.house.rooms[this.house.startRoom];
    this.player.teleport(st.x, (startRoom.floor - 1) * FLOOR_H, st.z, st.yaw);
    this.player.pitch = -0.04;
    this.hud.fade = 1;
    this.state = 'playing';
    show('title', false);
    show('pause', false);
    show('result', false);
    show('hud', true);
    this.hud.setMapOpen(false);
    this.touch?.setVisible(true);
    this.input.requestLock();
    this.last = performance.now();

    this.hud.toast('……朝。いつもの自分の部屋だ。', 3);
    this.hud.toast('でも、廊下の先がやけに長い。家が、迷路みたいに広がっている……？', 4);
    this.hud.toast('玄関を見つけて、外へ出よう。', 3);
  }

  pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    if (this.mapOpen) { this.mapOpen = false; this.hud.setMapOpen(false); }
    this.touch?.setVisible(false);
    document.getElementById('pauseSeed')!.textContent = `SEED ${this.house.seed} ／ ${DIFF_LABEL[this.house.difficulty]}　経過 ${formatTime(this.playTime)}`;
    show('pause', true);
  }

  resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    show('pause', false);
    this.touch?.setVisible(true);
    this.input.requestLock();
    this.last = performance.now();
  }

  toTitle(): void {
    this.state = 'title';
    this.mapOpen = false;
    this.touch?.setVisible(false);
    this.hud.setMapOpen(false);
    show('pause', false);
    show('result', false);
    show('hud', false);
    show('title', true);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private win(): void {
    this.state = 'result';
    this.touch?.setVisible(false);
    this.audio.chime();
    this.hud.fade = 0;
    if (document.pointerLockElement) document.exitPointerLock();
    const total = this.house.rooms.length;
    const ratio = this.visited.size / total;
    document.getElementById('resultStats')!.innerHTML = [
      ['タイム', formatTime(this.playTime)],
      ['訪れた部屋', `${this.visited.size} / ${total}`],
      ['見取り図の完成度', `${Math.round(ratio * 100)}%`],
      ['シード', this.house.seed],
    ].map(([k, v]) => `<div class="stat"><b>${v}</b><span>${k}</span></div>`).join('');
    showResultMaps(this.house, this.visited);
    this.mapOpen = false;
    this.hud.setMapOpen(false);
    show('hud', false);
    show('result', true);
  }

  // ───────── 位置 ─────────

  private locate(): { floor: number; room: number } {
    const p = this.player.pos;
    const floor = Math.max(1, Math.min(this.house.floors, Math.floor((p.y + 0.6) / FLOOR_H) + 1));
    const x = Math.floor(p.x / U), z = Math.floor(p.z / U);
    const inside = x >= 0 && z >= 0 && x < this.house.W && z < this.house.H;
    const room = inside ? this.house.cells[floor - 1][z * this.house.W + x] : -1;
    return { floor, room };
  }

  private onEnterRoom(room: number): void {
    const r = this.house.rooms[room];
    const first = !this.visited.has(room);
    this.visited.add(room);
    this.hud.setRoom(r.floor, r.name);
    if (!this.seenFloors.has(r.floor)) {
      const firstFloor = this.seenFloors.size === 0;
      this.seenFloors.add(r.floor);
      if (!firstFloor && r.floor === 1) this.hud.toast('1階に降りてきた。玄関はこの階のどこかにあるはず。', 3.2);
      if (r.floor === 3) {
        this.audio.uneasy();
        // むずかしいは 3 階からスタートするので、最初は導入の独白に続けて出す
        if (firstFloor) this.hud.toast('……ここ、3階？　うちは2階建てのはずなのに。', 3.5);
        else this.hud.toast('3階……？　この家は2階建てのはずだ。', 3.5, true);
      }
    }
    if (room === this.house.genkanRoom && !this.flags.genkan) {
      this.flags.genkan = true;
      this.hud.toast('玄関だ！　あの戸を開ければ外に出られる。', 3.2, true);
    }
    if (first && this.visited.size === 12) this.hud.toast(`どこまで行っても部屋が続いている……。見取り図（${IS_TOUCH ? '右上の小さな地図をタップ' : 'M'}）を確かめよう。`, 3.5);
  }

  // ───────── インタラクト ─────────

  private findTarget(): Target | null {
    const eye = this.camera.position;
    const fwd = new THREE.Vector3();
    this.camera.getWorldDirection(fwd);
    let best: Target | null = null;
    let bestScore = -Infinity;
    const consider = (t: Target, point: THREE.Vector3, minDot: number) => {
      const v = point.clone().sub(eye);
      const dist = v.length();
      if (dist > 2.1) return;
      const dot = v.dot(fwd) / dist;
      if (dot < minDot) return;
      const score = dot - dist * 0.1;
      if (score > bestScore) { bestScore = score; best = t; }
    };
    // いまいる部屋に面した建具・窓だけ（壁の向こうのものは選ばない）
    const here = this.currentRoom;
    for (const d of this.built!.doors) {
      if (d.door.kind === 'open' || (d.door.a !== here && d.door.b !== here)) continue;
      // 戸口（開口部の箱）に視線が当たっていれば、どれだけ近くても選ぶ。
      // 中心点だけで判定すると、戸に張り付いたとき中心が視野の外（斜め下）に外れて選べなくなるため
      const t = rayBox(eye, fwd, d.collider, 0.06);
      if (t !== null && t < 2.1) {
        const score = 2 - t * 0.1;
        if (score > bestScore) { bestScore = score; best = { type: 'door', d }; }
        continue;
      }
      consider({ type: 'door', d }, d.point, 0.78);
    }
    for (const w of this.built!.windowPoints) {
      if (w.room !== here) continue;
      consider({ type: 'window', point: w.point }, w.point, 0.85);
    }
    return best;
  }

  private interact(t: Target): void {
    if (t.type === 'window') {
      this.audio.windowRattle();
      this.hud.toast(WINDOW_LINES[Math.floor(Math.random() * WINDOW_LINES.length)], 2.4, true);
      return;
    }
    const d = t.d;
    if (d.open) {
      // 戸口に立っているときは閉めない（はさまれ防止）
      const c = d.collider, p = this.player.pos;
      if (p.x > c.minX - 0.3 && p.x < c.maxX + 0.3 && p.z > c.minZ - 0.3 && p.z < c.maxZ + 0.3) return;
    }
    // 開き戸は、どちら側から開けても必ず向こう側（奥）へ開く。見取り図の開き方の線もこれに合わせて変わる
    if (!d.open && d.door.kind === 'hinged') {
      const here = this.currentRoom;
      const far = here === d.door.a ? d.door.b : here === d.door.b ? d.door.a : d.door.swingInto;
      d.door.swingInto = far;
    }
    d.open = !d.open;
    if (d.door.kind === 'hinged') this.audio.hingeDoor(d.open);
    else this.audio.slideDoor(d.open);
    if (d.open && d.door.kind === 'exit') this.hud.toast('まぶしい……外の光だ！', 2.5, true);
  }

  private promptFor(t: Target | null): string {
    if (!t) return '';
    const key = IS_TOUCH ? '' : '[E] ';
    if (t.type === 'window') return `${key}窓を調べる`;
    const name = t.d.door.kind === 'fusuma' ? '襖' : t.d.door.kind === 'exit' ? '玄関の戸' : 'ドア';
    return t.d.open ? `${key}${name}を閉める` : `${key}${name}を開ける`;
  }

  // ───────── ループ ─────────

  private frame(): void {
    requestAnimationFrame(() => this.frame());
    const now = performance.now();
    // 60fps上限：144Hz等のモニターでは間引いてGPU負荷を下げる（60Hzでは揺らぎ分の余裕を見て全フレーム描く）
    const interval = 1000 / 60;
    // モニターの更新間隔を測り（小さい値に素早く、大きい値にはゆっくり追従）、その半分を許容幅にする
    const raf = now - this.lastRaf;
    this.lastRaf = now;
    this.rafPeriod = Math.min(raf, this.rafPeriod + 0.05);
    if (now < this.nextFrame - Math.min(interval, this.rafPeriod) / 2) return;
    this.nextFrame = Math.max(this.nextFrame + interval, now - interval);
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (this.state === 'playing') this.tick(dt);
    if (this.built) {
      if (this.composer) this.composer.render(dt);
      else this.renderer.render(this.scene, this.camera);
    }
    this.input.endFrame();
  }

  /** 近くの部屋（同じ階）の天井に明かりを置く。部屋が入れ替わるときはふわっと消して付け直す */
  private updateRoomLights(dt: number): void {
    const p = this.player.pos;
    this.lightTimer -= dt;
    if (this.lightTimer <= 0) {
      this.lightTimer = 0.2;
      const floor = this.currentFloor;
      const ranked = this.house.rooms
        .filter((r) => r.floor === floor)
        .map((r) => {
          const dx = Math.max(r.rect.x0 * U - p.x, 0, p.x - r.rect.x1 * U);
          const dz = Math.max(r.rect.z0 * U - p.z, 0, p.z - r.rect.z1 * U);
          return { r, d: Math.hypot(dx, dz) + (r.id === this.currentRoom ? -1 : 0) };
        })
        .sort((a, b) => a.d - b.d)
        .slice(0, this.roomLights.length)
        .map((x) => x.r);
      const want = new Set(ranked.map((r) => r.id));
      for (const l of this.roomLights) if (l.room >= 0 && !want.has(l.room)) l.room = l.cur > 0.02 ? -2 - l.room : -1;
      for (const r of ranked) {
        if (this.roomLights.some((l) => l.room === r.id)) continue;
        const slot = this.roomLights.find((l) => l.room === -1);
        if (!slot) break;
        slot.room = r.id;
        slot.cur = 0;
        const w = (r.rect.x1 - r.rect.x0) * U, d = (r.rect.z1 - r.rect.z0) * U;
        slot.light.position.set(((r.rect.x0 + r.rect.x1) / 2) * U, floorBase(r.floor) + CEIL_H - 0.65, ((r.rect.z0 + r.rect.z1) / 2) * U);
        slot.light.distance = Math.max(5, Math.hypot(w, d) * 1.1 + 2);
        slot.power = 1.4 + Math.sqrt(w * d) * 0.55;
      }
    }
    for (const l of this.roomLights) {
      const target = l.room >= 0 ? 1 : 0;
      l.cur += (target - l.cur) * Math.min(1, dt * 5);
      if (l.room <= -2 && l.cur < 0.02) { l.room = -1; l.cur = 0; }
      l.light.intensity = l.cur * l.power;
    }
  }

  private tick(dt: number): void {
    const inp = this.input;
    const p = this.player;
    this.playTime += dt;
    this.hud.setTimer(this.playTime);

    if (inp.wasPressed('KeyM', 'Tab')) {
      this.mapOpen = !this.mapOpen;
      this.mapFloor = this.currentFloor;
      this.hud.setMapOpen(this.mapOpen);
      this.touch?.setMapOpen(this.mapOpen);
    }
    if (inp.wasPressed('Escape') && !inp.locked) this.pause();
    if (inp.wasPressed('KeyF')) {
      this.lastFsToggle = performance.now();
      void toggleFullscreen();
    }

    // 移動（近くの当たり判定＋閉じている戸）
    this.world.query(p.pos.x, p.pos.z, 1.6, this.near);
    for (const d of this.built!.doors) {
      if (d.openT < 0.6 && Math.abs(d.point.x - p.pos.x) < 2 && Math.abs(d.point.z - p.pos.z) < 2) this.near.push(d.collider);
    }
    p.look(inp, this.settings);
    const ev = p.update(dt, inp, this.near, this.settings);
    const loc = this.locate();
    const room = loc.room >= 0 ? this.house.rooms[loc.room] : null;
    if (ev.footstep) this.audio.footstep(room ? (room.style === 'wa' ? 'tatami' : room.style === 'wet' ? 'tile' : 'wood') : 'tile', p.isSprinting);
    if (ev.landed) this.audio.land(ev.landed);
    if (ev.jumped) this.audio.jump();
    for (const d of this.built!.doors) {
      // 遠くの建具は描かない（壁に隠れて見えないので描画負荷だけ減らす）
      const vis = Math.abs(d.point.x - p.pos.x) < 14 && Math.abs(d.point.z - p.pos.z) < 14 && Math.abs(d.point.y - p.pos.y) < 4;
      for (const pn of d.panels) pn.obj.visible = vis;
      if (vis) updateDoor(d, dt);
    }

    this.updateRoomLights(dt);
    this.currentFloor = loc.floor;
    this.cullFloors(loc.floor);
    if (loc.room >= 0 && loc.room !== this.currentRoom) {
      this.currentRoom = loc.room;
      this.onEnterRoom(loc.room);
    }
    // 外に出た（玄関の戸からしか出られない）
    if (loc.room < 0 && loc.floor === 1 && p.pos.y < 0.5 && this.isOutside()) {
      this.win();
      return;
    }
    p.applyCamera(this.camera, this.settings);

    this.target = this.findTarget();
    this.hud.setPrompt(this.promptFor(this.target));
    this.touch?.setAction(this.target ? (this.target.type === 'window' ? '調べる' : this.target.d.open ? '閉める' : '開ける') : null);
    if (this.target && inp.wasPressed('KeyE', 'Mouse0')) this.interact(this.target);

    // 時間がたつと夕暮れに（少しだけ不安な演出）
    const t = this.playTime;
    const k1 = smooth((t - 300) / 300), k2 = smooth((t - 660) / 300);
    const sky = this.sky.material as THREE.MeshBasicMaterial;
    sky.color.setRGB(1 - k2 * 0.45, 1 - k1 * 0.25 - k2 * 0.35, 1 - k1 * 0.45 + k2 * 0.05);
    this.sun.color.setRGB(1, 0.95 - k1 * 0.2, 0.86 - k1 * 0.38);
    this.sun.intensity = 3.2 - k1 * 0.8 - k2 * 1.6;
    this.hemi.intensity = 0.85 - k2 * 0.35;
    this.scene.environmentIntensity = 0.42 - k2 * 0.18;
    if (t > 360 && this.flags.dusk === 0) { this.flags.dusk = 1; this.hud.toast('窓の外が、いつの間にか夕方の色になっている……。', 3.5); }
    if (t > 780 && this.flags.dusk === 1) { this.flags.dusk = 2; this.hud.toast('外が暗くなってきた。急がないと。', 3.5); }

    // 見取り図
    const mark = { x: p.pos.x, z: p.pos.z, yaw: p.yaw, floor: loc.floor };
    // スマホではミニマップの描き直しを 1 秒に 20 回に抑える（2D 描画の負荷を減らす）
    this.miniTimer -= dt;
    if (this.settings.minimap && !this.mapOpen && (!IS_TOUCH || this.miniTimer <= 0)) {
      this.miniTimer = 0.05;
      const cv = this.hud.minimap;
      drawMap(cv.getContext('2d')!, cv.width, cv.height, this.house, this.visited, { floor: loc.floor, cx: p.pos.x, cz: p.pos.z, scale: 16, mini: true }, mark);
    }
    if (this.mapOpen) {
      const floors = [...this.seenFloors].sort();
      if (inp.wheel !== 0) {
        const i = floors.indexOf(this.mapFloor);
        this.mapFloor = floors[Math.max(0, Math.min(floors.length - 1, i - inp.wheel))] ?? this.mapFloor;
      }
      for (const f of [1, 2, 3]) if (inp.wasPressed(`Digit${f}`) && floors.includes(f)) this.mapFloor = f;
      const cv = this.hud.mapCanvas;
      const w = cv.clientWidth, h = cv.clientHeight;
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      drawMap(cv.getContext('2d')!, w, h, this.house, this.visited, fitView(this.house, this.visited, this.mapFloor, w, h), mark);
      this.hud.setFloorTabs(floors, this.mapFloor);
      this.hud.setMapStats(`訪れた部屋 ${this.visited.size} / ${this.house.rooms.length}`);
    }

    this.hud.fade = Math.max(0, this.hud.fade - dt * 0.8);
    this.hud.update(dt);
    this.audio.update(dt, room?.style === 'wa');
  }

  /** 今いる階から 2 階以上離れた階は見えないので描かない（影を描き直すときだけは全部出す） */
  private cullFloors(floor: number): void {
    if (!this.bandMeshes.length) return;
    const all = this.renderer.shadowMap.needsUpdate;
    const key = all ? 0 : floor;
    if (key === this.bandFloor) return;
    this.bandFloor = key;
    for (const m of this.bandMeshes) m.visible = all || Math.abs(m.userData.band - (floor - 1)) <= 1;
  }

  private isOutside(): boolean {
    const p = this.player.pos;
    const x = Math.floor(p.x / U), z = Math.floor(p.z / U);
    if (x < 0 || z < 0 || x >= this.house.W || z >= this.house.H) return true;
    return this.house.cells[0][z * this.house.W + x] < 0;
  }

  /** 動作確認用 */
  debugTeleport(x: number, floor: number, z: number, yaw = 0): void {
    this.player.teleport(x, (floor - 1) * FLOOR_H + 0.05, z, yaw);
  }

  /** 動作確認用：出入口の手前（部屋 room 側）に立って、出入口の方を向く */
  debugBeforeDoor(doorId: number, room: number): void {
    const d = this.house.doors[doorId];
    const p = entryPoint(d, room);
    const o = this.built!.doors[doorId].point;
    this.debugTeleport(p.x, d.floor, p.z, Math.atan2(-(o.x - p.x), -(o.z - p.z)));
    this.currentRoom = room;
  }

  /** 動作確認用：部屋の隅（corner 0〜3）から対角の隅を向いて立つ */
  debugView(roomId: number, corner = 0, pitch = -0.1): void {
    const r = this.house.rooms[roomId].rect;
    const m = 0.4;
    const xs = [r.x0 * U + m, r.x1 * U - m], zs = [r.z0 * U + m, r.z1 * U - m];
    const x = xs[corner & 1], z = zs[corner >> 1], tx = xs[1 - (corner & 1)], tz = zs[1 - (corner >> 1)];
    this.debugTeleport(x, this.house.rooms[roomId].floor, z, Math.atan2(-(tx - x), -(tz - z)));
    this.player.pitch = pitch;
    this.currentRoom = roomId;
    this.currentFloor = this.house.rooms[roomId].floor;
  }

  /** 動作確認用：階段の上り口（または上の踊り場）に立って、階段の方を向く */
  debugAtStair(stairId: number, upper: boolean): void {
    const s = this.house.stairs[stairId];
    const a = stairFwd(s, 0.5, upper ? 0.5 : 4.6), b = stairFwd(s, 0.5, upper ? 1.5 : 3.6);
    this.debugTeleport(a.x * U, s.lower + (upper ? 1 : 0), a.z * U, Math.atan2(-(b.x - a.x), -(b.z - a.z)));
  }

  get params() {
    return PARAMS[this.house.difficulty];
  }
}

function smooth(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}
