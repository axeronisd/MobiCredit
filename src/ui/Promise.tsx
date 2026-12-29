import React, { useState } from 'react';
import type { ClientInstallment, PaymentLogEntry } from '../types';
import { fmt, parseDot } from '../report';
import { noteState, receiptText } from '../notes';
import { daysBetween, owedNow } from '../plan';
import { dayPlus } from '../period';
import { refused } from '../contacts';
import { onDay, useContact, waPhones } from './Remind';
import { Field, Ic, Mini, Note, Options, Sheet, SheetHead } from './parts';
import { fullName, longDate, NB, som, waLink } from './words';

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

// Several numbers: which of them gets the receipt
export function ReceiptSheet({ c, entry, onClose }: { c: ClientInstallment; entry: PaymentLogEntry; onClose: () => void }) {
  const x = useContact(), text = receiptText(x.shop(c), c, entry, x.today);
  return (
    <Sheet label="На какой номер чек?" className="form" onClose={onClose}>
      <SheetHead title="На какой номер чек?" sub={`${fullName(c)}, ${som(entry.amount)} сом`} onClose={onClose} />
      <ul className="pickt" id="receipt_phones">{waPhones(c).map((p, i) => <li key={i}><a href={waLink(p, text)} target="_blank" rel="noopener noreferrer" onClick={onClose}><b>{p}</b><Ic n="chat" s={22} /></a></li>)}</ul>
    </Sheet>
  );
}
