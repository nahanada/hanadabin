import './style.css';
import { el, header } from './lib/dom';
import { currentRoute } from './lib/url';
import { supabase, configured } from './lib/supabase';
import { renderAdmin } from './pages/admin';
import { renderLegal } from './pages/legal';
import { renderListener } from './pages/listener';

const root = document.getElementById('app')!;

function route(): void {
  const path = currentRoute().replace(/\/+$/, '') || '/';
  const m = path.match(/^\/r\/([0-9a-f]{20,})$/);
  if (m) { void renderListener(root, m[1]); return; }
  if (path === '/admin') { void renderAdmin(root); return; }
  if (path === '/privacy') { renderLegal(root, 'privacy'); return; }
  if (path === '/terms') { renderLegal(root, 'terms'); return; }

  const link = el('a', { text: '配信者の方はこちら（ログイン）', attrs: { href: '#/admin' } });
  root.replaceChildren(header(), el('main', {},
    el('div', { class: 'card' },
      el('h2', { text: 'はなだ便へようこそ' }),
      el('p', { text: 'IRIAMの企画ガチャで当たった景品を受け取るためのサイトです。配信者から届いた専用URLを開いてください。' }),
      el('p', {}, link),
      el('p', { class: 'muted' }, el('a', { text: 'プライバシーポリシー', attrs: { href: '#/privacy' } }), ' ・ ', el('a', { text: '利用規約', attrs: { href: '#/terms' } })))));
}

async function start(): Promise<void> {
  // Googleログインから戻ってきた直後は、ログイン処理の完了を待ってから管理画面へ移動する
  if (configured && sessionStorage.getItem('hb_after_login')) {
    sessionStorage.removeItem('hb_after_login');
    await supabase.auth.getSession();
    history.replaceState(null, '', `${location.pathname}#/admin`);
  }
  route();
}

window.addEventListener('hashchange', route);
void start();
