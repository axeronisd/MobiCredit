import React, { useEffect, useRef } from 'react';
import type { ClientInstallment } from '../types';
import { contractStatus, contractTotal, fmt, parseDot } from '../report';
import { SORT_LABEL, type SortMode } from '../contract';
import { paidCount } from '../plan';
import { fullName } from './Contract';
import { Page, WidePage } from './Shell';
import { Bare, Field, Ic, Mini, Options, Sheet, SheetHead } from './parts';
import { daysWord, deals, NB, pays, shortDate, som } from './words';

export type StatusTab = 'all' | 'overdue' | 'today' | 'week' | 'active' | 'closed';
export const STATUS: Record<StatusTab, string> = { all: 'Все', overdue: 'Просрочка', today: 'Сегодня', week: '7 дней', active: 'Активные', closed: 'Закрытые' };

export interface Period { type: 'all' | 'week' | 'month' | 'year' | 'custom'; from: string; to: string }
const PERIOD: Record<Period['type'], string> = { all: 'За всё время', week: 'За неделю', month: 'За месяц', year: 'За год', custom: 'Свои даты' };
const dot = (iso: string) => iso.split('-').reverse().join('.');
const periodText = (p: Period) => (p.type !== 'custom' ? PERIOD[p.type].toLowerCase() : [p.from && `с${NB}${dot(p.from)}`, p.to && `по${NB}${dot(p.to)}`].filter(Boolean).join(' '));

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

const OrderButton = ({ sort, period, onOrder }: ClientsProps) => (
  <button type="button" className="lnk srt" id="select_sort" onClick={onOrder}><Ic n="sort" s={20} /><span>{SORT_LABEL[sort]}{period.type !== 'all' && periodText(period) && `, ${periodText(period)}`}</span></button>
);

function Nobody({ term, tab, period, onReset }: ClientsProps) {
  const when = period.type === 'all' ? '' : ` ${periodText(period)}`;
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
  const { list, today, tab, shopOf } = p;
  return (
    <Page title="Клиенты">
      <Search {...p} />
      <Chips {...p} />
      <OrderButton {...p} />
      <Live {...p} />
      <div id="clients_list">
        {!list.length ? <Nobody {...p} /> : (
          <>
            <p className="cols2"><span>{deals(list.length)}</span><span>{tab === 'closed' ? 'сумма договора' : 'осталось'}, сом</span></p>
            <ul className="grp">
              {list.slice(0, p.shown).map((c) => (
                <li key={c.id}>
                  <button type="button" className="row" id={`client_card_${c.id}`} onClick={() => p.onPerson(c)}>
                    <Mini c={c} today={today} size={1.12} />
                    <span className="who"><b>{fullName(c)}</b><small><Term c={c} today={today} />, {shopOf ? shopOf(c) : c.phoneModel}</small></span>
                    <span className="amt">{som(tab === 'closed' ? contractTotal(c) : c.totalRemaining)}</span>
                  </button>
                </li>
              ))}
            </ul>
            <MoreRows {...p} />
          </>
        )}
      </div>
    </Page>
  );
}

export function ClientsWide(p: ClientsProps) {
  const { list, today, tab, sort, shopOf } = p;
  const head = (k: SortMode, title: string, dir: 'ascending' | 'descending', cls = '') => (
    <th className={cls} aria-sort={sort === k ? dir : undefined}><button type="button" onClick={() => p.onSort(k)}>{title}{sort === k && <Ic n="down" s={16} />}</button></th>
  );
  return (
    <WidePage title="Клиенты" right={<><Search {...p} /><OrderButton {...p} /></>}>
      <Chips {...p} />
      <Live {...p} />
      <div id="clients_list">
        {!list.length ? <Nobody {...p} /> : (
          <>
            <table className="tbl ct">
              <thead>
                <tr>
                  {head('name', 'Клиент', 'ascending')}<th className="c2">{shopOf ? 'Магазин' : 'Телефон'}</th><th className="c2">Договор от</th>{head('next', 'Срок', 'ascending')}<th>Оплачено</th>
                  {tab === 'closed' ? <th className="num">Сумма, сом</th> : head('remaining', 'Осталось, сом', 'descending', 'num')}
                </tr>
              </thead>
              <tbody>
                {list.slice(0, p.shown).map((c) => {
                  const sel = p.selected === c.id, late = contractStatus(c, today).overdueCount, what = shopOf ? shopOf(c) : c.phoneModel;
                  return (
                    <tr key={c.id} className={sel ? 'sel' : ''}>
                      <td><button type="button" id={`client_card_${c.id}`} aria-pressed={sel} onClick={() => p.onPerson(c)}>{fullName(c)}<small className="m2">{what}</small></button></td>
                      <td className="c2 mut">{what}</td>
                      <td className="c2 mut">{fmt(p.signedOn(c))}</td>
                      <td><Term c={c} today={today} />{late > 1 && <small className="x">{pays(late)}</small>}</td>
                      <td><span className="mp"><Mini c={c} today={today} size={0.86} />{paidCount(c)} из {c.payments.length}</span></td>
                      <td className="num"><b>{som(tab === 'closed' ? contractTotal(c) : c.totalRemaining)}</b></td>
                    </tr>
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

// Order and period work at once: the button only says what will be seen and closes the window
export function OrderSheet({ sort, period, count, onSort, onPeriod, onClose }: {
  sort: SortMode; period: Period; count: number; onSort: (m: SortMode) => void; onPeriod: (p: Period) => void; onClose: () => void;
}) {
  return (
    <Sheet label="Порядок и период" className="form" onClose={onClose}>
      <SheetHead title="Порядок и период" onClose={onClose} />
      <h3>Порядок</h3>
      <Options name="sort" label="Порядок" map={SORT_LABEL} value={sort} onChange={onSort} />
      <h3>Период создания договора</h3>
      <Options name="period" label="Период создания договора" map={PERIOD} value={period.type} onChange={(type) => onPeriod({ ...period, type })} />
      {period.type === 'custom' && (
        <div className="twin">
          <Field id="period_from" label="С" type="date" value={period.from} onChange={(e) => onPeriod({ ...period, from: e.target.value })} />
          <Field id="period_to" label="По" type="date" value={period.to} onChange={(e) => onPeriod({ ...period, to: e.target.value })} />
        </div>
      )}
      <button type="button" className="btn xl" id="btn_order_done" onClick={onClose}>Показать {deals(count)}</button>
    </Sheet>
  );
}
