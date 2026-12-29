import React, { useMemo, useState } from 'react';
import type { ClientInstallment } from '../types';
import { byDays, homeGroups, lastMonthTaken, monthPlan, stillOwed, sumOf, takenInMonth, takenOn, type Taken } from '../plan';
import { tower, type StackLayer } from '../stack';
import { fullName } from './Contract';
import { Notes, OkDot, StackView } from './parts';
import { longDate, MONTH, NB, pays, people, shortDate, som, time, WD, WEEKDAY } from './words';

const dayOf = (today: Date, d: number) => new Date(today.getFullYear(), today.getMonth(), d);

export const MonthHead = ({ today, taken }: { today: Date; taken: Taken[] }) => (
  <header><h2>{MONTH[today.getMonth()]}</h2><p className="mut">принято <b>{som(sumOf(taken))}</b> сом</p></header>
);

// Money by days. One control for the whole chart: a finger or the arrow keys choose a day.
export function Bars({ today, taken, tip, scale, day: outer, onDay }: { today: Date; taken: Taken[]; tip?: boolean; scale?: boolean; day?: number; onDay?: (d: number) => void }) {
  const [own, setOwn] = useState(today.getDate());
  const day = outer ?? own, last = today.getDate(), pick = onDay ?? setOwn;
  const days = useMemo(() => byDays(taken, today), [taken, today.toDateString()]);
  const most = Math.max(...days, 1), n = days.length, date = dayOf(today, day);
  const step = [1e3, 2e3, 5e3, 1e4, 2e4, 5e4, 1e5, 2e5, 5e5, 1e6].find((s) => most / s <= 5) ?? 2e6;
  const set = (d: number) => pick(Math.max(1, Math.min(last, d)));
  const at = (e: React.PointerEvent) => {
    if (e.type === 'pointermove' && !e.buttons) return;
    const r = e.currentTarget.getBoundingClientRect();
    set(Math.ceil(((e.clientX - r.left) / r.width) * n));
  };
  const key = (e: React.KeyboardEvent) => {
    const to = { ArrowLeft: day - 1, ArrowDown: day - 1, ArrowRight: day + 1, ArrowUp: day + 1, Home: 1, End: last }[e.key];
    if (to !== undefined) { e.preventDefault(); set(to); }
  };
  return (
    <div className={tip ? 'bars chip' : 'bars'} style={{ '--x': `${(((day - 0.5) / n) * 100).toFixed(1)}%`, gridTemplateColumns: `repeat(${n},1fr)` } as React.CSSProperties}
      role="slider" tabIndex={0} aria-label={`День, ${MONTH[today.getMonth()].toLowerCase()}`} aria-valuemin={1} aria-valuemax={last} aria-valuenow={day} aria-valuetext={`${longDate(date)}, ${som(days[day - 1])} сом`}
      onPointerDown={at} onPointerMove={at} onKeyDown={key}>
      {days.map((v, i) => (
        <span key={i} className={i + 1 === day ? 'on' : i + 1 > last ? 'fut' : ''}>
          <i style={{ height: v ? `${((v / most) * 100).toFixed(1)}%` : '3px' }} />{i % 7 === 0 && <em>{i + 1}</em>}
        </span>
      ))}
      {scale && Array.from({ length: Math.floor(most / step) + 1 }, (_, i) => <u key={i} data-v={som(i * step)} style={{ '--v': ((i * step) / most).toFixed(4) } as React.CSSProperties} />)}
      {tip && <b className="tip">{shortDate(date)}, {WD[date.getDay()]}: <span>{som(days[day - 1])}</span></b>}
    </div>
  );
}

function Goal({ got, plan, prev, today, big }: { got: number; plan: number; prev: number | null; today: Date; big?: boolean }) {
  const v = plan ? Math.min(100, Math.floor((got / plan) * 100)) : 0, more = prev === null ? 0 : got - prev, was = MONTH[(today.getMonth() + 11) % 12].toLowerCase();
  return (
    <div className="goal">
      <p className={big ? 'huge' : ''}><b>{som(got)}</b><i> из {som(plan)} сом за {MONTH[today.getMonth()].toLowerCase()}</i></p>
      <div className="track" style={{ '--v': `${v}%` } as React.CSSProperties}><span /><b>{v}%</b></div>
      {prev !== null && more > 0 && <p className="mut">На {som(more)} сом больше, чем за весь {was}</p>}
      {prev !== null && more <= 0 && <p className="mut">За весь {was} приняли {som(prev)} сом</p>}
      {prev === null && <p className="mut">План: уже принятое и платежи по графику в этом месяце</p>}
    </div>
  );
}

function Who({ list }: { list: Taken[] }) {
  const by = new Map<string, number>();
  for (const t of list) by.set(t.e.by, (by.get(t.e.by) ?? 0) + t.e.amount);
  if (!by.size) return null;
  return <section className="grp by"><h2 className="sr">Кто принял</h2><dl>{[...by].sort().map(([who, sum]) => <div key={who}><dt>{who}</dt><dd>{som(sum)}<i> сом</i></dd></div>)}</dl></section>;
}

export interface CashProps { clients: ClientInstallment[]; today: Date; onPerson: (c: ClientInstallment) => void }

function useCash({ clients, today }: CashProps) {
  const [day, setDay] = useState(today.getDate());
  const key = today.toDateString();
  const month = useMemo(() => takenInMonth(clients, today), [clients, key]);
  const got = sumOf(month), date = dayOf(today, day), list = useMemo(() => takenOn(month, date), [month, day]);
  const plan = useMemo(() => monthPlan(clients, got, today), [clients, key]), prev = useMemo(() => lastMonthTaken(clients, today), [clients, key]);
  return { day, setDay, month, got, plan, prev, date, list, isToday: day === today.getDate(), title: day === today.getDate() ? 'Платежи сегодня' : `Платежи ${longDate(date)}` };
}

export function CashPhone(p: CashProps) {
  const { day, setDay, month, got, plan, prev, date, list, isToday, title } = useCash(p);
  return (
    <div className="cashp">
      <Notes />
      <div className="blue head" style={{ '--lit': (plan ? Math.min(1, got / plan) : 0).toFixed(2) } as React.CSSProperties}>
        <h1>Касса</h1>
        <p className="lab">Принято {isToday ? 'сегодня' : longDate(date)}</p>
        <p className="big">{som(sumOf(list))}<i> сом</i></p>
        <p className="pale">{WEEKDAY[date.getDay()]}, {list.length ? pays(list.length) : isToday ? 'платежей ещё не было' : 'платежей не было'}</p>
      </div>
      <main>
        <div className="over">
          <section className="mon"><header><h2>{MONTH[p.today.getMonth()]}</h2><span>нажмите на день</span></header><Bars today={p.today} taken={month} day={day} onDay={setDay} /></section>
          <Goal got={got} plan={plan} prev={prev} today={p.today} />
        </div>
        <Who list={list} />
        <section className="grp">
          <header><h2>{title}</h2><span>{list.length}</span></header>
          {list.length ? <ul>{list.map((t) => (
            <li key={t.e.id}><button type="button" className="row got1" onClick={() => p.onPerson(t.c)}><span className="who"><b>{fullName(t.c)}</b><small>{time(t.at)}, {t.e.by}</small></span><span className="amt"><OkDot />{som(t.e.amount)}</span></button></li>
          ))}</ul> : <p className="mut none">{isToday ? 'Сегодня ещё не принимали.' : 'В этот день платежей не было.'}</p>}
        </section>
      </main>
    </div>
  );
}

export function CashWide(p: CashProps) {
  const { day, setDay, month, got, plan, prev, list, title } = useCash(p);
  return (
    <main className="mc cashw">
      <Notes />
      <header className="ch"><h1>Касса</h1><p className="mut">{WEEKDAY[p.today.getDay()]}, {longDate(p.today)}</p></header>
      <Goal big got={got} plan={plan} prev={prev} today={p.today} />
      <section className="mon tall"><Bars today={p.today} taken={month} tip scale day={day} onDay={setDay} /></section>
      <div className="t3"><h2 className="t2">{title} <small>{list.length}</small></h2><Who list={list} /></div>
      {list.length ? (
        <div className="tw" tabIndex={0} role="region" aria-label={title}>
          <table className="tbl">
            <thead><tr><th>Время</th><th>Клиент</th><th>Телефон</th><th>Кассир</th><th className="num">Принято, сом</th></tr></thead>
            <tbody>{list.map((t) => <tr key={t.e.id}><td className="mut">{time(t.at)}</td><td><button type="button" onClick={() => p.onPerson(t.c)}>{fullName(t.c)}</button></td><td className="mut">{t.c.phoneModel}</td><td>{t.e.by}</td><td className="num"><OkDot /> <b>{som(t.e.amount)}</b></td></tr>)}</tbody>
          </table>
        </div>
      ) : <p className="mut none">{day === p.today.getDate() ? 'Сегодня ещё не принимали.' : 'В этот день платежей не было.'}</p>}
    </main>
  );
}

// Right side of the till on a computer: layers of the day with names, as thick as the sums
export function CashSlab({ clients, today }: CashProps) {
  const key = today.toDateString();
  const { got, groups } = useMemo(() => ({ got: takenOn(takenInMonth(clients, today), today), groups: homeGroups(clients, today) }), [clients, key]);
  const taken = sumOf(got), left = stillOwed(groups.today), all = taken + left;
  const paid = [...got].reverse().map((t) => ({ state: 'paid', sum: t.e.amount, name: t.c.lastName })), wait = groups.today.map((x) => ({ state: 'wait', sum: x.owed, name: x.c.lastName }));
  type Part = (typeof paid)[number];
  const one = (x: Part): { items: Part[]; name: string } => ({ items: [x], name: x.name });
  const rows = [
    ...(paid.length > 3 ? [{ items: paid, name: pays(paid.length) }] : paid.map(one)),
    ...(wait.length > 5 ? [...wait.slice(0, 4).map(one), { items: wait.slice(4), name: `ещё ${people(wait.length - 4)}` }] : wait.map(one)),
  ];
  // A pack of many payments is drawn with at most 12 layers, the thickness stays true to the sum
  const layersIn = (r: { items: Part[] }): StackLayer[] => {
    const sum = r.items.reduce((s, x) => s + x.sum, 0), n = Math.min(12, r.items.length);
    return r.items.length > 12 ? Array.from({ length: n }, () => ({ state: r.items[0].state, h: ((sum / all) * 100) / n + 1 })) : r.items.map((x) => ({ state: x.state, h: (x.sum / all) * 100 + 36 / (paid.length + wait.length) }));
  };
  const t = rows.length ? tower(rows.map(layersIn), { W: 53, span: 346 }) : null;
  return (
    <div className="slab blue sum1" style={{ '--lit': (all ? taken / all : 0).toFixed(2) } as React.CSSProperties}>
      <p className="lab">Принято сегодня</p>
      <p className={all >= 1e6 ? 'big seven' : 'big'}>{som(taken)}<i> из {som(all)} сом</i></p>
      {t ? (
        <div className="sch dayl">
          <ul className="plan">{rows.map((r, i) => (
            <li key={i} className={r.items[0].state} style={{ top: `${t.at[i].toFixed(2)}%` }}><span className="d">{r.name}<small>{r.items[0].state === 'paid' ? 'принято' : 'ждём'}</small></span><span className="m">{som(r.items.reduce((s, x) => s + x.sum, 0))}</span></li>
          )).reverse()}</ul>
          <StackView d={t.d} />
        </div>
      ) : <p className="pale">Сегодня по графику никто не платит</p>}
      <dl>
        <div><dt>Ждём сегодня, {people(groups.today.length)}</dt><dd>{som(left)}{NB}сом</dd></div>
        <div><dt>Просрочка, {people(groups.late.length)}</dt><dd>{som(stillOwed(groups.late))}{NB}сом</dd></div>
      </dl>
    </div>
  );
}
