import type { ClientInstallment, Payment, PaymentLogEntry } from './types';
import { contractStatus, parseDot, fmt } from './report.ts';

const DAY = 24 * 60 * 60 * 1000;
const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const som = (n: number) => `${n.toLocaleString('ru-RU')} сом`;

// Compact fingerprint of a schedule: undo is allowed only while the schedule is exactly as the payment left it.
export const scheduleKey = (payments: Payment[]) => payments.map((p) => `${p.date}:${p.amount}:${p.status}`).join('|');

// Accept a payment: close the nearest pending payments, shrink a partly paid one, and write it to the history.
export function applyPayment(c: ClientInstallment, amount: number, by: string, now: Date): ClientInstallment {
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
    id: `pay-${now.getTime()}`,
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

export type SortMode = 'debt' | 'next' | 'new' | 'old' | 'remaining' | 'name';
export const SORT_LABEL: Record<SortMode, string> = {
  debt: 'Сначала должники',
  next: 'Ближайший платёж',
  new: 'Сначала новые',
  old: 'Сначала старые',
  remaining: 'Больший остаток',
  name: 'По фамилии',
};

export function sortClients(list: ClientInstallment[], mode: SortMode, today: Date, createdAt: (c: ClientInstallment) => Date) {
  const st = new Map(list.map((c) => [c.id, contractStatus(c, today)]));
  // Earliest unpaid date (overdue ones come first by nature); closed contracts go last.
  const firstDue = (c: ClientInstallment) => {
    if (c.totalRemaining === 0) return Infinity;
    const dates = c.payments.filter((p) => p.status === 'pending').map((p) => parseDot(p.date).getTime());
    return dates.length ? Math.min(...dates) : Infinity;
  };
  const byName = (a: ClientInstallment, b: ClientInstallment) =>
    `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`, 'ru');
  const cmp: Record<SortMode, (a: ClientInstallment, b: ClientInstallment) => number> = {
    debt: (a, b) =>
      st.get(b.id)!.daysOverdue - st.get(a.id)!.daysOverdue ||
      st.get(b.id)!.overdueSum - st.get(a.id)!.overdueSum ||
      firstDue(a) - firstDue(b) ||
      byName(a, b),
    next: (a, b) => firstDue(a) - firstDue(b) || byName(a, b),
    new: (a, b) => createdAt(b).getTime() - createdAt(a).getTime(),
    old: (a, b) => createdAt(a).getTime() - createdAt(b).getTime(),
    remaining: (a, b) => b.totalRemaining - a.totalRemaining || byName(a, b),
    name: byName,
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

// wa.me needs the number with the country code; Kyrgyz numbers are often written as 0700 123 456.
export function waNumber(phone: string) {
  const d = phone.replace(/\D/g, '');
  if (d.length === 10 && d.startsWith('0')) return '996' + d.slice(1);
  if (d.length === 9) return '996' + d;
  return d;
}
