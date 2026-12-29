// A stack of what is counted off: months of the subscription, first steps of a new shop. Solid is there already, light will be added, glass is not there.
import React from 'react';
import { draw, tower, type StackLayer } from '../stack';
import { StackView } from './parts';

export interface Part { n: number; state: string; h?: number; title?: string; about?: string }
type Shape = Omit<Parameters<typeof draw>[0], 'layers' | 'W'>;

export function Pile({ parts, W = 46, all = 100, mid = 9, ...shape }: { parts: Part[]; W?: number; all?: number; mid?: number } & Shape) {
  const a = parts.filter((x) => x.n), step = Math.min(20, all / a.reduce((s, x) => s + x.n, 0));
  const layers = a.flatMap((x, j) => Array.from({ length: x.n }, (_, i): StackLayer => ({ state: x.state, h: x.h ?? step * 0.62, ...(j && !i ? { gap: mid } : {}) })));
  return <StackView d={draw({ W, ratio: 1.9, screen: true, gap: step * 0.38, ...shape, layers })} />;
}

// On a computer every pack has its words next to it
export function Labels({ parts, span, most = 46 }: { parts: Part[]; span?: number; most?: number }) {
  const a = parts.filter((x) => x.n), n = a.reduce((s, x) => s + x.n, 0);
  const t = tower(a.map((x) => Array.from({ length: x.n }, () => ({ state: x.state, h: x.h ?? Math.min(22, 150 / n) }))), { W: 62, span: span ?? (a.length > 2 ? 230 : 300), tight: Math.min(8, 90 / n), most });
  return (
    <div className="sch shr">
      <ul className="plan" style={{ height: Math.round(t.d.h) }}>{a.map((x, i) => <li key={i} className={x.state} style={{ top: `${t.at[i].toFixed(2)}%` }}><span className="d">{x.title}<small>{x.about}</small></span></li>).reverse()}</ul>
      <StackView d={t.d} />
    </div>
  );
}
