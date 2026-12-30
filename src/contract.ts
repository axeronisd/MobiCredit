import type { ClientInstallment, Payment, PaymentLogEntry } from './types';
import { contractStatus, contractTotal, paidSum, parseDot, fmt } from './report.ts';

const DAY = 24 * 60 * 60 * 1000;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const som = (n: number) => `${n.toLocaleString('ru-RU')} сом`;

// Anybody with a shop can write to the base past this page. One spoiled contract must not take the whole page of the admin down.
const okPayments = (list: unknown) => Array.isArray(list) && list.every((p) => typeof p?.date === 'string');
export const isReadable = (c: ClientInstallment) => typeof (c.phone ?? '') === 'string' && typeof (c.createdAt ?? '') === 'string' && okPayments(c.payments)
  && Array.isArray(c.paymentLog ?? []) && (c.paymentLog ?? []).every((e) => typeof e?.at === 'string' && (e.before == null || okPayments(e.before.payments)));

// Same day every month; a short month takes its last day, the next one goes back to the original day.
export function addMonths(from: Date, n: number, day = from.getDate()) {
  const lastDay = new Date(from.getFullYear(), from.getMonth() + n + 1, 0).getDate();
  return new Date(from.getFullYear(), from.getMonth() + n, Math.min(day, lastDay));
}

// Equal parts in whole som; the last one takes the rest, so the parts always add up to the sum.
export function splitSum(sum: number, parts: number) {
  const each = Math.min(Math.round(sum / parts), Math.floor(sum / (parts - 1))); // the last part never goes below zero
  return Array.from({ length: parts }, (_, i) => (i < parts - 1 ? each : sum - each * (parts - 1)));
}

// Schedule of a new contract signed on `from`: the first payment is a month later.
export const makeSchedule = (total: number, months: number, from: Date): Payment[] =>
  splitSum(total, months).map((amount, i) => ({
    id: `p-gen-${from.getTime()}-${i}`,
    date: fmt(addMonths(from, i + 1)),
    amount,
    status: 'pending',
  }));

// A contract stores the percent, not the sum: take the shortest percent that gives exactly this sum back.
export function markupFor(price: number, total: number) {
  const exact = (total / price - 1) * 100;
  for (let digits = 1; digits <= 8; digits++) {
    const markupPercent = Number(exact.toFixed(digits));
    if (contractTotal({ phonePrice: price, markupPercent }) === total) return markupPercent;
  }
  return exact;
}

export interface ContractTerms {
  phonePrice: number; // without what was paid at once
  down?: number; // not named: stays as it is
  markupPercent: number;
  months: number;
  firstDate: string; // дд.мм.гггг
}

// Change the terms of a contract. What the client has paid stays: closed payments and the history are not touched,
// only the rest is recounted and split between the open payments. Returns a text when the terms cannot be applied.
export function editContract(c: ClientInstallment, t: ContractTerms): ClientInstallment | string {
  const totalRemaining = contractTotal(t) === contractTotal(c) ? c.totalRemaining : contractTotal(t) - paidSum(c);
  if (totalRemaining < 0) {
    return `Клиент уже внёс ${som(paidSum(c))}, это больше новой суммы договора ${som(contractTotal(t))}.`;
  }
  const rows = c.payments;
  const closed = rows.filter((p) => p.status === 'paid').length;
  if (totalRemaining > 0 && t.months <= closed) {
    return `Уже закрыто платежей: ${closed}. Чтобы осталось куда вписать остаток ${som(totalRemaining)}, срок должен быть не меньше ${closed + 1} мес.`;
  }

  const sameSums = totalRemaining === c.totalRemaining && t.months === rows.length;
  const sums = sameSums
    ? rows.filter((p) => p.status === 'pending').map((p) => p.amount)
    : totalRemaining > 0 ? splitSum(totalRemaining, t.months - closed) : [];

  const last = rows.length ? parseDot(rows[rows.length - 1].date) : null;
  // Added months go on from the last payment; if it stands on the end of a month, the day is the one of longer months
  const day = last && (addMonths(last, 0, 31).getDate() === last.getDate()
    ? Math.max(...rows.map((p) => parseDot(p.date).getDate())) : last.getDate());
  const dateOf = (i: number) =>
    !last || !day || parseDot(t.firstDate).getTime() !== parseDot(rows[0].date).getTime() ? fmt(addMonths(parseDot(t.firstDate), i))
      : i < rows.length ? rows[i].date : fmt(addMonths(last, i - rows.length + 1, day));

  const payments: Payment[] = [];
  rows.forEach((p, i) => {
    if (p.status === 'paid') payments.push(p);
    else if (sums.length) payments.push({ ...p, date: dateOf(i), amount: sums.shift()! });
  });
  while (sums.length) {
    const i = payments.length;
    payments.push({ id: `p-add-${i}`, date: dateOf(i), amount: sums.shift()!, status: 'pending' });
  }
  const { down: was, ...rest } = c, down = t.down ?? was;
  return { ...rest, ...(down && { down }), phonePrice: t.phonePrice, markupPercent: t.markupPercent, totalRemaining, payments };
}

// Compact fingerprint of a schedule: undo is allowed only while the schedule is exactly as the payment left it.
export const scheduleKey = (payments: Payment[]) => payments.map((p) => `${p.date}:${p.amount}:${p.status}`).join('|');

// Accept a payment: close the nearest pending payments, shrink a partly paid one, and write it to the history.
// A payment whose id is already in the history is never written twice: the contract comes back as it is.
export function applyPayment(c: ClientInstallment, amount: number, by: string, now: Date, id = `pay-${now.getTime()}`): ClientInstallment {
  if (c.paymentLog?.some((e) => e.id === id)) return c;
  let left = amount;
  const payments = c.payments.map((p) => {
    if (p.status !== 'pending' || left <= 0) return p;
    if (p.amount <= left) {
      left -= p.amount;
      return { ...p, status: 'paid' as const };
    }
    const rest = Math.round(p.amount - left);
    left = 0;
    return { ...p, amount: rest };
  });
  const totalRemaining = Math.max(0, c.totalRemaining - amount);
  const entry: PaymentLogEntry = {
    id,
    at: now.toISOString(),
    amount,
    by,
    remainingAfter: totalRemaining,
    scheduleAfter: scheduleKey(payments),
    before: { totalRemaining: c.totalRemaining, payments: c.payments },
  };
  return { ...c, totalRemaining, payments, paymentLog: [...(c.paymentLog ?? []), entry] };
}

// The payment that can still be cancelled: the latest active one, if nothing changed the contract after it.
export function lastUndoable(c: ClientInstallment): PaymentLogEntry | null {
  const active = (c.paymentLog ?? []).filter((e) => !e.cancelledAt);
  const last = active[active.length - 1];
  return last && last.remainingAfter === c.totalRemaining && last.scheduleAfter === scheduleKey(c.payments) ? last : null;
}

// Cancel a payment: the contract goes back exactly as it was, the history keeps the entry marked as cancelled.
export function undoPayment(c: ClientInstallment, entryId: string, by: string, now: Date): ClientInstallment | null {
  const e = lastUndoable(c);
  if (!e || e.id !== entryId) return null;
  return {
    ...c,
    totalRemaining: e.before.totalRemaining,
    payments: e.before.payments,
    paymentLog: (c.paymentLog ?? []).map((x) => (x.id === e.id ? { ...x, cancelledAt: now.toISOString(), cancelledBy: by } : x)),
  };
}

// Pending payments of an open contract due within `days` days starting today (1 = today only).
export function dueWithin(c: ClientInstallment, today: Date, days: number) {
  if (c.totalRemaining === 0) return { count: 0, sum: 0 };
  const from = dayStart(today).getTime();
  const to = from + days * DAY;
  const due = c.payments.filter((p) => p.status === 'pending' && parseDot(p.date).getTime() >= from && parseDot(p.date).getTime() < to);
  return { count: due.length, sum: due.reduce((s, p) => s + p.amount, 0) };
}

// Sum of payments accepted (and not cancelled) in the month of `today`.
export function acceptedThisMonth(clients: ClientInstallment[], today: Date) {
  let sum = 0;
  for (const c of clients) {
    for (const e of c.paymentLog ?? []) {
      const at = new Date(e.at);
      if (!e.cancelledAt && at.getFullYear() === today.getFullYear() && at.getMonth() === today.getMonth()) sum += e.amount;
    }
  }
  return sum;
}

export type SortMode = 'next' | 'far' | 'new' | 'old' | 'remaining' | 'least' | 'name' | 'back';
export const SORT_LABEL: Record<SortMode, string> = {
  next: 'Сначала ближайший платёж',
  far: 'Сначала дальний платёж',
  new: 'Сначала новые договоры',
  old: 'Сначала старые договоры',
  remaining: 'Сначала большой остаток',
  least: 'Сначала малый остаток',
  name: 'По фамилии, от А до Я',
  back: 'По фамилии, от Я до А',
};

export function sortClients(list: ClientInstallment[], mode: SortMode, today: Date, createdAt: (c: ClientInstallment) => Date) {
  // Earliest unpaid date (overdue ones come first by nature); closed contracts go last.
  const firstDue = (c: ClientInstallment) => {
    if (c.totalRemaining === 0) return Infinity;
    const dates = c.payments.filter((p) => p.status === 'pending').map((p) => parseDot(p.date).getTime());
    return dates.length ? Math.min(...dates) : Infinity;
  };
  const closed = (c: ClientInstallment) => +(c.totalRemaining === 0); // they stay last whichever way the list is turned
  const byName = (a: ClientInstallment, b: ClientInstallment) =>
    `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'ru');
  const cmp: Record<SortMode, (a: ClientInstallment, b: ClientInstallment) => number> = {
    next: (a, b) => firstDue(a) - firstDue(b) || byName(a, b),
    far: (a, b) => closed(a) - closed(b) || firstDue(b) - firstDue(a) || byName(a, b),
    new: (a, b) => createdAt(b).getTime() - createdAt(a).getTime(),
    old: (a, b) => createdAt(a).getTime() - createdAt(b).getTime(),
    remaining: (a, b) => b.totalRemaining - a.totalRemaining || byName(a, b),
    least: (a, b) => closed(a) - closed(b) || a.totalRemaining - b.totalRemaining || byName(a, b),
    name: byName,
    back: (a, b) => byName(b, a),
  };
  // Infinity - Infinity is NaN: treat as equal
  return [...list].sort((a, b) => cmp[mode](a, b) || 0);
}

// Ready WhatsApp text: overdue sum or the next payment, plus what is left to pay.
export function reminderText(c: ClientInstallment, today: Date): string | null {
  const s = contractStatus(c, today);
  if (s.status === 'Закрыт') return null;
  const what = s.overdueSum > 0 && s.firstOverdue
    ? `Просрочен платёж ${som(s.overdueSum)}, срок был ${fmt(s.firstOverdue)}. Пожалуйста, внесите оплату.`
    : s.next
      ? `Следующий платёж ${som(s.next.amount)} до ${s.next.date}.`
      : '';
  return [`Здравствуйте, ${c.firstName}! Напоминаем о рассрочке за ${c.phoneModel}.`, what, `Остаток долга: ${som(c.totalRemaining)}.`]
    .filter(Boolean)
    .join(' ');
}

// One field may hold several numbers: "0700 123 456, 0555 111 222" or two in a row without a comma.
export const phonesOf = (phone?: string) => (phone ?? '').split(/[,;/|\n]/).flatMap((part) => {
  const digits = part.replace(/\D/g, '');
  if (digits.length <= 15) return part;
  const many = part.match(/[\s().-]*(?:\+?996[\s().-]*)?0?(?:[\s().-]*\d){9}/g) ?? [];
  return many.join('').replace(/\D/g, '') === digits ? many : part;
}).map((p) => p.trim()).filter((p) => /\d/.test(p));

// The full number with the country code, digits only, as wa.me wants it. Shops write it in every way: 0700 123 456,
// 700 123 456, +996 0700 123 456. Empty when it cannot be a phone number: a link would open somebody else's chat.
export function waNumber(phone: string) {
  let d = phone.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 13 && d.startsWith('9960')) d = '996' + d.slice(4);
  if (d.length === 9) d = '996' + d;
  if (d.length === 11 && d.startsWith('8')) d = '7' + d.slice(1); // 8 916 123 45 67 is how Russia and Kazakhstan write +7
  return d.startsWith('996') ? (d.length === 12 ? d : '') : d.length >= 11 && d.length <= 15 ? d : '';
}

const by3 = (d: string) => d.replace(/(\d{3})(?=\d)/g, '$1 ');
// The only way new numbers are saved: +996 700 123 456
export const fullPhone = (phone: string) => {
  const d = waNumber(phone);
  return !d ? phone.trim() : d.startsWith('996') ? `+996 ${by3(d.slice(3))}` : `+${d}`;
};

// What stands in the form after the fixed +996: a pasted code and the leading 0 go away by themselves.
// Another country's number starts with + and stays as it is typed.
export function typedPhone(raw: string) {
  const d = raw.replace(/\D/g, '');
  if (raw.trim().startsWith('+') && !d.startsWith('996')) return '+' + d.slice(0, 15);
  let own = d.replace(/^0+/, '');
  if (own.length > 9 || raw.trim().startsWith('+')) own = own.replace(/^996/, '').replace(/^0+/, '');
  own = own.slice(0, 9);
  return own === d ? raw : own;
}

// Search by phone finds the number however it was written down and however it is typed now.
export const phoneFound = (phone: string | undefined, query: string) => {
  const d = query.replace(/\D/g, '').replace(/^0+/, '');
  return d.length >= 3 && /^[\d\s()+.-]+$/.test(query) && phonesOf(phone).some((p) => waNumber(p).includes(d));
};
