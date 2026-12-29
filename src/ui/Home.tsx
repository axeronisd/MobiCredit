import React, { useMemo, useState } from 'react';
import type { ClientInstallment, PaymentLogEntry } from '../types';
import { contractStatus, parseDot } from '../report';
import { phonesOf, reminderText, waNumber } from '../contract';
import { draw } from '../stack';
import { homeGroups, matches, owedNow, paidCount, stillOwed, sumOf, takenInMonth, takenOn, type GroupKey, type Person, type Taken } from '../plan';
import { fullName, waLink } from './Contract';
import { Bars, MonthHead } from './Cash';
import { EmptyPhone, EmptyWide } from './Shell';
import { Ic, Mark, Mini, Notes, OkDot, Sheet, SheetHead, StackView, type IconName } from './parts';
import { count, daysWord, longDate, NB, pays, people, shortDate, som, WEEKDAY } from './words';

export const GROUPS: [GroupKey, string, string][] = [['late', 'Просрочка', 'Вся просрочка'], ['today', 'Платят сегодня', 'Все, кто платит сегодня'], ['week', 'Ближайшие дни', 'Все ближайшие дни']];

const nextDate = (c: ClientInstallment) => parseDot(c.payments.find((p) => p.status === 'pending')?.date ?? '01.01.2000');
function About({ p, today }: { p: Person; today: Date }) {
  const { c } = p, s = contractStatus(c, today);
  if (p.done) return <><OkDot /><span className="okt">принято сейчас</span></>;
  if (s.overdueCount) return <><b className="red">{daysWord(s.daysOverdue)}</b>, {s.overdueCount > 1 ? `${pays(s.overdueCount)} подряд` : c.phoneModel}</>;
  if (nextDate(c).toDateString() === today.toDateString()) return <>{c.phoneModel}, {paidCount(c)} из {c.payments.length}</>;
  return <>{longDate(nextDate(c))}, {c.phoneModel}</>;
}

export function Row({ p, today, shop, onOpen, href }: { p: Person; today: Date; shop?: string; onOpen: () => void; href?: string }) {
  const inside = (
    <>
      <Mini c={p.c} today={today} size={1.12} settled={!!p.done} />
      <span className="who"><b>{fullName(p.c)}</b><small><About p={p} today={today} />{shop && <>, {shop}</>}</small></span>
      <span className="amt">{som(p.done ?? p.owed)}</span>
    </>
  );
  return (
    <li>
      {href
        ? <a className="row" href={href} target="_blank" rel="noopener noreferrer" onClick={onOpen}>{inside}</a>
        : <button type="button" className="row" id={`client_card_${p.c.id}`} onClick={onOpen}>{inside}</button>}
    </li>
  );
}

const GroupHead = ({ k, title, list }: { k: GroupKey; title: string; list: Person[] }) => (
  <header><h2 className={k === 'late' ? 'red' : ''}>{title}</h2><span>{people(list.length)}</span><span className="tot">{som(stillOwed(list))}</span></header>
);

// The day as one phone: every layer is a payment of today, as thick as its sum. Accepted ones are solid.
function dayStack(got: number[], wait: number[]) {
  const all = [...got.map((sum) => ({ state: 'paid', sum })), ...wait.map((sum) => ({ state: 'wait', sum }))], total = all.reduce((s, x) => s + x.sum, 0);
  if (!total) return draw({ W: 58, ratio: 1.95, gap: 9, screen: true, layers: Array.from({ length: 6 }, () => ({ state: 'wait', h: 9 })) });
  const most = 14, solid = got.reduce((s, x) => s + x, 0) / total;
  const layers = all.length > most
    ? Array.from({ length: most }, (_, i) => ({ state: i < Math.max(got.length ? 1 : 0, Math.floor(solid * most)) ? 'paid' : 'wait', h: 68 / most }))
    : all.map((x) => ({ state: x.state, h: Math.max(1.5, (x.sum / total) * 68) }));
  return draw({ W: 58, ratio: 1.95, gap: layers.length > 1 ? 25 / (layers.length - 1) : 0, screen: true, layers });
}

export interface HomeProps {
  clients: ClientInstallment[];
  today: Date;
  title: string;
  just?: { id: string; entry: PaymentLogEntry };
  selected?: string; // on a computer the contract on the right
  canPay: boolean;
  canEdit: boolean;
  shopOf?: (c: ClientInstallment) => string | undefined; // only for the admin
  onPerson: (c: ClientInstallment) => void;
  onPick: (kind: 'pay' | 'remind' | 'find') => void;
  onNew: () => void;
  onAll: (k: GroupKey) => void;
  onReports: () => void;
  onHelp: () => void;
  onSearch: (term: string) => void;
}

export function useHome(p: Pick<HomeProps, 'clients' | 'today' | 'just'>) {
  const day = p.today.toDateString();
  const groups = useMemo(() => homeGroups(p.clients, p.today, p.just), [p.clients, day, p.just?.entry.id]);
  const month = useMemo(() => takenInMonth(p.clients, p.today), [p.clients, day]);
  const got = useMemo(() => takenOn(month, p.today), [month, day]);
  return { groups, month, got, taken: sumOf(got), left: stillOwed(groups.today) };
}

const dayText = (waiting: number, got: Taken[]) =>
  waiting ? `${people(waiting)} ${waiting % 10 === 1 && waiting % 100 !== 11 ? 'платит' : 'платят'} сегодня` : got.length ? 'На сегодня всё собрано' : 'Сегодня никто не платит';

export function HomePhone(p: HomeProps) {
  const { groups, got, taken, left } = useHome(p), all = taken + left, waiting = groups.today.filter((x) => !x.done);
  const s = useMemo(() => dayStack([...got].reverse().map((t) => t.e.amount), waiting.map((x) => x.owed)), [got, groups]);
  const quick: [string, IconName, string, () => void][] = [
    ...(p.canPay ? [['pay', 'take', 'Принять платёж', () => p.onPick('pay')]] : [['find', 'search', 'Найти клиента', () => p.onPick('find')]]) as [string, IconName, string, () => void][],
    ...(p.canEdit ? [['new', 'plus', 'Новая рассрочка', p.onNew]] : []) as [string, IconName, string, () => void][],
    ['remind', 'bell', 'Напомнить', () => p.onPick('remind')],
    ['reports', 'chart', 'Отчёты', p.onReports],
  ];
  return (
    <>
      <header className="top">
        <Mark s={32} /><p><b>{p.title}</b><small>{WEEKDAY[p.today.getDay()]}, {longDate(p.today)}</small></p>
        {p.clients.length > 0 && <button type="button" className="icb" onClick={() => p.onPick('find')} aria-label="Найти клиента"><Ic n="search" /></button>}
      </header>
      <main id="clients_list">
        <Notes />
        {!p.clients.length ? <EmptyPhone onNew={p.canEdit ? p.onNew : undefined} onHelp={p.onHelp} /> : <>
          <section className="blue day" style={{ '--lit': (all ? taken / all : 0).toFixed(2) } as React.CSSProperties} aria-label="Сегодня">
            <StackView d={s} />
            <h1 className="lab">Осталось собрать сегодня</h1>
            <p className={left >= 1e6 ? 'big seven' : 'big'}>{som(left)}<i> сом</i></p>
            <p className="pale">{dayText(waiting.length, got)}</p>
            <p className="shelf"><OkDot /><span>Принято <b>{som(taken)}</b><i> из {som(all)}</i></span></p>
          </section>
          <div className="quick">{quick.map(([k, icon, t, go], i) => <button type="button" key={k} id={`quick_${k}`} className={i ? '' : 'main'} onClick={go}><Ic n={icon} s={26} /><span>{t}</span></button>)}</div>
          {GROUPS.map(([k, title, more]) => {
            const list = groups[k], most = k === 'today' ? 12 : 5;
            return list.length > 0 && (
              <section className="grp" key={k} id={`home_${k}`}>
                <GroupHead k={k} title={title} list={list} />
                <ul>{list.slice(0, most).map((x) => <Row key={x.c.id} p={x} today={p.today} shop={p.shopOf?.(x.c)} onOpen={() => p.onPerson(x.c)} />)}</ul>
                {list.length > most && <button type="button" className="lnk allh" onClick={() => p.onAll(k)}>{more}, {people(list.length)}</button>}
              </section>
            );
          })}
          {!groups.late.length && !groups.today.length && !groups.week.length && (
            <p className="tx">Ни просрочки, ни платежей в ближайшие семь дней.</p>
          )}
        </>}
      </main>
    </>
  );
}

export function HomeWide(p: HomeProps) {
  const { groups, month, got, taken, left } = useHome(p), waiting = groups.today.filter((x) => !x.done).length;
  const [term, setTerm] = useState('');
  const open = p.clients.filter((c) => c.totalRemaining > 0), debt = open.reduce((s, c) => s + c.totalRemaining, 0);
  if (!p.clients.length) return <EmptyWide onNew={p.canEdit ? p.onNew : undefined} onHelp={p.onHelp} />;
  return (
    <main className="mc" id="clients_list">
      <Notes />
      <header className="dh">
        <div className="now">
          <h1 className="lab">Осталось собрать сегодня</h1>
          <p className="big">{som(left)}<i> сом</i></p>
          <p className="got"><OkDot /><span>Принято <b>{som(taken)}</b><i> из {som(taken + left)} сом</i>{!waiting && <i>. {dayText(0, got)}</i>}</span></p>
        </div>
        <section className="mon"><MonthHead today={p.today} taken={month} /><Bars today={p.today} taken={month} tip /></section>
      </header>
      <div className="find">
        <form onSubmit={(e) => { e.preventDefault(); p.onSearch(term); }}>
          <label className="srch"><Ic n="search" s={20} /><span className="sr">Найти клиента</span><input id="home_search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Имя, телефон или IMEI" enterKeyHint="search" /></label>
        </form>
        <p>Всего должны <b>{som(debt)}</b> сом, {count(open.length, 'договор', 'договора', 'договоров')}</p>
      </div>
      <PeopleTable {...p} groups={term.trim() ? { late: [], today: [], week: [] } : groups} found={term.trim() ? p.clients.filter((c) => matches(c, term)) : undefined} />
    </main>
  );
}

function PeopleTable({ groups, found, today, selected, shopOf, onPerson, onAll }: HomeProps & { groups: Record<GroupKey, Person[]>; found?: ClientInstallment[] }) {
  const line = (x: Person) => {
    const { c } = x, s = contractStatus(c, today), sel = selected === c.id, due = nextDate(c);
    return (
      <tr key={c.id} className={sel ? 'sel' : ''}>
        <td><button type="button" id={`client_card_${c.id}`} aria-pressed={sel} onClick={() => onPerson(c)}>{fullName(c)}<small className="m2">{c.phoneModel}</small></button></td>
        <td className="c2 mut">{c.phoneModel}{shopOf && <>, {shopOf(c)}</>}</td>
        <td>{x.done ? 'сегодня' : !c.totalRemaining ? 'закрыт' : s.overdueCount ? <><b className="red">{daysWord(s.daysOverdue)}</b>{s.overdueCount > 1 && <small className="x">{pays(s.overdueCount)}</small>}</> : due.toDateString() === today.toDateString() ? 'сегодня' : shortDate(due)}</td>
        <td><span className="mp"><Mini c={c} today={today} size={0.86} settled={!!x.done} />{paidCount(c)} из {c.payments.length}</span></td>
        <td className="num c5">{som(c.totalRemaining)}</td>
        <td className="num"><b>{x.done ? <><OkDot /><span className="okt">{som(x.done)}</span></> : som(x.owed)}</b></td>
      </tr>
    );
  };
  const head = (title: string, list: Person[], red?: boolean) => (
    <tr className="gh"><th colSpan={3} scope="rowgroup"><span className={red ? 'red' : ''}>{title}</span> <small>{people(list.length)}</small></th><td className="c2" /><td className="c5" /><td className="num">{som(stillOwed(list))}</td></tr>
  );
  const asPerson = (c: ClientInstallment): Person => ({ c, owed: c.totalRemaining ? owedNow(c, today) : 0 });
  if (found && !found.length) return <p className="tx" role="status">Никого не нашли. Попробуйте часть фамилии или последние цифры телефона.</p>;
  if (!found && !groups.late.length && !groups.today.length && !groups.week.length) return <p className="tx">Ни просрочки, ни платежей в ближайшие семь дней.</p>;
  return (
    <table className="tbl ppl">
      <thead><tr><th>Клиент</th><th className="c2">Телефон</th><th>Срок</th><th>Оплачено</th><th className="num c5">Осталось, сом</th><th className="num">Принять, сом</th></tr></thead>
      {found ? <tbody>{head('Нашлось', found.map(asPerson))}{found.slice(0, 50).map((c) => line(asPerson(c)))}</tbody>
        : GROUPS.map(([k, title, more]) => {
          const list = groups[k], most = k === 'today' ? 20 : 6;
          return list.length > 0 && (
            <tbody key={k} id={`home_${k}`}>
              {head(title, list, k === 'late')}
              {list.slice(0, most).map(line)}
              {list.length > most && <tr className="gm"><td colSpan={6}><button type="button" className="lnk" onClick={() => onAll(k)}>{more}, {people(list.length)}</button></td></tr>}
            </tbody>
          );
        })}
    </table>
  );
}

// Who pays, who to remind, or simply find a client
export function Picker({ kind, clients, today, shopOf, onPerson, onClose }: {
  kind: 'pay' | 'remind' | 'find'; clients: ClientInstallment[]; today: Date; shopOf?: HomeProps['shopOf']; onPerson: (c: ClientInstallment) => void; onClose: () => void;
}) {
  const [term, setTerm] = useState('');
  const groups = useMemo(() => homeGroups(clients, today), [clients]);
  const q = term.trim();
  const found = q ? clients.filter((c) => (kind === 'find' || c.totalRemaining > 0) && matches(c, q)) : [];
  const title = { pay: 'Кто платит', remind: 'Кому напомнить', find: 'Найти клиента' }[kind];
  const row = (x: Person) => {
    const phone = kind === 'remind' ? phonesOf(x.c.phone).find((t) => waNumber(t)) : undefined;
    return <Row key={x.c.id} p={x} today={today} shop={shopOf?.(x.c)} href={phone && waLink(phone, reminderText(x.c, today))} onOpen={() => (phone ? onClose() : onPerson(x.c))} />;
  };
  const shown = GROUPS.filter(([k]) => (kind === 'remind' ? k !== 'week' : true) && groups[k].length);
  return (
    <Sheet label={title} onClose={onClose} className="tall">
      <SheetHead title={title} onClose={onClose} />
      <label className="srch"><Ic n="search" s={20} /><span className="sr">Найти клиента</span><input id="pick_search" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Имя, телефон или IMEI" enterKeyHint="search" autoFocus={kind === 'find'} /></label>
      {kind === 'remind' && <p className="mut hint">Откроется WhatsApp с готовым текстом, отправите вы сами.</p>}
      <div className="scr">
        {q ? (found.length
          ? <section className="grp"><header><h2>Нашлось</h2><span>{people(found.length)}</span></header><ul>{found.slice(0, 40).map((c) => row({ c, owed: c.totalRemaining ? owedNow(c, today) : 0 }))}</ul></section>
          : <p className="tx" role="status">Никого не нашли. Попробуйте часть фамилии или последние цифры телефона.</p>)
          : shown.length ? shown.map(([k, t]) => <section className="grp" key={k}><GroupHead k={k} title={t} list={groups[k]} /><ul>{groups[k].slice(0, 40).map(row)}</ul></section>)
            : <p className="tx">Сейчас по графику никто не платит. Найдите клиента по имени или телефону.</p>}
      </div>
    </Sheet>
  );
}
