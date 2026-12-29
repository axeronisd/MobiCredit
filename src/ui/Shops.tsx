import React, { useState } from 'react';
import { draw, tower } from '../stack';
import type { ShopTotals } from '../plan';
import { day, type Tenant, type Term } from '../term';
import { fullPhone } from '../contract';
import { waLink } from './Contract';
import { Page, WidePage } from './Shell';
import { Bare, Ic, Mini10, StackView } from './parts';
import { inWords } from './Term';
import { cap, count, deals, NB, people, som } from './words';
import './admin.css';

export interface ShopRow extends ShopTotals { id: string; name: string; note?: string; tenant?: Tenant; term?: Term; opened?: Date } // `term` is only in shops that have one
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

const FILTER = { all: 'Все', fresh: 'Новые за неделю', trial: 'Пробный', grace: 'Запас', expired: 'Срок вышел', paid: 'Оплачен', free: 'Бесплатно' };
type Filter = keyof typeof FILTER;
const ago = (s: ShopRow, today: Date) => Math.round((today.getTime() - s.opened!.getTime()) / 864e5);
const isIn = (f: Filter, s: ShopRow, today: Date) => f === 'all' || (f === 'fresh' ? !!s.opened && ago(s, today) < 7 : (s.term?.kind ?? 'free') === f);
const openedOn = (s: ShopRow, today: Date) => { const n = ago(s, today); return n < 1 ? 'сегодня' : n === 1 ? 'вчера' : day(s.opened!, today); };
const state = (s: ShopRow, today: Date) => (s.term ? inWords(s.term, today, true) : 'бесплатно навсегда');
const hot = (s: ShopRow) => (s.term?.kind === 'grace' || s.term?.kind === 'expired' ? 'hot' : '');
const Write = ({ s, children, className }: { s: ShopRow; children: React.ReactNode; className: string }) => <a className={className} href={waLink(s.tenant!.phone)} target="_blank" rel="noopener noreferrer" aria-label={`Написать в WhatsApp: ${s.name}, ${s.tenant!.phone}`}>{children}</a>;

export function Shops({ shops, wide, today, onShop, onAll, onTerm, onSettings }: { shops: ShopRow[]; wide: boolean; today: Date; onShop: (id: string) => void; onAll: () => void; onTerm: (id: string) => void; onSettings?: () => void }) {
  const [term, setTerm] = useState(''), [filter, setFilter] = useState<Filter>('all');
  const q = term.trim().toLowerCase(), found = shops.filter((s) => s.name.toLowerCase().includes(q) && isIn(filter, s, today));
  const left = total(shops, 'left'), all = total(shops, 'all'), late = total(shops, 'late'), n = total(shops, 'deals');
  const search = (
    <label className="srch"><Ic n="search" s={20} /><span className="sr">Найти магазин</span>
      <input id="search_shops" type="search" autoComplete="off" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Логин магазина" />
    </label>
  );
  // Terms are shown once there is a shop that has one; before that the list is as it always was
  const terms = shops.some((s) => s.term), fresh = filter === 'fresh';
  if (fresh) found.sort((a, b) => b.tenant!.createdAt!.toMillis() - a.tenant!.createdAt!.toMillis());
  const gear = onSettings && <button type="button" className="icb gear" id="btn_new_shops" onClick={onSettings} aria-label="Настройки для новых магазинов"><Ic n="tune" /></button>;
  const chips = terms && (
    <div className="chips cs4" role="group" aria-label="Какие магазины">{(Object.keys(FILTER) as Filter[]).map((f) => (
      <button type="button" className="pill" key={f} id={`shops_${f}`} aria-pressed={f === filter} onClick={(e) => { setFilter(f); e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }}>{FILTER[f]} <b>{shops.filter((s) => isIn(f, s, today)).length}</b></button>
    ))}</div>
  );
  const open = (s: ShopRow) => (s.term && !s.deals ? onTerm(s.id) : onShop(s.id)); // nothing to look at in a shop without contracts yet
  const everyone = <button type="button" className="lnk srt" id="btn_all_clients" onClick={onAll}><Ic n="people" s={20} /><span>Все клиенты, {deals(n)}</span></button>;
  const nobody = !found.length && (q || filter === 'all'
    ? <div className="nob"><Bare /><h2>Такого магазина нет</h2><p>Ищем по логину магазина{filter !== 'all' && ` среди «${FILTER[filter]}»`}.</p></div>
    : <div className="nob"><Bare /><h2>Здесь пусто</h2><p>Магазинов «{FILTER[filter]}» сейчас нет.</p></div>);
  const stack = layers(terms ? shops.filter((s) => s.deals) : shops, 8);

  if (!wide) {
    const parts = stack;
    return (
      <Page title="Магазины" id="shops_view" right={gear}>
        <section className="blue me2" style={{ '--lit': 0.4 } as React.CSSProperties}>
          <p className="lab">Осталось по всем</p>
          <p className="big mil">{som(left)}<i> сом</i></p>
          <p className="mk">{deals(n)},<br />{late ? `просрочка ${people(late)}` : 'просрочки нет'}</p>
          {parts.length > 0 && <StackView d={draw({ W: 44, ratio: 1.9, screen: true, gap: 4, layers: parts.map((s) => ({ state: 'wait', h: 3 + (left ? s.left / left : 0) * 40 })) })} />}
        </section>
        {search}
        {everyone}
        {chips}
        <div id="shops_list">
          {nobody || (
            <>
              <p className="cols2"><span>{shopsWord(found.length)}</span><span>{fresh ? 'написать' : 'осталось, сом'}</span></p>
              <ul className={terms ? 'grp sh4' : 'grp'}>{found.map((s) => (
                <li key={s.id}>
                  <button type="button" className="row" id={`shop_${s.id || 'none'}`} onClick={() => open(s)}>
                    <Paid s={s} size={1.12} />
                    <span className="who"><b>{s.name}</b><small>{fresh && `открыт ${openedOn(s, today)}, `}{terms && !s.deals ? 'договоров нет' : deals(s.deals)}{s.late > 0 && !fresh && <>, <b className="red">просрочка{NB}{s.late}</b></>}{s.note && `, ${s.note}`}</small>{terms && <small className={hot(s)}>{state(s, today)}</small>}</span>
                    {!fresh && <span className="amt">{som(s.left)}</span>}
                  </button>
                  {fresh && s.tenant!.phone && <Write s={s} className="icb"><Ic n="chat" s={22} /></Write>}
                </li>
              ))}</ul>
            </>
          )}
        </div>
      </Page>
    );
  }

  const parts = stack;
  const t = parts.length ? tower(parts.map((s) => [{ state: 'wait', h: 7 + (left ? s.left / left : 0) * 120 }]), { W: 56, span: 380 }) : null;
  return (
    <>
      <WidePage title="Магазины" id="shops_view" right={<>{search}{everyone}{gear}</>}>
        {chips}
        <div id="shops_list">
          {nobody || (terms ? (
            <table className="tbl shp sh4">
              <thead><tr><th>Магазин</th><th className="num">Договоров</th><th>{fresh ? 'Открыт' : 'Просрочка'}</th><th>Подписка</th><th className="num">{fresh ? 'WhatsApp' : 'Осталось, сом'}</th></tr></thead>
              <tbody>{found.map((s) => (
                <tr key={s.id}>
                  <td><button type="button" id={`shop_${s.id || 'none'}`} onClick={() => open(s)}><Paid s={s} size={0.86} /><span className="who">{s.name}{s.note && <small className="mut"> {s.note}</small>}</span></button></td>
                  <td className="num">{s.deals || 'нет'}</td>
                  <td>{fresh ? openedOn(s, today) : s.late ? <><b className="red">{people(s.late)}</b>, {som(s.lateSum)}{NB}сом</> : 'нет'}</td>
                  <td className="ab">{s.term ? <button type="button" className={`lnk ${hot(s)}`} id={`shop_term_${s.id}`} onClick={() => onTerm(s.id)} aria-label={`Изменить срок: ${s.name}, ${state(s, today)}`}>{cap(state(s, today))}</button> : cap(state(s, today))}</td>
                  <td className={fresh ? 'num ab' : 'num'}>{fresh ? s.tenant!.phone && <Write s={s} className="lnk">{fullPhone(s.tenant!.phone)}</Write> : <b>{som(s.left)}</b>}</td>
                </tr>
              ))}</tbody>
            </table>
          ) : (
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
          ))}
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
