// 外部データは必ず textContent で入れる（XSS対策）。HTMLの文字列連結は使わない。
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: { class?: string; text?: string; attrs?: Record<string, string> } = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  for (const [k, v] of Object.entries(props.attrs ?? {})) node.setAttribute(k, v);
  for (const c of children) node.append(c);
  return node;
}

// 既存ツール（はなだガチャツール）と同じ構成: 中央揃えのタイトル + 下に切り替えメニュー
export function header(menu?: Node, action?: Node): HTMLElement {
  const top = el('div', { class: 'header-top' }, el('h1', { class: 'title', text: 'はなだ便' }));
  if (action) top.append(action);
  const h = el('header', { class: 'site' }, top);
  if (menu) h.append(menu);
  return h;
}
