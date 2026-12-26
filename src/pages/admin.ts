import { el, header } from '../lib/dom';
import { appBase, listenerUrl } from '../lib/url';
import { configured, supabase } from '../lib/supabase';
import { btn, copy, fail, mb, textInput } from '../lib/ui';
import { showGacha } from './gacha';

type Listener = { id: string; name: string; memo: string; access_token: string };
type Gacha = { id: string; title: string; status: 'active' | 'closed' };
type Tab = 'listeners' | 'gachas' | 'history';

let uid = '';
let tab: Tab = 'gachas';
let gachaId: string | null = null;
let body: HTMLElement;

// ───────── 画面の骨組み ─────────

export async function renderAdmin(root: HTMLElement): Promise<void> {
  if (!configured) {
    root.replaceChildren(header(), el('main', {}, el('div', { class: 'card error', text: 'Supabaseの設定（.env）がまだありません。docs/setup.md を参照してください。' })));
    return;
  }

  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    const loginBtn = el('button', { class: 'btn', text: 'Googleでログイン' });
    loginBtn.addEventListener('click', () => {
      sessionStorage.setItem('hb_after_login', '1');
      void supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appBase() } });
    });
    root.replaceChildren(header(), el('main', {},
      el('div', { class: 'card' },
        el('h2', { text: '配信者ログイン' }),
        loginBtn)));
    return;
  }

  uid = data.session.user.id;
  const nav = el('nav', { class: 'tabs', attrs: { 'aria-label': 'ページ切り替え' } });
  const inner = el('div', { class: 'inner' });
  nav.append(inner);
  const labels: [Tab, string][] = [['gachas', 'ガチャ'], ['listeners', 'リスナー名簿'], ['history', '履歴']];
  body = el('main');
  const refreshNav = () => nav.querySelectorAll('button').forEach((b, i) => b.classList.toggle('active', i < labels.length && labels[i][0] === tab));
  labels.forEach(([key, text]) => {
    const b = el('button', { text, attrs: { type: 'button' } });
    b.addEventListener('click', () => { tab = key; gachaId = null; refreshNav(); void show(); });
    inner.append(b);
  });
  const out = el('button', { class: 'logout', text: 'ログアウト', attrs: { type: 'button' } });
  out.addEventListener('click', async () => { await supabase.auth.signOut(); location.reload(); });
  root.replaceChildren(header(nav, out), body);
  refreshNav();
  await show();
}

async function show(): Promise<void> {
  body.replaceChildren(el('p', { class: 'muted', text: '読み込み中…' }));
  try {
    if (tab === 'listeners') await showListeners();
    else if (tab === 'history') await showHistory();
    else if (gachaId) await showGacha(body, uid, gachaId, () => { gachaId = null; return show(); }, usageLine);
    else await showGachaList();
  } catch (e) {
    body.replaceChildren(el('div', { class: 'card error', text: `読み込みに失敗しました: ${(e as Error).message}` }));
  }
}

async function usageLine(): Promise<HTMLElement> {
  const [{ data: prof }, { data: rows }] = await Promise.all([
    supabase.from('profiles').select('quota_bytes').maybeSingle(),
    supabase.from('prizes').select('file_size').eq('source', 'storage'),
  ]);
  const used = (rows ?? []).reduce((s, r) => s + Number(r.file_size), 0);
  const quota = Number(prof?.quota_bytes ?? 0);
  return el('p', { class: 'muted', text: `容量 ${mb(used)} / ${mb(quota)}` });
}

// ───────── リスナー名簿 ─────────

async function showListeners(): Promise<void> {
  const { data, error } = await supabase.from('listeners').select('id,name,memo,access_token').order('created_at', { ascending: false });
  if (error) throw error;
  const listeners = (data ?? []) as Listener[];

  const name = textInput('', 'リスナー名');
  const memo = textInput('', 'メモ');
  const add = btn('追加', async () => {
    if (!name.value.trim()) return alert('名前を入力してください。');
    const { error: e } = await supabase.from('listeners').insert({ owner_id: uid, name: name.value.trim(), memo: memo.value.trim() });
    if (e) return fail('追加', e);
    await show();
  });

  // 一括追加: 1行1人
  const bulk = el('textarea', { attrs: { rows: '3', placeholder: 'まとめて追加（1行に1人）' } });
  const bulkBtn = btn('まとめて追加', async () => {
    const names = bulk.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!names.length) return;
    const { error: e } = await supabase.from('listeners').insert(names.map((n) => ({ owner_id: uid, name: n.slice(0, 60) })));
    if (e) return fail('追加', e);
    await show();
  }, 'ghost');
  [name, memo].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) add.click(); }));

  const rows = listeners.map((l) => {
    const n = textInput(l.name);
    const m = textInput(l.memo, 'メモ');
    const save = async () => {
      if (!n.value.trim()) { n.value = l.name; return; }
      const { error: e } = await supabase.from('listeners').update({ name: n.value.trim(), memo: m.value.trim() }).eq('id', l.id);
      if (e) fail('保存', e);
    };
    n.addEventListener('change', save);
    m.addEventListener('change', save);
    return el('div', { class: 'row' },
      n, m,
      (() => { const c: HTMLButtonElement = btn('URLをコピー', () => copy(listenerUrl(l.access_token), c)); return c; })(),
      btn('URL再発行', async () => {
        if (!confirm(`${l.name} さんのURLを作り直します。今までのURLは使えなくなります。よろしいですか？`)) return;
        const bytes = crypto.getRandomValues(new Uint8Array(24));
        const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        const { error: e } = await supabase.from('listeners').update({ access_token: token }).eq('id', l.id);
        if (e) return fail('再発行', e);
        await show();
      }, 'ghost'),
      btn('削除', async () => {
        if (!confirm(`${l.name} さんを削除します。この人の当選履歴も消えます。よろしいですか？`)) return;
        const { error: e } = await supabase.from('listeners').delete().eq('id', l.id);
        if (e) return fail('削除', e);
        await show();
      }, 'danger'));
  });

  body.replaceChildren(
    el('div', { class: 'card' },
      el('h2', { text: 'リスナー追加' }),
      el('div', { class: 'row' }, name, memo, add),
      bulk, el('div', {}, bulkBtn)),
    el('div', { class: 'card' },
      el('h2', { text: `名簿（${listeners.length}人）` }),
      ...(rows.length ? rows : [el('p', { class: 'muted', text: 'まだ登録されていません。' })])));
}

// ───────── ガチャ一覧 ─────────

async function showGachaList(): Promise<void> {
  const { data, error } = await supabase.from('gachas').select('id,title,status').order('created_at', { ascending: false });
  if (error) throw error;
  const gachas = (data ?? []) as Gacha[];

  const title = textInput('', '新しいガチャの名前');
  const create = btn('作成', async () => {
    if (!title.value.trim()) return alert('名前を入力してください。');
    const { data: g, error: e } = await supabase.from('gachas').insert({ owner_id: uid, title: title.value.trim() }).select('id').single();
    if (e) return fail('作成', e);
    gachaId = g.id;
    await show();
  });

  title.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing) create.click(); });

  const items = gachas.map((g) => {
    const open = el('button', { class: 'gachaItem', attrs: { type: 'button' } },
      el('span', { text: g.title }), el('span', { class: 'muted', text: g.status === 'closed' ? '終了' : '›' }));
    open.addEventListener('click', () => { gachaId = g.id; void show(); });
    return open;
  });

  body.replaceChildren(
    el('div', { class: 'card' }, el('div', { class: 'row' }, title, create)),
    el('div', { class: 'card' }, ...(items.length ? items : [el('p', { class: 'muted', text: 'まだありません' })])),
    await usageLine());
}

// ───────── 履歴 ─────────

// 記録はすべて残し、画面には新しいものだけを出す（通信量の節約）
const HISTORY_LIMIT = 200;

async function showHistory(): Promise<void> {
  const [g, l] = await Promise.all([
    supabase.from('gachas').select('id,title').order('created_at', { ascending: false }),
    supabase.from('listeners').select('id,name,memo').order('name'),
  ]);
  if (g.error) throw g.error;
  if (l.error) throw l.error;

  const select = (label: string, options: [string, string][]) => el('select', { attrs: { 'aria-label': label } },
    el('option', { text: `${label}：すべて`, attrs: { value: '' } }),
    ...options.map(([value, text]) => el('option', { text, attrs: { value } })));
  const gachaSel = select('ガチャ', (g.data ?? []).map((x) => [x.id, x.title]));
  const listenerSel = select('リスナー', (l.data ?? []).map((x) => [x.id, x.memo ? `${x.name}（${x.memo}）` : x.name]));

  const raritySel = select('レア度', ['UR', 'SSR', 'SR', 'R', 'N'].map((r) => [r, r]));
  const kindSel = select('種類', [['image', '画像'], ['audio', '音声'], ['video', '動画'], ['text', '文字']]);

  type Row = { drawn_at: string; listeners: { name: string } | null; gachas: { title: string } | null; prizes: { name: string; rarity: string } | null };
  const fmt = (s: string) => new Date(s).toLocaleString('ja-JP');
  const heading = el('h2');
  const result = el('div');
  let latest = 0;

  const load = async () => {
    const request = ++latest;
    let query = supabase.from('draws').select('drawn_at,listeners(name),gachas(title),prizes!inner(name,rarity,kind)', { count: 'exact' });
    if (gachaSel.value) query = query.eq('gacha_id', gachaSel.value);
    if (listenerSel.value) query = query.eq('listener_id', listenerSel.value);
    if (raritySel.value) query = query.eq('prizes.rarity', raritySel.value);
    if (kindSel.value) query = query.eq('prizes.kind', kindSel.value);
    const { data, count, error } = await query.order('drawn_at', { ascending: false }).limit(HISTORY_LIMIT);
    if (request !== latest) return; // 後から選び直した結果を優先する
    if (error) return fail('読み込み', error);
    const rows = (data ?? []) as unknown as Row[];
    const total = count ?? rows.length;
    heading.textContent = `履歴 ${total}`;
    const table = el('table', { class: 'history' },
      el('thead', {}, el('tr', {}, ...['日時', 'ガチャ', 'リスナー', '景品'].map((t) => el('th', { text: t })))),
      el('tbody', {}, ...rows.map((r) => el('tr', {},
        el('td', { text: fmt(r.drawn_at) }), el('td', { text: r.gachas?.title ?? '' }), el('td', { text: r.listeners?.name ?? '' }),
        el('td', {}, el('span', { class: `tag ${r.prizes?.rarity ?? 'N'}`, text: r.prizes?.rarity ?? '' }), r.prizes?.name ?? '')))));
    result.replaceChildren(rows.length ? el('div', { class: 'scroll' }, table) : el('p', { class: 'muted', text: '該当なし' }),
      ...(total > rows.length ? [el('p', { class: 'muted', text: `最新${rows.length}件を表示` })] : []));
  };
  gachaSel.addEventListener('change', () => void load());
  listenerSel.addEventListener('change', () => void load());
  raritySel.addEventListener('change', () => void load());
  kindSel.addEventListener('change', () => void load());

  body.replaceChildren(el('div', { class: 'card' }, heading, el('div', { class: 'row' }, gachaSel, listenerSel, raritySel, kindSel), result));
  await load();
}
