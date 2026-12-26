import { el, header } from '../lib/dom';
import { downloadUrl, publicFileUrl, supabase } from '../lib/supabase';
import { extOf } from '../lib/image';
import { isInApp, saveButton } from '../lib/save';

type Prize = {
  id: string; kind: 'image' | 'audio' | 'video' | 'text'; name: string; rarity: string;
  source: string; file_path: string | null; thumb_path: string | null; text_body: string | null;
};
// 同じガチャで同じ景品が当たった分は、サーバー側で個数にまとめて返される
type Draws = { count: number; drawn_at: string; gacha: { id: string; title: string }; prize: Prize };
type View = { listener: { name: string }; items: Draws[]; hash: string };
type Item = Draws & { card: HTMLElement };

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

function prizeCard({ prize: p, count }: Draws): HTMLElement {
  const card = el('article', { class: `prize ${p.rarity}` });
  const info = el('div', { class: 'info' });
  const stored = p.source === 'storage';
  // 保存されるファイル名は景品名にする。プレーヤーのメニューや長押しから保存しても
  // 同じ名前になるよう、表示や再生にもファイル名を指定したURLを使う。
  const fileName = p.file_path ? `${p.name.replace(/[\\/:*?"<>|]/g, '_')}.${extOf(p.file_path)}` : '';
  const url = p.file_path ? (stored ? downloadUrl(p.file_path, fileName) : p.file_path) : null;

  if (p.kind === 'image' && url) {
    const zoom = el('button', { class: 'media', attrs: { type: 'button', 'aria-label': `${p.name}を拡大` } },
      // 一覧は小さな画像だけを読み込んで通信量を抑える。元の画像は拡大か保存のときに読み込む
      el('img', { attrs: { src: stored && p.thumb_path ? publicFileUrl(p.thumb_path) : url, alt: p.name, loading: 'lazy' } }));
    zoom.addEventListener('click', () => showImage(url, p.name));
    card.append(zoom);
  }
  if (p.kind === 'video' && url) card.append(el('div', { class: 'media' }, el('video', { attrs: { src: url, controls: '', preload: 'none' } })));

  const title = el('div', { class: 'prizeName' }, badge(p.rarity), el('span', { text: p.name }));
  if (count > 1) title.append(el('span', { class: 'count', text: `×${count}` }));
  info.append(title);
  if (p.kind === 'audio' && url) info.append(el('audio', { attrs: { src: url, controls: '', preload: 'none' } }));
  if (p.kind === 'text' && p.text_body) info.append(el('pre', { text: p.text_body }));

  const actions = el('div', { class: 'actions' });
  if (url && p.file_path) {
    actions.append(stored
      ? saveButton(url, fileName)
      : el('a', { class: 'btn', text: '保存', attrs: { href: url, rel: 'noopener' } }));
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
    const shownItems = items.filter((d) =>
      (!fGacha.value || d.gacha.id === fGacha.value)
      && (!fRarity.value || d.prize.rarity === fRarity.value)
      && (!fKind.value || d.prize.kind === fKind.value));
    const rank = (i: Item) => RARITIES.indexOf(i.prize.rarity);
    if (fSort.value === 'rarity') shownItems.sort((a, b) => rank(a) - rank(b));
    if (fSort.value === 'name') shownItems.sort((a, b) => a.prize.name.localeCompare(b.prize.name, 'ja', { numeric: true }));

    const count = (list: Item[]) => list.reduce((n, i) => n + i.count, 0);
    status.textContent = !items.length ? 'まだ景品はありません。'
      : shownItems.length === items.length ? `${count(items)}件` : `${count(shownItems)} / ${count(items)}件`;

    // ガチャごとの区切りは保つ（新しいガチャが上）
    const groups = new Map<string, Item[]>();
    for (const i of items) groups.set(i.gacha.id, []);
    for (const i of shownItems) groups.get(i.gacha.id)!.push(i);
    list.replaceChildren(...[...groups.values()].filter((g) => g.length).map((g) => {
      const first = g.reduce((a, b) => (a.drawn_at > b.drawn_at ? a : b));
      return el('section', {},
        el('div', { class: 'groupHead' },
          el('h3', { text: first.gacha.title }),
          el('span', { class: 'muted', text: new Date(first.drawn_at).toLocaleDateString('ja-JP') })),
        el('div', { class: 'prizeGrid' }, ...g.map((i) => i.card)));
    }));
  };
  toolbar.addEventListener('change', show);

  root.replaceChildren(header(), main);

  // 前に受け取った内容を端末に保存しておき、変化がないときは中身を読み込み直さない
  const cacheKey = `hanadabin:view:${token}`;
  let hash: string | null = null;
  let timer: number | undefined;

  const render = (view: View) => {
    hash = view.hash;
    status.className = 'muted';
    heading.replaceChildren(el('h2', { text: `${view.listener.name} さんの景品` }), status);
    items = view.items.map((d) => ({ ...d, card: prizeCard(d) }));

    const gachas = new Map(items.map((d) => [d.gacha.id, d.gacha.title]));
    const has = (f: (p: Prize) => boolean) => items.some((d) => f(d.prize));
    setOptions(fGacha, [['', 'すべてのガチャ'], ...gachas]);
    setOptions(fRarity, [['', 'すべてのレア度'], ...RARITIES.filter((r) => has((p) => p.rarity === r)).map((r): [string, string] => [r, r])]);
    setOptions(fKind, [['', 'すべての種類'], ...Object.entries(KINDS).filter(([k]) => has((p) => p.kind === k))]);
    toolbar.hidden = items.length < 2;
    show();
  };

  const load = async () => {
    const { data, error } = await supabase.rpc('get_listener_summary', { p_token: token, p_hash: hash });
    if (error) {
      if (!hash) { status.textContent = '読み込みに失敗しました。時間をおいて開き直してください。'; status.className = 'error'; }
      return;
    }
    if (!data) {
      localStorage.removeItem(cacheKey);
      list.replaceChildren();
      toolbar.hidden = true;
      heading.replaceChildren(status);
      status.textContent = 'このURLは無効です。配信者にご確認ください。';
      status.className = 'error';
      clearInterval(timer);
      return;
    }
    if ((data as { same?: boolean }).same) return;
    try { localStorage.setItem(cacheKey, JSON.stringify(data)); } catch { /* 保存できない端末では毎回読み込む */ }
    render(data as View);
  };

  try {
    const cached = localStorage.getItem(cacheKey);
    if (cached) render(JSON.parse(cached) as View);
  } catch { hash = null; }
  await load();

  // 即時反映: 配信者が引くと届くブロードキャスト。届かない場合に備えて、画面に戻ったときと1分ごとにも確認する。
  const check = () => { if (document.visibilityState === 'visible') void load(); };
  supabase.channel(`listener:${token}`).on('broadcast', { event: 'draw' }, () => void load()).subscribe();
  document.addEventListener('visibilitychange', check);
  timer = window.setInterval(check, 60000);
}
