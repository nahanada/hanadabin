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

export function header(extra?: Node): HTMLElement {
  const h = el('header', { class: 'site' });
  h.append(
    el('img', { attrs: { src: `${import.meta.env.BASE_URL}icon.jpg`, alt: '' } }),
    el('h1', { text: 'はなだ便' }),
    el('span', { class: 'spacer' }),
  );
  if (extra) h.append(extra);
  return h;
}
