// One client is one ИНН inside one shop. By phone people cannot be joined: a number is often shared by a family.
import type { ClientInstallment } from './types';
import { contractStatus, parseDot } from './report.ts';
import { daysBetween } from './plan.ts';

// Empty for a contract without a usable ИНН: «0» or «111111» typed to get past the field would join strangers
export function personKey(c: ClientInstallment) {
  const inn = (c.inn ?? '').replace(/\s/g, '').toUpperCase();
  return inn.length > 5 && new Set(inn).size > 1 ? `${c.tenantId ?? ''}|${inn}` : '';
}

export function groupPeople(clients: ClientInstallment[]) {
  const people = new Map<string, ClientInstallment[]>();
  for (const c of clients) {
    const key = personKey(c);
    if (key) people.set(key, [...(people.get(key) ?? []), c]);
  }
  return people;
}

// Late ones first, then by the next payment, closed ones last with the newest on top
export function inOrder(list: ClientInstallment[], today: Date, signedOn: (c: ClientInstallment) => Date) {
  const next = (c: ClientInstallment) => Math.min(...c.payments.filter((p) => p.status === 'pending').map((p) => parseDot(p.date).getTime()));
  const rank = (c: ClientInstallment) => (contractStatus(c, today).overdueCount ? 0 : c.totalRemaining ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || (rank(a) === 2 ? signedOn(b).getTime() - signedOn(a).getTime() : next(a) - next(b)) || 0);
}

export interface Habit {
  rows: { due: Date; late: number; paid: boolean }[]; // by the date of the schedule; `late`: how many days the shop waited
  unknown: number; // paid, but nobody wrote down when: before the history of payments began
}
// A month is paid on the day of the payment that closed it. What is not paid yet counts as late up to today.
export function habitOf(list: ClientInstallment[], today: Date): Habit {
  const rows: Habit['rows'] = [];
  let unknown = 0;
  for (const c of list) {
    const closed = new Map<string, Date>();
    for (const e of c.paymentLog ?? []) {
      if (e.cancelledAt || !e.before || !e.scheduleAfter) continue; // written past this page
      const after = e.scheduleAfter.split('|');
      e.before.payments.forEach((p, i) => { if (p.status === 'pending' && after[i]?.endsWith(':paid')) closed.set(p.id, new Date(e.at)); });
    }
    for (const p of c.payments) {
      const due = parseDot(p.date), day = closed.get(p.id);
      if (p.status === 'paid') day ? rows.push({ due, late: Math.max(0, daysBetween(due, day)), paid: true }) : unknown++;
      else if (c.totalRemaining > 0 && daysBetween(due, today) > 0) rows.push({ due, late: daysBetween(due, today), paid: false });
    }
  }
  return { rows: rows.sort((a, b) => a.due.getTime() - b.due.getTime()), unknown };
}
