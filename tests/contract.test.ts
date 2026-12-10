// Run: node tests/contract.test.ts  (Node 24 runs TypeScript directly)
import assert from 'node:assert/strict';
import { applyPayment, undoPayment, lastUndoable, dueWithin, acceptedThisMonth, sortClients, reminderText, waNumber } from '../src/contract.ts';
import { scheduleHtml } from '../src/print.ts';
import { paymentsReport } from '../src/report.ts';

const today = new Date(2026, 11, 10, 15, 30); // 10.12.2026
const pay = (date: string, amount: number, status: 'paid' | 'pending' = 'pending') => ({ id: date, date, amount, status });
const base = {
  id: 'cl-1', tenantId: 'usr-a', firstName: 'Азамат', lastName: 'Тестов', inn: '123', phoneModel: 'iPhone 15',
  phone: '0700 111222', imei: '356', phonePrice: 30000, markupPercent: 20, createdAt: '2026-09-01T10:00:00.000Z',
};
const c = { ...base, totalRemaining: 36000, payments: [pay('01.11.2026', 12000), pay('10.12.2026', 12000), pay('01.01.2027', 12000)] };

// Payment of 15 000: closes the overdue one, shrinks the next, history remembers who and what was before
const p1 = applyPayment(c, 15000, 'kassa', today);
assert.equal(p1.totalRemaining, 21000);
assert.deepEqual(p1.payments.map((p) => [p.amount, p.status]), [[12000, 'paid'], [9000, 'pending'], [12000, 'pending']]);
assert.equal(p1.paymentLog!.length, 1);
assert.equal(p1.paymentLog![0].by, 'kassa');
assert.equal(lastUndoable(p1)!.id, p1.paymentLog![0].id);

// Second payment; only the latest can be cancelled
const p2 = applyPayment(p1, 9000, 'shop', new Date(2026, 11, 10, 16, 0));
assert.equal(p2.totalRemaining, 12000);
assert.equal(lastUndoable(p2)!.id, p2.paymentLog![1].id);
assert.equal(undoPayment(p2, p2.paymentLog![0].id, 'shop', today), null);

// Cancel: back exactly to the state before, the entry stays marked; then the earlier one may be cancelled
const u2 = undoPayment(p2, p2.paymentLog![1].id, 'shop', today)!;
assert.equal(u2.totalRemaining, p1.totalRemaining);
assert.deepEqual(u2.payments, p1.payments);
assert.equal(u2.paymentLog!.length, 2);
assert.ok(u2.paymentLog![1].cancelledAt);
assert.equal(lastUndoable(u2)!.id, u2.paymentLog![0].id);
const u1 = undoPayment(u2, u2.paymentLog![0].id, 'shop', today)!;
assert.equal(u1.totalRemaining, 36000);
assert.deepEqual(u1.payments, c.payments);
assert.equal(lastUndoable(u1), null);

// After the contract was edited, the payment can no longer be cancelled
assert.equal(lastUndoable({ ...p1, payments: [...p1.payments, pay('01.02.2027', 1000)] }), null);

// Month total counts accepted payments only
assert.equal(acceptedThisMonth([p2], today), 24000);
assert.equal(acceptedThisMonth([u2], today), 15000);

// Today / week
assert.deepEqual(dueWithin(c, today, 1), { count: 1, sum: 12000 });
assert.deepEqual(dueWithin(c, today, 7), { count: 1, sum: 12000 });
assert.deepEqual(dueWithin({ ...c, totalRemaining: 0 }, today, 7), { count: 0, sum: 0 });

// Sorting: the longest overdue first, closed last
const late = { ...c, id: 'late', lastName: 'Б' };
const later = { ...c, id: 'later', lastName: 'А', payments: [pay('01.12.2026', 12000), pay('01.01.2027', 12000)], totalRemaining: 24000 };
const fine = { ...c, id: 'fine', lastName: 'В', payments: [pay('15.12.2026', 12000)], totalRemaining: 12000 };
const done = { ...c, id: 'done', lastName: 'Г', payments: [pay('01.10.2026', 12000, 'paid')], totalRemaining: 0 };
const created = (x: { createdAt?: string }) => new Date(x.createdAt!);
assert.deepEqual(sortClients([done, fine, later, late], 'debt', today, created).map((x) => x.id), ['late', 'later', 'fine', 'done']);
assert.deepEqual(sortClients([done, fine, later, late], 'next', today, created).map((x) => x.id), ['late', 'later', 'fine', 'done']);
assert.deepEqual(sortClients([done, fine, later, late], 'name', today, created).map((x) => x.id), ['later', 'late', 'fine', 'done']);

// WhatsApp text and number
assert.match(reminderText(c, today)!, /Просрочен платёж 12\s000 сом, срок был 01\.11\.2026/);
assert.match(reminderText(fine, today)!, /Следующий платёж 12\s000 сом до 15\.12\.2026/);
assert.equal(reminderText(done, today), null);
assert.equal(waNumber('0700 111222'), '996700111222');
assert.equal(waNumber('+996 555 123456'), '996555123456');
assert.equal(waNumber('700111222'), '996700111222');

// Print page escapes what people typed
const html = scheduleHtml({ ...p1, firstName: '<script>x</script>' }, 'shop<b>', today);
assert.ok(!html.includes('<script>x'));
assert.ok(html.includes('&lt;script&gt;'));
assert.ok(html.includes('shop&lt;b&gt;'));

// Payments report: one line per payment, cancelled marked
const csv = paymentsReport([u2], () => 'shop');
const lines = csv.split('\r\n');
assert.equal(lines.length, 3);
assert.ok(lines[1].includes('Принят') && lines[1].includes('kassa'));
assert.ok(lines[2].includes('Отменён'));

console.log('contract: all checks passed');
