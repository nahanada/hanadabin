// 端末ごとの保存の違いを吸収する。
// 基本はダウンロードURLへのリンク（Windows / Mac / Android）。
// iOS は共有シートを開き、「ファイルに保存」などを選べるようにする。

const ua = navigator.userAgent;
const isIPhoneLike = /iPhone|iPad|iPod/.test(ua);

// iPad の Safari は Mac を名乗るので、タッチの有無で見分ける
const isIOS = isIPhoneLike || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);

/** X や Discord などのアプリ内ブラウザ（保存できないことがある） */
export const isInApp = /Line\/|Instagram|FBAN|FBAV|Twitter|Discord|; wv\)/.test(ua)
  || (isIPhoneLike && !ua.includes('Safari/'));

export function saveButton(href: string, fileName: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.className = 'btn';
  a.textContent = '保存';
  a.href = href;
  a.rel = 'noopener';
  if (!isIOS || !navigator.canShare) return a;

  let file: File | null = null;
  let busy = false;
  a.addEventListener('click', async (e) => {
    e.preventDefault();
    if (busy) return;
    busy = true;
    try {
      if (!file) {
        a.textContent = '準備中…';
        const res = await fetch(href);
        if (!res.ok) throw new Error(String(res.status));
        const blob = await res.blob();
        file = new File([blob], fileName, { type: blob.type });
      }
      if (!navigator.canShare({ files: [file] })) { location.href = href; return; }
      await navigator.share({ files: [file] });
      a.textContent = '保存';
    } catch (err) {
      const name = (err as Error).name;
      // 読み込みに時間がかかると共有シートを開けないため、もう一度押してもらう
      if (name === 'NotAllowedError' && file) a.textContent = 'もう一度押して保存';
      else {
        a.textContent = '保存';
        if (name !== 'AbortError') location.href = href;
      }
    } finally {
      if (a.textContent === '準備中…') a.textContent = '保存';
      busy = false;
    }
  });
  return a;
}
