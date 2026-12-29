import React from 'react';
import { tower } from '../stack';
import { StackView } from './parts';
import { som } from './words';

export interface Whole {
  label: string; note?: string; total: number; word?: string; // `word`: not money but «договоров»
  lit: number; parts: { name: string; value: number; state: 'paid' | 'wait' }[]; // from the bottom up
}

// Two parts of one sum as two plates of a phone, as thick as they are
function Shares({ parts, word, slab }: Whole & { slab?: boolean }) {
  const all = parts.reduce((s, x) => s + x.value, 0) || 1, most = slab ? 170 : 62;
  const t = tower(parts.map((x) => [{ state: x.state, h: 7 + (x.value / all) * most }]), { W: slab ? 62 : 53, span: slab ? 330 : word ? 130 : 96 });
  return (
    <div className="sch shr">
      <ul className="plan" style={{ height: Math.round(t.d.h) }}>{parts.map((x, i) => <li key={x.name} className={x.state} style={{ top: `${t.at[i].toFixed(2)}%` }}><span className="d">{x.name}</span><small>{som(x.value)}{!word && ' сом'}</small></li>).reverse()}</ul>
      <StackView d={t.d} />
    </div>
  );
}
const Head = ({ label, note, total, word }: Whole) => (
  <><p className="lab">{label}</p><p className={total >= 1e6 ? 'big mil' : 'big'}>{som(total)}<i> {word ?? 'сом'}</i></p>{note && <p className="pale">{note}</p>}</>
);
export const WholeCard = (x: Whole) => <section className="blue rb" style={{ '--lit': x.lit.toFixed(2) } as React.CSSProperties} aria-label={x.label}><Head {...x} /><Shares {...x} /></section>;
export const WholeSlab = ({ foot, ...x }: Whole & { foot: string }) => (
  <aside className="mc sl" aria-label={x.label}><div className="slab blue rsl" style={{ '--lit': x.lit.toFixed(2) } as React.CSSProperties}><Head {...x} /><Shares {...x} slab /><p className="pale sm">{foot}</p></div></aside>
);
