import { el, header } from '../lib/dom';
import { publicFileUrl, supabase } from '../lib/supabase';

type Prize = {
  id: string; kind: 'image' | 'audio' | 'video' | 'text'; name: string; rarity: string;
  source: string; file_path: string | null; thumb_path: string | null; text_body: string | null;
};
type Draw = {
  id: string; drawn_at: string; claimed_at: string | null; batch_id: string;
  gacha: { id: string; title: string }; prize: Prize;
};
type View = { listener: { name: string }; draws: Draw[]; rates: unknown[] } | null;

function prizeCard(d: Draw): HTMLElement {
  const p = d.prize;
  const card = el('div', { class: `card prize ${p.rarity}` });
  const body = el('div');
  const url = p.file_path ? (p.source === 'storage' ? publicFileUrl(p.file_path) : p.file_path) : null;

  if (p.kind === 'image' && url) {
    card.append(el('img', { class: 'thumb', attrs: { src: url, alt: p.name, loading: 'lazy' } }));
  }
  body.append(
    el('div', { class: `rarity ${p.rarity}`, text: p.rarity }),
    el('div', { text: p.name }),
    el('div', { class: 'muted', text: `${d.gacha.title} ・ ${new Date(d.drawn_at).toLocaleString('ja-JP')}` }),
  );
  if (p.kind === 'audio' && url) body.append(el('audio', { attrs: { src: url, controls: '' } }));
  if (p.kind === 'video' && url) body.append(el('video', { attrs: { src: url, controls: '', width: '280' } }));
  if (p.kind === 'text' && p.text_body) body.append(el('pre', { text: p.text_body }));
  if (url) {
    body.append(el('a', { text: '保存・ダウンロード', attrs: { href: url, download: p.name, target: '_blank', rel: 'noopener' } }));
  }
  card.append(body);
  return card;
}

export async function renderListener(root: HTMLElement, token: string): Promise<void> {
  const list = el('div');
  const status = el('p', { class: 'muted', text: '読み込み中…' });
  root.replaceChildren(header(), el('main', {}, status, list));

  let timer: number | undefined;
  const load = async () => {
    const { data, error } = await supabase.rpc('get_listener_view', { p_token: token });
    if (error) { status.textContent = '読み込みに失敗しました。時間をおいて開き直してください。'; status.className = 'error'; return; }
    const view = data as View;
    if (!view) { status.textContent = 'このURLは無効です。配信者にご確認ください。'; status.className = 'error'; clearInterval(timer); return; }
    status.textContent = view.draws.length
      ? `${view.listener.name} さんの景品（${view.draws.length}件）`
      : `${view.listener.name} さん、まだ景品はありません。配信者がガチャを引くと、ここに表示されます。`;
    status.className = view.draws.length ? '' : 'muted';
    list.replaceChildren(...view.draws.map(prizeCard));
  };

  await load();

  // 即時反映: 配信者が引くと届くブロードキャスト。届かない場合に備えて30秒ごとにも更新する。
  supabase.channel(`listener:${token}`).on('broadcast', { event: 'draw' }, () => void load()).subscribe();
  timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
}
