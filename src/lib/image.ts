// 景品ファイルは配信者がアップロードしたまま保存する（受け取り時に同じ形式になるように）。
// 画像は、一覧表示用の小さなサムネイルだけを別に作る。

const THUMB_SIDE = 320;

export function extOf(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  return m ? m[1] : 'bin';
}

/** 画像の WebP サムネイルを作る。作れない形式（SVG など）は null。 */
export async function makeThumb(file: File): Promise<Blob | null> {
  if (file.type === 'image/svg+xml') return null;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { return null; }
  try {
    const scale = Math.min(1, THUMB_SIDE / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * scale));
    canvas.height = Math.max(1, Math.round(bmp.height * scale));
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.8));
  } finally {
    bmp.close();
  }
}
