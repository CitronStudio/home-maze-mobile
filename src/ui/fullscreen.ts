// フルスクリーン（Fullscreen API）。ブラウザの操作から呼ぶ必要がある（クリック・キー入力の中で）。

export const isFullscreen = () => !!document.fullscreenElement;

export async function enterFullscreen(): Promise<void> {
  if (isFullscreen() || !document.documentElement.requestFullscreen) return;
  try {
    // navigationUI: 'hide' でモバイル等のブラウザ UI も隠す
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    /* 拒否された・未対応の環境では通常表示のまま遊べる */
  }
}

export async function exitFullscreen(): Promise<void> {
  if (!isFullscreen()) return;
  try {
    await document.exitFullscreen();
  } catch {
    /* noop */
  }
}

export async function toggleFullscreen(): Promise<void> {
  if (isFullscreen()) await exitFullscreen();
  else await enterFullscreen();
}
