import { el } from '../lib/dom';
import { listenerUrl } from '../lib/url';
import { publicFileUrl, supabase } from '../lib/supabase';
import { extOf, prepareImage } from '../lib/image';
import { btn, copy, fail, textInput } from '../lib/ui';

type Listener = { id: string; name: string; memo: string; access_token: string };
type Gacha = { id: string; title: string; description: string; show_rates: boolean; status: 'active' | 'closed' };
type Kind = 'image' | 'audio' | 'video' | 'text';
type Prize = {
  id: string; gacha_id: string; kind: Kind; name: string; rarity: string;
  weight: number; slot: 'normal' | 'special'; max_total: number | null; max_per_listener: number | null;
  source: string; file_path: string | null; thumb_path: string | null; file_size: number; text_body: string | null;
  sort_order: number;
};

const RARITIES = ['UR', 'SSR', 'SR', 'R', 'N'];
const MAX_FILE = 50 * 1024 * 1024;
const ICON: Record<Kind, string> = { image: '画像', audio: '音声', video: '動画', text: '文字' };

// ───────── 部品 ─────────

/** クリックだけで選べるレア度ボタン */
function rarityChips(value: string, onPick: (r: string) => void): HTMLElement {
  const box = el('div', { class: 'chips', attrs: { role: 'group', 'aria-label': 'レア度' } });
  const paint = (v: string) => box.querySelectorAll('button').forEach((b) => {
    b.classList.toggle('on', b.textContent === v);
    b.setAttribute('aria-pressed', String(b.textContent === v));
  });
  for (const r of RARITIES) {
    const b = el('button', { class: 'chip', text: r, attrs: { type: 'button' } });
    b.addEventListener('click', () => { paint(r); onPick(r); });
    box.append(b);
  }
  paint(value);
  return box;
}

function toggle(label: string, checked: boolean, onChange: (v: boolean) => void): HTMLElement {
  const cb = el('input', { attrs: { type: 'checkbox' } });
  cb.checked = checked;
  cb.addEventListener('change', () => onChange(cb.checked));
  return el('label', { class: 'switch' }, cb, el('span', { class: 'knob' }), label);
}

/** 上限の「なし」「あり[数字]」 */
function limitField(label: string, value: number | null, onChange: (v: number | null) => void): HTMLElement {
  let current = value;
  const num = el('input', { attrs: { type: 'number', min: '1', step: '1', 'aria-label': `${label}の上限` } });
  const none = el('button', { class: 'chip', text: 'なし', attrs: { type: 'button' } });
  const some = el('button', { class: 'chip', text: 'あり', attrs: { type: 'button' } });
  const paint = () => {
    for (const [b, on] of [[none, current === null], [some, current !== null]] as const) {
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    num.value = current === null ? '' : String(current);
    num.disabled = current === null;
  };
  const set = (v: number | null) => {
    const changed = v !== current;
    current = v;
    paint();
    if (changed) onChange(v);
  };
  none.addEventListener('click', () => set(null));
  some.addEventListener('click', () => { if (current === null) { set(1); num.select(); } });
  num.addEventListener('change', () => {
    const n = Math.floor(Number(num.value));
    set(n >= 1 ? n : 1);
  });
  paint();
  return el('div', { class: 'limit' }, el('span', { text: label }), none, some, num);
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
  const { data, error } = await supabase.from('prizes').select('file_path,thumb_path');
  if (error) return; // 参照を確認できないときは消さない
  for (const r of data ?? []) { paths.delete(r.file_path ?? ''); paths.delete(r.thumb_path ?? ''); }
  if (paths.size) await supabase.storage.from('prizes').remove([...paths]);
}

function thumbOf(pz: Prize): HTMLElement {
  const path = pz.thumb_path || pz.file_path;
  if (pz.kind === 'image' && path) {
    const src = pz.source === 'storage' ? publicFileUrl(path) : path;
    return el('img', { attrs: { src, alt: '', loading: 'lazy', draggable: 'false' } });
  }
  return el('span', { class: 'icon', text: ICON[pz.kind] });
}

// ───────── 画面 ─────────

export async function showGacha(
  body: HTMLElement, uid: string, id: string, back: () => unknown, usageLine: () => Promise<HTMLElement>,
): Promise<void> {
  const [g, p, l, lib] = await Promise.all([
    supabase.from('gachas').select('id,title,description,show_rates,status').eq('id', id).single(),
    supabase.from('prizes').select('*').eq('gacha_id', id).order('sort_order').order('created_at'),
    supabase.from('listeners').select('id,name,memo,access_token').order('name'),
    supabase.from('prizes').select('*').neq('gacha_id', id).order('created_at', { ascending: false }).limit(300),
  ]);
  if (g.error) throw g.error;
  if (p.error) throw p.error;
  if (l.error) throw l.error;
  const gacha = g.data as Gacha;
  let prizes = (p.data ?? []) as Prize[];
  const listeners = (l.data ?? []) as Listener[];
  const library = (lib.data ?? []) as Prize[];
  const reload = () => showGacha(body, uid, id, back, usageLine);

  const saveGacha = async (patch: Partial<Gacha>) => {
    const { error } = await supabase.from('gachas').update(patch).eq('id', id);
    if (error) { fail('保存', error); await reload(); }
  };

  // ── 見出し ──
  const title = textInput(gacha.title, 'ガチャの名前');
  title.className = 'title-input';
  title.addEventListener('change', () => {
    gacha.title = title.value.trim() || gacha.title;
    title.value = gacha.title;
    void saveGacha({ title: gacha.title });
  });
  const head = el('div', { class: 'gachaHead' },
    btn('←', back, 'ghost'),
    title,
    toggle('排出率を公開', gacha.show_rates, (v) => void saveGacha({ show_rates: v })));

  // ── 景品一覧 ──
  const grid = el('div', { class: 'grid' });
  const cards = new Map<string, HTMLElement>();
  const count = el('h2');
  const drawBox = el('div', { class: 'card draw' });

  const refresh = () => {
    const total = prizes.reduce((s, x) => s + Number(x.weight), 0);
    for (const pz of prizes) {
      const out = cards.get(pz.id)?.querySelector('.pct');
      if (out) out.textContent = `${total > 0 ? +((Number(pz.weight) / total) * 100).toFixed(2) : 0}%`;
    }
    count.textContent = `景品 ${prizes.length}`;
  };

  const patch = async (pz: Prize, fields: Partial<Prize>) => {
    Object.assign(pz, fields);
    refresh();
    const { error } = await supabase.from('prizes').update(fields).eq('id', pz.id);
    if (error) { fail('保存', error); await reload(); }
  };

  const saveOrder = async () => {
    const ids = [...grid.children].map((c) => (c as HTMLElement).dataset.id);
    prizes.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
    const changed = prizes.filter((pz, i) => pz.sort_order !== i);
    prizes.forEach((pz, i) => { pz.sort_order = i; });
    const results = await Promise.all(changed.map((pz) =>
      supabase.from('prizes').update({ sort_order: pz.sort_order }).eq('id', pz.id)));
    const bad = results.find((r) => r.error);
    if (bad) { fail('並べ替えの保存', bad.error); await reload(); }
  };

  let dragging: HTMLElement | null = null;

  const card = (pz: Prize): HTMLElement => {
    const root = el('div', { class: 'pz', attrs: { 'data-id': pz.id } });
    const handle = el('div', { class: 'thumb', attrs: { title: 'ドラッグで並べ替え' } }, thumbOf(pz), el('span', { class: 'grip', text: '⠿' }));
    handle.addEventListener('mousedown', () => { root.draggable = true; });
    handle.addEventListener('mouseup', () => { root.draggable = false; });
    root.addEventListener('dragstart', (e) => {
      dragging = root;
      e.dataTransfer!.setData('text/plain', pz.id);
      e.dataTransfer!.effectAllowed = 'move';
      root.classList.add('moving');
    });
    root.addEventListener('dragend', () => {
      root.draggable = false;
      root.classList.remove('moving');
      dragging = null;
      void saveOrder();
    });
    root.addEventListener('dragover', (e) => {
      if (!dragging || dragging === root) return;
      e.preventDefault();
      const box = root.getBoundingClientRect();
      const after = e.clientX > box.left + box.width / 2;
      grid.insertBefore(dragging, after ? root.nextSibling : root);
    });

    const del = btn('×', async () => {
      if (!confirm(`「${pz.name}」を削除しますか？（当選履歴も消えます）`)) return;
      const { error } = await supabase.from('prizes').delete().eq('id', pz.id);
      if (error) return fail('削除', error);
      prizes = prizes.filter((x) => x.id !== pz.id);
      cards.delete(pz.id);
      root.remove();
      refresh();
      renderDraw();
      await removeFiles([pz]);
    }, 'x');
    del.setAttribute('aria-label', '削除');

    const name = textInput(pz.name, '景品名');
    name.addEventListener('change', () => {
      name.value = name.value.trim() || pz.name;
      void patch(pz, { name: name.value.slice(0, 80) });
    });

    const weight = el('input', { attrs: { type: 'number', min: '0', step: 'any', value: String(Number(pz.weight)), 'aria-label': '重み' } });
    const setWeight = (v: number) => {
      const w = v >= 0 ? +v.toFixed(3) : 0;
      weight.value = String(w);
      void patch(pz, { weight: w });
    };
    weight.addEventListener('change', () => setWeight(Number(weight.value)));
    const stepper = el('div', { class: 'stepper' },
      btn('−', () => setWeight(Number(weight.value) - 1)), weight, btn('＋', () => setWeight(Number(weight.value) + 1)));

    root.append(
      del, handle, name,
      rarityChips(pz.rarity, (r) => { void patch(pz, { rarity: r }); }),
      el('div', { class: 'line' }, stepper, el('strong', { class: 'pct' })),
      el('div', { class: 'limits' },
        el('span', { class: 'limitsHead', text: '上限' }),
        limitField('全体', pz.max_total, (v) => void patch(pz, { max_total: v })),
        limitField('1人', pz.max_per_listener, (v) => void patch(pz, { max_per_listener: v }))));
    cards.set(pz.id, root);
    return root;
  };

  const append = (rows: Prize[]) => {
    for (const pz of rows) { prizes.push(pz); grid.append(card(pz)); }
    refresh();
    renderDraw();
  };
  const nextOrder = () => prizes.reduce((m, x) => Math.max(m, x.sort_order + 1), 0);

  // ── 追加（ドロップ / クリック） ──
  let newRarity = 'N';
  const picker = el('input', { attrs: { type: 'file', multiple: '', accept: 'image/*,audio/*,video/*', hidden: '' } });
  const dropText = el('span', { text: '＋ ファイルをドロップ / クリックで選択' });
  const drop = el('button', { class: 'drop', attrs: { type: 'button' } }, dropText);
  drop.addEventListener('click', () => picker.click());

  let busy = false;
  const uploadFiles = async (files: File[]) => {
    if (busy || !files.length) return;
    busy = true;
    drop.disabled = true;
    const rarity = newRarity;
    const skipped: string[] = [];
    for (const [i, f] of files.entries()) {
      dropText.textContent = `追加中 ${i + 1} / ${files.length}`;
      const kind: Kind | null = f.type.startsWith('image/') ? 'image' : f.type.startsWith('audio/') ? 'audio' : f.type.startsWith('video/') ? 'video' : null;
      if (!kind) { skipped.push(`${f.name}（対応していない形式）`); continue; }
      try {
        let blob: Blob = f; let ext = extOf(f.name); let contentType = f.type; let thumb: Blob | null = null;
        if (kind === 'image') { const im = await prepareImage(f); blob = im.blob; ext = im.ext; contentType = im.contentType; thumb = im.thumb; }
        if (blob.size > MAX_FILE) { skipped.push(`${f.name}（50MB超）`); continue; }
        const base = `${uid}/${crypto.randomUUID()}`;
        const path = `${base}.${ext}`;
        const up = await supabase.storage.from('prizes').upload(path, blob, { contentType, upsert: false });
        if (up.error) throw up.error;
        let thumbPath: string | null = null;
        if (thumb) {
          const t = await supabase.storage.from('prizes').upload(`${base}_t.webp`, thumb, { contentType: 'image/webp', upsert: false });
          if (!t.error) thumbPath = `${base}_t.webp`;
        }
        const { data, error } = await supabase.from('prizes').insert({
          gacha_id: id, owner_id: uid, kind, name: f.name.replace(/\.[^.]+$/, '').slice(0, 80) || '景品',
          rarity, weight: 1, sort_order: nextOrder(), source: 'storage', file_path: path, thumb_path: thumbPath,
          file_size: blob.size + (thumbPath && thumb ? thumb.size : 0),
        }).select('*').single();
        if (error) {
          await supabase.storage.from('prizes').remove([path, ...(thumbPath ? [thumbPath] : [])]);
          throw error;
        }
        append([data as Prize]);
      } catch (e) {
        const msg = (e as Error).message ?? '';
        if (msg.includes('quota')) { skipped.push('保存容量の上限に達したため、残りは追加していません'); break; }
        skipped.push(`${f.name}（${msg}）`);
      }
    }
    busy = false;
    drop.disabled = false;
    dropText.textContent = '＋ ファイルをドロップ / クリックで選択';
    if (skipped.length) alert(`追加できませんでした:\n${skipped.join('\n')}`);
  };
  picker.addEventListener('change', () => { const f = Array.from(picker.files ?? []); picker.value = ''; void uploadFiles(f); });

  // 文字のみ
  const tName = textInput('', '景品名');
  const tBody = el('textarea', { attrs: { rows: '3', placeholder: '本文', 'aria-label': '本文' } });
  const textForm = el('div', { class: 'textForm', attrs: { hidden: '' } }, tName, tBody, btn('追加', async () => {
    if (!tName.value.trim() || !tBody.value.trim()) return alert('景品名と本文を入力してください。');
    const { data, error } = await supabase.from('prizes').insert({
      gacha_id: id, owner_id: uid, kind: 'text', name: tName.value.trim().slice(0, 80), text_body: tBody.value,
      rarity: newRarity, weight: 1, sort_order: nextOrder(),
    }).select('*').single();
    if (error) return fail('追加', error);
    append([data as Prize]);
    tName.value = ''; tBody.value = '';
    textForm.hidden = true;
  }));

  const addBar = el('div', { class: 'addBar' },
    el('span', { class: 'muted', text: '追加するレア度' }),
    rarityChips(newRarity, (r) => { newRarity = r; }),
    btn('文字のみ', () => { textForm.hidden = !textForm.hidden; if (!textForm.hidden) tName.focus(); }, 'ghost'));

  // ── 過去の景品から ──
  const picked = new Set<string>();
  const libGrid = el('div', { class: 'libGrid' });
  for (const pz of library) {
    const item = el('button', { class: 'libItem', attrs: { type: 'button', 'aria-pressed': 'false' } },
      thumbOf(pz), el('span', { text: pz.name }));
    item.addEventListener('click', () => {
      const on = !picked.has(pz.id);
      if (on) picked.add(pz.id); else picked.delete(pz.id);
      item.classList.toggle('on', on);
      item.setAttribute('aria-pressed', String(on));
    });
    libGrid.append(item);
  }
  const libBox = el('details', { class: 'card' }, el('summary', { text: '過去の景品から追加' }), libGrid, btn('追加', async () => {
    const chosen = library.filter((x) => picked.has(x.id));
    if (!chosen.length) return;
    let order = nextOrder();
    // ファイルは共有し、容量は二重に数えない（file_size=0）
    const rows = chosen.map((x) => ({
      gacha_id: id, owner_id: uid, kind: x.kind, name: x.name, rarity: x.rarity, weight: x.weight, slot: x.slot,
      max_total: x.max_total, max_per_listener: x.max_per_listener, source: x.source,
      file_path: x.file_path, thumb_path: x.thumb_path, file_size: 0, text_body: x.text_body, sort_order: order++,
    }));
    const { data, error } = await supabase.from('prizes').insert(rows).select('*');
    if (error) return fail('追加', error);
    append((data ?? []) as Prize[]);
    picked.clear();
    libGrid.querySelectorAll('.on').forEach((n) => { n.classList.remove('on'); n.setAttribute('aria-pressed', 'false'); });
    libBox.open = false;
  }));

  // ── 抽選 ──
  let listenerId = listeners[0]?.id ?? '';
  let times = 1;
  function renderDraw(): void {
    // 結果表示を消さないよう、状態が変わらないときは作り直さない
    const state = gacha.status !== 'active' ? 'このガチャは終了しています'
      : !listeners.length ? 'リスナー名簿に登録すると引けます'
        : !prizes.length ? '景品を追加すると引けます' : 'ready';
    if (drawBox.dataset.state === state) return;
    drawBox.dataset.state = state;
    if (state !== 'ready') { drawBox.replaceChildren(el('p', { class: 'muted', text: state })); return; }

    const sel = el('select', { attrs: { 'aria-label': 'リスナー' } });
    const filter = textInput('', '名前で絞り込み');
    const fill = () => {
      const q = filter.value.trim().toLowerCase();
      sel.replaceChildren(...listeners
        .filter((x) => !q || `${x.name} ${x.memo}`.toLowerCase().includes(q))
        .map((x) => el('option', { text: x.memo ? `${x.name}（${x.memo}）` : x.name, attrs: { value: x.id } })));
      sel.value = listenerId;
      if (sel.selectedIndex < 0) sel.selectedIndex = 0;
      listenerId = sel.value;
    };
    filter.addEventListener('input', fill);
    sel.addEventListener('change', () => { listenerId = sel.value; });
    fill();

    const num = el('input', { class: 'times', attrs: { type: 'number', min: '1', max: '100', value: String(times), 'aria-label': '回数' } });
    const setTimes = (n: number) => { times = n; num.value = String(n); };
    num.addEventListener('input', () => { times = Math.floor(Number(num.value)); });
    const result = el('div', { class: 'results', attrs: { 'aria-live': 'polite' } });

    const go = btn('引く', async () => {
      const listener = listeners.find((x) => x.id === sel.value);
      if (!listener) return;
      const n = times;
      if (!(n >= 1 && n <= 100)) return alert('回数は1〜100です。');
      const { data: rows, error } = await supabase.rpc('draw_gacha', { p_gacha_id: id, p_listener_id: listener.id, p_count: n });
      if (error) return alert(error.message.includes('no prizes') ? '引ける景品がありません（上限か重み0）。' : `抽選に失敗しました。\n${error.message}`);
      const list = (rows ?? []) as { prize_id: string }[];
      const copyBtn: HTMLButtonElement = btn('URLをコピー', () => copy(listenerUrl(listener.access_token), copyBtn), 'ghost');
      result.replaceChildren(
        el('div', { class: 'resultHead' },
          el('strong', { text: `${listener.name} さん　${list.length}回${list.length < n ? '（景品切れ）' : ''}` }), copyBtn),
        ...list.map((d) => {
          const pr = prizes.find((x) => x.id === d.prize_id);
          return el('span', { class: 'tag', text: `${pr?.rarity ?? ''} ${pr?.name ?? ''}` });
        }));
    }, 'big');

    drawBox.replaceChildren(
      el('div', { class: 'drawRow' },
        filter, sel,
        btn('1', () => setTimes(1), 'ghost'), btn('10', () => setTimes(10), 'ghost'), num, el('span', { text: '回' }),
        go),
      result);
  }

  // ── その他 ──
  const memo = el('textarea', { attrs: { rows: '2', placeholder: 'メモ（自分用）', 'aria-label': 'メモ' } });
  memo.value = gacha.description;
  memo.addEventListener('change', () => void saveGacha({ description: memo.value.slice(0, 1000) }));
  const more = el('details', { class: 'card' },
    el('summary', { text: 'メモ・終了・削除' }),
    memo,
    el('div', { class: 'row' },
      btn(gacha.status === 'active' ? 'ガチャを終了' : '再開する', async () => {
        await saveGacha({ status: gacha.status === 'active' ? 'closed' : 'active' });
        await reload();
      }, 'ghost'),
      btn('ガチャを削除', async () => {
        if (!confirm(`「${gacha.title}」を削除しますか？（景品と当選履歴も消えます）`)) return;
        const { error } = await supabase.from('gachas').delete().eq('id', id);
        if (error) return fail('削除', error);
        await removeFiles(prizes);
        await back();
      }, 'danger')),
    await usageLine());

  // ── 組み立て ──
  grid.append(...prizes.map(card));
  refresh();
  renderDraw();

  const view = el('div', { class: 'gachaView' },
    head, drawBox,
    el('div', { class: 'card' }, count, addBar, textForm, drop, picker, grid),
    library.length ? libBox : '',
    more);

  // ファイルは画面のどこに落としても追加する（ブラウザがファイルを開いてしまうのも防ぐ）
  const isFile = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
  view.addEventListener('dragover', (e) => {
    if (!isFile(e)) { if (dragging) e.preventDefault(); return; }
    e.preventDefault();
    drop.classList.add('over');
  });
  view.addEventListener('dragleave', (e) => { if (!view.contains(e.relatedTarget as Node | null)) drop.classList.remove('over'); });
  view.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (isFile(e)) void uploadFiles(Array.from(e.dataTransfer!.files));
  });

  body.replaceChildren(view);
}
