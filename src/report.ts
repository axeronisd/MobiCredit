import type { ClientInstallment } from './types';

const DAY = 24 * 60 * 60 * 1000;
export const parseDot = (s: string) => {
  const [d, m, y] = s.split('.').map(Number);
  return new Date(y, m - 1, d);
};
export const fmt = (d: Date) => d.toLocaleDateString('ru-RU');

// Contract sum everywhere in the app: price + markup, whole som.
export const contractTotal = (c: Pick<ClientInstallment, 'phonePrice' | 'markupPercent'>) =>
  Math.round(c.phonePrice * (1 + c.markupPercent / 100));

// What the history says was paid (cancelled payments do not count); payments before 10.12.2026 left no history.
const paidByHistory = (c: ClientInstallment) => (c.paymentLog ?? []).reduce((s, e) => s + (e.cancelledAt ? 0 : e.amount), 0);
// Contracts made before 29.12.2026 keep the percent rounded to 0.1, so their own sum may be some som off.
const roundingOf = (c: ClientInstallment) => 1 + c.phonePrice * 0.0005;

// What the client has paid: total minus remaining, or the exact history when the two differ only by that rounding.
export function paidSum(c: ClientInstallment) {
  const byContract = contractTotal(c) - c.totalRemaining;
  const byHistory = paidByHistory(c);
  return Math.abs(byContract - byHistory) <= roundingOf(c) ? byHistory : byContract;
}

export interface ContractStatus {
  total: number; // сумма договора, считается как в приложении: цена + наценка
  paid: number;
  overdueSum: number;
  overdueCount: number;
  firstOverdue: Date | null;
  daysOverdue: number;
  next: { date: string; amount: number } | null;
  status: 'Закрыт' | 'Просрочка' | 'Активен';
}

export function contractStatus(c: ClientInstallment, today: Date): ContractStatus {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const total = contractTotal(c);
  const closed = c.totalRemaining === 0;
  const pending = closed ? [] : c.payments.filter((p) => p.status === 'pending');
  const overdue = pending.filter((p) => parseDot(p.date) < start);
  const firstOverdue = overdue.length ? new Date(Math.min(...overdue.map((p) => parseDot(p.date).getTime()))) : null;
  const next = pending.find((p) => parseDot(p.date) >= start);
  return {
    total,
    paid: Math.max(0, total - c.totalRemaining),
    overdueSum: overdue.reduce((s, p) => s + p.amount, 0),
    overdueCount: overdue.length,
    firstOverdue,
    daysOverdue: firstOverdue ? Math.round((start.getTime() - firstOverdue.getTime()) / DAY) : 0,
    next: next ? { date: next.date, amount: next.amount } : null,
    status: closed ? 'Закрыт' : overdue.length ? 'Просрочка' : 'Активен',
  };
}

// Where the remaining sum does not follow from the schedule and the payment history. Only reads, changes nothing.
// A payment fully overwritten by another device leaves no trace here: only the shop's own cash records show it.
export function balanceProblems(c: ClientInstallment): string[] {
  const problems: string[] = [];
  const som = (n: number) => `${n.toLocaleString('ru-RU')} сом`;
  const pending = c.payments.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amount, 0);
  if (Math.abs(pending - c.totalRemaining) >= 1) problems.push(`Неоплаченные платежи в графике ${som(pending)}, а остаток ${som(c.totalRemaining)}`);

  // Holds after an honest change of price or term too: such a change moves the total and the remaining sum together
  const counted = contractTotal(c) - c.totalRemaining;
  const taken = paidByHistory(c);
  if (taken - counted > roundingOf(c)) problems.push(`По истории внесено ${som(taken)}, а в остатке учтено только ${som(counted)}`);
  return problems;
}
