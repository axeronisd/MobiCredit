// The subscription: choose and pay through Finik, come back and wait for the answer, see until when the shop is open.
// The shop is opened only by the server, when Finik confirms the money. This page shows what the base says and never opens anything itself.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { collection, doc, getDoc, onSnapshot, query, where } from 'firebase/firestore';
import { api, ApiError } from '../account';
import { auth, db } from '../firebase';
import { afterPayment, day, monthsTo, today as bishkek, type Period, type Tenant, type Term } from '../term';
import { serverNow, type Ways } from '../ways';
import { BlueTop, Ic, Notes, OkDot } from './parts';
import { Labels, Pile, type Part } from './pile';
import { Page, WidePage } from './Shell';
import { count, daysWord, NB, som, time, waLink } from './words';
import './plan.css';

interface Bill { tenantId: string; period: Period; som: number; status: 'new' | 'paid' | 'wrong-sum'; got?: number; paidAt?: { toMillis(): number } }
export interface PlanProps {
  wide: boolean;
  tenant: Tenant;
  term: Term;
  ways: Ways | null;
  bill: string | null; // came back from Finik with this payment
  onForget: () => void; // the payment has been seen
  onBack: () => void;
  onHome: () => void;
  onSay: (text: string) => void;
}

const MONTHS: Record<Period, number> = { year: 12, month: 1 }, WORD: Record<Period, string> = { year: 'год', month: 'месяц' };
const months = (n: number) => count(n, 'месяц', 'месяца', 'месяцев');
const WAIT = 40_000; // Finik usually confirms in seconds
const HAD = 'mc-had'; // what was left before the payment: the page is loaded anew after Finik
const had = (): Part | null => { try { return JSON.parse(sessionStorage.getItem(HAD) ?? 'null'); } catch { return null; } };

// What is left and will not be lost. Spare days are lost: the server counts a payment from the end of the term or from now.
const leftOf = (t: Term, today: Date): Part | null => {
  if (t.kind !== 'trial' && t.kind !== 'paid') return null;
  const m = t.kind === 'paid' ? monthsTo(today, t.until) : 0, about = t.kind === 'trial' ? 'бесплатные, не сгорят' : t.byHand ? 'уже открыты' : 'уже оплачены';
  return m ? { n: m, state: 'paid', title: months(m), about } : t.left ? { n: 1, h: 3.5, state: 'paid', title: daysWord(t.left), about } : null;
};
const added = (p: Period, state = 'due', about = p === 'year' ? 'прибавятся' : 'прибавится'): Part => ({ n: MONTHS[p], state, title: months(MONTHS[p]), about });
// The year of a far date goes to the second line, not on the drawing
const bigDay = (d: Date, today: Date) => day(d, today).replace(/\u00a0(?=\d{4}$)/, ' ');

export function Plan(p: PlanProps) {
  const { wide, tenant, term, ways } = p, now = serverNow(), today = bishkek(now);
  const [per, setPer] = useState<Period>('year'), [longer, setLonger] = useState(false);
  const [busy, setBusy] = useState(false), [trouble, setTrouble] = useState<{ title: string; text: string } | null>(null);
  const [bills, setBills] = useState<Bill[]>([]), [bill, setBill] = useState<Bill | null>(null), [late, setLate] = useState(false);
  const before = useMemo(had, [p.bill]), title = useRef<HTMLHeadingElement>(null);

  useEffect(() => onSnapshot(query(collection(db, 'billing'), where('tenantId', '==', tenant.id)), {}, (s) => setBills(s.docs.map((d) => d.data() as Bill)), (e) => console.error('Payments not read', e)), [tenant.id]);
  useEffect(() => {
    setBill(null);
    if (p.bill) return onSnapshot(doc(db, 'billing', p.bill), {}, (s) => setBill(s.data() as Bill), p.onForget); // not ours, or there is no such payment
  }, [p.bill]);
  const paid = bill?.status === 'paid', wrong = bill?.status === 'wrong-sum';
  useEffect(() => {
    if (!p.bill || paid || late) return;
    const t = setTimeout(() => setLate(true), WAIT);
    return () => clearTimeout(t);
  }, [p.bill, paid, late]);
  useEffect(() => { if (paid) p.onSay(''); title.current?.focus({ preventScroll: true }); }, [paid, !p.bill]); // "not answered yet" is no longer true
  // "Back" from the page of Finik may bring this one back as it was left
  useEffect(() => { const on = () => setBusy(going.current = false); addEventListener('pageshow', on); return () => removeEventListener('pageshow', on); }, []);

  const going = useRef(false); // two presses in one instant see the same `busy`
  const pay = async () => {
    if (going.current) return;
    going.current = true;
    setBusy(true);
    setTrouble(null);
    try {
      const { url } = await api<{ url: string }>('pay', { period: per }, auth.currentUser);
      sessionStorage.setItem(HAD, JSON.stringify(leftOf(term, today)));
      location.assign(url);
    } catch (e) {
      console.error('Payment not started', e);
      const status = e instanceof ApiError ? e.status : 0;
      setTrouble(status === 502 ? { title: 'Финик не ответил, деньги не списаны', text: 'Попробуйте ещё раз через минуту.' }
        : status >= 400 && status < 504 && status !== 500 ? { title: 'Оплата не открылась, деньги не списаны', text: (e as Error).message }
          : { title: 'Сервер не ответил, деньги не списаны', text: 'Проверьте интернет и попробуйте ещё раз.' });
      setBusy(going.current = false);
    }
  };
  const ask = async () => {
    if (late) return setLate(false); // back to waiting: the answer comes by itself
    const s = await getDoc(doc(db, 'billing', p.bill!)).catch(() => null);
    if (!s) p.onSay('Нет связи с сервером');
    else if (s.data()?.status === 'new') p.onSay('Финик ещё не ответил');
  };
  const forget = () => { sessionStorage.removeItem(HAD); setLate(false); setLonger(false); setTrouble(null); p.onForget(); };

  const done = bills.filter((b) => b.status === 'paid' && b.paidAt).sort((a, b) => b.paidAt!.toMillis() - a.paidAt!.toMillis());
  const history = done.length > 0 && (
    <section className="grp" id="plan_history"><header><h2>Оплаты</h2></header>
      <ul className="hist">{done.map((b, i) => <li key={i}><span>{day(bishkek(b.paidAt!.toMillis()), today)}<small>на {WORD[b.period]}</small></span><b>{som(b.som)}</b></li>)}</ul>
    </section>
  );
  // One picture for a phone (over the text) and for a computer (on the right)
  const card = (lab: string, big: string, pale: React.ReactNode, parts: (Part | null)[], lit = 0.4) => {
    const a = parts.filter((x) => x !== null), style = { '--lit': lit } as React.CSSProperties;
    return wide
      ? <aside className="mc sl" aria-label={lab}><div className="slab blue rsl" style={style} aria-live="polite"><p className="lab">{lab}</p><p className="big dt">{big}</p><p className="pale">{pale}</p><Labels parts={a} /></div></aside>
      : <section className="blue nsum plo" style={style} aria-live="polite"><p className="lab">{lab}</p><p className="big dt">{big}</p><p className="pale">{pale}</p><Pile parts={a} mid={parts.length > 1 && lit > 0.5 ? 4 : 9} /></section>;
  };
  const frame = (head: string, picture: React.ReactNode, body: React.ReactNode, foot: React.ReactNode, cls = '', back = p.onBack) => (wide
    ? <><WidePage title={head} id="plan_view"><div className={`col pl4 ${cls}`}>{body}{foot}</div></WidePage>{picture}</>
    : <Page title={head} id="plan_view" cls={`pl4 ${cls}`} onBack={back} stick={foot}>{picture}{body}</Page>);

  if (p.bill && (paid || !late) && !wrong) {
    const n = MONTHS[bill?.period ?? 'year'];
    const result = (
      <>
        <div className={paid ? 'fin now' : 'fin'} id={paid ? 'plan_paid' : 'plan_wait'}>
          <span className="flash" /><Pile parts={[...(before ? [before] : []), { n, state: paid ? 'paid last' : 'due' }]} W={wide ? 92 : 112} all={n > 1 ? 104 : 40} mid={paid ? 6 : 34} steps={12} />
          {paid ? <OkDot lg /> : <span className="spin lg4" />}
          <h1 tabIndex={-1} ref={title}>{paid ? `Открыто до ${day(term.until, today)}` : 'Проверяем оплату'}</h1>
          {bill && <p className="pale">Подписка на {WORD[bill.period]}, {som(bill.som)} сом</p>}
          {paid ? (
            <dl>
              {bill.paidAt && <div><dt>Оплачено</dt><dd>{day(bishkek(bill.paidAt.toMillis()), today)}, {time(new Date(bill.paidAt.toMillis()))}</dd></div>}
              {before && <div><dt>{before.about?.startsWith('бесп') ? 'Бесплатные дни' : 'Прежний срок'} прибавили</dt><dd>{before.title}</dd></div>}
            </dl>
          ) : <p className="line">Платить второй раз не{NB}нужно. Можно закрыть сайт: магазин откроется, как только Финик подтвердит деньги.</p>}
        </div>
        <div className="after">
          <button type="button" className="btn xl white" id="btn_plan_home" onClick={() => { forget(); p.onHome(); }}>К договорам</button>
          <button type="button" className="btn xl line" id={paid ? 'btn_plan_history' : 'btn_plan_check'} onClick={paid ? forget : ask}>{paid ? 'История оплат' : 'Проверить сейчас'}</button>
        </div>
      </>
    );
    const style = { '--lit': paid ? 1 : 0.5 } as React.CSSProperties;
    return wide
      ? <><WidePage title="Подписка" id="plan_view"><div className="col pl4">{history || <p className="inc">Здесь появится история оплат.</p>}</div></WidePage><aside className="mc sl" aria-label="Оплата"><div className="slab blue acc" style={style}>{result}</div></aside></>
      : <main className="mc phone blue donep" id="plan_view" style={style}><BlueTop />{result}</main>;
  }

  if (p.bill) {
    const word = WORD[bill?.period ?? 'year'], sum = bill ? `${som(bill.som)}${NB}сом` : '';
    const receipt = ways?.support && <a className="btn soft" id="btn_plan_support" href={waLink(ways.support, `Оплата подписки не пришла. Магазин ${tenant.name}, номер платежа ${p.bill}`)} target="_blank" rel="noreferrer">Отправить чек</a>;
    return frame(wrong ? 'Сумма не совпала' : 'Оплата не пришла', card(wrong ? 'Пришло' : 'Не пришло', wrong ? `${som(bill.got ?? 0)}${NB}сом` : sum, wrong ? `вместо ${sum} за ${word}` : `подписка на ${word}`, [before, added(bill?.period ?? 'year', 'wait', 'не оплачены')], 0.2), (
      wrong ? <div className="way" id="plan_fail"><h3>Деньги у нас, магазин пока не открыт</h3><p>Не платите второй раз. {receipt ? 'Пришлите нам чек, мы откроем магазин сами.' : 'Напишите администратору, который дал вам MobileCredit: он откроет магазин сам.'}</p>{receipt && <div className="wb">{receipt}</div>}</div> : (
        <>
          <h2 className="q4" id="plan_fail">Деньги списались?</h2>
          <div className="way"><h3>Да, списались</h3><p>Не платите второй раз. Финик может подтвердить позже, тогда магазин откроется сам.{receipt && ' Прошёл час? Пришлите нам чек из банка.'}</p><div className="wb"><button type="button" className="btn" id="btn_plan_check" onClick={ask}>Проверить</button>{receipt}</div></div>
          <div className="way"><h3>Нет, не списались</h3><p>Значит, платёж не прошёл. Можно оплатить снова.</p><button type="button" className="btn quiet2" id="btn_plan_again" onClick={forget}>Оплатить снова</button></div>
        </>
      )
    ), null, 'fl4', () => { forget(); p.onBack(); });
  }

  if (term.kind === 'paid' && !longer) {
    const m = monthsTo(today, term.until), gone = done[0]?.period === 'year' ? Math.max(0, 12 - m) : 0;
    return frame('Подписка', card('Магазин открыт до', bigDay(term.until, today), term.left ? `осталось ${m ? months(m) : daysWord(term.left)}` : 'сегодня последний день', [
      { n: m || 1, state: 'paid', title: m ? months(m) : daysWord(Math.max(1, term.left)), about: 'впереди' },
      gone ? { n: gone, state: 'wait', title: months(gone), about: gone === 1 ? 'прошёл' : gone > 4 ? 'прошло' : 'прошли' } : null,
    ], 0.7), <>{!wide && <Notes />}{history}<p className="inc">{wide && 'Цена за весь магазин: вы и все сотрудники. '}Можно продлить заранее, дни сложатся.</p></>,
    <button type="button" className="btn xl" id="btn_plan_longer" onClick={() => setLonger(true)}>Продлить</button>);
  }

  if (!ways) {
    return frame('Подписка', null, <p className="note" id="plan_off"><Ic n="warn" /><span><b>Цены и оплата не загрузились</b><br />Сервер не ответил. Договоры и история на месте.</span></p>, <button type="button" className="btn xl" onClick={() => location.reload()}>Обновить страницу</button>);
  }
  const left = leftOf(term, today), until = afterPayment(tenant, ways.days[per], now);
  const keeps = !left ? (term.kind === 'expired' ? 'откроется сразу после оплаты' : 'без перерыва в работе') : term.kind === 'trial' ? `${daysWord(term.left)} бесплатно не ${term.left % 10 === 1 && term.left % 100 !== 11 ? 'сгорит' : 'сгорят'}` : term.byHand ? 'оставшиеся дни прибавлены' : 'оплаченные дни прибавлены';
  const save = ways.price.month * 12 - ways.price.year;
  const body = (
    <>
      <div className="trm" role="radiogroup" aria-label="На сколько">{([['year', 'Год', `${som(Math.round(ways.price.year / 12))} сом в месяц${save > 0 ? `, дешевле на${NB}${som(save)}` : ''}`], ['month', 'Месяц', 'Год можно взять потом, дни сложатся']] as [Period, string, string][]).map(([k, t, about]) => (
        <label key={k}><input type="radio" name="term" id={`plan_${k}`} value={k} checked={per === k} onChange={() => { setPer(k); setTrouble(null); }} /><span><b>{t}</b><b>{som(ways.price[k])}{NB}сом</b><small>{about}</small></span></label>
      ))}</div>
      <p className="inc" id="plan_refund">Вернём всю сумму в{NB}первые 14{NB}дней после первой оплаты. Потом деньги за остаток срока не{NB}возвращаем.</p>
      <p className="inc">Цена за весь магазин: вы и все сотрудники. Сама подписка не продлевается, деньги без вас не спишутся.</p>
      {!wide && !longer && history}
    </>
  );
  const foot = (
    <>
      <div role="alert">{trouble && <p className="note" id="plan_trouble"><Ic n="warn" /><span><b>{trouble.title}</b><br />{trouble.text}</span></p>}</div>
      {ways.pay ? <><p className="line">Откроется страница Финика, оплата по QR</p><button type="button" className="btn xl" id="btn_pay_plan" onClick={pay} disabled={busy}>{busy ? 'Открываем Финик…' : `${trouble ? 'Повторить,' : 'Оплатить'} ${som(ways.price[per])} сом`}</button></>
        : <p className="note" id="plan_nopay"><Ic n="warn" /><span><b>Оплата на сайте ещё не включена</b><br />Напишите администратору, который дал вам MobileCredit: он продлит срок сам.</span></p>}
      {wide && longer && <button type="button" className="lnk mid" onClick={() => setLonger(false)}>Не сейчас</button>}
      {wide && !longer && history}
    </>
  );
  return frame(longer ? 'Продлить подписку' : 'Подписка', card('Магазин будет открыт до', bigDay(until, today), keeps, [left, added(per)]), body, foot, '', longer ? () => setLonger(false) : p.onBack);
}
