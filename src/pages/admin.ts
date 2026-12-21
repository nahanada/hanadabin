import { el, header } from '../lib/dom';
import { appBase, listenerUrl } from '../lib/url';
import { configured, publicFileUrl, supabase } from '../lib/supabase';
import { extOf, prepareImage } from '../lib/image';

type Listener = { id: string; name: string; memo: string; access_token: string };
type Gacha = { id: string; title: string; description: string; show_rates: boolean; status: 'active' | 'closed' };
type Prize = {
  id: string; gacha_id: string; kind: 'image' | 'audio' | 'video' | 'text'; name: string; rarity: string;
  weight: number; slot: string; max_total: number | null; max_per_listener: number | null;
  source: string; file_path: string | null; thumb_path: string | null; file_size: number; text_body: string | null;
};
type Tab = 'listeners' | 'gachas' | 'history';

const RARITIES = ['UR', 'SSR', 'SR', 'R', 'N'];
const MAX_FILE = 50 * 1024 * 1024;

let uid = '';
let tab: Tab = 'gachas';
let gachaId: string | null = null;
let body: HTMLElement;

// ───────── 小さな部品 ─────────

function fail(what: string, e: { message?: string } | null): void {
  alert(`${what}に失敗しました。\n${e?.message ?? ''}`);
}
const num = (v: string): number | null => (v.trim() === '' ? null : Number(v));
const mb = (b: number): string => `${(b / 1024 / 1024).toFixed(1)}MB`;

function field(label: string, input: HTMLElement): HTMLElement {
  return el('label', { class: 'field' }, el('span', { class: 'muted', text: label }), input);
}
function textInput(value = '', placeholder = ''): HTMLInputElement {
  return el('input', { attrs: { type: 'text', value, placeholder } });
}
function numInput(value: number | null, placeholder = ''): HTMLInputElement {
  return el('input', { class: 'num', attrs: { type: 'number', min: '0', step: 'any', value: value === null ? '' : String(value), placeholder } });
}
function select(options: string[], value: string): HTMLSelectElement {
  const s = el('select');
  for (const o of options) s.append(el('option', { text: o, attrs: { value: o } }));
  s.value = value;
  return s;
}
function btn(text: string, onClick: () => void | Promise<void>, ghost = false): HTMLButtonElement {
  const b = el('button', { class: ghost ? 'btn ghost' : 'btn', text, attrs: { type: 'button' } });
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await onClick(); } finally { b.disabled = false; }
  });
  return b;
}
async function copy(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); alert('コピーしました。'); } catch { prompt('コピーしてください', text); }
}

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
        el('p', { class: 'muted', text: '初めての方も、Googleでログインするとそのまま利用を始められます。' }),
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
    else if (gachaId) await showGacha(gachaId);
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
  return el('p', { class: 'muted', text: `景品ファイルの使用量: ${mb(used)} / ${mb(quota)}` });
}

// ───────── リスナー名簿 ─────────

async function showListeners(): Promise<void> {
  const { data, error } = await supabase.from('listeners').select('id,name,memo,access_token').order('created_at', { ascending: false });
  if (error) throw error;
  const listeners = (data ?? []) as Listener[];

  const name = textInput('', 'リスナー名');
  const memo = textInput('', 'メモ（任意。同名の見分けなど）');
  const add = btn('追加', async () => {
    if (!name.value.trim()) return alert('名前を入力してください。');
    const { error: e } = await supabase.from('listeners').insert({ owner_id: uid, name: name.value.trim(), memo: memo.value.trim() });
    if (e) return fail('追加', e);
    await show();
  });

  // 一括追加: 1行1人
  const bulk = el('textarea', { attrs: { rows: '3', placeholder: '1行に1人ずつ書くとまとめて追加できます' } });
  const bulkBtn = btn('まとめて追加', async () => {
    const names = bulk.value.split('\n').map((s) => s.trim()).filter(Boolean);
    if (!names.length) return;
    const { error: e } = await supabase.from('listeners').insert(names.map((n) => ({ owner_id: uid, name: n.slice(0, 60) })));
    if (e) return fail('追加', e);
    await show();
  }, true);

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
      btn('URLをコピー', () => copy(listenerUrl(l.access_token)), true),
      btn('URL再発行', async () => {
        if (!confirm(`${l.name} さんのURLを作り直します。今までのURLは使えなくなります。よろしいですか？`)) return;
        const bytes = crypto.getRandomValues(new Uint8Array(24));
        const token = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
        const { error: e } = await supabase.from('listeners').update({ access_token: token }).eq('id', l.id);
        if (e) return fail('再発行', e);
        await show();
      }, true),
      btn('削除', async () => {
        if (!confirm(`${l.name} さんを削除します。この人の当選履歴も消えます。よろしいですか？`)) return;
        const { error: e } = await supabase.from('listeners').delete().eq('id', l.id);
        if (e) return fail('削除', e);
        await show();
      }, true));
  });

  body.replaceChildren(
    el('div', { class: 'card' },
      el('h2', { text: 'リスナーを登録' }),
      el('p', { class: 'muted', text: '1人につき専用URLが1つ作られ、何度ガチャを引いても同じURLで景品が届きます。' }),
      el('div', { class: 'row' }, name, memo, add),
      bulk, el('div', {}, bulkBtn)),
    el('div', { class: 'card' },
      el('h2', { text: `名簿（${listeners.length}人）` }),
      ...(rows.length ? rows : [el('p', { class: 'muted', text: 'まだ登録されていません。' })])));
}

// ───────── ガチャ一覧 ─────────

async function showGachaList(): Promise<void> {
  const { data, error } = await supabase.from('gachas').select('id,title,description,show_rates,status').order('created_at', { ascending: false });
  if (error) throw error;
  const gachas = (data ?? []) as Gacha[];

  const title = textInput('', 'ガチャの名前（例: 3月の感謝祭）');
  const create = btn('作成', async () => {
    if (!title.value.trim()) return alert('名前を入力してください。');
    const { data: g, error: e } = await supabase.from('gachas').insert({ owner_id: uid, title: title.value.trim() }).select('id').single();
    if (e) return fail('作成', e);
    gachaId = g.id;
    await show();
  });

  const items = gachas.map((g) => {
    const open = el('a', { text: g.title, attrs: { href: 'javascript:void(0)' } });
    open.addEventListener('click', () => { gachaId = g.id; void show(); });
    return el('div', { class: 'row' }, open, el('span', { class: 'muted', text: g.status === 'closed' ? '終了' : '開催中' }));
  });

  body.replaceChildren(
    el('div', { class: 'card' }, el('h2', { text: 'ガチャを作成' }), el('div', { class: 'row' }, title, create)),
    el('div', { class: 'card' }, el('h2', { text: 'ガチャ一覧' }), ...(items.length ? items : [el('p', { class: 'muted', text: 'まだありません。' })])),
    el('div', { class: 'card' }, await usageLine()));
}

// ───────── ガチャ詳細 ─────────

async function showGacha(id: string): Promise<void> {
  const [g, p, l] = await Promise.all([
    supabase.from('gachas').select('id,title,description,show_rates,status').eq('id', id).single(),
    supabase.from('prizes').select('*').eq('gacha_id', id).order('sort_order').order('created_at'),
    supabase.from('listeners').select('id,name,memo,access_token').order('name'),
  ]);
  if (g.error) throw g.error;
  if (p.error) throw p.error;
  if (l.error) throw l.error;
  const gacha = g.data as Gacha;
  const prizes = (p.data ?? []) as Prize[];
  const listeners = (l.data ?? []) as Listener[];
  const totalWeight = prizes.reduce((s, x) => s + Number(x.weight), 0);

  const back = btn('← ガチャ一覧へ', () => { gachaId = null; return show(); }, true);

  // 設定
  const title = textInput(gacha.title);
  const desc = el('textarea', { attrs: { rows: '2', placeholder: '説明（リスナーには表示されません）' } });
  desc.value = gacha.description;
  const showRates = el('input', { attrs: { type: 'checkbox' } });
  showRates.checked = gacha.show_rates;
  const saveSettings = btn('設定を保存', async () => {
    const { error } = await supabase.from('gachas').update({ title: title.value.trim() || gacha.title, description: desc.value, show_rates: showRates.checked }).eq('id', id);
    if (error) return fail('保存', error);
    await show();
  });
  const toggle = btn(gacha.status === 'active' ? 'このガチャを終了する' : '再開する', async () => {
    const { error } = await supabase.from('gachas').update({ status: gacha.status === 'active' ? 'closed' : 'active' }).eq('id', id);
    if (error) return fail('更新', error);
    await show();
  }, true);
  const del = btn('ガチャを削除', async () => {
    if (!confirm(`「${gacha.title}」を削除します。景品と当選履歴も消えます。よろしいですか？`)) return;
    const { error } = await supabase.from('gachas').delete().eq('id', id);
    if (error) return fail('削除', error);
    await removeFiles(prizes);
    gachaId = null;
    await show();
  }, true);

  const settings = el('div', { class: 'card' },
    el('h2', { text: gacha.title }),
    el('p', { class: 'muted', text: gacha.status === 'active' ? '開催中' : '終了（抽選できません）' }),
    field('名前', title), field('説明', desc),
    el('label', { class: 'check' }, showRates, ' 排出率をリスナーに公開する'),
    el('div', { class: 'row' }, saveSettings, toggle, del));

  // 抽選
  const drawBox = el('div', { class: 'card' }, el('h2', { text: '抽選' }));
  if (gacha.status !== 'active') drawBox.append(el('p', { class: 'muted', text: 'このガチャは終了しています。' }));
  else if (!listeners.length) drawBox.append(el('p', { class: 'muted', text: '先に「リスナー名簿」でリスナーを登録してください。' }));
  else if (!prizes.length) drawBox.append(el('p', { class: 'muted', text: '先に景品を登録してください。' }));
  else {
    const filter = textInput('', 'リスナー名で絞り込み');
    const sel = el('select');
    const fill = () => {
      const q = filter.value.trim().toLowerCase();
      sel.replaceChildren(...listeners
        .filter((x) => !q || `${x.name} ${x.memo}`.toLowerCase().includes(q))
        .map((x) => el('option', { text: x.memo ? `${x.name}（${x.memo}）` : x.name, attrs: { value: x.id } })));
    };
    filter.addEventListener('input', fill);
    fill();
    const count = el('input', { class: 'num', attrs: { type: 'number', min: '1', max: '100', value: '1' } });
    const result = el('div');
    const go = btn('引く', async () => {
      const listener = listeners.find((x) => x.id === sel.value);
      if (!listener) return alert('リスナーを選んでください。');
      const n = Math.floor(Number(count.value));
      if (!(n >= 1 && n <= 100)) return alert('回数は1〜100で指定してください。');
      const { data: rows, error } = await supabase.rpc('draw_gacha', { p_gacha_id: id, p_listener_id: listener.id, p_count: n });
      if (error) {
        return alert(error.message.includes('no prizes') ? '引ける景品がありません（上限に達したか、排出率が0です）。' : `抽選に失敗しました。\n${error.message}`);
      }
      const list = (rows ?? []) as { prize_id: string }[];
      const cards = list.map((d) => {
        const pr = prizes.find((x) => x.id === d.prize_id);
        return el('div', { class: `card prize ${pr?.rarity ?? 'N'}` },
          el('span', { class: `rarity ${pr?.rarity ?? 'N'}`, text: pr?.rarity ?? '' }), el('span', { text: pr?.name ?? '' }));
      });
      result.replaceChildren(
        el('p', { text: `${listener.name} さんの結果（${list.length}回${list.length < n ? `。景品がなくなったため${n}回のうち${list.length}回で終了` : ''}）` }),
        ...cards,
        btn(`${listener.name} さんのURLをコピー`, () => copy(listenerUrl(listener.access_token)), true));
    });
    drawBox.append(el('div', { class: 'row' }, filter, sel), el('div', { class: 'row' }, field('回数', count), go), result);
  }

  // 景品
  const rows = prizes.map((pz) => prizeRow(pz, totalWeight));
  const prizeBox = el('div', { class: 'card' },
    el('h2', { text: `景品（${prizes.length}個）` }),
    el('p', { class: 'muted', text: `排出率は「重み」の割合で決まります（重みの合計 ${totalWeight}）。上限に達した景品は自動で外れ、残りの景品に確率が按分されます。` }),
    ...(rows.length ? rows : [el('p', { class: 'muted', text: 'まだ景品がありません。' })]));

  body.replaceChildren(el('div', {}, back), settings, drawBox, prizeBox, addPrizeForm(id), await libraryBox(id), el('div', { class: 'card' }, await usageLine()));
}

function prizeRow(pz: Prize, totalWeight: number): HTMLElement {
  const url = pz.source === 'storage' && (pz.thumb_path || pz.file_path) ? publicFileUrl((pz.thumb_path || pz.file_path)!) : null;
  const rarity = select(RARITIES, pz.rarity);
  const name = textInput(pz.name);
  const weight = numInput(Number(pz.weight));
  const slot = select(['normal', 'special'], pz.slot);
  const maxTotal = numInput(pz.max_total, '無制限');
  const maxPer = numInput(pz.max_per_listener, '無制限');
  const save = async () => {
    const w = Number(weight.value);
    if (!(w >= 0)) { alert('重みは0以上の数で入力してください。'); weight.value = String(pz.weight); return; }
    const { error } = await supabase.from('prizes').update({
      name: name.value.trim() || pz.name, rarity: rarity.value, weight: w, slot: slot.value,
      max_total: num(maxTotal.value), max_per_listener: num(maxPer.value),
    }).eq('id', pz.id);
    if (error) return fail('保存', error);
    if (w !== Number(pz.weight)) await show();
  };
  [rarity, name, weight, slot, maxTotal, maxPer].forEach((x) => x.addEventListener('change', save));

  const pct = totalWeight > 0 ? ((Number(pz.weight) / totalWeight) * 100).toFixed(2) : '0';
  const thumb = pz.kind === 'image' && url ? el('img', { class: 'mini', attrs: { src: url, alt: '', loading: 'lazy' } })
    : el('span', { class: 'kind', text: { image: '画像', audio: '音声', video: '動画', text: '文字' }[pz.kind] });

  return el('div', { class: `prizeRow ${pz.rarity}` },
    thumb,
    el('div', { class: 'prizeFields' },
      el('div', { class: 'row' }, name, rarity, slot),
      el('div', { class: 'row' },
        field('重み', weight), el('span', { class: 'muted', text: `≒ ${pct}%` }),
        field('全体の上限', maxTotal), field('1人あたりの上限', maxPer)),
      el('div', { class: 'muted', text: pz.file_size ? `ファイル ${mb(Number(pz.file_size))}` : '' })),
    btn('削除', async () => {
      if (!confirm(`「${pz.name}」を削除します。この景品の当選履歴も消えます。よろしいですか？`)) return;
      const { error } = await supabase.from('prizes').delete().eq('id', pz.id);
      if (error) return fail('削除', error);
      await removeFiles([pz]);
      await show();
    }, true));
}

// 行を消した後に呼ぶ。他の景品が同じファイルを使っていなければ、Storage からも消す
async function removeFiles(list: Prize[]): Promise<void> {
  const paths = new Set<string>();
  for (const pz of list) {
    if (pz.source !== 'storage') continue;
    if (pz.file_path) paths.add(pz.file_path);
    if (pz.thumb_path) paths.add(pz.thumb_path);
  }
  if (!paths.size) return;
  const { data } = await supabase.from('prizes').select('file_path,thumb_path');
  for (const r of data ?? []) { paths.delete(r.file_path ?? ''); paths.delete(r.thumb_path ?? ''); }
  if (paths.size) await supabase.storage.from('prizes').remove([...paths]);
}

// ───────── 景品の追加 ─────────

function addPrizeForm(id: string): HTMLElement {
  const files = el('input', { attrs: { type: 'file', multiple: '', accept: 'image/*,audio/*,video/*' } });
  const rarity = select(RARITIES, 'N');
  const weight = numInput(1);
  const slot = select(['normal', 'special'], 'normal');
  const maxTotal = numInput(null, '無制限');
  const maxPer = numInput(null, '無制限');
  const status = el('p', { class: 'muted' });

  const upload = btn('アップロードして追加', async () => {
    const list = Array.from(files.files ?? []);
    if (!list.length) return alert('ファイルを選んでください。');
    const w = Number(weight.value);
    if (!(w >= 0)) return alert('重みは0以上の数で入力してください。');
    let ok = 0;
    for (const f of list) {
      status.textContent = `アップロード中… ${ok + 1} / ${list.length}（${f.name}）`;
      const kind = f.type.startsWith('image/') ? 'image' : f.type.startsWith('audio/') ? 'audio' : f.type.startsWith('video/') ? 'video' : null;
      if (!kind) { alert(`「${f.name}」は画像・音声・動画ではないためスキップしました。`); continue; }
      try {
        let blob: Blob = f; let ext = extOf(f.name); let contentType = f.type; let thumbBlob: Blob | null = null;
        if (kind === 'image') { const p = await prepareImage(f); blob = p.blob; ext = p.ext; contentType = p.contentType; thumbBlob = p.thumb; }
        if (blob.size > MAX_FILE) { alert(`「${f.name}」は50MBを超えているためスキップしました。`); continue; }
        const base = `${uid}/${crypto.randomUUID()}`;
        const up = await supabase.storage.from('prizes').upload(`${base}.${ext}`, blob, { contentType, upsert: false });
        if (up.error) throw up.error;
        let thumbPath: string | null = null;
        if (thumbBlob) {
          const t = await supabase.storage.from('prizes').upload(`${base}_t.webp`, thumbBlob, { contentType: 'image/webp', upsert: false });
          if (!t.error) thumbPath = `${base}_t.webp`;
        }
        const size = blob.size + (thumbPath && thumbBlob ? thumbBlob.size : 0);
        const { error } = await supabase.from('prizes').insert({
          gacha_id: id, owner_id: uid, kind, name: f.name.replace(/\.[^.]+$/, '').slice(0, 80) || '景品',
          rarity: rarity.value, weight: w, slot: slot.value, max_total: num(maxTotal.value), max_per_listener: num(maxPer.value),
          source: 'storage', file_path: `${base}.${ext}`, thumb_path: thumbPath, file_size: size,
        });
        if (error) {
          await supabase.storage.from('prizes').remove([`${base}.${ext}`, ...(thumbPath ? [thumbPath] : [])]);
          throw error;
        }
        ok++;
      } catch (e) {
        const msg = (e as Error).message ?? '';
        alert(`「${f.name}」の追加に失敗しました。\n${msg.includes('quota') ? '保存容量の上限に達しました。不要な景品を削除してください。' : msg}`);
        if (msg.includes('quota')) break;
      }
    }
    status.textContent = '';
    await show();
  });

  // 文字の景品
  const tName = textInput('', '景品の名前');
  const tBody = el('textarea', { attrs: { rows: '3', placeholder: 'リスナーに表示する文章（合言葉・メッセージなど）' } });
  const addText = btn('文字の景品を追加', async () => {
    if (!tName.value.trim() || !tBody.value.trim()) return alert('名前と本文を入力してください。');
    const w = Number(weight.value);
    if (!(w >= 0)) return alert('重みは0以上の数で入力してください。');
    const { error } = await supabase.from('prizes').insert({
      gacha_id: id, owner_id: uid, kind: 'text', name: tName.value.trim().slice(0, 80), text_body: tBody.value,
      rarity: rarity.value, weight: w, slot: slot.value, max_total: num(maxTotal.value), max_per_listener: num(maxPer.value),
    });
    if (error) return fail('追加', error);
    await show();
  }, true);

  return el('div', { class: 'card' },
    el('h2', { text: '景品を追加' }),
    el('p', { class: 'muted', text: '画像は自動で縮小・WebP化して容量を節約します（GIFは原本のまま）。複数ファイルをまとめて選べます。下の設定は選んだファイル全てに適用されます。' }),
    el('div', { class: 'row' }, field('レア度', rarity), field('重み', weight), field('枠', slot), field('全体の上限', maxTotal), field('1人あたりの上限', maxPer)),
    el('div', { class: 'row' }, files, upload), status,
    el('hr'),
    el('div', { class: 'row' }, tName), tBody, addText);
}

// ───────── 景品ライブラリ（他のガチャの景品を流用） ─────────

async function libraryBox(id: string): Promise<HTMLElement> {
  const { data, error } = await supabase.from('prizes').select('*').neq('gacha_id', id).order('created_at', { ascending: false }).limit(300);
  const box = el('div', { class: 'card' }, el('h2', { text: '過去の景品から追加' }));
  if (error || !data?.length) { box.append(el('p', { class: 'muted', text: '他のガチャの景品がありません。' })); return box; }
  const all = data as Prize[];
  const list = el('div');
  const pick = new Set<string>();
  all.forEach((pz) => {
    const cb = el('input', { attrs: { type: 'checkbox' } });
    cb.addEventListener('change', () => (cb.checked ? pick.add(pz.id) : pick.delete(pz.id)));
    list.append(el('label', { class: 'check' }, cb, ` ${pz.rarity} ${pz.name}`));
  });
  const add = btn('選んだ景品をこのガチャにコピー', async () => {
    const chosen = all.filter((x) => pick.has(x.id));
    if (!chosen.length) return alert('景品を選んでください。');
    // ファイルは共有し、容量は二重に数えない（file_size=0）
    const rows = chosen.map((x) => ({
      gacha_id: id, owner_id: uid, kind: x.kind, name: x.name, rarity: x.rarity, weight: x.weight, slot: x.slot,
      max_total: x.max_total, max_per_listener: x.max_per_listener, source: x.source,
      file_path: x.file_path, thumb_path: x.thumb_path, file_size: 0, text_body: x.text_body,
    }));
    const { error: e } = await supabase.from('prizes').insert(rows);
    if (e) return fail('コピー', e);
    await show();
  });
  box.append(el('div', { class: 'scroll' }, list), add);
  return box;
}

// ───────── 履歴 ─────────

async function showHistory(): Promise<void> {
  const { data, error } = await supabase.from('draws')
    .select('drawn_at,claimed_at,listeners(name),gachas(title),prizes(name,rarity)')
    .order('drawn_at', { ascending: false }).limit(1000);
  if (error) throw error;
  type Row = { drawn_at: string; claimed_at: string | null; listeners: { name: string } | null; gachas: { title: string } | null; prizes: { name: string; rarity: string } | null };
  const rows = (data ?? []) as unknown as Row[];
  const fmt = (s: string | null) => (s ? new Date(s).toLocaleString('ja-JP') : '');

  const csv = btn('CSVで保存', () => {
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = [['日時', 'ガチャ', 'リスナー', 'レア度', '景品', '受け取り'].join(',')].concat(rows.map((r) =>
      [fmt(r.drawn_at), r.gachas?.title ?? '', r.listeners?.name ?? '', r.prizes?.rarity ?? '', r.prizes?.name ?? '', fmt(r.claimed_at)].map(esc).join(',')));
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv' });
    const a = el('a', { attrs: { href: URL.createObjectURL(blob), download: 'hanadabin-history.csv' } });
    a.click();
    URL.revokeObjectURL(a.href);
  }, true);

  const table = el('table', { class: 'history' },
    el('thead', {}, el('tr', {}, ...['日時', 'ガチャ', 'リスナー', '景品', '受け取り'].map((t) => el('th', { text: t })))),
    el('tbody', {}, ...rows.map((r) => el('tr', {},
      el('td', { text: fmt(r.drawn_at) }), el('td', { text: r.gachas?.title ?? '' }), el('td', { text: r.listeners?.name ?? '' }),
      el('td', { text: `${r.prizes?.rarity ?? ''} ${r.prizes?.name ?? ''}` }), el('td', { text: r.claimed_at ? '済' : '' })))));

  body.replaceChildren(el('div', { class: 'card' },
    el('h2', { text: `抽選履歴（最新${rows.length}件）` }),
    el('div', {}, csv),
    rows.length ? el('div', { class: 'scroll' }, table) : el('p', { class: 'muted', text: 'まだ抽選していません。' })));
}
