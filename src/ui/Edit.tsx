import React, { useState } from 'react';
import type { ClientInstallment } from '../types';
import { contractTotal, paidSum, parseDot } from '../report';
import { editContract, type ContractTerms } from '../contract';
import { num } from '../draft';
import { fullName } from './Contract';
import { cleanSum } from './PaySheet';
import { Field, Ic, Mini, Note, Sheet, SheetHead } from './parts';
import { farYear, NB, shortDate, som } from './words';

export const ContractMenu = ({ c, onEdit, onDelete, onClose }: { c: ClientInstallment; onEdit: () => void; onDelete: () => void; onClose: () => void }) => (
  <Sheet label="Действия с договором" className="form" onClose={onClose}>
    <SheetHead title={fullName(c)} sub={c.phoneModel} onClose={onClose} />
    <div className="menu">
      <button type="button" id="btn_edit_contract" onClick={onEdit}><Ic n="edit" /><span><b>Изменить договор</b><small>цена, наценка, первый платёж, срок</small></span></button>
      <button type="button" id="btn_delete_contract" className="red" onClick={onDelete}><Ic n="trash" /><span><b>Удалить договор</b><small>навсегда, вместе с историей</small></span></button>
    </div>
  </Sheet>
);

const next = (c: ClientInstallment) => c.payments.find((p) => p.status === 'pending');

// What the contract becomes is counted while typing, by the same rules that will write it
export function EditSheet({ c, today, saving, error, onSave, onClose }: {
  c: ClientInstallment; today: Date; saving: boolean; error: string | null; onSave: (t: ContractTerms) => void; onClose: () => void;
}) {
  const [price, setPrice] = useState(String(c.phonePrice)), [mark, setMark] = useState(String(c.markupPercent).replace('.', ','));
  const [months, setMonths] = useState(String(c.payments.length)), [date, setDate] = useState(() => (c.payments[0]?.date ?? today.toLocaleDateString('ru-RU')).split('.').reverse().join('-'));
  const terms: ContractTerms = { phonePrice: num(price), markupPercent: num(mark), months: +months, firstDate: date.split('-').reverse().join('.') };
  const ready = terms.phonePrice > 0 && mark.trim() !== '' && terms.months >= 1 && terms.months <= 60 && date.slice(0, 4) >= '2000';
  const after = ready ? editContract(c, terms) : 'Впишите цену, наценку, дату и срок от 1 до 60 месяцев.';
  const day = (x: ClientInstallment) => { const p = x.totalRemaining > 0 && next(x); if (!p) return 'нет'; const d = parseDot(p.date); return shortDate(d) + (farYear(d, today) ? NB + farYear(d, today) : ''); };
  const line = (t: string, a: string | number, b: string | number) => <tr><th scope="row">{t}</th><td>{a}</td><td className={a === b ? '' : 'new'}>{b}</td></tr>;
  return (
    <Sheet label={`Изменить договор, ${fullName(c)}`} className="form" onClose={onClose} locked={saving}>
      <SheetHead title="Изменить договор" sub={`${fullName(c)}, ${c.phoneModel}`} onClose={onClose} locked={saving} />
      <form id="edit_form" noValidate onSubmit={(e) => { e.preventDefault(); if (typeof after !== 'string' && !saving) onSave(terms); }}>
        <div className="twin">
          <Field id="edit_price" label="Цена, сом" inputMode="numeric" value={/^\d+$/.test(price) ? som(+price) : price} onChange={(e) => setPrice(cleanSum(e.target.value))} />
          <Field id="edit_mark" label="Наценка, %" inputMode="decimal" value={mark} onChange={(e) => setMark(e.target.value.replace(/[^\d.,]/g, ''))} />
          <Field id="edit_date" label="Первый платёж" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Field id="edit_months" label="Срок, мес" inputMode="numeric" maxLength={2} value={months} onChange={(e) => setMonths(e.target.value.replace(/\D/g, ''))} />
        </div>
        <div id="edit_after" aria-live="polite">
          {typeof after === 'string' ? <Note>{after}</Note> : (
            <>
              <table className="cmp">
                <thead><tr><td /><th scope="col"><Mini c={c} today={today} size={1.35} />Было</th><th scope="col"><Mini c={after} today={today} size={1.35} />Станет</th></tr></thead>
                <tbody>
                  {line('Сумма договора', som(contractTotal(c)), som(contractTotal(after)))}
                  {line('Внесено', som(paidSum(c)), som(paidSum(c)))}
                  {line('Останется', som(c.totalRemaining), som(after.totalRemaining))}
                  {line('Платёж в месяц', som(next(c)?.amount ?? 0), som(next(after)?.amount ?? 0))}
                  {line('Месяцев', c.payments.length, after.payments.length)}
                  {line('Следующий платёж', day(c), day(after))}
                </tbody>
              </table>
              <p className="mut sm">Внесённые деньги, оплаченные платежи и история не изменятся. Остаток делится поровну на неоплаченные месяцы.</p>
            </>
          )}
        </div>
        <div role="alert">{error && <Note id="edit_error">{error}</Note>}</div>
        <button type="submit" className="btn xl" id="btn_edit_save" disabled={typeof after === 'string' || saving}>{saving ? 'Записываем…' : 'Сохранить'}</button>
      </form>
    </Sheet>
  );
}
