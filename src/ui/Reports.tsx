import React, { useMemo, useState } from 'react';
import type { ClientInstallment } from '../types';
import { contractStatus } from '../report';
import { countsOf, writtenIn } from '../analytics';
import { wholeTime, type Period, type Range } from '../period';
import { Page, WidePage } from './Shell';
import { WholeCard, WholeSlab } from './Shares';
import { PeriodSheet, periodText } from './Period';
import { Ic, Note, OkDot } from './parts';
import { deals, NB, pays, som } from './words';

export type Report = 'contracts' | 'debtors' | 'schedule' | 'payments';
export interface ReportsProps {
  clients: ClientInstallment[]; // the whole shop: payments are taken by their own day
  book: ClientInstallment[]; // contracts signed in the period
  range: Range;
  period: Period;
  today: Date;
  wide: boolean;
  cashier: boolean;
  onPeriod: (p: Period) => void;
  onFile: (r: Report) => void;
  onCheck?: () => { all: number; bad: number }; // only for those who can put a contract right
  onBack: () => void;
}

export function Files({ clients, book, range, period, today, onFile }: Pick<ReportsProps, 'clients' | 'book' | 'range' | 'period' | 'today' | 'onFile'>) {
  const debtors = useMemo(() => book.filter((c) => contractStatus(c, today).overdueCount > 0).length, [book, today.toDateString()]);
  const files: [Report, string, string, string][] = [
    ['contracts', 'Все договоры', 'клиент, телефон, сумма, оплачено, остаток', deals(book.length)],
    ['debtors', 'Должники', 'только договоры с просрочкой: сколько сом и дней', deals(debtors)],
    ['schedule', 'График платежей', 'каждый платёж: дата, сумма, оплачен или ждём', pays(book.reduce((s, c) => s + c.payments.length, 0))],
    ['payments', 'Принятые платежи', 'когда, сколько и кто принял, с отменёнными', pays(writtenIn(clients, range))],
  ];
  return (
    <>
      <ul className="files" id="legal_reports">{files.map(([k, t, about, n]) => <li key={k}><button type="button" id={`btn_report_${k}`} onClick={() => onFile(k)}><span><b>{t}</b><small>{about}</small></span><i>{n}</i><Ic n="file" s={22} /></button></li>)}</ul>
      {!wholeTime(period) && <p className="mut sm nin">Договоры и график берём по дню оформления, принятые платежи по дню приёма.</p>}
    </>
  );
}

function Check({ onCheck }: { onCheck: NonNullable<ReportsProps['onCheck']> }) {
  const [was, setWas] = useState<{ all: number; bad: number } | null>(null);
  return (
    <div className="chk">
      <p>Сверяет остаток каждого договора с графиком и историей платежей. Берёт все договоры, период не важен.</p>
      <div role="status" id="check_result">{was && (was.bad
        ? <Note><>Проверено договоров: {was.all}. <b>Не сходится: {was.bad}.</b> Список скачан файлом, сайт ничего не менял.</></Note>
        : <p className="res"><OkDot /><span>Проверено договоров: {was.all}. Остатки сходятся с графиком и историей платежей.</span></p>)}</div>
      <button type="button" className="btn soft" id="btn_check_balances" onClick={() => setWas(onCheck())}>{was ? 'Проверить ещё раз' : 'Проверить остатки'}</button>
    </div>
  );
}

export function Reports(p: ReportsProps) {
  const { book, period, wide, cashier } = p, [choosing, setChoosing] = useState(false), n = countsOf(book);
  const whole = {
    label: 'Попадёт в файлы', total: n.all, word: deals(n.all).split(NB)[1], lit: n.all ? n.closed / n.all : 0,
    parts: [{ name: 'Закрытые', value: n.closed, state: n.closed ? 'paid' as const : 'wait' as const }, { name: 'Активные', value: n.open, state: 'wait' as const }],
  };
  const when = <button type="button" className="lnk srt" id="btn_period" onClick={() => setChoosing(true)}><Ic n="cal" s={20} /><span>{periodText(period)}</span></button>;
  const body = (
    <>
      <section className="grp"><header><h2>Скачать для Excel</h2></header><Files {...p} /></section>
      {/* The analytics are closed for the cashier, so the debt stands here */}
      {cashier && <p className="debt"><span>Остаток долга</span><b>{som(n.left)} сом</b></p>}
      {p.onCheck && <section className="grp"><header><h2>Проверка остатков</h2></header><Check onCheck={p.onCheck} /></section>}
    </>
  );
  return (
    <>
      {wide
        ? <><WidePage title="Отчёты" id="reports_view" right={when}>{body}</WidePage><WholeSlab {...whole} foot={`Период один и тот же для клиентов${cashier ? '' : ', аналитики'} и файлов.`} /></>
        : <Page title="Отчёты" id="reports_view" onBack={p.onBack}>{when}<WholeCard {...whole} />{body}</Page>}
      {choosing && <PeriodSheet period={period} count={n.all} onPeriod={p.onPeriod} onClose={() => setChoosing(false)} />}
    </>
  );
}
