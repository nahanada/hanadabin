import { el, header } from '../lib/dom';
import { downloadUrl, supabase } from '../lib/supabase';
import { extOf } from '../lib/image';
import { isInApp, saveButton } from '../lib/save';

type Prize = {
  id: string; kind: 'image' | 'audio' | 'video' | 'text'; name: string; rarity: string;
  source: string; file_path: string | null; thumb_path: string | null; text_body: string | null;
};
type Draw = {
  id: string; drawn_at: string; claimed_at: string | null; batch_id: string;
  gacha: { id: string; title: string }; prize: Prize;
};
type View = { listener: { name: string }; draws: Draw[] } | null;
// 同じガチャで同じ景品が当たった分は1枚のカードにまとめる（draws は新しい順）
type Item = { draws: Draw[]; card: HTMLElement };

const RARITIES = ['UR', 'SSR', 'SR', 'R', 'N'];
const KINDS = { image: '画像', audio: '音声', video: '動画', text: '文字' };
const SORTS = { new: '新しい順', rarity: 'レア順', name: '名前順' };

const badge = (rarity: string) => el('span', { class: 'badge', text: rarity });

// 画像の拡大表示。別タブで開くとファイル名が指定できないので、画面内で表示する
function showImage(src: string, name: string): void {
  const dialog = el('dialog', { class: 'zoom' },
    el('img', { attrs: { src, alt: name } }),
    el('button', { class: 'btn ghost', text: '閉じる', attrs: { type: 'button' } }));
  dialog.addEventListener('click', (e) => { if (!(e.target instanceof HTMLImageElement)) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function prizeCard(draws: Draw[], token: string, reload: () => void): HTMLElement {
  const p = draws[0].prize;
  const card = el('article', { class: `prize ${p.rarity}` });
  const info = el('div', { class: 'info' });
  const stored = p.source === 'storage';
  // 保存されるファイル名は景品名にする。プレーヤーのメニューや長押しから保存しても
  // 同じ名前になるよう、表示や再生にもファイル名を指定したURLを使う。
  const fileName = p.file_path ? `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.${extOf(p.file_path)}` : '';
  const url = p.file_path ? (stored ? downloadUrl(p.file_path, fileName) : p.file_path) : null;

  if (p.kind === 'image' && url) {
    const zoom = el('button', { class: 'media', attrs: { type: 'button', 'aria-label': `${p.name}を拡大` } },
      el('img', { attrs: { src: url, alt: p.name, loading: 'lazy' } }));
    zoom.addEventListener('click', () => showImage(url, p.name));
    card.append(zoom);
  }
  if (p.kind === 'video' && url) card.append(el('div', { class: 'media' }, el('video', { attrs: { src: url, controls: '' } })));

  const title = el('div', { class: 'prizeName' }, badge(p.rarity), el('span', { text: p.name }));
  if (draws.length > 1) title.append(el('span', { class: 'count', text: `×${draws.length}` }));
  info.append(title);
  if (p.kind === 'audio' && url) info.append(el('audio', { attrs: { src: url, controls: '', preload: 'metadata' } }));
  if (p.kind === 'text' && p.text_body) info.append(el('pre', { text: p.text_body }));

  const actions = el('div', { class: 'actions' });
  if (url && p.file_path) {
    actions.append(stored
      ? saveButton(url, fileName)
      : el('a', { class: 'btn', text: '保存', attrs: { href: url, rel: 'noopener' } }));
  }
  const unclaimed = draws.filter((d) => !d.claimed_at);
  if (!unclaimed.length) {
    actions.append(el('div', { class: 'muted claimed', text: '受け取り済み' }));
  } else {
    const b = el('button', { class: 'btn ghost', text: '受け取り済みにする', attrs: { type: 'button' } });
    b.addEventListener('click', async () => {
      b.disabled = true;
      await Promise.all(unclaimed.map((d) => supabase.rpc('mark_claimed', { p_token: token, p_draw_id: d.id })));
      reload();
    });
    actions.append(b);
  }
  info.append(actions);
  card.append(info);
  return card;
}

// アプリ内ブラウザではファイルを保存できないことがあるので、通常のブラウザで開き直してもらう
function browserNotice(): HTMLElement {
  const copy = el('button', { class: 'btn ghost', text: 'URLをコピー', attrs: { type: 'button' } });
  copy.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); copy.textContent = 'コピーしました'; }
    catch { prompt('URLをコピーしてください', location.href); }
  });
  return el('div', { class: 'card notice' },
    el('p', { text: '保存できないときは、Safari や Chrome で開いてください。' }), copy);
}

export async function renderListener(root: HTMLElement, token: string): Promise<void> {
  const list = el('div');
  const status = el('p', { class: 'muted', text: '読み込み中…' });
  const heading = el('div', { class: 'receiveHead' }, status);
  const main = el('main', {}, heading, list);
  if (isInApp) main.prepend(browserNotice());
  // 絞り込みと並び順。再読み込みしても選択は残す
  let items: Item[] = [];
  const select = (label: string) => el('select', { attrs: { 'aria-label': label } });
  const fGacha = select('ガチャ');
  const fRarity = select('レア度');
  const fKind = select('種類');
  const fSort = select('並び順');
  const toolbar = el('div', { class: 'toolbar' }, fGacha, fRarity, fKind, fSort);
  toolbar.hidden = true;
  heading.after(toolbar);

  const setOptions = (s: HTMLSelectElement, options: [string, string][]) => {
    const value = s.value;
    s.replaceChildren(...options.map(([v, text]) => el('option', { text, attrs: { value: v } })));
    if (options.some(([v]) => v === value)) s.value = value;
  };
  setOptions(fSort, Object.entries(SORTS));

  const show = () => {
    const shownItems = items.filter(({ draws: [d] }) =>
      (!fGacha.value || d.gacha.id === fGacha.value)
      && (!fRarity.value || d.prize.rarity === fRarity.value)
      && (!fKind.value || d.prize.kind === fKind.value));
    const rank = (i: Item) => RARITIES.indexOf(i.draws[0].prize.rarity);
    if (fSort.value === 'rarity') shownItems.sort((a, b) => rank(a) - rank(b));
    if (fSort.value === 'name') shownItems.sort((a, b) => a.draws[0].prize.name.localeCompare(b.draws[0].prize.name, 'ja', { numeric: true }));

    const count = (list: Item[]) => list.reduce((n, i) => n + i.draws.length, 0);
    status.textContent = !items.length ? 'まだ景品はありません。'
      : shownItems.length === items.length ? `${count(items)}件` : `${count(shownItems)} / ${count(items)}件`;

    // ガチャごとの区切りは保つ（新しいガチャが上）
    const groups = new Map<string, Item[]>();
    for (const i of items) groups.set(i.draws[0].gacha.id, []);
    for (const i of shownItems) groups.get(i.draws[0].gacha.id)!.push(i);
    list.replaceChildren(...[...groups.values()].filter((g) => g.length).map((g) => {
      const first = g.reduce((a, b) => (a.draws[0].drawn_at > b.draws[0].drawn_at ? a : b)).draws[0];
      return el('section', {},
        el('div', { class: 'groupHead' },
          el('h3', { text: first.gacha.title }),
          el('span', { class: 'muted', text: new Date(first.drawn_at).toLocaleDateString('ja-JP') })),
        el('div', { class: 'prizeGrid' }, ...g.map((i) => i.card)));
    }));
  };
  toolbar.addEventListener('change', show);

  root.replaceChildren(header(), main);

  let timer: number | undefined;
  let shown = '';
  const load = async () => {
    const { data, error } = await supabase.rpc('get_listener_view', { p_token: token });
    if (error) { status.textContent = '読み込みに失敗しました。時間をおいて開き直してください。'; status.className = 'error'; return; }
    const view = data as View;
    if (!view) { status.textContent = 'このURLは無効です。配信者にご確認ください。'; status.className = 'error'; clearInterval(timer); return; }
    // 変化がなければ作り直さない（再生中の音声が止まらないように）
    const next = JSON.stringify(view);
    if (next === shown) return;
    shown = next;

    status.className = 'muted';
    heading.replaceChildren(el('h2', { text: `${view.listener.name} さんの景品` }), status);

    const same = new Map<string, Draw[]>();
    for (const d of view.draws) {
      const key = `${d.gacha.id}/${d.prize.id}`;
      same.set(key, [...(same.get(key) ?? []), d]);
    }
    items = [...same.values()].map((draws) => ({ draws, card: prizeCard(draws, token, () => void load()) }));

    const gachas = new Map(view.draws.map((d) => [d.gacha.id, d.gacha.title]));
    const has = (f: (p: Prize) => boolean) => view.draws.some((d) => f(d.prize));
    setOptions(fGacha, [['', 'すべてのガチャ'], ...gachas]);
    setOptions(fRarity, [['', 'すべてのレア度'], ...RARITIES.filter((r) => has((p) => p.rarity === r)).map((r): [string, string] => [r, r])]);
    setOptions(fKind, [['', 'すべての種類'], ...Object.entries(KINDS).filter(([k]) => has((p) => p.kind === k))]);
    toolbar.hidden = items.length < 2;
    show();
  };

  await load();

  // 即時反映: 配信者が引くと届くブロードキャスト。届かない場合に備えて30秒ごとにも更新する。
  supabase.channel(`listener:${token}`).on('broadcast', { event: 'draw' }, () => void load()).subscribe();
  timer = window.setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 30000);
}
