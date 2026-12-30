// What the admin decides: how long a shop works, and what a new shop gets.
import React, { useEffect, useState } from 'react';
import { doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp } from 'firebase/firestore';
import { db } from '../firebase';
import { day, endOf, given, plusDays, termOf, today as bishkek, type Tenant } from '../term';
import { serverNow, type Ways } from '../ways';
import { Field, Ic, Note, Options, Sheet, SheetHead } from './parts';
import { inWords } from './Term';
import { NB } from './words';
import './admin.css';

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dateIn = (v: string) => { const [y, m, d] = v.split('-').map(Number); return y > 999 && m && d ? new Date(y, m - 1, d) : null; };
const digits = (v: string, most: number) => v.replace(/\D/g, '').slice(0, most);
// A window must not wait forever: the connection may be lost without a word
const inTime = <T,>(work: Promise<T>) => Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(Object.assign(new Error('slow'), { code: 'slow' })), 20_000))]);
const mark = (t: Tenant) => [t.plan, t.paidUntil?.toMillis(), t.openUntil?.toMillis()].join();
const denied = (e: any) => e?.code === 'permission-denied';

type How = 'days' | 'date' | 'free';
export function ShopTerm({ name, tenant, by, onSaid, onClose }: { name: string; tenant: Tenant; by: string; onSaid: (text: string) => void; onClose: () => void }) {
  const now = serverNow(), today = bishkek(now), t = termOf(tenant, now), free = t.kind === 'free';
  const [how, setHow] = useState<How>(free ? 'date' : 'days'), [n, setN] = useState('7'), [own, setOwn] = useState('');
  const [date, setDate] = useState(iso(plusDays(!free && t.until > today ? t.until : today, 30)));
  const [sure, setSure] = useState<Tenant | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState('');

  const { plan, till, bad } = given(tenant, how === 'free' ? 'free' : how === 'days' ? { days: Number(own || n) } : { till: dateIn(date) }, now);
  const end = till ? Timestamp.fromMillis(endOf(till)) : null;
  const next: Tenant | null = bad ? null : { ...tenant, plan, changedBy: by, ...(end && { paidUntil: end, openUntil: end }) };
  const after = next && termOf(next, now), shorter = !!end && !free && t.kind !== 'expired' && end.toMillis() < tenant.openUntil.toMillis();
  const go = how === 'free' ? 'Сделать бесплатным' : till ? `Открыть до ${day(till, today)}` : 'Открыть';

  const save = async () => {
    if (busy || !next || !sure) return;
    setBusy(true);
    setError('');
    try {
      const ref = doc(db, 'tenants', tenant.id);
      await inTime(runTransaction(db, async (tx) => {
        const fresh = (await tx.get(ref)).data() as Tenant | undefined;
        if (!fresh || mark(fresh) !== mark(sure)) throw Object.assign(new Error('changed'), { code: 'changed' });
        const kept = Timestamp.fromMillis(now); // a shop made free by hand may have no dates, and the base wants them
        tx.update(ref, { plan, paidUntil: end ?? tenant.paidUntil ?? kept, openUntil: end ?? tenant.openUntil ?? kept, changedAt: serverTimestamp(), changedBy: by });
      }));
      onSaid(`${name}: ${inWords(after!, today)}`);
      onClose();
    } catch (e: any) {
      console.error('Term not changed', e);
      setBusy(false);
      setSure(null);
      setError(e?.code === 'changed' ? 'Пока окно было открыто, срок уже изменился: магазин оплатил или его поменял другой админ. Посмотрите строку «Сейчас» и решите ещё раз.'
        : denied(e) ? 'База не разрешила изменить срок. Проверьте, что новые правила базы опубликованы.'
          : 'Сервер не ответил. Посмотрите строку «Сейчас»: если срок прежний, нажмите ещё раз.');
    }
  };

  if (sure) {
    const careful = how === 'free' || free || shorter, back = () => setSure(null);
    const yes = <button type="button" className={careful ? 'btn xl quiet2' : 'btn xl'} id="btn_term_yes" data-first={careful ? undefined : ''} onClick={save} disabled={busy}>{busy ? 'Записываем…' : go}</button>;
    const no = <button type="button" className={careful ? 'btn xl' : 'btn xl quiet2'} id="btn_term_no" data-first={careful ? '' : undefined} onClick={back} disabled={busy}>{careful ? 'Оставить как есть' : 'Не менять'}</button>;
    return (
      <Sheet key="sure" label="Изменить срок?" className="form" onClose={onClose} locked={busy}>
        <SheetHead title={how === 'free' ? 'Сделать бесплатным навсегда?' : `${go}?`} onClose={onClose} locked={busy} />
        <p className="ask"><b>{name}</b>, сейчас {inWords(t, today)}.</p>
        <p className="ask">{how === 'free' ? 'Магазин больше не увидит цен и просьб об оплате. Вернуть срок можно здесь же.'
          : free ? 'Магазин перестанет быть бесплатным: после этой даты ему понадобится подписка.'
            : shorter ? 'Срок станет короче, чем сейчас.' : t.kind === 'expired' ? 'Новые договоры и платежи откроются сразу.' : 'Деньги за это время магазин не платит.'}</p>
        <div className="pair">{careful ? <>{no}{yes}</> : <>{yes}{no}</>}</div>
      </Sheet>
    );
  }
  const map = (free ? { date: 'До даты' } : { days: 'На сколько дней', date: 'До даты', free: 'Бесплатно навсегда' }) as Record<How, string>;
  return (
    <Sheet key="term" label="Срок магазина" className="form" onClose={onClose}>
      <SheetHead title="Срок магазина" sub={name} onClose={onClose} />
      <form noValidate id="form_shop_term" onSubmit={(e) => { e.preventDefault(); if (!bad) { setError(''); setSure(tenant); } }}>
        <div className="add4"><Options name="how" label="Как задать срок" map={map} value={how} onChange={setHow} /></div>
        {how === 'days' && (
          <div className="mth m3 ah4" role="group" aria-label="Сколько дней">
            {['3', '7', '30'].map((x) => <button type="button" key={x} aria-pressed={!own && n === x} onClick={() => { setN(x); setOwn(''); }}>{x}</button>)}
            <input id="term_days" inputMode="numeric" autoComplete="off" placeholder="свой" aria-label="Своё число дней" value={own} onChange={(e) => { setN(''); setOwn(digits(e.target.value, 3)); }} />
          </div>
        )}
        {how === 'date' && <div className="ah4"><Field id="term_date" type="date" label="Открыт до" min={iso(today)} value={date} onChange={(e) => setDate(e.target.value)} /></div>}
        <div aria-live="polite">{bad ? <Note>{bad}</Note> : (
          <dl><div><dt>Сейчас</dt><dd>{inWords(t, today)}</dd></div><div><dt>Станет</dt><dd className="nw4">{inWords(after!, today)}</dd></div></dl>
        )}</div>
        <div role="alert">{error && <Note id="term_error">{error}</Note>}</div>
        <button type="submit" className="btn xl" id="btn_term_save" disabled={!!bad}>{go}</button>
      </form>
      {/* shortcut: only the last change is known, the base keeps no list of them; the list needs a place in the rules */}
      {tenant.changedBy && tenant.changedAt && <><h3>Кто менял срок</h3><ul className="hist"><li><span>{day(bishkek(tenant.changedAt.toMillis()), today)}<small>{tenant.changedBy}</small></span></li></ul></>}
    </Sheet>
  );
}

// The key says "not opened yet" until it is saved for the first time: without it the site has no email sign-in at all
export function NewShops({ ways, onSaid, onClose }: { ways: Ways | null; onSaid: (text: string) => void; onClose: () => void }) {
  const [was, setWas] = useState<'loading' | 'none' | 'set' | 'fail'>('loading'), [open, setOpen] = useState<'on' | 'off'>('off'), [free, setFree] = useState('30'), [spare, setSpare] = useState('3');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), ref = doc(db, 'settings', 'signup');
  useEffect(() => {
    getDoc(ref).then((s) => {
      const d = s.data() as { open: boolean; trialDays: number; graceDays: number } | undefined;
      if (d) { setOpen(d.open ? 'on' : 'off'); setFree(String(d.trialDays)); setSpare(String(d.graceDays)); }
      setWas(d ? 'set' : 'none');
    }).catch((e) => { console.error('Settings not read', e); setWas('fail'); });
  }, []);
  const wrong = { free: !free ? 'Впишите число, можно 0' : Number(free) > 90 ? 'Не больше 90 дней' : '', spare: !spare ? 'Впишите число, можно 0' : Number(spare) > 30 ? 'Не больше 30 дней' : '' };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (wrong.free || wrong.spare) return document.getElementById(wrong.free ? 'new_free' : 'new_spare')?.focus();
    setBusy(true);
    setError('');
    try {
      await inTime(setDoc(ref, { open: open === 'on', trialDays: Number(free), graceDays: Number(spare) }));
      onSaid('Настройки сохранены, на входе появятся через минуту');
      onClose();
    } catch (x) {
      console.error('Settings not saved', x);
      setBusy(false);
      setError(denied(x) ? 'База не разрешила сохранить. Проверьте, что новые правила базы опубликованы.' : 'Сервер не ответил. Проверьте связь и нажмите ещё раз.');
    }
  };
  const today = bishkek(serverNow());
  return (
    <Sheet label="Новые магазины" className="form" onClose={onClose} locked={busy}>
      <SheetHead title="Новые магазины" onClose={onClose} locked={busy} />
      {was === 'loading' ? <p className="mut" role="status">Загружаем…</p> : was === 'fail' ? <Note>Настройки не загрузились. Проверьте связь, закройте это окно и откройте ещё раз.</Note> : (
        <form noValidate id="form_new_shops" onSubmit={save}>
          <h3>Регистрация</h3>
          <Options name="reg" label="Регистрация" map={{ on: 'Открыта', off: 'Закрыта' }} value={open} onChange={setOpen} />
          <h3>Сколько дней работает без оплаты</h3>
          <div className="twin">
            <Field id="new_free" label="Новый магазин" inputMode="numeric" value={free} error={wrong.free} onChange={(e) => setFree(digits(e.target.value, 2))} />
            <Field id="new_spare" label="Кто уже платил" inputMode="numeric" value={spare} error={wrong.spare} onChange={(e) => setSpare(digits(e.target.value, 2))} />
          </div>
          <p className="mut sm" id="gres" aria-live="polite">{open === 'off' ? 'На входе не будет «Создать магазин». Нынешние магазины работают как раньше.' : wrong.free ? '' : Number(free) ? `Магазин, открытый сегодня, работает бесплатно до ${day(plusDays(today, Number(free)), today)}.` : 'Новый магазин сразу попросит подписку.'}</p>
          <p className="mut sm">Сроки, которые уже идут, не изменятся.</p>
          {was === 'none' && <p className="mut sm">После первого сохранения на входе появятся почта, Google и «Забыли{NB}пароль?».</p>}
          {open === 'on' && ways && !ways.pay && <p className="mut sm" id="new_nopay"><Ic n="warn" s={18} /> Оплата через Финик ещё не включена: магазин не сможет продлить срок сам, это придётся делать вам.</p>}
          <div role="alert">{error && <Note>{error}</Note>}</div>
          <button type="submit" className="btn xl" id="btn_new_shops_save" disabled={busy}>{busy ? 'Сохраняем…' : 'Сохранить'}</button>
        </form>
      )}
    </Sheet>
  );
}
