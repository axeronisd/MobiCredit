// Money of a shop for a period. Payments are taken by the day they were accepted, contracts by the day they were signed.
import type { ClientInstallment } from './types';
import { parseDot } from './report.ts';
import { daysBetween, paidBeforeLog, sumOf, type Taken } from './plan.ts';
import { dayPlus, inRange, type Range } from './period.ts';

const written = (clients: ClientInstallment[]): Taken[] => clients.flatMap((c) => (c.paymentLog ?? []).map((e) => ({ c, e, at: new Date(e.at) })));
// Rows of the file «Принятые платежи»: cancelled ones are there too
export const writtenIn = (clients: ClientInstallment[], r: Range) => written(clients).filter((t) => inRange(t.at, r)).length;

export interface Money {
  from: Date; // both days are included
  to: Date;
  days: number;
  byDay: boolean; // up to two months a column is a day, then a month
  cols: { date: Date; sum: number }[];
  taken: Taken[];
  got: number;
  late: number; // by the schedule of these days, not paid
  today: number;
  prev: number | null | undefined; // the same number of days before; null: the history begins later; undefined: there is no «before»
  began: Date | null; // the first payment ever written
  unknown: number; // paid before the history began: the sum is known, the days are not
}

export function moneyOf(clients: ClientInstallment[], r: Range, now: Date, signedOn: (c: ClientInstallment) => Date): Money {
  const today = dayPlus(now), all = written(clients);
  const first = (dates: Date[]) => { const t = dates.map(Number).filter(Number.isFinite); return t.length ? dayPlus(new Date(t.reduce((a, b) => Math.min(a, b)))) : null; };
  const began = first(all.map((t) => t.at));
  const last = r.to && r.to < today ? r.to : today;
  const from = r.from ?? first([...all.map((t) => t.at), ...clients.map(signedOn)]) ?? last, to = from > last ? from : last;
  const taken = all.filter((t) => !t.e.cancelledAt && inRange(t.at, { from, to })), got = sumOf(taken);

  // Empty years before the first written payment say nothing: a long chart begins with it. A shop of one day still gets a week.
  const month = dayPlus(to, -29), week = dayPlus(to, -6), since = began && began < month ? began : month;
  const open = from < since ? since : !r.from && from > week ? week : from;
  const byDay = daysBetween(open, to) < 62, sums = new Map<number, number>();
  const column = (d: Date) => (byDay ? dayPlus(d) : new Date(d.getFullYear(), d.getMonth(), 1)).getTime();
  for (let d = open; d <= to; d = dayPlus(d, 1)) sums.set(column(d), 0);
  for (const t of taken) sums.set(column(t.at), (sums.get(column(t.at)) ?? 0) + t.e.amount);

  let late = 0, due = 0;
  for (const c of clients) {
    if (c.totalRemaining === 0) continue;
    for (const p of c.payments) {
      const d = parseDot(p.date);
      if (p.status !== 'pending' || !inRange(d, { from, to })) continue;
      if (d < today) late += p.amount; else if (d.getTime() === today.getTime()) due += p.amount;
    }
  }
  const days = daysBetween(from, to) + 1, before = dayPlus(from, -days);
  const prev = !r.from ? undefined : !began || began > before ? null : sumOf(all.filter((t) => !t.e.cancelledAt && inRange(t.at, { from: before, to: dayPlus(from, -1) })));
  const unknown = !began || from < began ? clients.reduce((s, c) => s + paidBeforeLog(c), 0) : 0;
  return { from, to, days, byDay, cols: [...sums].sort((a, b) => a[0] - b[0]).map(([t, sum]) => ({ date: new Date(t), sum })), taken, got, late, today: due, prev, began, unknown };
}

// Whose money it is, the biggest first
export function shares(taken: Taken[], name: (t: Taken) => string) {
  const by = new Map<string, number>();
  for (const t of taken) by.set(name(t), (by.get(name(t)) ?? 0) + t.e.amount);
  return [...by].sort((a, b) => b[1] - a[1]);
}

// The shop's earnings: a closed contract has earned all of its markup, an open one the same share as its paid months.
export function marginOf(clients: ClientInstallment[]) {
  let total = 0, earned = 0;
  for (const c of clients) {
    const margin = Math.round(c.phonePrice * (c.markupPercent / 100)), cost = Math.round(c.phonePrice * (1 + c.markupPercent / 100));
    const paid = c.payments.filter((p) => p.status === 'paid').reduce((s, p) => s + p.amount, 0);
    total += margin;
    earned += c.totalRemaining === 0 ? margin : cost > 0 ? Math.max(0, Math.min(margin, Math.round((paid / cost) * margin))) : 0;
  }
  return { total, earned, expected: total - earned };
}

// What the schedule still brings: the rest of this month, the months after it, and in the last row, without a month, all that comes later.
// What is already late is not here.
export function aheadOf(clients: ClientInstallment[], now: Date, months = 6) {
  const today = dayPlus(now), by = Array.from({ length: months + 1 }, (_, i) => ({ month: i < months ? new Date(today.getFullYear(), today.getMonth() + i, 1) : undefined, sum: 0 }));
  for (const c of clients) if (c.totalRemaining > 0) for (const p of c.payments) {
    const d = parseDot(p.date), at = (d.getFullYear() - today.getFullYear()) * 12 + d.getMonth() - today.getMonth();
    if (p.status === 'pending' && d >= today) by[Math.min(at, months)].sum += p.amount;
  }
  while (by.length && !by.at(-1)!.sum) by.pop();
  return by;
}

export function countsOf(clients: ClientInstallment[]) {
  const open = clients.filter((c) => c.totalRemaining > 0);
  return { all: clients.length, open: open.length, closed: clients.length - open.length, left: open.reduce((s, c) => s + c.totalRemaining, 0) };
}
