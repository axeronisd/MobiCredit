// Run: node tests/contract.test.ts  (Node 24 runs TypeScript directly)
import assert from 'node:assert/strict';
import { isReadable, applyPayment, undoPayment, lastUndoable, dueWithin, acceptedThisMonth, sortClients, reminderText, waNumber, phonesOf, fullPhone, typedPhone, phoneFound, addMonths, splitSum, makeSchedule, markupFor, editContract } from '../src/contract.ts';
import { scheduleHtml } from '../src/print.ts';
import type { ClientInstallment } from '../src/types.ts';
import { paymentsReport } from '../src/files.ts';
import { contractStatus, contractTotal, balanceProblems, fmt } from '../src/report.ts';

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
assert.deepEqual(sortClients([done, fine, later, late], 'far', today, created).map((x) => x.id), ['fine', 'later', 'late', 'done']); // turned over, but closed ones stay last
assert.equal(sortClients([done, fine, later, late], 'least', today, created)[3].id, 'done');
assert.deepEqual(sortClients([done, fine, later, late], 'back', today, created).map((x) => x.id), ['done', 'fine', 'late', 'later']);
assert.deepEqual(sortClients([done, fine, later, late], 'next', today, created).map((x) => x.id), ['late', 'later', 'fine', 'done']);
assert.deepEqual(sortClients([done, fine, later, late], 'name', today, created).map((x) => x.id), ['later', 'late', 'fine', 'done']);

// WhatsApp text and number
assert.match(reminderText(c, today)!, /Просрочен платёж 12\s000 сом, срок был 01\.11\.2026/);
assert.match(reminderText(fine, today)!, /Следующий платёж 12\s000 сом до 15\.12\.2026/);
assert.equal(reminderText(done, today), null);
assert.equal(waNumber('0700 111222'), '996700111222');
assert.equal(waNumber('+996 555 123456'), '996555123456');
assert.equal(waNumber('700111222'), '996700111222');
for (const p of ['0700111222', '700111222', '700 111 222', '996700111222', '+996700111222', '+996 0700 111 222', '9960700111222', '00996 700 111 222', '0996700111222', '(0700) 11-12-22', '0700-111-222 мама'])
  assert.equal(waNumber(p), '996700111222', p);
assert.equal(waNumber('996 123 456'), '996996123456'); // 0996 is a real Kyrgyz code, nine digits are a whole number
assert.equal(waNumber('8 916 123-45-67'), '79161234567');
assert.equal(waNumber('+7 916 123 45 67'), '79161234567');
for (const p of ['', 'нет', '0700 11', '99670011122', '9161234567']) assert.equal(waNumber(p), '', p);
assert.deepEqual(phonesOf('0700 111 222, 0555 333 444'), ['0700 111 222', '0555 333 444']);
assert.deepEqual(phonesOf('0700111222 0555333444'), ['0700111222', '0555333444']);
assert.deepEqual(phonesOf('+996700111222 мама +996 0555 333 444'), ['+996700111222', '+996 0555 333 444']);
assert.deepEqual(phonesOf('0700111222/555333444; нет'), ['0700111222', '555333444']);
assert.deepEqual(phonesOf(undefined), []);
assert.equal(fullPhone('0700111222'), '+996 700 111 222');
assert.equal(fullPhone('+79161234567'), '+79161234567');
assert.equal(fullPhone('0700 11'), '0700 11');
{ const type = (keys: string) => [...keys].reduce((v, k) => typedPhone(v + k), '');
  for (const k of ['0700111222', '700111222', '996700111222', '+996700111222', '+9960700111222', '0996700111222', '7001112229']) assert.equal(type(k), '700111222', k);
  assert.equal(type('0996123456'), '996123456');
  assert.equal(type('+79161234567'), '+79161234567');
  assert.equal(type('+998901234567'), '+998901234567');
  assert.equal(typedPhone('700 111 22'), '700 111 22'); // spaces stay, so the cursor does not jump
  assert.equal(typedPhone('+996 (0700) 111-222'), '700111222');
  assert.equal(type('0'), ''); }
for (const q of ['0700 111', '700111', '+996 700', '996700111222', '111 222']) for (const p of ['0700111222', '+996 700 111 222', '0555 333 444, 700-111-222']) assert.ok(phoneFound(p, q), `${q} in ${p}`);
assert.ok(!phoneFound('0700111222', '0555') && !phoneFound('0700111222', 'Иван') && !phoneFound(undefined, '0700') && !phoneFound('0700111222', '0'));

// Print page escapes what people typed
const html = scheduleHtml({ ...p1, firstName: '<script>x</script>' }, 'shop<b>', today);
assert.ok(!html.includes('<script>x'));
assert.ok(html.includes('&lt;script&gt;'));
assert.ok(html.includes('shop&lt;b&gt;'));
// A contract without the lines of the paper one is printed as before; with them they are there, and the price is the whole one
assert.ok(!/взнос|Адрес|работы|Поручитель/.test(html));
const signed = scheduleHtml({ ...p1, down: 5000, address: 'Бишкек', guarantor: { name: 'Асанов' }, kin: [{ who: 'мама', phone: '+996 555 000 306' }] }, 'shop', today);
for (const x of ['<th>Адрес</th><td>Бишкек', '<th>ФИО</th><td>Асанов', '<th>мама</th><td>+996 555 000 306', `<th>Начальный взнос</th><td>${(5000).toLocaleString('ru-RU')} сом`, `<th>Цена телефона</th><td>${(p1.phonePrice + 5000).toLocaleString('ru-RU')} сом`]) assert.ok(signed.includes(x), x);
{ // What was paid at once: kept when it is not named, changed when it is, gone when it is zero
  const c = { ...p1, down: 5000 }, t = { phonePrice: c.phonePrice, markupPercent: c.markupPercent, months: c.payments.length, firstDate: c.payments[0].date };
  const down = (over: object) => { const x = editContract(c, { ...t, ...over }) as ClientInstallment; return [x.down, 'down' in x, x.totalRemaining === c.totalRemaining]; };
  assert.deepEqual([down({}), down({ down: 7000 }), down({ down: 0 })], [[5000, true, true], [7000, true, true], [undefined, false, true]]);
}

// Payments report: one line per payment, cancelled marked
const csv = paymentsReport([u2], () => 'shop');
const lines = csv.split('\r\n');
assert.equal(lines.length, 3);
assert.ok(lines[1].includes('Принят') && lines[1].includes('kassa'));
assert.ok(lines[2].includes('Отменён'));

// The same payment sent twice (double press, lost answer) is written once
const once = applyPayment(c, 1000, 'kassa', today, 'pay-x');
assert.equal(applyPayment(once, 1000, 'kassa', today, 'pay-x'), once);
// Two cashiers in the same millisecond are two payments, counted one after another
const both = applyPayment(once, 2000, 'kassa2', today, 'pay-y');
assert.deepEqual([both.totalRemaining, both.paymentLog!.length], [33000, 2]);

// Schedule: one payment a month from the 29th, 30th and 31st, leap year included
const dates = (from: Date, n = 5) => makeSchedule(1000, n, from).map((p) => p.date).join(' ');
assert.equal(dates(new Date(2026, 11, 29)), '29.01.2027 28.02.2027 29.03.2027 29.04.2027 29.05.2027');
assert.equal(dates(new Date(2026, 11, 30)), '30.01.2027 28.02.2027 30.03.2027 30.04.2027 30.05.2027');
assert.equal(dates(new Date(2026, 11, 31)), '31.01.2027 28.02.2027 31.03.2027 30.04.2027 31.05.2027');
assert.equal(dates(new Date(2028, 0, 31), 3), '29.02.2028 31.03.2028 30.04.2028');
assert.equal(dates(new Date(2026, 9, 15), 4), '15.11.2026 15.12.2026 15.01.2027 15.02.2027');
assert.equal(fmt(addMonths(new Date(2027, 0, 31), 60)), '31.01.2032');

// Sums add up to the som for any price, markup and term, and so does the contract that stores only the percent
for (let i = 0; i < 20000; i++) {
  const price = 1 + ((i * 7919) % 150000), months = 1 + (i % 60), total = price + ((i * 104729) % (price * 2));
  const parts = splitSum(total, months);
  assert.equal(parts.length, months);
  assert.equal(parts.reduce((s, x) => s + x, 0), total);
  assert.ok(parts.every((x) => x >= 0));
  assert.equal(contractTotal({ phonePrice: price, markupPercent: markupFor(price, total) }), total);
}
assert.equal(markupFor(60000, 69000), 15);

// Editing after a part payment. Terms as the form sends them
const terms = (x: ClientInstallment, over = {}) => ({ phonePrice: x.phonePrice, markupPercent: x.markupPercent, months: x.payments.length, firstDate: x.payments[0].date, ...over });
const edited = (x: ClientInstallment, over = {}) => { const r = editContract(x, terms(x, over)); assert.notEqual(typeof r, 'string', String(r)); return r as ClientInstallment; };
const open = (x: ClientInstallment) => x.payments.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amount, 0);
assert.deepEqual(edited(p1), p1); // saved without changes: nothing moves, the payment can still be cancelled
assert.ok(lastUndoable(edited(p1)));
const dearer = edited(p1, { phonePrice: 31000 }); // 37 200 - 15 000 paid
assert.deepEqual([dearer.totalRemaining, open(dearer)], [22200, 22200]);
assert.deepEqual(dearer.payments[0], p1.payments[0]);
assert.equal(dearer.paymentLog, p1.paymentLog);
assert.equal(contractStatus(dearer, today).paid, contractStatus(p1, today).paid);
const longer = edited(p1, { months: 5 });
assert.deepEqual([longer.totalRemaining, open(longer), longer.payments.length], [21000, 21000, 5]);
assert.deepEqual(longer.payments.map((p) => p.date), ['01.11.2026', '10.12.2026', '01.01.2027', '01.02.2027', '01.03.2027']);
const shorter = edited(p1, { months: 2 });
assert.deepEqual(shorter.payments.map((p) => [p.amount, p.status]), [[12000, 'paid'], [21000, 'pending']]);
const moved = edited(p1, { firstDate: '31.12.2026' });
assert.deepEqual(moved.payments.map((p) => [p.date, p.amount]), [['01.11.2026', 12000], ['31.01.2027', 9000], ['28.02.2027', 12000]]);
const fromJan31 = { ...c, totalRemaining: 36000, payments: makeSchedule(36000, 3, new Date(2027, 0, 31)) };
assert.deepEqual(edited(fromJan31, { months: 5 }).payments.map((p) => p.date), ['28.02.2027', '31.03.2027', '30.04.2027', '31.05.2027', '30.06.2027']);
assert.match(editContract(p1, terms(p1, { months: 1 })) as string, /не меньше 2 мес/);
assert.match(editContract(p1, terms(p1, { phonePrice: 10000 })) as string, /уже внёс 15\s000 сом/);
assert.deepEqual([edited(p1, { phonePrice: 12500 }).totalRemaining, edited(p1, { phonePrice: 12500 }).payments.length], [0, 1]); // exactly paid off

// Old contracts: no history, a percent rounded so that it is 10 som off the schedule. They open, count and save as before
const { paymentLog: _none, ...old } = { ...p1, markupPercent: 29.2, phonePrice: 60000, totalRemaining: 21000, paymentLog: undefined };
assert.deepEqual(edited(old as ClientInstallment), old);
assert.equal(edited(old as ClientInstallment, { months: 6 }).totalRemaining, 21000);
const rounded = { ...c, phonePrice: 85000, markupPercent: 11.8, totalRemaining: 95000, payments: makeSchedule(95000, 5, today) }; // 85 000 + 10 000, nothing paid
assert.deepEqual([edited(rounded, { phonePrice: 90000 }).totalRemaining, open(edited(rounded, { phonePrice: 90000 }))], [100620, 100620]);
assert.equal(edited(applyPayment(rounded, 5000, 'kassa', today), { phonePrice: 90000 }).totalRemaining, 95620);

// Check of the live base: silent on correct contracts, speaks up when the sums do not follow
for (const good of [c, p1, p2, u2, u1, both, dearer, longer, shorter, moved, applyPayment(dearer, 5000, 'kassa', today), edited(p1, { phonePrice: 25000 }), rounded, applyPayment(rounded, 5000, 'kassa', today), old as ClientInstallment, done]) assert.deepEqual(balanceProblems(good), []);
assert.equal(balanceProblems({ ...p1, totalRemaining: 24000, payments: [p1.payments[0], pay('10.12.2026', 12000), pay('01.01.2027', 12000)] }).length, 1); // the old "resave" bug
assert.equal(balanceProblems({ ...c, totalRemaining: 35000 }).length, 1);
assert.equal(balanceProblems({ ...p2, totalRemaining: 21000, payments: p1.payments }).length, 1); // a payment is in the history but not in the remaining sum

// Contracts spoiled past the page are noticed, real ones of any age are not
for (const good of [c, p1, u1, both, old as ClientInstallment, done, { ...c, phone: undefined, createdAt: undefined }]) assert.equal(isReadable(good), true);
for (const bad of [{ payments: [null] }, { payments: 5 }, { payments: [{ date: 5, amount: 1 }] }, { paymentLog: 5 }, { paymentLog: [null] }, { paymentLog: [{ at: 5 }] }, { paymentLog: [{ at: '', before: { payments: 5 } }] }, { phone: {} }, { createdAt: 5 }]) assert.equal(isReadable({ ...c, ...bad } as any), false);

console.log('contract: all checks passed');
