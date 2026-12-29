import React, { createContext, useContext, useState } from 'react';
import type { ClientInstallment, PaymentLogEntry } from '../types';
import { contractStatus, fmt, parseDot } from '../report';
import { dueWithin, phonesOf, reminderText, waNumber } from '../contract';
import { nearDay, noteState, receiptText, type ContactNote } from '../notes';
import { daysBetween, owedNow } from '../plan';
import { dayPlus } from '../period';
import { refused } from '../contacts';
import { Field, Ic, Mini, Note, Options, Sheet, SheetHead } from './parts';
import { deals, fullName, longDate, NB, shortDate, som, time, waLink } from './words';
import './remind.css';

// What every screen may need to know about talking to a client
export interface Contact {
  today: Date;
  notes: ReadonlyMap<string, ContactNote> | null; // null: the database does not keep them yet, so nothing is said about them
  canWrite: boolean; // may this role leave a mark
  off: boolean;
  many: (c: ClientInstallment) => number; // contracts of the same person
  shop: (c: ClientInstallment) => string;
  onClient: (c: ClientInstallment) => void;
  onRemind: (c: ClientInstallment) => void;
  onPromise: (c: ClientInstallment) => void;
  onReceipt: (c: ClientInstallment, e: PaymentLogEntry) => void;
}
export const ContactCtx = createContext<Contact>(null!);
export const useContact = () => useContext(ContactCtx);

export const waPhones = (c: ClientInstallment) => phonesOf(c.phone).filter((p) => waNumber(p));
const ago = (d: Date, today: Date) => nearDay(d, today) ?? longDate(d);
const onDay = (d: Date, today: Date) => { const n = daysBetween(today, d); return n < 0 ? `было ${ago(d, today)}` : n === 0 ? 'на сегодня' : n === 1 ? 'на завтра' : longDate(d); };
const isLate = (c: ClientInstallment, today: Date) => contractStatus(c, today).overdueCount > 0;
const canMark = (x: Contact, c: ClientInstallment) => !!x.notes && x.canWrite && !!c.tenantId;

// The line under a name in the lists
export function NoteLine({ c, show = 'note' }: { c: ClientInstallment; show?: 'note' | 'deals' | 'both' }) {
  const { today, notes, many } = useContact(), n = show === 'note' ? 1 : many(c), parts: React.ReactNode[] = [];
  if (n > 1) parts.push(deals(n));
  if (show !== 'deals' && notes && c.totalRemaining > 0) {
    const { reminded, promise } = noteState(c, notes.get(c.id));
    if (promise) parts.push(promise < dayPlus(today) ? <b>обещание {onDay(promise, today)}</b> : `обещание ${onDay(promise, today)}`);
    else if (isLate(c, today)) parts.push(reminded ? `напомнили ${ago(reminded, today)}` : 'ещё не напоминали');
  }
  return parts.length ? <small className="nt">{parts.map((x, i) => <React.Fragment key={i}>{i > 0 && ', '}<i>{x}</i></React.Fragment>)}</small> : null;
}

// Under the buttons of a contract and in the client's card: who reminded and what was promised. `list`: the contracts in question.
export function Marks({ list }: { list: ClientInstallment[] }) {
  const x = useContact(), { today, notes } = x;
  if (!notes) return null;
  const live = list.filter((c) => c.totalRemaining > 0), hot = live.filter((c) => isLate(c, today) || dueWithin(c, today, 1).count);
  const said = live.map((c) => ({ c, ...noteState(c, notes.get(c.id)) }));
  const last = said.filter((s) => s.reminded).sort((a, b) => b.reminded!.getTime() - a.reminded!.getTime())[0];
  const word = said.filter((s) => s.promise).sort((a, b) => a.promise!.getTime() - b.promise!.getTime())[0];
  const ask = hot[0] && canMark(x, hot[0]), late = live.some((c) => isLate(c, today));
  if (!last && !word && !late && !ask) return null;
  return (
    <ul className="mks" id="marks">
      {(last || late) && <li><Ic n="bell" s={22} /><span>{last
        ? <><b>Напомнили {ago(last.reminded!, today)}</b><small>{notes.get(last.c.id)!.remindedBy}, {shortDate(last.reminded!)}, {time(last.reminded!)}</small></>
        : <b>Ещё не напоминали</b>}</span></li>}
      {/* One and the same button by its key: the focus comes back to it after the promise is written */}
      {word
        ? <li><Ic n="cal" s={22} /><span><b>Обещание {onDay(word.promise!, today)}</b><small>заплатить {som(owedNow(word.c, today))}{NB}сом{list.length > 1 && `, ${word.c.phoneModel}`}</small></span>
          {canMark(x, word.c) && <button key="b" type="button" className="lnk" id="btn_promise" onClick={() => x.onPromise(word.c)}>Изменить</button>}</li>
        : ask && <li><Ic n="cal" s={22} /><button key="b" type="button" className="lnk" id="btn_promise" onClick={() => x.onPromise(hot[0])}>Записать обещание</button></li>}
    </ul>
  );
}

// The window is the same without marks: which number, the text and the way to WhatsApp
export function RemindSheet({ c, onGone, onClose }: { c: ClientInstallment; onGone: () => void; onClose: () => void }) {
  const x = useContact(), { today, notes, off } = x, phones = waPhones(c), text = reminderText(c, today);
  const [at, setAt] = useState('n0');
  const { reminded, promise } = noteState(c, notes?.get(c.id)), by = notes?.get(c.id)?.remindedBy, now = reminded && daysBetween(reminded, today) === 0;
  return (
    <Sheet label="Напомнить" className="form" onClose={onClose}>
      <SheetHead title="Напомнить" sub={fullName(c)} art={<Mini c={c} today={today} size={1.5} />} onClose={onClose} />
      {phones.length > 1 && <Options name="remind_to" label="На какой номер" map={Object.fromEntries(phones.map((p, i) => [`n${i}`, p]))} value={at} onChange={setAt} />}
      <blockquote className="msg" id="remind_text">{text}</blockquote>
      {canMark(x, c) && off
        ? <div role="status"><Note icon="off"><b>Нет связи с сервером</b><br />WhatsApp открыть можно, но отметка о напоминании не запишется.</Note></div>
        : reminded && <p className={now ? 'was now2' : 'was'}><Ic n="bell" s={20} /><span>{now ? <>Уже напоминали сегодня в{NB}{time(reminded)}</> : `Напоминали ${ago(reminded, today)}`}, {by}</span></p>}
      <a className="btn xl" id="btn_remind_go" href={waLink(phones[+at.slice(1)] ?? phones[0], text)} target="_blank" rel="noopener noreferrer" onClick={onGone}><Ic n="chat" s={22} />Открыть WhatsApp</a>
      {canMark(x, c) ? <button type="button" className="lnk mid" id="btn_remind_promise" onClick={() => x.onPromise(c)}>{promise ? `Обещание ${onDay(promise, today)}, изменить` : 'Записать обещание'}</button>
        : notes && !x.canWrite && <p className="mut sm ctr">У вас только просмотр, поэтому отметка о напоминании не запишется.</p>}
    </Sheet>
  );
}

const TERM = { d1: [1, 'Завтра'], d3: [3, 'Через 3 дня'], d7: [7, 'Через неделю'], own: [0, 'Своя дата'] } as const;
type Term = keyof typeof TERM;
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function PromiseSheet({ c, onSave, onClose }: { c: ClientInstallment; onSave: (day: string) => Promise<void>; onClose: (done?: string) => void }) {
  const { today, notes, off } = useContact(), { promise } = noteState(c, notes?.get(c.id)), inDays = promise ? daysBetween(today, promise) : 1;
  const [term, setTerm] = useState<Term>(() => (Object.keys(TERM) as Term[]).find((k) => TERM[k][0] === inDays && k !== 'own') ?? 'own');
  const [own, setOwn] = useState(() => iso(promise ?? dayPlus(today, 1)));
  const [error, setError] = useState(''), [fail, setFail] = useState<'' | 'off' | 'no'>(''), [busy, setBusy] = useState(false);
  const save = async (day: Date | null) => {
    if (off) return setFail('off');
    setBusy(true);
    setFail('');
    try {
      await onSave(day ? fmt(day) : '');
      onClose(day ? `Обещание ${onDay(day, today)} записано` : 'Обещание снято');
    } catch (e) {
      console.error('Promise not saved', e);
      setFail(refused(e) ? 'no' : 'off');
      setBusy(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const day = term !== 'own' ? dayPlus(today, TERM[term][0]) : own ? parseDot(own.split('-').reverse().join('.')) : null;
    const bad = !day ? 'Выберите день' : day < dayPlus(today) ? 'Этот день уже прошёл. Выберите сегодня или позже' : '';
    setError(bad);
    if (bad) document.getElementById('promise_day')?.focus();
    else save(day);
  };
  return (
    <Sheet label="Когда обещают заплатить?" className="form" onClose={() => onClose()} locked={busy}>
      <SheetHead title="Когда обещают заплатить?" sub={`${fullName(c)}, ${som(owedNow(c, today))}${NB}сом`} art={<Mini c={c} today={today} size={1.5} />} onClose={() => onClose()} locked={busy} />
      <form onSubmit={submit} noValidate>
        <Options name="promise" label="День обещания" value={term} onChange={(k) => { setTerm(k); setError(''); }}
          map={Object.fromEntries((Object.keys(TERM) as Term[]).map((k) => [k, <span>{TERM[k][1]}<small>{k === 'own' ? 'выбрать день' : longDate(dayPlus(today, TERM[k][0]))}</small></span>])) as Record<Term, React.ReactNode>} />
        {term === 'own' && <div className="own"><Field id="promise_day" label="День" type="date" min={iso(today)} value={own} error={error} onChange={(e) => { setOwn(e.target.value); setError(''); }} /></div>}
        <div role="alert">{fail && <Note icon={fail === 'off' ? 'off' : 'warn'}><b>Обещание не записано</b><br />{fail === 'off' ? 'Нет связи с сервером. Повторите, когда связь появится.' : 'Сервер не принял запись: у вашего логина нет на это права.'}</Note>}</div>
        <button type="submit" className="btn xl" id="btn_promise_save" disabled={busy}>{busy ? 'Записываем…' : fail ? 'Повторить' : 'Записать обещание'}</button>
        {promise && <button type="button" className="lnk mid" id="btn_promise_drop" disabled={busy} onClick={() => save(null)}>Снять обещание</button>}
      </form>
    </Sheet>
  );
}

// The receipt goes from the shop's own WhatsApp: one number opens at once, several are asked about
export function ReceiptButton({ c, entry, big }: { c: ClientInstallment; entry: PaymentLogEntry; big?: boolean }) {
  const x = useContact(), phones = waPhones(c), cls = big ? 'btn xl line' : 'lnk';
  const text = big ? <><Ic n="chat" s={22} />Отправить чек в WhatsApp</> : 'Отправить чек';
  if (!phones.length) return null;
  return phones.length > 1
    ? <button type="button" className={cls} id="btn_receipt" onClick={() => x.onReceipt(c, entry)}>{text}</button>
    : <a className={cls} id="btn_receipt" href={waLink(phones[0], receiptText(x.shop(c), c, entry, x.today))} target="_blank" rel="noopener noreferrer">{text}</a>;
}
export function ReceiptSheet({ c, entry, onClose }: { c: ClientInstallment; entry: PaymentLogEntry; onClose: () => void }) {
  const x = useContact(), text = receiptText(x.shop(c), c, entry, x.today);
  return (
    <Sheet label="На какой номер чек?" className="form" onClose={onClose}>
      <SheetHead title="На какой номер чек?" sub={`${fullName(c)}, ${som(entry.amount)} сом`} onClose={onClose} />
      <ul className="pickt" id="receipt_phones">{waPhones(c).map((p, i) => <li key={i}><a href={waLink(p, text)} target="_blank" rel="noopener noreferrer" onClick={onClose}><b>{p}</b><Ic n="chat" s={22} /></a></li>)}</ul>
    </Sheet>
  );
}
