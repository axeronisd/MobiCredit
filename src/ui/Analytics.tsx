import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ClientInstallment } from '../types';
import { countsOf, marginOf, moneyOf, shares, type Money } from '../analytics';
import { wholeTime, type Period } from '../period';
import { Chart, type Col } from './Cash';
import { Page, WidePage } from './Shell';
import { Files, type ReportsProps } from './Reports';
import { WholeCard, WholeSlab } from './Shares';
import { PeriodSheet, periodText } from './Period';
import { Bare, Ic, Sheet, SheetHead } from './parts';
import { daysWord, deals, longDate, MONTH, MONTH_IN, NB, shortDate, som, spanText, WD } from './words';

export interface AnalyticsProps extends Omit<ReportsProps, 'cashier' | 'onCheck'> {
  signedOn: (c: ClientInstallment) => Date;
  shopOf?: (c: ClientInstallment) => string; // the admin before he has entered one of the shops
}

const CHIPS: Record<Period['type'], string> = { week: 'Неделя', month: 'Месяц', year: 'Год', all: 'Всё время', custom: 'Свои даты' };
function Chips({ period, onPick }: { period: Period; onPick: (t: Period['type']) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [period.type]);
  return (
    <div className="chips" role="group" aria-label="Период" ref={box}>
      {(Object.keys(CHIPS) as Period['type'][]).map((k) => <button type="button" key={k} id={`period_${k}`} className="pill" aria-pressed={k === period.type} onClick={() => onPick(k)}>{CHIPS[k]}</button>)}
    </div>
  );
}

const M3 = (d: Date) => MONTH[d.getMonth()].slice(0, 3).toLowerCase();
function column(m: Money, i: number, today: Date): Col {
  const { date, sum } = m.cols[i], n = m.cols.length, back = n - 1 - i, year = date.getFullYear() === today.getFullYear() ? '' : `${NB}${date.getFullYear()}`;
  const under = m.byDay ? (n <= 8 ? `${WD[date.getDay()]} ${date.getDate()}` : back % 7 ? '' : String(date.getDate())) : back % (n > 24 ? 6 : n > 12 ? 2 : 1) ? '' : M3(date);
  const name = m.byDay ? `${shortDate(date)}, ${WD[date.getDay()]}` : `${MONTH[date.getMonth()].toLowerCase()}${year}`;
  return { sum, under, tip: name, say: `${m.byDay ? longDate(date) : name}, ${som(sum)} сом` };
}

const LENGTH = { week: '7 дней', month: '30 дней', year: 'год', all: '', custom: '' };
function versus(m: Money, period: Period) {
  if (m.prev === undefined) return '';
  const long = LENGTH[period.type] || daysWord(m.days);
  if (m.prev === null) return m.began ? `Сравнить не с чем: первые платежи записаны в ${MONTH_IN[m.began.getMonth()]} ${m.began.getFullYear()} года.` : '';
  const more = m.got - m.prev;
  return more ? `На ${som(Math.abs(more))} сом ${more > 0 ? 'больше' : 'меньше'}, чем за ${long} до этого.` : `Столько же, сколько за ${long} до этого.`;
}

function Taken({ m, period, today, wide, children }: { m: Money; period: Period; today: Date; wide: boolean; children?: React.ReactNode }) {
  const n = m.cols.length, [on, setOn] = useState(n - 1), at = Math.min(on, n - 1);
  useEffect(() => setOn(n - 1), [m.from.getTime(), m.to.getTime(), m.byDay, n]);
  const cols = useMemo(() => m.cols.map((_, i) => column(m, i, today)), [m]), than = versus(m, period);
  const sum = <p className="big gt" id="taken_sum">{som(m.got)}<i> сом</i></p>;
  const said = than && <p className="mut vs">{than}</p>;
  const old = m.unknown > 0 && <p className="mut vs" id="taken_unknown">{m.began
    ? `Ещё ${som(m.unknown)} сом внесено до ${longDate(m.began)}${NB}${m.began.getFullYear()} года, когда дни платежей не записывали.`
    : `Ещё ${som(m.unknown)} сом внесено раньше, когда дни платежей не записывали.`}</p>;
  const chart = <Chart cols={cols} on={at} label={m.byDay ? 'День' : 'Месяц'} cls={`an ${n > 40 ? 'fine' : n < 9 ? 'few' : ''}`} tip scale={wide} onPick={setOn} />;
  return wide
    ? <section className="mon tall" aria-label="Принято"><p className="lab">Принято</p>{sum}{said}{old}{chart}</section>
    : <section className="grp mon" aria-label="Принято"><header><h2>Принято</h2></header>{sum}{said}{old}{chart}{children}</section>;
}

function Plan({ m }: { m: Money }) {
  const miss = m.late + m.today, plan = m.got + miss, v = plan ? Math.floor((m.got / plan) * 100) : 100;
  const why = m.late && m.today ? `: ${som(m.late)} просрочено, ${som(m.today)} ждём сегодня` : m.late ? ', всё просрочено' : ', срок сегодня';
  return (
    <div className="goal" id="plan_fact">
      <p><b>{som(m.got)}</b><i> из {som(plan)} сом по графику</i></p>
      <div className="track" style={{ '--v': `${v}%` } as React.CSSProperties}><span /><b>{v}%</b></div>
      <p className="mut">{miss ? `Не заплатили ${som(miss)} сом${why}` : 'Все платежи этого времени получены'}</p>
    </div>
  );
}

export function Analytics(p: AnalyticsProps) {
  const { clients, book, range, period, today, wide, shopOf } = p, day = today.toDateString();
  const [open, setOpen] = useState<'period' | 'files' | null>(null);
  const m = useMemo(() => moneyOf(clients, range, today, p.signedOn), [clients, range, day]);
  const who = useMemo(() => shares(m.taken, (t) => (shopOf ? shopOf(t.c) : t.e.by || 'без логина')), [m, shopOf]);
  const margin = useMemo(() => marginOf(book), [book]), n = countsOf(book), whole = wholeTime(period);
  const empty = !m.got && !n.all && !m.late && !m.today, span = spanText({ from: range.from ?? m.from, to: range.to ?? m.to }, today);
  const pick = (type: Period['type']) => { p.onPeriod({ ...period, type }); if (type === 'custom') setOpen('period'); };

  const chips = <Chips period={period} onPick={pick} />;
  const none = (
    <div className="nob" id="analytics_empty">
      <Bare />
      <h2>{whole ? 'Пока ничего не было' : 'За это время ничего не было'}</h2>
      <p>{whole ? 'Здесь появятся платежи и наценка, как только будет первый договор.' : `Ни платежей, ни новых договоров ${span}.`}</p>
      {!whole && <button type="button" className="btn" id="btn_whole_time" onClick={() => pick('all')}>Показать за всё время</button>}
    </div>
  );
  const profit = {
    label: 'Наценка', note: `по ${n.all}${NB}${n.all % 10 === 1 && n.all % 100 !== 11 ? 'договору' : 'договорам'} за ${whole ? 'всё' : 'это'} время`, total: margin.total, lit: margin.total ? margin.earned / margin.total : 0,
    parts: [{ name: 'Заработано', value: margin.earned, state: margin.earned ? 'paid' as const : 'wait' as const }, { name: 'Ждём', value: margin.expected, state: 'wait' as const }],
  };
  const most = Math.max(1, who[0]?.[1] ?? 0);
  const byWhom = (
    <section className="grp" id="taken_by">
      <header><h2>{shopOf ? 'По магазинам' : 'Кто принял'}</h2></header>
      {who.length ? <ul className="wh">{who.map(([name, sum]) => <li key={name}><span>{name}</span><b>{som(sum)}</b><i style={{ '--v': `${((sum / most) * 100).toFixed(1)}%` } as React.CSSProperties} /></li>)}</ul> : <p className="mut none">Платежей не было.</p>}
    </section>
  );
  const signed = (
    <section className="grp" id="contracts_facts">
      <header><h2>{whole ? 'Все договоры' : 'Договоры за это время'}</h2></header>
      {n.all ? (
        <>
          <dl className="nums"><div><dt>Договоров</dt><dd>{n.all}</dd></div><div><dt>Активных</dt><dd>{n.open}</dd></div><div><dt>Закрытых</dt><dd>{n.closed}</dd></div></dl>
          <p className="debt"><span>Остаток долга</span><b>{som(n.left)} сом</b></p>
        </>
      ) : <p className="mut none">Новых договоров не было.</p>}
    </section>
  );
  const excel = (cls: string) => <button type="button" className={cls} id="btn_files" onClick={() => setOpen('files')}><Ic n="file" s={22} /><span>Скачать для Excel</span></button>;
  const taken = { m, period, today, wide };
  return (
    <>
      {wide ? (
        <>
          <WidePage title="Аналитика" id="analytics_view" right={!empty && excel('lnk srt')}>
            <div className="and">
              <div className="abar">{chips}<p className="mut">{span}</p></div>
              {empty ? none : <><Taken {...taken} /><div className="acol"><section className="grp"><header><h2>План и факт</h2></header><Plan m={m} /></section>{byWhom}</div>{signed}</>}
            </div>
          </WidePage>
          {!empty && <WholeSlab {...profit} foot="Заработано считается по внесённым платежам, закрытый договор даёт всю наценку." />}
        </>
      ) : (
        <Page title="Аналитика" id="analytics_view" cls="anp" onBack={p.onBack}>
          {chips}
          <p className="mut per">{span}</p>
          {empty ? none : <>{n.all > 0 && <WholeCard {...profit} />}<Taken {...taken}><Plan m={m} /></Taken>{byWhom}{signed}{excel('btn soft xl')}</>}
        </Page>
      )}
      {open === 'period' && <PeriodSheet period={period} count={n.all} onPeriod={p.onPeriod} onClose={() => setOpen(null)} />}
      {open === 'files' && <Sheet label="Скачать для Excel" className="form" onClose={() => setOpen(null)}><SheetHead title="Скачать для Excel" sub={periodText(period)} onClose={() => setOpen(null)} /><Files {...p} /></Sheet>}
    </>
  );
}
