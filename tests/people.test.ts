// Run: node tests/people.test.ts  One client with several contracts, and how they pay
import assert from 'node:assert/strict';
import { applyPayment, undoPayment } from '../src/contract.ts';
import { groupPeople, habitOf, inOrder, personKey } from '../src/people.ts';
import type { ClientInstallment } from '../src/types.ts';

const today = new Date(2026, 11, 29, 15, 30);
const make = (id: string, dates: string[], over: Partial<ClientInstallment> = {}): ClientInstallment => ({
  id, tenantId: 's', firstName: 'Айгерим', lastName: 'Касымова', inn: '12345678901234', phoneModel: 'iPhone 13', imei: '1', phonePrice: 100 * dates.length, markupPercent: 0,
  totalRemaining: 100 * dates.length, payments: dates.map((date, i) => ({ id: `p${i}`, date, amount: 100, status: 'pending' as const })), createdAt: '2026-10-01T10:00:00.000Z', ...over,
});
const signed = (c: ClientInstallment) => new Date(c.createdAt!);
const ids = (l: ClientInstallment[]) => l.map((c) => c.id).join();

// ИНН with spaces is the same person; another shop is another person; a stub or a missing ИНН joins nobody
const a = make('a', ['29.01.2027']), b = make('b', ['10.12.2026'], { inn: '1234 5678 901234' }), other = make('o', ['29.01.2027'], { tenantId: 'x' });
const stub = make('z1', ['29.01.2027'], { inn: '0000000000' }), short = make('z2', ['29.01.2027'], { inn: '123' }), none = make('z3', ['29.01.2027'], { inn: undefined as unknown as string });
const people = groupPeople([a, b, other, stub, { ...stub, id: 'z4' }, short, none]);
assert.equal(ids(people.get(personKey(a))!), 'a,b');
assert.equal(ids(people.get(personKey(other))!), 'o');
assert.deepEqual([stub, short, none].map(personKey), ['', '', '']);
assert.equal(people.size, 2);

// Late, then the nearest payment, then closed ones from the newest
const closed = (id: string, createdAt: string) => make(id, ['01.11.2026'], { totalRemaining: 0, createdAt });
assert.equal(ids(inOrder([closed('old', '2025-01-01T10:00:00.000Z'), a, closed('new', '2026-05-01T10:00:00.000Z'), make('soon', ['30.12.2026']), b], today, signed)), 'b,soon,a,new,old');

// Two days late, in time, and one still waited for; a cancelled payment is not a payment
let c = make('c', ['10.10.2026', '10.11.2026', '10.12.2026', '10.01.2027']);
c = applyPayment(c, 100, 'k', new Date(2026, 9, 12, 12));
c = applyPayment(c, 100, 'k', new Date(2026, 10, 9, 12));
c = undoPayment(applyPayment(c, 100, 'k', new Date(2026, 11, 10, 12), 'oops'), 'oops', 'k', new Date(2026, 11, 10, 13))!;
assert.deepEqual(habitOf([c], today), { rows: [
  { due: new Date(2026, 9, 10), late: 2, paid: true }, { due: new Date(2026, 10, 10), late: 0, paid: true }, { due: new Date(2026, 11, 10), late: 19, paid: false },
], unknown: 0 });
// Paid before the history began: the day is unknown, so it is neither good nor bad
const old = make('old', ['10.10.2026', '10.01.2027']);
old.payments[0].status = 'paid';
assert.deepEqual(habitOf([old], today), { rows: [], unknown: 1 });

// A record written past this page has no schedule inside: the card must open all the same
assert.deepEqual(habitOf([{ ...old, paymentLog: [{ id: 'x', at: '2026-10-12T00:00:00.000Z', amount: 1, by: 'k', remainingAfter: 1 } as never] }], today), { rows: [], unknown: 1 });

console.log('people: all checks passed');
