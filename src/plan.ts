// What the screens show, counted from contracts. Only reads: money is changed in contract.ts and firebase.ts.
import type { ClientInstallment, PaymentLogEntry } from './types';
import { contractStatus, contractTotal, paidSum, parseDot } from './report.ts';
import { dueWithin, phoneFound } from './contract.ts';

const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const sameDay = (a: Date, b: Date) => start(a).getTime() === start(b).getTime();
const DAY = 24 * 60 * 60 * 1000;
export const daysBetween = (from: Date, to: Date) => Math.round((start(to).getTime() - start(from).getTime()) / DAY);

export type LayerState = 'paid' | 'late' | 'due' | 'wait';
export interface Layer { i: number; date: Date; sum: number; state: LayerState }

// Months of a contract. `due` is what is paid now: today's payment or, when nothing is late or due today, the next one.
export function layersOf(c: ClientInstallment, today: Date): Layer[] {
  const now = start(today).getTime();
  const rows = c.payments.map((p, i): Layer => {
    const date = parseDot(p.date), t = date.getTime();
    return { i, date, sum: p.amount, state: p.status === 'paid' || c.totalRemaining === 0 ? 'paid' : t < now ? 'late' : t === now ? 'due' : 'wait' };
  });
  if (!rows.some((x) => x.state === 'late' || x.state === 'due')) {
    const next = rows.find((x) => x.state === 'wait');
    if (next) next.state = 'due';
  }
  return rows;
}

// Sum the cashier is offered: everything late plus today, or the next payment.
// When nothing is left after it, the whole remaining sum, so that the contract really closes.
export function owedNow(c: ClientInstallment, today: Date) {
  const rows = layersOf(c, today), owe = rows.filter((x) => x.state === 'late' || x.state === 'due');
  const sum = owe.reduce((s, x) => s + x.sum, 0);
  return rows.some((x) => x.state === 'wait') ? Math.min(sum, c.totalRemaining) : c.totalRemaining;
}

// Today's payment inside that sum when something is late too: the words must not call it late
export function todayToo(c: ClientInstallment, today: Date) {
  const rows = layersOf(c, today);
  return rows.some((x) => x.state === 'late') ? rows.filter((x) => x.state === 'due').reduce((s, x) => s + x.sum, 0) : 0;
}

export const paidCount = (c: ClientInstallment) => (c.totalRemaining === 0 ? c.payments.length : c.payments.filter((p) => p.status === 'paid').length);

// Long contracts: late, today's and one or two next months stay as rows, the rest is folded into packs.
export function foldRows(a: Layer[], opened: ReadonlySet<LayerState>): Layer[][] {
  if (a.length <= 6) return a.map((x) => [x]);
  const count = (s: LayerState) => a.filter((x) => x.state === s).length;
  const late = count('late'), near = Math.max(1, Math.min(2, 4 - late - count('due')));
  let waits = 0;
  const rows: Layer[][] = [];
  let pack: Layer[] | null = null;
  for (const x of a) {
    const single = opened.has(x.state) || x.state === 'due' || (x.state === 'late' && late <= 3) || (x.state === 'wait' && waits++ < near);
    if (!single && pack && pack[0].state === x.state) pack.push(x);
    else { rows.push([x]); pack = single ? null : rows[rows.length - 1]; }
  }
  return rows;
}

export type GroupKey = 'late' | 'today' | 'week';
export interface Person {
  c: ClientInstallment;
  owed: number; // what was asked for before the payment just accepted
  done?: number; // accepted a moment ago
}
export const stillOwed = (a: Person[]) => a.reduce((s, p) => s + Math.max(0, p.owed - (p.done ?? 0)), 0);

// Who pays now. Everyone stands in one group only: late first, then today, then the next six days.
// `just`: the payment accepted a moment ago; its row stays where it was and says so, instead of jumping away.
export function homeGroups(clients: ClientInstallment[], today: Date, just?: { id: string; entry: PaymentLogEntry }): Record<GroupKey, Person[]> {
  const g: Record<GroupKey, Person[]> = { late: [], today: [], week: [] };
  const first = new Map<string, number>();
  for (const c of clients) {
    const paid = just?.id === c.id ? just.entry : undefined;
    const was = paid ? { ...c, ...paid.before } : c;
    if (was.totalRemaining === 0) continue;
    const key = contractStatus(was, today).overdueCount ? 'late' : dueWithin(was, today, 1).count ? 'today' : dueWithin(was, today, 7).count ? 'week' : null;
    if (!key) continue;
    g[key].push({ c, owed: owedNow(was, today), done: paid?.amount });
    first.set(c.id, Math.min(...was.payments.filter((x) => x.status === 'pending').map((x) => parseDot(x.date).getTime())));
  }
  const byName = (a: Person, b: Person) => `${a.c.lastName} ${a.c.firstName}`.localeCompare(`${b.c.lastName} ${b.c.firstName}`, 'ru');
  const byDate = (a: Person, b: Person) => first.get(a.c.id)! - first.get(b.c.id)!;
  g.late.sort((a, b) => byDate(a, b) || b.owed - a.owed);
  g.today.sort(byName);
  g.week.sort((a, b) => byDate(a, b) || byName(a, b));
  return g;
}

export interface Taken { c: ClientInstallment; e: PaymentLogEntry; at: Date }

// Accepted payments of one month, newest first; cancelled ones are not money.
export function takenInMonth(clients: ClientInstallment[], month: Date): Taken[] {
  return clients
    .flatMap((c) => (c.paymentLog ?? []).filter((e) => !e.cancelledAt).map((e) => ({ c, e, at: new Date(e.at) })))
    .filter(({ at }) => at.getFullYear() === month.getFullYear() && at.getMonth() === month.getMonth())
    .sort((a, b) => b.at.getTime() - a.at.getTime());
}
export const takenOn = (taken: Taken[], day: Date) => taken.filter((t) => sameDay(t.at, day));
export const sumOf = (taken: Taken[]) => taken.reduce((s, t) => s + t.e.amount, 0);

// Money by days of the month: [0] is the 1st.
export function byDays(taken: Taken[], month: Date) {
  const days = Array.from({ length: new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate() }, () => 0);
  for (const t of taken) days[t.at.getDate() - 1] += t.e.amount;
  return days;
}

// Plan of the month: already accepted plus what is still unpaid with a date in this month. Debts of earlier months are not
// counted, otherwise an old bad debt would make every month look unfinished.
export function monthPlan(clients: ClientInstallment[], got: number, today: Date) {
  let left = 0;
  for (const c of clients) {
    if (c.totalRemaining === 0) continue;
    for (const p of c.payments) {
      const d = parseDot(p.date);
      if (p.status === 'pending' && d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth()) left += p.amount;
    }
  }
  return got + left;
}

// Accepted in the whole previous month, or null when the payment history begins later than that month:
// comparing with a half-recorded month would be a lie.
export function lastMonthTaken(clients: ClientInstallment[], today: Date) {
  const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const began = clients.some((c) => c.paymentLog?.some((e) => new Date(e.at) < prev));
  return began ? sumOf(takenInMonth(clients, prev)) : null;
}

export function matches(c: ClientInstallment, term: string) {
  const text = `${c.firstName} ${c.lastName} ${c.firstName} ${c.phoneModel} ${c.imei} ${c.inn} ${c.phone || ''}`.toLowerCase();
  const q = term.trim().toLowerCase();
  // Words may come in any order («Иванов iPhone»); a phone may be typed without the spaces it is stored with
  return text.includes(q) || (/\p{L}/u.test(q) && q.split(/\s+/).every((w) => text.includes(w))) || (/^[\d\s+()-]{3,}$/.test(q) && text.replace(/[^\d,]/g, '').includes(q.replace(/\D/g, ''))) || phoneFound(c.phone, q);
}

// Paid before the history began (10.12.2026): the sum is known, the date and the cashier are not.
export const paidBeforeLog = (c: ClientInstallment) =>
  Math.max(0, paidSum(c) - (c.paymentLog ?? []).reduce((s, e) => s + (e.cancelledAt ? 0 : e.amount), 0));

// Pages opened before the evening of 28.12.2026 number a payment with the time alone, newer ones add six letters. The rules that
// come with the subscription refuse such a page in silence, so the admin has to know whose it is.
// shortcut: judged by the last payment of a login, so of one login on two phones only the later one is seen; write the version into the payment if that happens
export function oldPages(clients: ClientInstallment[], now: Date) {
  const last = new Map<string, PaymentLogEntry>();
  for (const e of clients.flatMap((c) => c.paymentLog ?? [])) if (e.by && !(e.at <= (last.get(e.by)?.at ?? ''))) last.set(e.by, e);
  return [...last.values()].filter((e) => /^pay-\d+$/.test(e.id) && now.getTime() - Date.parse(e.at) < 7 * DAY && e.at > '2026-12-28T22:08')
    .map((e) => ({ by: e.by!, at: new Date(e.at) })).sort((a, b) => b.at.getTime() - a.at.getTime());
}

export interface ShopTotals { deals: number; left: number; all: number; late: number; lateSum: number }
// Sums of every shop for the admin. Contracts without a shop come under an empty key: they must not get lost.
export function shopTotals(clients: ClientInstallment[], today: Date): Map<string, ShopTotals> {
  const by = new Map<string, ShopTotals>();
  for (const c of clients) {
    const key = c.tenantId ?? '', s = contractStatus(c, today);
    const t = by.get(key) ?? { deals: 0, left: 0, all: 0, late: 0, lateSum: 0 };
    by.set(key, { deals: t.deals + 1, left: t.left + c.totalRemaining, all: t.all + contractTotal(c), late: t.late + (s.overdueCount ? 1 : 0), lateSum: t.lateSum + s.overdueSum });
  }
  return by;
}
