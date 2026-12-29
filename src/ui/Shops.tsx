import React, { useState } from 'react';
import { draw, tower } from '../stack';
import type { ShopTotals } from '../plan';
import { Page, WidePage } from './Shell';
import { Bare, Ic, Mini10, StackView } from './parts';
import { count, deals, NB, people, som } from './words';

export interface ShopRow extends ShopTotals { id: string; name: string; note?: string }
const shopsWord = (n: number) => count(n, 'магазин', 'магазина', 'магазинов');
const total = (a: ShopRow[], k: keyof ShopTotals) => a.reduce((s, x) => s + x[k], 0);

// Every shop is a layer as thick as what is still owed to it; when there are many, the small ones are one layer
function layers(shops: ShopRow[], most: number) {
  const a = [...shops].sort((x, y) => y.left - x.left), few = a.length > most ? a.slice(0, most - 1) : a, rest = a.slice(few.length);
  return [...few.map((s) => ({ name: s.name, left: s.left })), ...(rest.length ? [{ name: `ещё ${shopsWord(rest.length)}`, left: total(rest, 'left') }] : [])].reverse();
}

const Paid = ({ s, size }: { s: ShopRow; size: number }) => {
  const late = s.lateSum ? Math.max(1, Math.round((s.lateSum / s.all) * 10)) : 0, paid = s.all ? Math.min(10 - late, Math.round(((s.all - s.left) / s.all) * 10)) : 0;
  return <Mini10 paid={paid} late={late} size={size} />;
};

export function Shops({ shops, wide, onShop, onAll }: { shops: ShopRow[]; wide: boolean; onShop: (id: string) => void; onAll: () => void }) {
  const [term, setTerm] = useState('');
  const found = shops.filter((s) => s.name.toLowerCase().includes(term.trim().toLowerCase()));
  const left = total(shops, 'left'), all = total(shops, 'all'), late = total(shops, 'late'), n = total(shops, 'deals');
  const search = (
    <label className="srch"><Ic n="search" s={20} /><span className="sr">Найти магазин</span>
      <input id="search_shops" type="search" autoComplete="off" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Логин магазина" />
    </label>
  );
  const everyone = <button type="button" className="lnk srt" id="btn_all_clients" onClick={onAll}><Ic n="people" s={20} /><span>Все клиенты, {deals(n)}</span></button>;
  const nobody = !found.length && <div className="nob"><Bare /><h2>Такого магазина нет</h2><p>Ищем по логину магазина.</p></div>;

  if (!wide) {
    const parts = layers(shops, 8);
    return (
      <Page title="Магазины" id="shops_view">
        <section className="blue me2" style={{ '--lit': 0.4 } as React.CSSProperties}>
          <p className="lab">Осталось по всем</p>
          <p className="big mil">{som(left)}<i> сом</i></p>
          <p className="mk">{deals(n)},<br />{late ? `просрочка ${people(late)}` : 'просрочки нет'}</p>
          {parts.length > 0 && <StackView d={draw({ W: 44, ratio: 1.9, screen: true, gap: 4, layers: parts.map((s) => ({ state: 'wait', h: 3 + (left ? s.left / left : 0) * 40 })) })} />}
        </section>
        {search}
        {everyone}
        <div id="shops_list">
          {nobody || (
            <>
              <p className="cols2"><span>{shopsWord(found.length)}</span><span>осталось, сом</span></p>
              <ul className="grp">{found.map((s) => (
                <li key={s.id}>
                  <button type="button" className="row" id={`shop_${s.id || 'none'}`} onClick={() => onShop(s.id)}>
                    <Paid s={s} size={1.12} />
                    <span className="who"><b>{s.name}</b><small>{deals(s.deals)}{s.late > 0 && <>, <b className="red">просрочка{NB}{s.late}</b></>}{s.note && `, ${s.note}`}</small></span>
                    <span className="amt">{som(s.left)}</span>
                  </button>
                </li>
              ))}</ul>
            </>
          )}
        </div>
      </Page>
    );
  }

  const parts = layers(shops, 8);
  const t = parts.length ? tower(parts.map((s) => [{ state: 'wait', h: 7 + (left ? s.left / left : 0) * 120 }]), { W: 56, span: 380 }) : null;
  return (
    <>
      <WidePage title="Магазины" id="shops_view" right={<>{search}{everyone}</>}>
        <div id="shops_list">
          {nobody || (
            <table className="tbl shp">
              <thead><tr><th>Магазин</th><th className="num">Договоров</th><th>Просрочка</th><th>Оплачено</th><th className="num">Осталось, сом</th></tr></thead>
              <tbody>{found.map((s) => (
                <tr key={s.id}>
                  <td><button type="button" id={`shop_${s.id || 'none'}`} onClick={() => onShop(s.id)}>{s.name}{s.note && <small className="mut"> {s.note}</small>}</button></td>
                  <td className="num">{s.deals}</td>
                  <td>{s.late ? <><b className="red">{people(s.late)}</b>, {som(s.lateSum)} сом</> : 'нет'}</td>
                  <td><span className="mp"><Paid s={s} size={0.86} />{s.all ? Math.round(((s.all - s.left) / s.all) * 100) : 0}%</span></td>
                  <td className="num"><b>{som(s.left)}</b></td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </div>
      </WidePage>
      <aside className="mc sl" aria-label="Все магазины">
        <div className="slab blue rsl ash" style={{ '--lit': (all ? 1 - left / all : 0).toFixed(2) } as React.CSSProperties}>
          <p className="lab">Осталось по всем магазинам</p>
          <p className="big mil">{som(left)}<i> сом</i></p>
          {t && (
            <div className="sch shr">
              <ul className="plan" style={{ height: Math.round(t.d.h) }}>{parts.map((s, i) => <li key={i} className="wait" style={{ top: `${t.at[i].toFixed(2)}%` }}><span className="d">{s.name}</span><small>{som(s.left)}</small></li>).reverse()}</ul>
              <StackView d={t.d} />
            </div>
          )}
          <dl>
            <div><dt>Магазинов</dt><dd>{shops.length}</dd></div>
            <div><dt>Договоров</dt><dd>{n}</dd></div>
            <div><dt>Просрочка, {people(late)}</dt><dd>{som(total(shops, 'lateSum'))} сом</dd></div>
          </dl>
        </div>
      </aside>
    </>
  );
}
