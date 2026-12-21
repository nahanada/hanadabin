import { el, header } from '../lib/dom';

const PRIVACY: [string, string][] = [
  ['取得する情報', '配信者のログイン時に、Googleアカウントのメールアドレスと表示名を取得します（本人確認と、データを本人だけが見られるようにするためです）。リスナーについては、配信者が登録した表示名とメモのみを保存します。'],
  ['利用目的', 'ガチャの抽選結果と景品を、登録されたリスナーへ配布するためにのみ利用します。広告や分析には使いません。'],
  ['第三者への提供', '法令に基づく場合を除き、第三者へ提供しません。データの保管にはSupabaseを利用しています。'],
  ['削除', 'データの削除を希望する場合は、運営者へご連絡ください。'],
];

const TERMS: [string, string][] = [
  ['サービスの内容', '「はなだ便」は、配信者がリスナーへ景品を配布するための無料の道具です。課金や決済の機能はありません。'],
  ['景品の権利', '景品の著作権は配信者に帰属します。受け取った景品の無断転載・再配布はできません。'],
  ['専用URL', 'リスナーの専用URLを知っている人は、そのリスナーの景品を見られます。他人に共有しないでください。'],
  ['免責', '本サービスは予告なく内容の変更・停止をすることがあります。これによる損害について、運営者は責任を負いません。'],
  ['企画の運営', 'IRIAMなどの各サービスの規約・ガイドラインへの適合は、配信者が責任を負います。'],
];

export function renderLegal(root: HTMLElement, kind: 'privacy' | 'terms'): void {
  const items = kind === 'privacy' ? PRIVACY : TERMS;
  const card = el('div', { class: 'card' }, el('h2', { text: kind === 'privacy' ? 'プライバシーポリシー' : '利用規約' }));
  for (const [h, t] of items) card.append(el('h3', { text: h }), el('p', { text: t }));
  card.append(el('p', {}, el('a', { text: 'トップへ戻る', attrs: { href: '#/' } })));
  root.replaceChildren(header(), el('main', {}, card));
}
