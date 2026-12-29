import React, { useState } from 'react';
import type { ClientInstallment } from '../types';
import { contractStatus, contractTotal, parseDot } from '../report';
import { phonesOf, waNumber } from '../contract';
import { habitOf, personKey } from '../people';
import { daysBetween, layersOf, owedNow, paidCount } from '../plan';
import { draw } from '../stack';
import { Page } from './Shell';
import { Ic, Mini, OkDot, Sheet, SheetHead, StackView } from './parts';
import { Marks, waPhones } from './Remind';
import { dateY, daysWord, deals, fullName, NB, pays, shortDate, som, telLink, waLink } from './words';

export interface ClientProps {
  c: ClientInstallment; // the contract this card was opened from
  list: ClientInstallment[]; // all contracts of this person, late ones first
  today: Date;
  signedOn: (c: ClientInstallment) => Date;
  shop?: string;
  canPay: boolean;
  onOpen: (c: ClientInstallment) => void;
  onPay: (c: ClientInstallment) => void;
  onRemind: (c: ClientInstallment) => void;
  onBack: () => void;
}

// A contract as a column of its months, never higher than H, however many there are
function Column({ c, today, W, H }: { c: ClientInstallment; today: Date; W: number; H: number }) {
  const rows = layersOf(c, today), n = Math.max(1, rows.length), thin = n > 24, k = H / n;
  if (!rows.length) return null;
  const d = draw({ W, ratio: 1.9, screen: W > 24, gap: thin ? 0 : Math.min(4.5, k * 0.4), layers: rows.map((x) => ({ state: x.state === 'due' && daysBetween(today, x.date) > 0 ? 'wait' : x.state, h: Math.min(8, thin ? k : k * 0.6) })) });
  return thin ? <span className="thin"><StackView d={d} /></span> : <StackView d={d} />;
}

function Person({ c, list, today, signedOn, shop, slab }: ClientProps & { slab?: boolean }) {
  const H = slab ? 'h2' : 'h1', live = list.filter((x) => x.totalRemaining > 0), states = live.map((x) => contractStatus(x, today)).filter((s) => s.overdueCount);
  const left = live.reduce((s, x) => s + x.totalRemaining, 0), all = list.reduce((s, x) => s + contractTotal(x), 0), top = list.slice(0, 3), n = top.length;
  const first = new Date(Math.min(...list.map((x) => signedOn(x).getTime())));
  return (
    <div className={slab ? 'contract cl' : 'contract cl blue'} style={{ '--lit': (all ? Math.max(0, all - left) / all : 0).toFixed(2) } as React.CSSProperties}>
      <H>{fullName(c)}</H>
      <p className="pale">{deals(list.length)}{list.length > 1 ? ', первый' : ''} от{NB}{dateY(first, today)}{shop && <>, магазин {shop}</>}</p>
      <p className="lab">{live.length > 1 ? `Осталось по ${live.length} договорам` : live.length ? 'Осталось' : 'Всё выплачено'}</p>
      <p className={(live.length ? left : all) >= 1e6 ? 'big six' : 'big'} id="client_left">{som(live.length ? left : all)}<i> сом</i></p>
      {states.length > 0 && <p className="lpl">Просрочено {som(states.reduce((s, x) => s + x.overdueSum, 0))} сом, {daysWord(Math.max(...states.map((x) => x.daysOverdue)))}</p>}
      <ul className="tws" style={{ '--n': n } as React.CSSProperties}>{top.map((x) => (
        <li key={x.id}><Column c={x} today={today} W={[50, 33, 27][n - 1]} H={n > 1 ? 74 : 104} /><span><b>{x.phoneModel.split(',')[0]}</b><small>{x.totalRemaining ? `${paidCount(x)} из ${x.payments.length}` : 'закрыта'}</small></span></li>
      ))}</ul>
    </div>
  );
}

function Deal({ c, today, id, amount, slab, onOpen }: { c: ClientInstallment; today: Date; id: string; amount: number; slab?: boolean; onOpen: () => void }) {
  const s = contractStatus(c, today), next = c.payments.find((p) => p.status === 'pending');
  const when = s.overdueCount ? <b className="red">{daysWord(s.daysOverdue)}</b> : next && (daysBetween(today, parseDot(next.date)) === 0 ? 'сегодня' : shortDate(parseDot(next.date)));
  return (
    <li>
      <button type="button" className="row" id={`${id}_${c.id}`} onClick={onOpen}>
        {slab ? <Column c={c} today={today} W={16} H={20} /> : <Mini c={c} today={today} size={1.12} />}
        <span className="who"><b>{c.phoneModel}</b><small>{c.totalRemaining ? <>{when}, оплачено {paidCount(c)}{NB}из{NB}{c.payments.length}</> : `закрыта, ${som(contractTotal(c))} сом`}</small></span>
        <span className="amt">{c.totalRemaining ? som(amount) : <OkDot />}</span>
      </button>
    </li>
  );
}

const SHOWN = 40;
function Habit({ list, today }: { list: ClientInstallment[]; today: Date }) {
  const { rows, unknown } = habitOf(list, today), worst = Math.max(0, ...rows.map((x) => x.late)), last = rows.slice(-SHOWN);
  const old = unknown > 0 && <p className="mut sm tkn">{rows.length ? 'Ещё ' : ''}{pays(unknown)} {rows.length ? 'сюда не вошли' : 'внесено'}: дни прежних платежей не записывали.</p>;
  if (!rows.length) return old || <p className="mut none">Первый платёж ещё впереди.</p>;
  return (
    <>
      <div className="tks" aria-hidden="true">{last.map((x, i) => <i key={i} className={!x.late ? '' : x.paid ? 'sl1' : 'no'} style={{ height: x.late ? Math.round(14 + (x.late / worst) * 26) : 10 }} />)}</div>
      <p className="mut sm tkn">{rows.length > SHOWN ? `Последние ${SHOWN} платежей` : pays(rows.length)} по порядку{worst ? ': чем выше столбик, тем дольше ждали' : ', все вовремя'}.</p>
      {old}
      <dl className="nums hb">
        <div><dt>Вовремя</dt><dd>{rows.filter((x) => !x.late).length} из {rows.length}</dd></div>
        <div><dt>Самая долгая задержка</dt><dd>{worst ? daysWord(worst) : 'не было'}{worst > 0 && rows.some((x) => !x.paid && x.late === worst) && <small> идёт сейчас</small>}</dd></div>
      </dl>
    </>
  );
}

function Body({ p, slab }: { p: ClientProps; slab?: boolean }) {
  const { c, list, today } = p, seen = new Set<string>();
  const phones = [c, ...list].flatMap((x) => phonesOf(x.phone)).filter((t) => { const key = waNumber(t) || t.replace(/\D/g, ''); return !seen.has(key) && !!seen.add(key); });
  const part = (title: string, inside: React.ReactNode, note?: string) => (slab
    ? <section className="old"><h3>{title}</h3>{inside}</section>
    : <section className="grp"><header><h2>{title}</h2>{note && <span>{note}</span>}</header>{inside}</section>);
  return (
    <>
      {part('Телефоны', <>
        {phones.length ? (
          <ul className="tels">{phones.map((t) => (
            <li key={t}><b>{t}</b><a className="icb" href={telLink(t)} aria-label={`Позвонить ${t}`}><Ic n="call" s={22} /></a>
              {waNumber(t) && <a className="icb" href={waLink(t)} target="_blank" rel="noopener noreferrer" aria-label={`Открыть WhatsApp ${t}`}><Ic n="chat" s={22} /></a>}</li>
          ))}</ul>
        ) : <p className="mut none">Телефон не вписан.</p>}
        <Marks list={list} />
      </>)}
      {part('Договоры', <>
        <ul id="client_contracts">{list.map((x) => <Deal key={x.id} c={x} today={today} id="client_deal" amount={x.totalRemaining} slab={slab} onOpen={() => p.onOpen(x)} />)}</ul>
        {!personKey(c) && <p className="mut sm nin">ИНН в этом договоре {c.inn?.trim() ? 'вписан не полностью' : 'не вписан'}. Договоры одного человека мы собираем только по ИНН, поэтому здесь показан один.</p>}
      </>, list.length > 1 && list.some((x) => x.totalRemaining) ? 'осталось, сом' : '')}
      {part('Как платит', <Habit list={list} today={today} />)}
      <dl className="kv"><div><dt>ИНН</dt><dd>{c.inn?.trim() || 'не вписан'}</dd></div></dl>
    </>
  );
}

// Several unpaid contracts: first ask which one it is about
function useChoice(p: ClientProps) {
  const [kind, setKind] = useState<'pay' | 'remind' | null>(null), { list, today } = p;
  const live = list.filter((x) => x.totalRemaining > 0), late = live.filter((x) => contractStatus(x, today).overdueCount), told = live.filter((x) => waPhones(x).length);
  const go = { pay: p.onPay, remind: p.onRemind };
  const from = { pay: live, remind: late.length === 1 && waPhones(late[0]).length ? late : told };
  const ask = (k: 'pay' | 'remind') => (from[k].length > 1 ? setKind(k) : go[k](from[k][0]));
  const title = kind === 'pay' ? 'По какому договору платёж?' : 'О каком договоре напомнить?';
  const sheet = kind && (
    <Sheet label={title} className="form" onClose={() => setKind(null)}>
      <SheetHead title={title} sub={fullName(p.c)} onClose={() => setKind(null)} />
      <ul className="grp wh1">{from[kind].map((x) => <Deal key={x.id} c={x} today={today} id="pick_deal" amount={owedNow(x, today)} onOpen={() => { setKind(null); go[kind](x); }} />)}</ul>
    </Sheet>
  );
  const buttons = (white?: boolean) => (
    <>
      {p.canPay && live.length > 0 && <button type="button" className={white ? 'btn xl white' : 'btn xl'} id="btn_client_pay" onClick={() => ask('pay')}>Принять платёж</button>}
      {told.length > 0 && <button type="button" className={white ? 'btn xl line' : 'btn xl soft'} id="btn_client_remind" onClick={() => ask('remind')}><Ic n="chat" s={22} />Напомнить</button>}
    </>
  );
  return { sheet, buttons, any: told.length > 0 || (p.canPay && live.length > 0) };
}

export function ClientPhone(p: ClientProps) {
  const { sheet, buttons, any } = useChoice(p);
  return (
    <Page title="Клиент" id="client_card" cls="clp" onBack={p.onBack} stick={any && <div className="duo2">{buttons()}</div>}>
      <Person {...p} />
      <Body p={p} />
      {sheet}
    </Page>
  );
}

export function ClientSlab(p: ClientProps) {
  const { sheet, buttons, any } = useChoice(p);
  return (
    <>
      <div className="slab blue clw" id="client_card" style={{ '--lit': 0.5 } as React.CSSProperties}>
        <button type="button" className="lnk bk" id="btn_back" onClick={p.onBack}><Ic n="back" s={20} />К договору</button>
        <Person {...p} slab />
        {any && <div className="pay">{buttons(true)}</div>}
        <Body p={p} slab />
      </div>
      {sheet}
    </>
  );
}
