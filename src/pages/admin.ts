import { el, header } from '../lib/dom';
import { appBase } from '../lib/url';
import { configured, supabase } from '../lib/supabase';

export async function renderAdmin(root: HTMLElement): Promise<void> {
  if (!configured) {
    root.replaceChildren(header(), el('main', {}, el('div', { class: 'card error', text: 'Supabaseの設定（.env）がまだありません。docs/setup.md を参照してください。' })));
    return;
  }

  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    const btn = el('button', { class: 'btn', text: 'Googleでログイン' });
    btn.addEventListener('click', () => {
      sessionStorage.setItem('hb_after_login', '1');
      void supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: appBase() } });
    });
    root.replaceChildren(header(), el('main', {},
      el('div', { class: 'card' },
        el('h2', { text: '配信者ログイン' }),
        el('p', { class: 'muted', text: '初めての方も、Googleでログインするとそのまま利用を始められます。' }),
        btn)));
    return;
  }

  const out = el('button', { class: 'btn ghost', text: 'ログアウト' });
  out.addEventListener('click', async () => { await supabase.auth.signOut(); location.reload(); });
  root.replaceChildren(header(out), el('main', {},
    el('div', { class: 'card' },
      el('h2', { text: `ログイン中: ${data.session.user.email ?? ''}` }),
      el('p', { class: 'muted', text: '管理画面（リスナー名簿・ガチャ作成・抽選）はこれから実装します。' }))));
}
