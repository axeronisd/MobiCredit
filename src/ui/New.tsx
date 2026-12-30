import React, { useState } from 'react';
import { makeSchedule } from '../contract';
import { parseDot } from '../report';
import { draw } from '../stack';
import { baseOf, checkDraft, contractOf, extraOf, num, recount, setDate, setKind, setSum, totalOf, wrongPhone, type Draft, type DraftErrors } from '../draft';
import { Plan } from './Contract';
import { LineFields, PhoneBox } from './Lines';
import { cleanSum } from './PaySheet';
import { Page, WidePage } from './Shell';
import { Field, Ic, Note, StackView } from './parts';
import { count, dateY, longDate, NB, pays, som } from './words';

const QUICK = ['1', '2', '3', '4', '5', '6'];
const spaced = (v: string) => (/^\d+$/.test(v) ? som(+v) : v);
const toIso = (dot: string) => dot.split('.').reverse().join('-');
const toDot = (iso: string) => iso.split('-').reverse().join('.');
const ORDER: [keyof DraftErrors, string][] = [
  ['shop', 'select_new_shop'], ['price', 'new_price'], ['down', 'new_down'], ['mark', 'new_mark'], ['months', 'new_months'], ['rows', 'btn_new_schedule'], ['model', 'new_model'],
  ['imei', 'new_imei'], ['last', 'new_last'], ['given', 'new_first'], ['inn', 'new_inn'], ['phones', 'new_phone_0'],
  ['surety', 'new_surety'], ['surety_phone', 'new_surety_phone'], ['kin_phone_0', 'new_kin_phone_0'], ['kin_phone_1', 'new_kin_phone_1'],
];

// What the client will pay, in one line
function words(d: Draft, today: Date) {
  const sums = d.rows.map((r) => num(r.sum)), n = sums.length;
  if (!totalOf(d)) return 'Впишите цену';
  if (n === 1) return `один платёж ${dateY(parseDot(d.rows[0].date), today)}`;
  return `${pays(n)} ${sums.slice(0, -1).every((x) => x === sums[0]) ? `по ${som(sums[0])}` : 'разными суммами'}`;
}

// The phone being put together: one layer a month. Longer than two years a month is thinner than a dot, so the years stand apart.
function Growing({ d }: { d: Draft }) {
  const n = d.rows.length || +d.months || 6, all = 88, years = n > 24, air = years ? 5 : (all / n) * 0.38, state = totalOf(d) ? 'due' : 'wait';
  return <StackView d={draw({
    W: 46, ratio: 1.9, screen: true, gap: air,
    layers: Array.from({ length: n }, (_, i) => ({
      state, h: Math.min(12, years ? (all - air * Math.floor((n - 1) / 12)) / n : (all / n) * 0.62),
      ...(years && { gap: i % 12 ? 0 : air, in: i % 12 !== 11 && i < n - 1 }),
    })),
  })} />;
}

export function NewContract({ draft: d, shops, lines, wide, off, saving, error, today, onDraft, onSubmit, onClose }: {
  draft: Draft;
  shops?: { id: string; name: string }[]; // the admin outside a shop has to choose one
  lines: boolean; // the lines of the paper contract are open to this shop
  wide: boolean; off: boolean; saving: boolean; error: string | null; today: Date;
  onDraft: (d: Draft) => void; onSubmit: () => void; onClose: () => void;
}) {
  const [errors, setErrors] = useState<DraftErrors>({}), [tries, setTries] = useState(0), [open, setOpen] = useState(false), [more, setMore] = useState(false);
  const total = totalOf(d), price = baseOf(d), left = Object.keys(errors).length, badTel = Math.max(0, wrongPhone(d));
  const put = (part: Partial<Draft>, ...fixed: (keyof DraftErrors)[]) => {
    onDraft({ ...d, ...part });
    clear(fixed);
  };
  const clear = (fixed: (keyof DraftErrors)[]) => setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !fixed.includes(k as keyof DraftErrors))));
  const again = (part: Partial<Draft>, ...fixed: (keyof DraftErrors)[]) => { onDraft(recount({ ...d, ...part }, new Date())); clear([...fixed, 'rows']); };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (off || saving) return;
    const found = checkDraft(d, !!shops), first = ORDER.find(([k]) => found[k]);
    setErrors(found);
    setTries(tries + 1);
    if (!first) return onSubmit();
    if (first[0] === 'rows') setOpen(true);
    if (/^(surety|kin)/.test(first[0])) setMore(true);
    setTimeout(() => { // the closed part has to open first
      const field = document.getElementById(first[0] === 'phones' ? `new_phone_${badTel}` : first[1]);
      field?.focus({ preventScroll: true });
      field?.closest('.f')?.scrollIntoView({ block: 'center' });
    });
  };

  const rows = d.rows, day = (r: Draft['rows'][number]) => `${longDate(parseDot(r.date))}${NB}${r.date.slice(-4)}`;
  const money = (
    <section className="fs">
      <h2>Деньги</h2>
      <Field id="new_price" label="Цена телефона, сом" className="mid2" inputMode="numeric" value={spaced(d.price)} error={errors.price} onChange={(e) => again({ price: cleanSum(e.target.value) }, 'price', 'down', 'mark')} />
      <Field id="new_down" label="Начальный взнос, сом" inputMode="numeric" placeholder="без взноса" value={spaced(d.down)} error={errors.down} hint={num(d.down) > 0 && price > 0 ? `В рассрочку пойдёт ${som(price)} сом` : undefined} onChange={(e) => again({ down: cleanSum(e.target.value) }, 'down', 'mark')} />
      <Field id="new_mark" label="Наценка" error={errors.mark}
        hint={price ? (d.kind === 'percent' ? `Это ${som(extraOf(d))} сом` : `Это ${som(+((extraOf(d) / price) * 100).toFixed(1))}% от цены`) : 'Прибавится к сумме рассрочки'}>
        {(aria) => (
          <div className="duo">
            <input {...aria} inputMode="decimal" autoComplete="off" value={d.kind === 'percent' ? d.mark : spaced(d.mark)}
              onChange={(e) => again({ mark: d.kind === 'percent' ? e.target.value.replace(/[^\d.,]/g, '').slice(0, 12) : cleanSum(e.target.value) }, 'mark')} />
            <div className="sw" role="group" aria-label="Наценка в процентах или в сомах">
              {([['percent', '%'], ['fixed', 'сом']] as const).map(([k, t]) => <button type="button" key={k} id={`btn_markup_${k}`} aria-pressed={d.kind === k} onClick={() => { onDraft(setKind(d, k, new Date())); clear(['mark', 'rows']); }}>{t}</button>)}
            </div>
          </div>
        )}
      </Field>
      <Field id="new_months" label="Срок, месяцев" error={errors.months}>
        {(aria) => (
          <div className="mth">
            {QUICK.map((m) => <button type="button" key={m} aria-pressed={d.months === m} onClick={() => again({ months: m }, 'months')}>{m}</button>)}
            <input {...aria} inputMode="numeric" autoComplete="off" maxLength={2} placeholder="Другой срок" aria-label="Свой срок, от 1 до 60 месяцев" value={QUICK.includes(d.months) ? '' : d.months}
              onChange={(e) => again({ months: e.target.value.replace(/\D/g, '') }, 'months')} />
          </div>
        )}
      </Field>
      <div className="f">
        <button type="button" className="fold" id="btn_new_schedule" aria-expanded={open && total > 0} disabled={!total} onClick={() => setOpen(!open)}>
          <span><b>График платежей</b><small>{!total ? 'появится, когда впишете цену' : `${rows.length > 1 ? `с ${day(rows[0])} по ${day(rows[rows.length - 1])}` : day(rows[0])}, можно поправить`}</small></span><Ic n="down" s={16} />
        </button>
        {errors.rows && <p className="er"><Ic n="warn" s={18} /><span>{errors.rows}</span></p>}
        {open && total > 0 && (
          <>
            <p className="hint">Новая дата первого платежа сдвинет остальные. Новая сумма меняет только свой месяц и сумму договора.</p>
            <ol className="nr" id="new_schedule">
              {rows.map((r, i) => (
                <li key={i}>
                  <span aria-hidden="true">{i + 1}</span>
                  <input type="date" value={toIso(r.date)} aria-label={`Дата платежа ${i + 1}`} onChange={(e) => { if (e.target.value) { onDraft(setDate(d, i, toDot(e.target.value))); clear(['rows']); } }} />
                  <input inputMode="numeric" autoComplete="off" value={spaced(r.sum)} aria-label={`Сумма платежа ${i + 1}, сом`} onChange={(e) => { onDraft(setSum(d, i, cleanSum(e.target.value))); clear(['rows', 'mark']); }} />
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    </section>
  );
  const phone = (
    <section className="fs">
      <h2>Телефон</h2>
      <Field id="new_model" label="Модель" value={d.model} error={errors.model} onChange={(e) => put({ model: e.target.value }, 'model')} />
      <Field id="new_imei" label="IMEI" inputMode="numeric" value={d.imei} error={errors.imei} hint="15 цифр. Наберите на телефоне *#06#" onChange={(e) => put({ imei: e.target.value }, 'imei')} />
    </section>
  );
  const client = (
    <section className="fs">
      <h2>Клиент</h2>
      <div className="twin">
        <Field id="new_last" label="Фамилия" autoCapitalize="words" value={d.last} error={errors.last} onChange={(e) => put({ last: e.target.value }, 'last')} />
        <Field id="new_first" label="Имя" autoCapitalize="words" value={d.given} error={errors.given} onChange={(e) => put({ given: e.target.value }, 'given')} />
      </div>
      <Field id="new_inn" label="ИНН или паспорт" autoCapitalize="characters" spellCheck={false} value={d.inn} error={errors.inn} hint="14 цифр ПИН или номер ID-паспорта" onChange={(e) => put({ inn: e.target.value }, 'inn')} />
      <Field id="new_phone_0" label="Телефоны" error={errors.phones}>
        {(aria) => d.phones.map((t, i) => (
          <div className="telin" key={i}>
            <PhoneBox {...(i === badTel && aria)} id={`new_phone_${i}`} value={t} aria-label={`Телефон ${i + 1}${t.startsWith('+') ? '' : ', после +996'}`} placeholder={i ? 'Второй номер' : '555 123 456'}
              onText={(v) => put({ phones: d.phones.map((p, k) => (k === i ? v : p)) }, 'phones')} />
            {d.phones.length > 1 && <button type="button" className="icb" aria-label={`Убрать телефон ${i + 1}`} onClick={() => { put({ phones: d.phones.filter((_, k) => k !== i) }, 'phones'); document.getElementById('new_phone_0')?.focus(); }}><Ic n="close" s={20} /></button>}
          </div>
        ))}
      </Field>
      <button type="button" className="lnk" id="btn_add_phone" onClick={() => { put({ phones: [...d.phones, ''] }); setTimeout(() => document.getElementById(`new_phone_${d.phones.length}`)?.focus()); }}><Ic n="plus" s={20} />Ещё номер</button>
    </section>
  );
  const paper = lines && (
    <section className="fs">
      <button type="button" className="fold" id="btn_new_paper" aria-expanded={more} onClick={() => setMore(!more)}><span><b>Ещё из расписки</b><small>адрес, работа, поручитель, доп. номера</small></span><Ic n="down" s={20} /></button>
      {more && <div className="unf"><LineFields at="new" l={d} errors={errors} onChange={put} /></div>}
    </section>
  );
  const forShop = shops && (
    <section className="fs">
      <h2>Магазин</h2>
      <Field id="select_new_shop" label="Чей это договор" error={errors.shop}>
        {(aria) => (
          <select {...aria} value={d.shop} onChange={(e) => put({ shop: e.target.value }, 'shop')}>
            <option value="">Выберите магазин</option>
            {shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        )}
      </Field>
    </section>
  );

  const make = (cls = '') => <button type="submit" form="new_form" className={`btn xl ${cls}`} id="btn_create_contract" disabled={off || saving}>{saving ? 'Записываем…' : 'Создать договор'}</button>;
  const failed = <div role="alert">{error && <Note id="new_error">{error}</Note>}</div>;
  const live = <p className="sr" role="status" key={tries}>{left > 0 && `Осталось исправить: ${count(left, 'поле', 'поля', 'полей')}`}</p>;

  if (wide) {
    // Before there is a price the months are already in sight, with zeros
    const c = contractOf(rows.length ? d : { ...d, rows: makeSchedule(0, +d.months || 6, today).map((p) => ({ date: p.date, sum: '0' })) }, '', today);
    return (
      <>
        <WidePage title="Новая рассрочка" id="add_client_modal">
          <form className="nf" id="new_form" noValidate onSubmit={submit}><div>{forShop}{money}</div><div>{phone}{client}{paper}</div></form>
          {live}
        </WidePage>
        <aside className="mc sl" aria-label="Что получится">
          <div className="slab blue nsl" style={{ '--lit': 0.35 } as React.CSSProperties}>
            <div className={d.rows.length > 24 ? 'contract thin' : 'contract'} id="new_sum">
              <p className="lab">Сумма договора</p>
              <p className={total >= 1e5 ? 'big six' : 'big'}>{som(total)}{NB}<i>сом</i></p>
              <p className="pale">{words(d, today)}</p>
              <div className="sch"><Plan c={c} today={today} fresh /></div>
            </div>
            {failed}
            <div className="pay">{make('white')}<button type="button" className="lnk" id="btn_new_cancel" onClick={onClose}>Отмена</button></div>
          </div>
        </aside>
      </>
    );
  }
  return (
    <Page title="Новая рассрочка" id="add_client_modal" cls="npg" close onBack={onClose} stick={<>{failed}{make()}</>}>
      <section className={`blue nsum ${d.rows.length > 24 ? 'thin' : ''}`} id="new_sum" aria-live="polite">
        <p className="lab">Сумма договора</p>
        <p className={total >= 1e6 ? 'big six' : 'big'}>{som(total)}<i> сом</i></p>
        <p className="pale">{words(d, today)}</p>
        <Growing d={d} />
      </section>
      <form id="new_form" noValidate onSubmit={submit}>{forShop}{money}{phone}{client}{paper}</form>
      {live}
    </Page>
  );
}
