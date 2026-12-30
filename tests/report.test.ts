// Run: node tests/report.test.ts  (Node 24 runs TypeScript directly)
import assert from 'node:assert/strict';
import { contractsReport, scheduleReport } from '../src/files.ts';
import { contractStatus } from '../src/report.ts';

const today = new Date(2026, 11, 10, 15, 30); // 10.12.2026, afternoon
const base = {
  id: 'cl-1', tenantId: 'usr-a', firstName: 'Азамат', lastName: 'Тестов', inn: '12345678901234',
  phoneModel: 'iPhone 15', phone: '+996 555 123456, 0700 111222', imei: '356789012345678',
  phonePrice: 60000, markupPercent: 20, createdAt: '2026-08-01T10:00:00.000Z',
};
const pay = (date: string, amount: number, status: 'paid' | 'pending') => ({ id: date, date, amount, status });

// 6 x 12 000: two paid, one partly paid (12000 -> 7000), due today and later still pending
const c = {
  ...base, totalRemaining: 43000,
  payments: [
    pay('01.09.2026', 12000, 'paid'), pay('01.10.2026', 12000, 'paid'), pay('01.11.2026', 7000, 'pending'),
    pay('01.12.2026', 12000, 'pending'), pay('10.12.2026', 12000, 'pending'), pay('01.01.2027', 12000, 'pending'),
  ],
};
const s = contractStatus(c, today);
assert.equal(s.total, 72000);
assert.equal(s.paid, 29000);
assert.equal(s.overdueCount, 2); // 01.11 and 01.12; 10.12 is due today, not late yet
assert.equal(s.overdueSum, 19000);
assert.equal(s.daysOverdue, 39); // since 01.11.2026
assert.deepEqual(s.next, { date: '10.12.2026', amount: 12000 });
assert.equal(s.status, 'Просрочка');

const closed = contractStatus({ ...c, totalRemaining: 0 }, today);
assert.equal(closed.status, 'Закрыт');
assert.equal(closed.overdueCount, 0);

const csv = contractsReport([c], () => 'shop-a', today);
assert.ok(csv.startsWith('﻿№;Магазин;'));
assert.ok(csv.includes('"=""12345678901234"""'), 'ИНН must stay text in Excel');
assert.ok(csv.includes('"=""+996 555 123456, 0700 111222"""'), 'phones must stay text');
assert.ok(csv.endsWith(';19000;2;01.11.2026;39;Просрочка;;;;;'));

// The cashier's file has no markup and no price it can be counted from; the other columns stay in place
const forCashier = contractsReport([c], () => 'shop-a', today, false);
assert.ok(!/Наценка|Цена телефона/.test(forCashier));
assert.ok(forCashier.split('\r\n').filter(Boolean).every((line) => line.split(';').length === csv.split('\r\n')[0].split(';').length - 2));
const signed = contractsReport([{ ...c, down: 5000, address: 'Бишкек', guarantor: { name: 'Асанов', phone: '+996 700 000 105' }, kin: [{ who: 'мама', phone: '+996 555 000 306' }] }], () => 'shop-a', today);
assert.ok(signed.includes(`;${c.phonePrice + 5000};${c.markupPercent};5000;`), 'the price is the whole one, with what was paid at once');
assert.ok(signed.endsWith(';Бишкек;;Асанов;"=""+996 700 000 105""";"=""мама +996 555 000 306"""'));
const evil = contractsReport([{ ...c, lastName: '=HYPERLINK("http://x")' }], () => 'shop-a', today);
assert.ok(evil.includes(`"'=HYPERLINK(""http://x"")"`), 'a name must not become a formula');

const sched = scheduleReport([c], () => 'shop-a', today).split('\r\n');
assert.equal(sched.length, 7);
assert.ok(sched[3].endsWith(';3;01.11.2026;7000;Просрочен;39'));
assert.ok(sched[5].endsWith(';5;10.12.2026;12000;Ожидает;0'));
assert.ok(sched[1].endsWith(';1;01.09.2026;12000;Оплачен;0'));

console.log('report: all checks passed');
