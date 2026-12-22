import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const configured = Boolean(url && key);

// 未設定でも画面が開けるよう、ダミー値で生成する（configured で判定して案内を出す）
export const supabase = createClient(url ?? 'http://localhost', key ?? 'anon');

export function publicFileUrl(path: string): string {
  return supabase.storage.from('prizes').getPublicUrl(path).data.publicUrl;
}

// 別ドメインのファイルは <a download> が効かないので、サーバー側に添付ファイルとして返してもらう
export function downloadUrl(path: string, fileName: string): string {
  return supabase.storage.from('prizes').getPublicUrl(path, { download: fileName }).data.publicUrl;
}
