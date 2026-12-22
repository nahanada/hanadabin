import { el } from './dom';

export function fail(what: string, e: { message?: string } | null): void {
  alert(`${what}に失敗しました。\n${e?.message ?? ''}`);
}
export const mb = (b: number): string => `${(b / 1024 / 1024).toFixed(1)}MB`;

export function textInput(value = '', placeholder = ''): HTMLInputElement {
  return el('input', { attrs: { type: 'text', value, placeholder, 'aria-label': placeholder } });
}

export function btn(text: string, onClick: () => unknown, cls = ''): HTMLButtonElement {
  const b = el('button', { class: `btn ${cls}`.trim(), text, attrs: { type: 'button' } });
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await onClick(); } finally { b.disabled = false; }
  });
  return b;
}

export async function copy(text: string, from?: HTMLElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    if (from) {
      const label = from.textContent;
      from.textContent = '✓ コピー済み';
      setTimeout(() => { from.textContent = label; }, 1500);
    }
  } catch {
    prompt('コピーしてください', text);
  }
}
