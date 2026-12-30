// A new contract while it is being filled in: what is typed, the schedule it gives, what is missing.
import type { ClientInstallment } from './types';
import { addMonths, fullPhone, makeSchedule, markupFor, typedPhone, waNumber } from './contract.ts';
import { fmt, parseDot } from './report.ts';

// The lines of the paper contract that may stay empty: written in a new contract or added to a ready one
export interface Lines {
  address: string;
  job: string;
  surety: string;
  suretyPhone: string;
  kin: { who: string; phone: string }[];
}

export interface Draft extends Lines {
  id: string; // one number from opening the form to success: a repeat after a lost answer cannot make a second contract
  shop: string; // only the admin outside a shop chooses it
  price: string;
  down: string; // paid at once: only the rest goes into the instalments and takes the markup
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

export const linesOf = (c?: ClientInstallment): Lines => ({
  address: c?.address ?? '', job: c?.job ?? '', surety: c?.guarantor?.name ?? '', suretyPhone: typedPhone(c?.guarantor?.phone ?? ''),
  kin: [0, 1].map((i) => ({ who: c?.kin?.[i]?.who ?? '', phone: typedPhone(c?.kin?.[i]?.phone ?? '') })),
});

export const newDraft = (now: Date): Draft => ({
  id: `cl-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
  shop: '', price: '', down: '', mark: '15', kind: 'percent', months: '6', rows: [], model: '', imei: '', last: '', given: '', inn: '', phones: [''],
  ...linesOf(),
});

export const num = (typed: string) => parseFloat(typed.replace(',', '.')) || 0;
export const baseOf = (d: Draft) => num(d.price) - num(d.down);
export const extraOf = (d: Draft) => (d.kind === 'percent' ? Math.round((baseOf(d) * num(d.mark)) / 100) : num(d.mark));
export const totalOf = (d: Draft) => d.rows.reduce((s, r) => s + num(r.sum), 0);
const monthsOk = (d: Draft) => /^\d+$/.test(d.months) && +d.months >= 1 && +d.months <= 60;

// Price, markup or months changed: the schedule is counted again. The date set by hand stays, sums set by hand do not.
export function recount(d: Draft, now: Date): Draft {
  if (!monthsOk(d)) return d;
  const total = Math.round(baseOf(d) + extraOf(d));
  if (!(baseOf(d) > 0) || !(total > 0)) return { ...d, rows: [] };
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
  return { ...next, kind: 'fixed', mark: String(Math.max(0, totalOf(next) - baseOf(d))) };
}

// The same markup said the other way: the sum of the contract does not move
export function setKind(d: Draft, kind: Draft['kind'], now: Date): Draft {
  if (kind === d.kind) return d;
  const price = baseOf(d), extra = extraOf(d);
  const mark = kind === 'fixed' ? String(extra) : price > 0 ? String(markupFor(price, price + extra)).replace('.', ',') : '15';
  return recount({ ...d, kind, mark }, now);
}

// Which number has to be corrected; -1 when all of them can be called
export const wrongPhone = (d: Draft) => d.phones.findIndex((p) => p.trim() && !waNumber(p));

const phoneError = (p: string) => (!p.trim() || waNumber(p) ? undefined : p.startsWith('+') ? 'В номере не хватает цифр' : 'В номере должно быть 9 цифр после +996');

// A half-filled line is named, or its other half would be lost without a word
export type LineErrors = Partial<Record<'surety' | 'surety_phone' | 'kin_phone_0' | 'kin_phone_1', string>>;
export function checkLines(l: Lines): LineErrors {
  const e: LineErrors = {}, tel = phoneError(l.suretyPhone);
  if (l.suretyPhone.trim() && !l.surety.trim()) e.surety = 'Впишите ФИО поручителя';
  if (tel) e.surety_phone = tel;
  l.kin.forEach((k, i) => {
    const wrong = k.who.trim() && !k.phone.trim() ? 'Впишите номер' : phoneError(k.phone);
    if (wrong) e[`kin_phone_${i}` as keyof LineErrors] = wrong;
  });
  return e;
}

// Empty lines are not written at all
export function withLines({ address: _a, job: _j, guarantor: _g, kin: _k, ...c }: ClientInstallment, l: Lines): ClientInstallment {
  const kin = l.kin.filter((k) => k.phone.trim());
  return {
    ...c,
    ...(l.address.trim() && { address: l.address.trim() }), ...(l.job.trim() && { job: l.job.trim() }),
    ...(l.surety.trim() && { guarantor: { name: l.surety.trim(), ...(l.suretyPhone.trim() && { phone: fullPhone(l.suretyPhone) }) } }),
    ...(kin.length && { kin: kin.map((k) => ({ who: k.who.trim() || 'Доп. номер', phone: fullPhone(k.phone) })) }),
  };
}

export type DraftErrors = LineErrors & Partial<Record<'shop' | 'price' | 'down' | 'mark' | 'months' | 'rows' | 'model' | 'imei' | 'last' | 'given' | 'inn' | 'phones', string>>;
export function checkDraft(d: Draft, needsShop: boolean): DraftErrors {
  const e: DraftErrors = {}, price = baseOf(d);
  if (needsShop && !d.shop) e.shop = 'Выберите магазин';
  if (!(num(d.price) > 0)) e.price = 'Впишите цену телефона';
  else if (!Number.isInteger(num(d.price))) e.price = 'Впишите цену целыми сомами';
  if (!Number.isInteger(num(d.down))) e.down = 'Впишите взнос целыми сомами';
  else if (num(d.price) > 0 && !(price > 0)) e.down = 'Взнос должен быть меньше цены';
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
  if (wrong >= 0) e.phones = phoneError(d.phones[wrong]);
  else if (!d.phones.some((p) => p.trim())) e.phones = 'Впишите хотя бы один телефон';
  return { ...e, ...checkLines(d) };
}

export function contractOf(d: Draft, tenantId: string, now: Date): ClientInstallment {
  const total = totalOf(d), price = baseOf(d);
  return withLines({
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
    ...(num(d.down) > 0 && { down: num(d.down) }),
  }, d);
}

// After a lost answer the contract may be found already written, but with what was typed at that time
export const sameContract = (a: ClientInstallment, b: ClientInstallment) => {
  const key = (c: ClientInstallment) => JSON.stringify([c.tenantId, c.firstName, c.lastName, c.inn, c.phoneModel, c.phone, c.imei, c.phonePrice, c.totalRemaining, c.payments.map((p) => [p.date, p.amount]),
    c.down, c.address, c.job, c.guarantor?.name, c.guarantor?.phone, c.kin?.map((k) => [k.who, k.phone])]);
  return key(a) === key(b);
};
