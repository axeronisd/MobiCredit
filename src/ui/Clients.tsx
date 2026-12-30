import React, { Fragment, useEffect, useRef } from 'react';
import type { ClientInstallment } from '../types';
import { contractStatus, contractTotal, fmt, parseDot } from '../report';
import { dueWithin, SORT_LABEL, type SortMode } from '../contract';
import { owedNow, paidCount } from '../plan';
import { wholeTime, type Period } from '../period';
import { Page, WidePage } from './Shell';
import { Bare, Ic, Mini, Sheet, SheetHead } from './parts';
import { PeriodFields, periodText } from './Period';
import { NoteLine } from './Remind';
import { daysWord, deals, fullName, pays, shortDate, som } from './words';

export type StatusTab = 'all' | 'overdue' | 'today' | 'week' | 'active' | 'closed';
export const STATUS: Record<StatusTab, string> = { all: 'Все', overdue: 'Просрочка', today: 'Сегодня', week: '7 дней', active: 'Активные', closed: 'Закрытые' };

export const PAGE = 30; // a long list is drawn in parts: sixty rows with stacks take half a second on a weak phone

export interface ClientsProps {
  list: ClientInstallment[]; // found and in order
  counts: Record<StatusTab, number>;
  tab: StatusTab;
  term: string;
  sort: SortMode;
  period: Period;
  shown: number; // how many rows are drawn: kept outside, so that the way back from a contract leads to the same place
  today: Date;
  signedOn: (c: ClientInstallment) => Date;
  shopOf?: (c: ClientInstallment) => string | undefined; // only for the admin outside a shop
  selected?: string; // on a computer the contract on the right
  onTab: (t: StatusTab) => void;
  onTerm: (v: string) => void;
  onSort: (m: SortMode) => void;
  onOrder: () => void;
  onReset: () => void;
  onMore: () => void;
  onPerson: (c: ClientInstallment) => void;
}

const nextDate = (c: ClientInstallment) => c.payments.find((p) => p.status === 'pending')?.date;
function Term({ c, today }: { c: ClientInstallment; today: Date }) {
  const s = contractStatus(c, today), next = nextDate(c);
  if (!c.totalRemaining || !next) return <>закрыта</>;
  if (s.overdueCount) return <b className="red">{daysWord(s.daysOverdue)}</b>;
  return <>{next === fmt(today) ? 'сегодня' : shortDate(parseDot(next))}</>;
}

const Search = ({ term, onTerm }: ClientsProps) => (
  <label className="srch"><Ic n="search" s={20} /><span className="sr">Найти клиента</span>
    <input id="search_clients" type="search" enterKeyHint="search" autoComplete="off" value={term} onChange={(e) => onTerm(e.target.value)} placeholder="Имя, телефон, IMEI или ИНН" />
  </label>
);

function Chips({ tab, counts, onTab }: ClientsProps) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [tab]);
  return (
    <div className="chips" role="group" aria-label="Какие договоры" ref={box}>
      {(Object.keys(STATUS) as StatusTab[]).map((k) => <button type="button" key={k} id={`tab_${k}`} className="pill" aria-pressed={k === tab} onClick={() => onTab(k)}>{STATUS[k]} <b>{counts[k]}</b></button>)}
    </div>
  );
}

// Four orders in sight; the second press on the same one turns the list over
const SORTS: [SortMode, SortMode][] = [['next', 'far'], ['remaining', 'least'], ['name', 'back'], ['new', 'old']];
const SHORT: Partial<Record<SortMode, string>> = { next: 'Срок', remaining: 'Остаток', name: 'Фамилия', new: 'Новые', old: 'Старые' };
const turned = (sort: SortMode, k: SortMode) => { const pair = SORTS.find((x) => x[0] === k)!; return pair[+(sort === k)]; };
const SortBar = ({ sort, onSort }: ClientsProps) => (
  <div className="sorts" role="group" aria-label="Порядок списка">
    {SORTS.map(([k, back]) => {
      const on = sort === k || sort === back;
      return <button type="button" key={k} id={`sort_${k}`} aria-pressed={on} aria-label={on ? `${SORT_LABEL[sort]}, перевернуть` : SORT_LABEL[k]} className={sort === back ? 'up' : ''} onClick={() => onSort(turned(sort, k))}>{(sort === back && SHORT[back]) || SHORT[k]}{on && <Ic n="down" s={16} />}</button>;
    })}
  </div>
);
const PeriodButton = ({ period, onOrder }: ClientsProps) => (
  <button type="button" className="lnk srt" id="select_sort" onClick={onOrder}><Ic n="cal" s={20} /><span>{wholeTime(period) ? 'Дата договора' : periodText(period)}</span></button>
);

// By the date of payment the list falls into parts by itself: who is late, who pays today, this week, later
const partOf = (c: ClientInstallment, today: Date) => (!c.totalRemaining ? 'Закрытые' : contractStatus(c, today).overdueCount ? 'Просрочка' : dueWithin(c, today, 1).count ? 'Сегодня' : dueWithin(c, today, 7).count ? 'Ближайшие 7 дней' : 'Позже');
function partsOf({ list, sort, today }: ClientsProps) {
  const size = new Map<string, number>(), first = new Map<string, string>();
  if (sort === 'next' || sort === 'far') for (const c of list) { const k = partOf(c, today); if (!size.has(k)) first.set(c.id, k); size.set(k, (size.get(k) ?? 0) + 1); }
  return size.size > 1 ? { size, first } : null; // one part needs no heading
}

function Nobody({ term, tab, period, onReset }: ClientsProps) {
  const when = wholeTime(period) ? '' : ` ${periodText(period).toLowerCase()}`;
  return (
    <div className="nob" id="clients_empty">
      <Bare />
      <h2>Никого не найдено</h2>
      <p>{term.trim()
        ? `«${term.trim()}» нет ${tab === 'all' ? 'среди договоров' : `во вкладке «${STATUS[tab]}»`}${when}. Ищем по фамилии, имени, модели, IMEI, ИНН и телефону.`
        : `Во вкладке «${STATUS[tab]}»${when} договоров нет.`}</p>
      <button type="button" className="btn" id="btn_reset_filters" onClick={onReset}>Сбросить</button>
    </div>
  );
}

// The next rows are drawn, and the focus goes to the first of them
function MoreRows({ list, shown, onMore }: ClientsProps) {
  const from = useRef(0);
  useEffect(() => { if (from.current) document.getElementById(`client_card_${list[from.current]?.id}`)?.focus({ preventScroll: true }); from.current = 0; }, [shown]);
  if (list.length <= shown) return null;
  return <button type="button" className="lnk all" id="btn_show_more" onClick={() => { from.current = shown; onMore(); }}>Показать ещё {Math.min(PAGE, list.length - shown)}</button>;
}
const Live = ({ list }: ClientsProps) => <p className="sr" role="status">{list.length ? deals(list.length) : 'Никого не найдено'}</p>;

export function ClientsPhone(p: ClientsProps) {
  const { list, today, tab, shopOf } = p, parts = partsOf(p);
  return (
    <Page title="Клиенты" cls="clsp" right={<PeriodButton {...p} />}>
      <Search {...p} />
      <Chips {...p} />
      <SortBar {...p} />
      <Live {...p} />
      <div id="clients_list">
        {!list.length ? <Nobody {...p} /> : (
          <>
            <p className="cols2"><span>{SORT_LABEL[p.sort]}</span><span>{tab === 'closed' ? 'сумма' : 'осталось'}, сом</span></p>
            <ul className="grp">
              {list.slice(0, p.shown).map((c) => {
                const part = parts?.first.get(c.id);
                return (
                  <Fragment key={c.id}>
                    {part && <li className="part"><h2>{part}</h2> <span>{parts!.size.get(part)}</span></li>}
                    <li>
                      <button type="button" className="row" id={`client_card_${c.id}`} onClick={() => p.onPerson(c)}>
                        <Mini c={c} today={today} size={1.12} />
                        <span className="who"><b>{fullName(c)}</b><small><Term c={c} today={today} />{c.totalRemaining > 0 && <>, платёж {som(owedNow(c, today))}</>}</small><small className="cut1">{shopOf ? shopOf(c) : c.phoneModel}</small><NoteLine c={c} show="both" /></span>
                        <span className="amt">{som(tab === 'closed' ? contractTotal(c) : c.totalRemaining)}</span>
                      </button>
                    </li>
                  </Fragment>
                );
              })}
            </ul>
            <MoreRows {...p} />
          </>
        )}
      </div>
    </Page>
  );
}

export function ClientsWide(p: ClientsProps) {
  const { list, today, tab, sort, shopOf } = p, parts = partsOf(p);
  const head = (k: SortMode, title: string, up: boolean, cls = '') => {
    const back = SORTS.find((x) => x[0] === k)![1], on = sort === k || sort === back;
    return <th className={cls} aria-sort={on ? (up === (sort === k) ? 'ascending' : 'descending') : undefined}><button type="button" className={sort === back ? 'up' : ''} onClick={() => p.onSort(turned(sort, k))}>{title}{on && <Ic n="down" s={16} />}</button></th>;
  };
  return (
    <WidePage title="Клиенты" right={<><Search {...p} /><PeriodButton {...p} /></>}>
      <Chips {...p} />
      <div className="nsort"><SortBar {...p} /></div>
      <Live {...p} />
      <div id="clients_list">
        {!list.length ? <Nobody {...p} /> : (
          <>
            <table className="tbl ct">
              <thead>
                <tr>
                  {head('name', 'Клиент', true)}<th className="c2">{shopOf ? 'Магазин' : 'Телефон'}</th>{head('new', 'Договор от', false, 'c2')}{head('next', 'Срок', true)}<th>Оплачено</th>
                  {tab === 'closed' ? <th className="num">Сумма, сом</th> : head('remaining', 'Осталось, сом', false, 'num')}
                </tr>
              </thead>
              <tbody>
                {list.slice(0, p.shown).map((c) => {
                  const sel = p.selected === c.id, late = contractStatus(c, today).overdueCount, what = shopOf ? shopOf(c) : c.phoneModel, part = parts?.first.get(c.id);
                  return (
                    <Fragment key={c.id}>
                    {part && <tr className="gh"><th colSpan={6} scope="rowgroup">{part} <small>{parts!.size.get(part)}</small></th></tr>}
                    <tr className={sel ? 'sel' : ''}>
                      <td><button type="button" id={`client_card_${c.id}`} aria-pressed={sel} onClick={() => p.onPerson(c)}>{fullName(c)}<small className="m2">{what}<NoteLine c={c} show="deals" /></small><NoteLine c={c} /></button></td>
                      <td className="c2 mut">{what}<NoteLine c={c} show="deals" /></td>
                      <td className="c2 mut">{fmt(p.signedOn(c))}</td>
                      <td><Term c={c} today={today} />{late > 1 && <small className="x">{pays(late)}</small>}</td>
                      <td><span className="mp"><Mini c={c} today={today} size={0.86} />{paidCount(c)} из {c.payments.length}</span></td>
                      <td className="num"><b>{som(tab === 'closed' ? contractTotal(c) : c.totalRemaining)}</b></td>
                    </tr>
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
            <MoreRows {...p} />
          </>
        )}
      </div>
    </WidePage>
  );
}

// The period works at once: the button only says what will be seen and closes the window
export function OrderSheet({ period, count, onPeriod, onClose }: { period: Period; count: number; onPeriod: (p: Period) => void; onClose: () => void }) {
  return (
    <Sheet label="Дата договора" className="form" onClose={onClose}>
      <SheetHead title="Дата договора" sub="Какие договоры показать в списке" onClose={onClose} />
      <PeriodFields period={period} label="Дата договора" onPeriod={onPeriod} />
      <button type="button" className="btn xl" id="btn_order_done" onClick={onClose}>Показать {deals(count)}</button>
    </Sheet>
  );
}
