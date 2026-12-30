// Files for Excel and the check of balances. They load together with the reports, the sign-in and the till do without them.
import type { ClientInstallment } from './types';
import { balanceProblems, contractStatus, contractTotal, fmt, parseDot } from './report.ts';
import { inRange, type Range } from './period.ts';

export type Report = 'contracts' | 'debtors' | 'schedule' | 'payments';
const DAY = 24 * 60 * 60 * 1000;
type ShopName = (tenantId?: string) => string;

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
export function contractsReport(clients: ClientInstallment[], shopName: ShopName, today: Date, earnings = true) {
  const head = [
    '№', 'Магазин', 'Дата договора', 'Фамилия', 'Имя', 'ИНН / паспорт', 'Телефоны', 'Модель телефона', 'IMEI',
    ...(earnings ? ['Цена телефона, сом', 'Наценка, %'] : []), 'Начальный взнос, сом', 'Сумма договора, сом', 'Оплачено, сом', 'Остаток, сом', 'Срок, мес',
    'Платежей оплачено', 'Ближайший платёж, дата', 'Ближайший платёж, сом', 'Просрочено, сом',
    'Просроченных платежей', 'Первая просрочка, дата', 'Дней просрочки', 'Статус',
    'Адрес', 'Место работы', 'Поручитель', 'Телефон поручителя', 'Доп. номера',
  ];
  const rows = clients.map((c, i) => {
    const s = contractStatus(c, today);
    return [
      i + 1, shopName(c.tenantId), c.createdAt ? fmt(new Date(c.createdAt)) : '', c.lastName, c.firstName,
      asText(c.inn), asText(c.phone), c.phoneModel, asText(c.imei),
      ...(earnings ? [c.phonePrice + (c.down ?? 0), c.markupPercent] : []), c.down ?? '', s.total, s.paid, c.totalRemaining, c.payments.length,
      c.payments.filter((p) => p.status === 'paid').length, s.next?.date ?? '', s.next?.amount ?? '',
      s.overdueSum, s.overdueCount, s.firstOverdue ? fmt(s.firstOverdue) : '', s.daysOverdue, s.status,
      c.address, c.job, c.guarantor?.name, c.guarantor?.phone && asText(c.guarantor.phone), c.kin && asText(c.kin.map((k) => `${k.who} ${k.phone}`).join(', ')),
    ];
  });
  return toCsv([head, ...rows]);
}

export function scheduleReport(clients: ClientInstallment[], shopName: ShopName, today: Date) {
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
export function paymentsReport(clients: ClientInstallment[], shopName: ShopName, within: (at: Date) => boolean = () => true) {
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

export function balanceReport(clients: ClientInstallment[], shopName: ShopName) {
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

// `clients`: the whole shop, `book`: contracts signed in the period
export function saveReport(kind: Report, clients: ClientInstallment[], book: ClientInstallment[], range: Range, shopName: ShopName, earnings: boolean) {
  const today = new Date(), stamp = today.toISOString().slice(0, 10);
  if (kind === 'payments') return downloadCsv(`MobileCredit-принятые-платежи-${stamp}.csv`, paymentsReport(clients, shopName, (day) => inRange(day, range)));
  if (kind === 'schedule') return downloadCsv(`MobileCredit-график-платежей-${stamp}.csv`, scheduleReport(book, shopName, today));
  const list = kind === 'debtors' ? book.filter((c) => contractStatus(c, today).overdueCount > 0) : book;
  downloadCsv(`MobileCredit-${kind === 'debtors' ? 'должники' : 'договоры'}-${stamp}.csv`, contractsReport(list, shopName, today, earnings));
}

// Looks for contracts whose sums do not add up. All of them, whatever period is chosen; the file stays on this device.
export function checkBalances(all: ClientInstallment[], shopName: ShopName) {
  const bad = all.filter((c) => balanceProblems(c).length > 0);
  if (bad.length) downloadCsv(`MobileCredit-проверка-остатков-${new Date().toISOString().slice(0, 10)}.csv`, balanceReport(bad, shopName));
  return { all: all.length, bad: bad.length };
}
