// Run: node tests/notes.test.ts  Reminders, promises and the receipt
import assert from 'node:assert/strict';
import { applyPayment, editContract, undoPayment } from '../src/contract.ts';
import { lastReceipt, nearDay, noteState, receiptText, type ContactNote } from '../src/notes.ts';
import type { ClientInstallment } from '../src/types.ts';

const today = new Date(2026, 11, 29, 15, 30);
const at = (h: number) => new Date(2026, 11, 29, h);
const c: ClientInstallment = {
  id: 'cl-1', tenantId: 's', firstName: 'Айгерим', lastName: 'Касымова', inn: '1', phoneModel: 'iPhone 13', imei: '1', phonePrice: 300, markupPercent: 0, totalRemaining: 300,
  payments: ['29.11.2026', '29.12.2026', '29.01.2027'].map((date, i) => ({ id: `p${i}`, date, amount: 100, status: 'pending' as const })), createdAt: '2026-10-29T10:00:00.000Z',
};
const n: ContactNote = { id: 'cl-1', tenantId: 's', remindedAt: at(9).toISOString(), remindedBy: 'k', promise: '02.01.2027', promiseAt: at(10).toISOString(), promiseBy: 'k' };

// No note at all, an old contract without history, a promise taken back
assert.deepEqual(noteState(c), { reminded: null, promise: null });
assert.deepEqual(noteState({ ...c, paymentLog: undefined }, n), { reminded: at(9), promise: new Date(2027, 0, 2) });
assert.equal(noteState(c, { ...n, promise: '' }).promise, null);

// A payment answers what was before it, not what comes after; cancelling brings both back
const paid = applyPayment(c, 100, 'k', at(11));
assert.deepEqual(noteState(paid, n), { reminded: null, promise: null });
assert.deepEqual(noteState(paid, { ...n, promiseAt: at(12).toISOString() }).promise, new Date(2027, 0, 2));
assert.deepEqual(noteState(undoPayment(paid, paid.paymentLog![0].id, 'k', at(12))!, n), { reminded: at(9), promise: new Date(2027, 0, 2) });
assert.deepEqual(noteState({ ...c, totalRemaining: 0 }, n), { reminded: null, promise: null });

// Receipt: what is still late, the next payment, the last payment, no shop name
const text = (x: ClientInstallment, shop = 'primer') => receiptText(shop, x, x.paymentLog!.at(-1)!, today).replace(/\u00a0/g, ' ');
assert.equal(text(paid), 'Здравствуйте, Айгерим! Магазин primer принял платёж 100 сом за iPhone 13, 29.12.2026. Остаток 200 сом. Следующий платёж 100 сом до 29.12.2026.');
assert.equal(text(applyPayment(c, 40, 'k', at(11))), 'Здравствуйте, Айгерим! Магазин primer принял платёж 40 сом за iPhone 13, 29.12.2026. Остаток 260 сом. Из них просрочено 60 сом.');
assert.equal(text(applyPayment(c, 300, 'k', at(11)), ''), 'Здравствуйте, Айгерим! Принят платёж 300 сом за iPhone 13, 29.12.2026. Рассрочка полностью закрыта. Спасибо!');

// The receipt can be sent again only while it is true
assert.equal(lastReceipt(c), null);
assert.equal(lastReceipt(paid)!.amount, 100);
assert.equal(lastReceipt(undoPayment(paid, paid.paymentLog![0].id, 'k', at(12))!), null);
const edited = editContract(paid, { phonePrice: 600, markupPercent: 0, months: 3, firstDate: '29.11.2026' });
assert.ok(typeof edited !== 'string');
assert.equal(lastReceipt(edited), null);

assert.deepEqual([0, 1, -1, -2, -5, -21, -31, 3].map((d) => nearDay(new Date(2026, 11, 29 + d), today)?.replace('\u00a0', ' ') ?? null),
  ['сегодня', 'завтра', 'вчера', '2 дня назад', '5 дней назад', '21 день назад', null, null]);
console.log('notes: all checks passed');
