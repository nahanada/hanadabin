// 画像を保存前に縮小・WebP化して容量を節約する。GIF/SVG は動きや劣化を避けるため原本のまま保存する。
export type PreparedImage = { blob: Blob; ext: string; contentType: string; thumb: Blob | null };

const MAX_SIDE = 1600;
const THUMB_SIDE = 320;

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

async function resize(bmp: ImageBitmap, maxSide: number, quality: number): Promise<Blob | null> {
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bmp.width * scale));
  canvas.height = Math.max(1, Math.round(bmp.height * scale));
  canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return toBlob(canvas, 'image/webp', quality);
}

export function extOf(name: string): string {
  const m = name.toLowerCase().match(/\.([a-z0-9]{1,5})$/);
  return m ? m[1] : 'bin';
}

export async function prepareImage(file: File): Promise<PreparedImage> {
  const original: PreparedImage = { blob: file, ext: extOf(file.name), contentType: file.type || 'application/octet-stream', thumb: null };
  if (file.type === 'image/svg+xml') return original;
  let bmp: ImageBitmap;
  try { bmp = await createImageBitmap(file); } catch { return original; }
  try {
    const thumb = await resize(bmp, THUMB_SIDE, 0.8);
    if (file.type === 'image/gif') return { ...original, thumb };
    const webp = await resize(bmp, MAX_SIDE, 0.85);
    // 変換後のほうが大きくなる場合は原本を使う
    if (!webp || webp.size >= file.size) return { ...original, thumb };
    return { blob: webp, ext: 'webp', contentType: 'image/webp', thumb };
  } finally {
    bmp.close();
  }
}
