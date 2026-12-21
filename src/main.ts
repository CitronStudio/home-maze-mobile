import { IS_TOUCH } from './ui/device';
import { Game } from './game';
import { bindSettings, show } from './ui/hud';
import { loadSettings } from './ui/settings';
import { enterFullscreen, toggleFullscreen } from './ui/fullscreen';
import { bindResultMaps } from './ui/resultMaps';
import { dailySeedString, randomSeedString } from './world/rng';
import type { Difficulty } from './world/types';

const settings = loadSettings();
const game = new Game(document.getElementById('app')!, settings);
const refreshSettings = bindSettings(settings, () => game.applySettings());

const $ = (id: string) => document.getElementById(id)!;
const seedInput = $('seedInput') as HTMLInputElement;
const params = new URLSearchParams(location.search);
let difficulty: Difficulty = (['easy', 'normal', 'hard'] as const).find((d) => d === params.get('diff')) ?? 'normal';
if (params.get('seed')) seedInput.value = params.get('seed')!;

const segButtons = [...document.querySelectorAll<HTMLButtonElement>('#diffSeg button')];
const syncDiff = () => segButtons.forEach((b) => b.classList.toggle('on', b.dataset.diff === difficulty));
segButtons.forEach((b) => b.addEventListener('click', () => { difficulty = b.dataset.diff as Difficulty; syncDiff(); }));
syncDiff();

let corridor = 5;
try { corridor = Math.min(5, Math.max(1, Number(localStorage.getItem('homemaze.corridor')) || 5)); } catch { /* noop */ }
if (params.get('corr')) corridor = Math.min(5, Math.max(1, Number(params.get('corr')) || 5));
const corrBtns = [...document.querySelectorAll<HTMLButtonElement>('#corrSeg button')];
const syncCorr = () => corrBtns.forEach((b) => b.classList.toggle('on', Number(b.dataset.corr) === corridor));
corrBtns.forEach((b) => b.addEventListener('click', () => {
  corridor = Number(b.dataset.corr);
  syncCorr();
  try { localStorage.setItem('homemaze.corridor', String(corridor)); } catch { /* noop */ }
}));
syncCorr();

let lastSeed = '';
const begin = (seed: string) => {
  lastSeed = seed;
  // 生成に少し時間がかかるので、表示を出してから建てる
  show('loading', true);
  // 音の準備はタップ操作の中で行う（iPhone ではそうしないと音が鳴らない）
  game.audio.init();
  // フルスクリーンにしてからマウスを固定する（同じクリック操作の中で行う）。スマホは Fullscreen API が無いので使わない
  if (!IS_TOUCH) void (settings.fullscreen ? enterFullscreen() : Promise.resolve()).then(() => game.input.requestLock());
  // 「家を建てています…」を画面に出してから重い処理に入る
  requestAnimationFrame(() => setTimeout(() => {
    game.start(lastSeed, difficulty, corridor as 1 | 2 | 3 | 4 | 5);
    show('loading', false);
  }, 0));
};
const startWith = (seed: string) => begin(seed.trim().toUpperCase() || randomSeedString());

$('startBtn').addEventListener('click', () => startWith(seedInput.value));
seedInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') startWith(seedInput.value); });
$('dailyBtn').addEventListener('click', () => { seedInput.value = dailySeedString(); });

let settingsFrom: 'title' | 'pause' = 'title';
const openSettings = (from: 'title' | 'pause') => {
  settingsFrom = from;
  refreshSettings();
  show(from === 'title' ? 'title' : 'pause', false);
  show('settings', true);
};
$('titleSettingsBtn').addEventListener('click', () => openSettings('title'));
$('pauseSettingsBtn').addEventListener('click', () => openSettings('pause'));
$('settingsClose').addEventListener('click', () => {
  show('settings', false);
  show(settingsFrom === 'title' ? 'title' : 'pause', true);
});

$('resumeBtn').addEventListener('click', () => {
  game.audio.init();
  if (IS_TOUCH) game.resume();
  else void (settings.fullscreen ? enterFullscreen() : Promise.resolve()).then(() => game.resume());
});
if (IS_TOUCH) {
  // スマホ向けの設定項目名
  const q = document.getElementById('setQuality') as HTMLSelectElement;
  q.options[0].text = '高（高解像度・影あり）';
  q.options[1].text = '標準（影あり）';
  q.options[2].text = '軽量（影なし）';
}
$('fullBtn').addEventListener('click', () => void toggleFullscreen());
$('titleFullBtn').addEventListener('click', () => void toggleFullscreen());
$('restartBtn').addEventListener('click', () => begin(lastSeed));
$('quitBtn').addEventListener('click', () => game.toTitle());
$('retryBtn').addEventListener('click', () => begin(lastSeed));
$('newBtn').addEventListener('click', () => startWith(''));
$('resultTitleBtn').addEventListener('click', () => game.toTitle());

bindResultMaps();

// 動作確認・デバッグ用
(window as unknown as { __homemaze: Game }).__homemaze = game;
