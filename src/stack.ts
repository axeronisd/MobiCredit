// A phone cut into layers: one layer is one month (or one payment of the day), drawn from the bottom up.
// Paid layers are solid, the others are glass. One calculation for every size, plain SVG without filters.
export interface StackLayer {
  state: string; // 'paid' | 'due' | 'late' | 'wait'
  h: number;
  gap?: number; // air under this layer, wins over the common one
  in?: boolean; // inside a tight pack: its top is covered, so it is not drawn
}
export interface Drawn {
  html: string;
  box: string;
  w: number;
  h: number;
  edge: number[]; // where each layer touches its label on the left
}

const C = Math.cos(Math.PI / 6);
const f = (n: number) => +n.toFixed(1);
type Pt = [number, number];

// Outline of a rounded plate WxL lying on its side; the long side goes right and up
const outline = (W: number, L: number, r: number, k: number, n: number): Pt[] => {
  const pts: Pt[] = [];
  for (const [ca, cb, from] of [[r, r, 180], [W - r, r, 270], [W - r, L - r, 0], [r, L - r, 90]]) {
    for (let i = 0; i <= n; i++) {
      const t = ((from + (i * 90) / n) * Math.PI) / 180;
      const a = ca + r * Math.cos(t), b = cb + r * Math.sin(t);
      pts.push([(a + b) * C, (a - b) * k]);
    }
  }
  return pts;
};
const line = (p: Pt[], dy = 0) => p.map(([x, y], i) => (i ? 'L' : 'M') + f(x) + ' ' + f(y + dy)).join('');
const shape = (W: number, L: number, r: number, k: number, n: number) => {
  const p = outline(W, L, r, k, n), xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const li = xs.indexOf(Math.min(...xs)), ri = xs.indexOf(Math.max(...xs));
  const front: Pt[] = [];
  for (let i = li; ; i = (i + 1) % p.length) { front.push(p[i]); if (i === ri) break; }
  return {
    face: line(p) + 'Z',
    side: (h: number) => line(front) + [...front].reverse().map(([x, y]) => 'L' + f(x) + ' ' + f(y + h)).join('') + 'Z',
    rim: line(front), w: xs[ri], left: xs[li], up: Math.min(...ys), down: Math.max(...ys), tip: p[li],
  };
};

export function draw({ W, ratio = 2, r = 0.2, k = 0.5, layers, gap = 4, lift = 0, screen = false, pad = 2, steps = 7, small = false }: {
  W: number; layers: StackLayer[]; ratio?: number; r?: number; k?: number; gap?: number;
  lift?: number; // how much the layer being paid now is raised
  screen?: boolean; pad?: number; steps?: number; small?: boolean;
}): Drawn {
  const L = W * ratio, s = shape(W, L, W * r, k, steps), inner = screen && shape(W * 0.86, L - W * 0.14, W * r * 0.72, k, steps);
  const owe = (x?: StackLayer) => !!x && /^(due|late)/.test(x.state);
  let y = 0;
  const out: string[] = [], at: number[] = [];
  layers.forEach((l, i) => {
    const air = l.gap ?? gap, up = owe(l) && !owe(layers[i - 1]) ? lift : 0;
    y -= l.h + (i ? air : 0) + up;
    at.push(y);
    out.push(`<g class="ly ${l.state}" transform="translate(0 ${f(y)})">`
      + (up && i ? `<path class="sh" transform="translate(0 ${f(l.h + air + up)})" d="${s.face}"/>` : '')
      + `<path class="sd" d="${s.side(l.h)}"/>${l.in ? '' : `<path class="fc" d="${s.face}"/>`}`
      + (i === layers.length - 1 && inner ? `<path class="sc" transform="translate(${f(W * 0.14 * C)} 0)" d="${inner.face}"/><ellipse class="cam" cx="${f((W * 0.5 + L * 0.93) * C)}" cy="${f((W * 0.5 - L * 0.93) * k)}" rx="${f(W * 0.055)}" ry="${f((W * 0.055 * k) / 0.8)}"/>` : '')
      + `<path class="rm" d="${s.rim}"/></g>`);
  });
  const t = y + s.up - pad, b = s.down + pad, l = s.left - pad, w = s.w - s.left + pad * 2;
  const ground = small ? '' : `<ellipse cx="${f(w * 0.5 + l)}" cy="${f((s.up + s.down) / 2 + layers[0].h * 0.6 + 8)}" rx="${f(w * 0.56)}" ry="${f((s.down - s.up) * 0.62)}" fill="url(#gr)"/>`;
  return { html: ground + out.join(''), box: `${f(l)} ${f(t)} ${f(w)} ${f(b - t)}`, w, h: b - t, edge: at.map((v, i) => v + s.tip[1] - t + layers[i].h / 2) };
}

// A stack standing next to its rows: rows stand apart, folded months are pressed into packs, the height stays the same.
// Rows go from the bottom up; `at` is the middle of each row in percent of the height.
export function tower(rows: StackLayer[][], { W, span, tight = 1, lift = 0, most = 99 }: { W: number; span: number; tight?: number; lift?: number; most?: number }) {
  const all = rows.flat(), thick = all.reduce((s, x) => s + x.h, 0) + tight * (all.length - rows.length);
  const air = Math.max(1, Math.min(most, (span - thick - lift) / Math.max(1, rows.length - 1)));
  const d = draw({ W, lift, screen: true, layers: rows.flatMap((r) => r.map((x, j) => ({ ...x, gap: j ? tight : air, in: j < r.length - 1 }))) });
  let k = 0;
  const at = rows.map((r) => { const a = d.edge[k], b = d.edge[(k += r.length) - 1]; return ((a + b) / 2 / d.h) * 100; });
  return { d, at, pitch: air + all[0].h };
}
