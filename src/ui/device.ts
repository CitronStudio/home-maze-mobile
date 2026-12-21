// タッチ端末（iPhone 等）かどうか。PC でも URL に ?touch=1 を付けるとタッチ用の画面で動作確認できる。

const params = new URLSearchParams(location.search);

export const IS_TOUCH: boolean =
  params.get('touch') === '1' ||
  (params.get('touch') !== '0' && (matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0 && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)));

if (IS_TOUCH) document.documentElement.classList.add('touch');
