// 確率設定（はなだガチャツールと同じ機能）
import { el } from '../lib/dom';
import { btn } from '../lib/ui';

export type Rates = { UR: number; SSR: number; SR: number; R: number };

const KEYS = ['UR', 'SSR', 'SR', 'R'] as const;
const ALL = [...KEYS, 'N'] as const;
const DEFAULT: Rates = { UR: 1, SSR: 4, SR: 15, R: 30 };
const COLORS: Record<string, string> = { UR: '#e0503f', SSR: '#f0a020', SR: '#9b59b6', R: '#2792c3', N: '#95a5a6' };
const round2 = (n: number) => Math.round(n * 100) / 100;

const SVGNS = 'http://www.w3.org/2000/svg';
function svgEl(tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const n = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text !== undefined) n.textContent = text;
  return n;
}

function drawPie(svg: SVGElement, values: number[], centerText: string): void {
  svg.replaceChildren();
  const total = values.reduce((a, b) => a + b, 0);
  const R0 = 1, R1 = 0.5, RM = (R0 + R1) / 2;
  const pt = (a: number, r: number) => [Math.sin(a) * r, -Math.cos(a) * r];
  if (total <= 0) {
    svg.append(
      svgEl('circle', { r: RM, fill: 'none', stroke: '#e3e8ec', 'stroke-width': R0 - R1 }),
      svgEl('text', { 'text-anchor': 'middle', y: 0.05, 'font-size': 0.15, fill: '#888' }, 'データなし'));
    return;
  }
  let start = 0;
  values.forEach((v, i) => {
    if (v <= 0) return;
    const frac = v / total;
    const end = start + frac * Math.PI * 2;
    if (frac >= 0.9999) {
      svg.append(svgEl('circle', { r: RM, fill: 'none', stroke: COLORS[ALL[i]], 'stroke-width': R0 - R1 }));
    } else {
      const [x1, y1] = pt(start, R0), [x2, y2] = pt(end, R0);
      const [x3, y3] = pt(end, R1), [x4, y4] = pt(start, R1);
      const large = frac > 0.5 ? 1 : 0;
      svg.append(svgEl('path', {
        d: `M${x1} ${y1} A${R0} ${R0} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${R1} ${R1} 0 ${large} 0 ${x4} ${y4} Z`,
        fill: COLORS[ALL[i]], stroke: '#fff', 'stroke-width': 0.015,
      }));
    }
    if (frac >= 0.06) {
      const [tx, ty] = pt((start + end) / 2, RM);
      svg.append(svgEl('text', { x: tx, y: ty, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 0.13, 'font-weight': 'bold', fill: '#fff' }, ALL[i]));
    }
    start = end;
  });
  svg.append(svgEl('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 0.17, 'font-weight': 'bold', fill: '#555' }, centerText));
}

/** 確率設定のダイアログを開く。値を変えるたびに onChange、閉じると自動で破棄する。 */
export function openRates(
  initial: Rates, counts: Record<string, number>, onChange: (r: Rates) => void,
): void {
  const rates: Rates = { ...DEFAULT, ...initial };
  const sumOf = () => KEYS.reduce((s, k) => s + rates[k], 0);
  const rateOf = (k: string) => (k === 'N' ? round2(Math.max(0, 100 - sumOf())) : rates[k as keyof Rates]);
  const total = ALL.reduce((s, k) => s + (counts[k] ?? 0), 0);
  const dot = (k: string) => { const i = el('i', { class: 'dot' }); i.style.background = COLORS[k]; return i; };

  const pie = (label: string) => {
    const svg = svgEl('svg', { viewBox: '-1.05 -1.05 2.1 2.1', role: 'img', 'aria-label': label });
    return { svg, figure: el('figure', {}, svg as unknown as HTMLElement, el('figcaption', { text: label })) };
  };
  const countPie = pie('構成比（個数）');
  const ratePie = pie('排出確率');

  const nOut = el('output', { class: 'rate-n' });
  const sumText = el('p', { class: 'rate-sum' });
  const warn = el('p', { class: 'rate-warn', text: 'UR〜R の合計が100%を超えています。N は 0% として扱い、各確率は比率で自動調整されます。' });
  const tbody = el('tbody');

  const render = () => {
    const sum = sumOf();
    nOut.textContent = String(rateOf('N'));
    sumText.textContent = `UR〜R の合計：${round2(sum)}%（N：${rateOf('N')}%）`;
    warn.hidden = sum <= 100;
    drawPie(ratePie.svg, ALL.map(rateOf), '確率');
    drawPie(countPie.svg, ALL.map((k) => counts[k] ?? 0), `全${total}件`);
    tbody.replaceChildren(...ALL.map((k) => {
      const count = counts[k] ?? 0;
      const share = total ? (count / total) * 100 : 0;
      const rate = rateOf(k);
      const diff = round2(rate - share);
      const diffCell = el('td', { text: total ? `${diff > 0 ? '+' : ''}${diff}%` : '-' });
      if (total && Math.abs(diff) >= 0.05) diffCell.className = diff > 0 ? 'up' : 'down';
      return el('tr', {},
        el('td', {}, dot(k), k),
        el('td', { text: `${count}件` }),
        el('td', { text: total ? `${round2(share)}%` : '-' }),
        el('td', { text: `${rate}%` }),
        diffCell,
        el('td', { text: count ? `${round2(rate / count)}%` : '-' }));
    }));
  };

  const inputs = KEYS.map((k) => {
    const input = el('input', { attrs: { type: 'number', min: '0', max: '100', step: '0.1', inputmode: 'decimal', value: String(rates[k]), 'aria-label': `${k} の確率` } });
    // 矢印キー・スピナーの刻み: 10超は1、5超は0.5、それ以下は0.1（手入力は自由）
    const updateStep = () => {
      const v = parseFloat(input.value) || 0;
      input.step = v > 10 ? '1' : v > 5 ? '0.5' : '0.1';
    };
    for (const ev of ['focus', 'mousedown', 'keydown']) input.addEventListener(ev, updateStep);
    updateStep();
    input.addEventListener('input', () => {
      updateStep();
      const v = parseFloat(input.value);
      rates[k] = Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 0;
      render();
    });
    input.addEventListener('change', () => onChange({ ...rates }));
    return input;
  });

  const setAll = (next: Rates) => {
    KEYS.forEach((k, i) => { rates[k] = next[k]; inputs[i].value = String(next[k]); });
    render();
    onChange({ ...rates });
  };

  const dialog = el('dialog', { class: 'dialog', attrs: { 'aria-label': '確率設定' } });
  dialog.append(
    el('div', { class: 'dialog-head' },
      el('h2', { text: '確率設定' }),
      btn('×', () => dialog.close(), 'x')),
    el('div', { class: 'dialog-body' },
      el('div', { class: 'rate-top' },
        el('div', {},
          ...KEYS.map((k, i) => el('label', { class: 'rate-row' },
            el('span', { class: 'rate-label' }, dot(k), k), inputs[i], el('span', { text: '%' }))),
          el('div', { class: 'rate-row' },
            el('span', { class: 'rate-label' }, dot('N'), 'N'), nOut, el('span', { text: '%' }), el('span', { class: 'muted', text: '自動' })),
          sumText, warn,
          el('div', { class: 'row' },
            btn('個数比に合わせる', () => {
              if (!total) return;
              const fit = (k: string) => Math.round(((counts[k] ?? 0) / total) * 1000) / 10;
              setAll({ UR: fit('UR'), SSR: fit('SSR'), SR: fit('SR'), R: fit('R') });
            }, 'ghost'),
            btn('初期値に戻す', () => setAll({ ...DEFAULT }), 'ghost'))),
        el('div', { class: 'charts' }, countPie.figure, ratePie.figure)),
      el('div', { class: 'table-wrap' },
        el('table', { class: 'rate-table' },
          el('thead', {}, el('tr', {}, ...['レアリティ', '個数', '構成比', '排出確率', '差', '1個あたり'].map((t) => el('th', { text: t })))),
          tbody))));

  dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });
  dialog.addEventListener('close', () => dialog.remove());
  render();
  document.body.append(dialog);
  dialog.showModal();
}
