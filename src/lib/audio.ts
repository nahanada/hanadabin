// ogg は再生できない端末があるため、アップロード時に mp3 へ変換する。

const RATE = 44100;
const KBPS = 192;

export function isOgg(file: File): boolean {
  return /\.(ogg|oga|opus)$/i.test(file.name);
}

export async function toMp3(file: File): Promise<File> {
  // デコードはブラウザに任せる（44.1kHz にそろう）
  let audio: AudioBuffer;
  try {
    audio = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error('このブラウザでは読み込めません。Chrome でお試しください');
  }

  // 変換ライブラリは大きいので、必要になったときだけ読み込む
  const { createMp3Encoder } = await import('wasm-media-encoders');
  const encoder = await createMp3Encoder();
  const channels = audio.numberOfChannels > 1 ? 2 : 1;
  encoder.configure({ sampleRate: RATE, channels, bitrate: KBPS });
  const data = Array.from({ length: channels }, (_, i) => audio.getChannelData(i));

  const parts: BlobPart[] = [];
  const step = RATE * 5;
  for (let i = 0; i < audio.length; i += step) {
    // 戻り値は次の呼び出しで上書きされるのでコピーする
    parts.push(encoder.encode(data.map((c) => c.subarray(i, i + step))).slice() as BlobPart);
    await new Promise((resolve) => setTimeout(resolve)); // 画面が固まらないようにする
  }
  parts.push(encoder.finalize().slice() as BlobPart);

  return new File(parts, file.name.replace(/\.[^.]+$/, '.mp3'), { type: 'audio/mpeg' });
}
