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

// Excel needs long numbers (ИНН, IMEI, phones) as text, or it shows 1,23E+13 and eats digits.
const asText = (s?: string) => ({ text: s ?? '' });
type Cell = string | number | { text: string } | null | undefined;

const cell = (v: Cell) => {
  if (v == null) return '';
  if (typeof v === 'number') return String(v);
  let s: string;
  if (typeof v === 'object') s = `="${v.text.replace(/"/g, '""')}"`;
  else s = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v; // a value must never start a formula
  return /[",;\t\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// Russian Excel opens UTF-8 CSV correctly with a BOM and ';' between columns.
export const toCsv = (rows: Cell[][]) => '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');

// `earnings`: false for the cashier, then neither the markup nor the price it can be counted from is in the file
export function contractsReport(clients: ClientInstallment[], shopName: (tenantId?: string) => string, today: Date, earnings = true) {
  const head = [
    '№', 'Магазин', 'Дата договора', 'Фамилия', 'Имя', 'ИНН / паспорт', 'Телефоны', 'Модель телефона', 'IMEI',
    ...(earnings ? ['Цена телефона, сом', 'Наценка, %'] : []), 'Сумма договора, сом', 'Оплачено, сом', 'Остаток, сом', 'Срок, мес',
    'Платежей оплачено', 'Ближайший платёж, дата', 'Ближайший платёж, сом', 'Просрочено, сом',
    'Просроченных платежей', 'Первая просрочка, дата', 'Дней просрочки', 'Статус',
  ];
  const rows = clients.map((c, i) => {
    const s = contractStatus(c, today);
    return [
      i + 1, shopName(c.tenantId), c.createdAt ? fmt(new Date(c.createdAt)) : '', c.lastName, c.firstName,
      asText(c.inn), asText(c.phone), c.phoneModel, asText(c.imei),
      ...(earnings ? [c.phonePrice, c.markupPercent] : []), s.total, s.paid, c.totalRemaining, c.payments.length,
      c.payments.filter((p) => p.status === 'paid').length, s.next?.date ?? '', s.next?.amount ?? '',
      s.overdueSum, s.overdueCount, s.firstOverdue ? fmt(s.firstOverdue) : '', s.daysOverdue, s.status,
    ];
  });
  return toCsv([head, ...rows]);
}

export function scheduleReport(clients: ClientInstallment[], shopName: (tenantId?: string) => string, today: Date) {
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const head = ['Магазин', 'Фамилия', 'Имя', 'ИНН / паспорт', 'Телефоны', 'IMEI', '№ платежа', 'Дата платежа', 'Сумма, сом', 'Статус', 'Дней просрочки'];
  const rows: Cell[][] = [];
  for (const c of clients) {
    c.payments.forEach((p, i) => {
      const paid = p.status === 'paid' || c.totalRemaining === 0;
      const late = !paid && parseDot(p.date) < start ? Math.round((start.getTime() - parseDot(p.date).getTime()) / DAY) : 0;
      rows.push([
        shopName(c.tenantId), c.lastName, c.firstName, asText(c.inn), asText(c.phone), asText(c.imei),
        i + 1, p.date, p.amount, paid ? 'Оплачен' : late ? 'Просрочен' : 'Ожидает', late,
      ]);
    });
  }
  return toCsv([head, ...rows]);
}

// Every accepted payment with date, time and who took it; cancelled ones stay with their mark.
// `within`: the period, by the day of the payment itself, whenever its contract was signed.
export function paymentsReport(clients: ClientInstallment[], shopName: (tenantId?: string) => string, within: (at: Date) => boolean = () => true) {
  const head = ['Дата', 'Время', 'Магазин', 'Фамилия', 'Имя', 'ИНН / паспорт', 'Телефоны', 'IMEI', 'Сумма, сом', 'Остаток после, сом', 'Принял', 'Статус', 'Отменён', 'Отменил'];
  const time = (iso: string) => new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const all = clients.flatMap((c) => (c.paymentLog ?? []).map((e) => ({ c, e }))).filter(({ e }) => within(new Date(e.at)));
  all.sort((a, b) => a.e.at.localeCompare(b.e.at));
  const rows: Cell[][] = all.map(({ c, e }) => [
    fmt(new Date(e.at)), time(e.at), shopName(c.tenantId), c.lastName, c.firstName, asText(c.inn), asText(c.phone), asText(c.imei),
    e.amount, e.remainingAfter, e.by, e.cancelledAt ? 'Отменён' : 'Принят',
    e.cancelledAt ? `${fmt(new Date(e.cancelledAt))} ${time(e.cancelledAt)}` : '', e.cancelledBy ?? '',
  ]);
  return toCsv([head, ...rows]);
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

export function balanceReport(clients: ClientInstallment[], shopName: (tenantId?: string) => string) {
  const head = ['Магазин', 'Дата договора', 'Фамилия', 'Имя', 'Модель телефона', 'Сумма договора, сом', 'Остаток сейчас, сом', 'Что не сходится'];
  const rows = clients.flatMap((c) => balanceProblems(c).map((why) => [
    shopName(c.tenantId), c.createdAt ? fmt(new Date(c.createdAt)) : '', c.lastName, c.firstName, c.phoneModel,
    contractTotal(c), c.totalRemaining, why,
  ]));
  return toCsv([head, ...rows]);
}

export function downloadCsv(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
