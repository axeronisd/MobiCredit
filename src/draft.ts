// A new contract while it is being filled in: what is typed, the schedule it gives, what is missing.
import type { ClientInstallment } from './types';
import { addMonths, fullPhone, makeSchedule, markupFor, waNumber } from './contract.ts';
import { fmt, parseDot } from './report.ts';

export interface Draft {
  id: string; // one number from opening the form to success: a repeat after a lost answer cannot make a second contract
  shop: string; // only the admin outside a shop chooses it
  price: string;
  mark: string;
  kind: 'percent' | 'fixed';
  months: string;
  first?: string; // date of the first payment set by hand, dd.mm.yyyy
  rows: { date: string; sum: string }[]; // empty until there is a price
  model: string;
  imei: string;
  last: string;
  given: string;
  inn: string;
  phones: string[];
  sent?: boolean; // a try went out and no answer came: the contract may already exist
}

export const newDraft = (now: Date): Draft => ({
  id: `cl-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
  shop: '', price: '', mark: '15', kind: 'percent', months: '6', rows: [], model: '', imei: '', last: '', given: '', inn: '', phones: [''],
});

export const num = (typed: string) => parseFloat(typed.replace(',', '.')) || 0;
export const extraOf = (d: Draft) => (d.kind === 'percent' ? Math.round((num(d.price) * num(d.mark)) / 100) : num(d.mark));
export const totalOf = (d: Draft) => d.rows.reduce((s, r) => s + num(r.sum), 0);
const monthsOk = (d: Draft) => /^\d+$/.test(d.months) && +d.months >= 1 && +d.months <= 60;

// Price, markup or months changed: the schedule is counted again. The date set by hand stays, sums set by hand do not.
export function recount(d: Draft, now: Date): Draft {
  if (!monthsOk(d)) return d;
  const total = Math.round(num(d.price) + extraOf(d));
  if (!(num(d.price) > 0) || !(total > 0)) return { ...d, rows: [] };
  const rows = makeSchedule(total, +d.months, now).map((p) => ({ date: p.date, sum: String(p.amount) }));
  return moveFirst({ ...d, rows }, d.first);
}

// The first date moves all the others, month by month
const moveFirst = (d: Draft, first?: string): Draft =>
  first ? { ...d, first, rows: d.rows.map((r, i) => ({ ...r, date: i ? fmt(addMonths(parseDot(first), i)) : first })) } : d;
export const setDate = (d: Draft, i: number, date: string): Draft =>
  i === 0 ? moveFirst(d, date) : { ...d, rows: d.rows.map((r, k) => (k === i ? { ...r, date } : r)) };

// A sum changed by hand stays in its month only; the markup becomes what the sums give over the price
export function setSum(d: Draft, i: number, sum: string): Draft {
  const next = { ...d, rows: d.rows.map((r, k) => (k === i ? { ...r, sum } : r)) };
  return { ...next, kind: 'fixed', mark: String(Math.max(0, totalOf(next) - num(d.price))) };
}

// The same markup said the other way: the sum of the contract does not move
export function setKind(d: Draft, kind: Draft['kind'], now: Date): Draft {
  if (kind === d.kind) return d;
  const price = num(d.price), extra = extraOf(d);
  const mark = kind === 'fixed' ? String(extra) : price > 0 ? String(markupFor(price, price + extra)).replace('.', ',') : '15';
  return recount({ ...d, kind, mark }, now);
}

// Which number has to be corrected; -1 when all of them can be called
export const wrongPhone = (d: Draft) => d.phones.findIndex((p) => p.trim() && !waNumber(p));

export type DraftErrors = Partial<Record<'shop' | 'price' | 'mark' | 'months' | 'rows' | 'model' | 'imei' | 'last' | 'given' | 'inn' | 'phones', string>>;
export function checkDraft(d: Draft, needsShop: boolean): DraftErrors {
  const e: DraftErrors = {}, price = num(d.price);
  if (needsShop && !d.shop) e.shop = 'Выберите магазин';
  if (!(price > 0)) e.price = 'Впишите цену телефона';
  else if (!Number.isInteger(price)) e.price = 'Впишите цену целыми сомами';
  if (price > 0 && (num(d.mark) < 0 || (extraOf(d) / price) * 100 > 2000)) e.mark = 'Наценка от 0 до 2000%';
  else if (!Number.isInteger(extraOf(d))) e.mark = 'Впишите наценку целыми сомами';
  if (!monthsOk(d)) e.months = 'Срок от 1 до 60 месяцев';
  if (d.rows.some((r) => !Number.isInteger(num(r.sum)))) e.rows = 'Суммы платежей впишите целыми сомами';
  else if (d.rows.some((r) => !(parseDot(r.date).getFullYear() >= 2000))) e.rows = 'Проверьте даты платежей';
  else if (d.rows.length && totalOf(d) < price) e.rows = 'Платежи вместе меньше цены телефона';
  if (!d.model.trim()) e.model = 'Впишите модель';
  if (!d.imei.trim()) e.imei = 'Впишите IMEI';
  if (!d.last.trim()) e.last = 'Впишите фамилию';
  if (!d.given.trim()) e.given = 'Впишите имя';
  if (!d.inn.trim()) e.inn = 'Впишите ИНН или номер паспорта';
  const wrong = wrongPhone(d);
  if (wrong >= 0) e.phones = d.phones[wrong].startsWith('+') ? 'В номере не хватает цифр' : 'В номере должно быть 9 цифр после +996';
  else if (!d.phones.some((p) => p.trim())) e.phones = 'Впишите хотя бы один телефон';
  return e;
}

export function contractOf(d: Draft, tenantId: string, now: Date): ClientInstallment {
  const total = totalOf(d), price = num(d.price);
  return {
    id: d.id,
    tenantId,
    firstName: d.given.trim(),
    lastName: d.last.trim(),
    inn: d.inn.trim(),
    phoneModel: d.model.trim(),
    phone: d.phones.filter((p) => p.trim()).map(fullPhone).join(', '),
    imei: d.imei.trim(),
    phonePrice: price,
    markupPercent: price > 0 ? markupFor(price, total) : 0,
    totalRemaining: total,
    payments: d.rows.map((r, i) => ({ id: `p-gen-${now.getTime()}-${i}`, date: r.date, amount: num(r.sum), status: 'pending' })),
    createdAt: now.toISOString(),
  };
}

// After a lost answer the contract may be found already written, but with what was typed at that time
export const sameContract = (a: ClientInstallment, b: ClientInstallment) => {
  const key = (c: ClientInstallment) => JSON.stringify([c.tenantId, c.firstName, c.lastName, c.inn, c.phoneModel, c.phone, c.imei, c.phonePrice, c.totalRemaining, c.payments.map((p) => [p.date, p.amount])]);
  return key(a) === key(b);
};
