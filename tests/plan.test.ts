// Run: node tests/plan.test.ts  What the day, the till and the contract card show, counted from contracts
import assert from 'node:assert/strict';
import { applyPayment } from '../src/contract.ts';
import { byDays, foldRows, homeGroups, lastMonthTaken, layersOf, matches, monthPlan, owedNow, paidBeforeLog, paidCount, shopTotals, stillOwed, sumOf, takenInMonth, takenOn, todayToo } from '../src/plan.ts';
import { draw, tower } from '../src/stack.ts';
import { makeDemo } from '../demo/people.ts';
import { balanceProblems } from '../src/report.ts';
import type { ClientInstallment } from '../src/types.ts';

const today = new Date(2026, 11, 29, 15, 30); // 29.12.2026
const make = (id: string, rows: [string, number, ('paid' | 'pending')?][], over: Partial<ClientInstallment> = {}): ClientInstallment => {
  const payments = rows.map(([date, amount, status = 'pending'], i) => ({ id: `${id}-${i}`, date, amount, status }));
  return {
    id, tenantId: 's', firstName: 'Айгерим', lastName: id, inn: '12345678901234', phoneModel: 'iPhone 13', phone: '0700 000 100, 0555 11-22-33', imei: '350000000001000',
    phonePrice: 1, markupPercent: 0, createdAt: '2026-09-01T10:00:00.000Z', totalRemaining: payments.filter((p) => p.status === 'pending').reduce((s, p) => s + p.amount, 0), payments, ...over,
  };
};
const states = (c: ClientInstallment) => layersOf(c, today).map((x) => x.state).join();

// Late and today's payments are asked for together; a contract with nothing due offers the next one
const late = make('late', [['29.10.2026', 100, 'paid'], ['29.11.2026', 100], ['29.12.2026', 100], ['29.01.2027', 100]]);
const due = make('due', [['29.11.2026', 100, 'paid'], ['29.12.2026', 100], ['29.01.2027', 100]]);
const week = make('week', [['04.01.2027', 70], ['04.02.2027', 70]]);
const far = make('far', [['05.01.2027', 70], ['05.02.2027', 70]]);
const last = make('last', [['29.11.2026', 100, 'paid'], ['29.12.2026', 90]]);
const closed = make('closed', [['29.11.2026', 100, 'paid']]);
assert.equal(states(late), 'paid,late,due,wait');
assert.equal(states(week), 'due,wait');
assert.deepEqual([late, due, week, last, closed].map((c) => owedNow(c, today)), [200, 100, 70, 90, 0]);
// The last payment always closes the contract, even if an old record's schedule and remaining sum differ
assert.equal(owedNow({ ...last, totalRemaining: 95 }, today), 95);
assert.deepEqual([late, due, week, closed].map((c) => todayToo(c, today)), [100, 0, 0, 0]);
assert.equal(paidCount(closed), 1);

// Everyone stands in one group only, closed and far ones in none
const all = [far, closed, last, week, due, late];
const g = homeGroups(all, today);
assert.deepEqual([g.late, g.today, g.week].map((x) => x.map((p) => p.c.id)), [['late'], ['due', 'last'], ['week']]);
assert.equal(stillOwed(g.today), 190);

// A part of the sum leaves the rest, the whole sum takes the person off the list
const paid = applyPayment(due, 60, 'kassa', today, 'e1'), entry = paid.paymentLog![0];
assert.equal(stillOwed(homeGroups([paid, late], today).today), 40);
assert.equal(homeGroups([applyPayment(due, 100, 'kassa', today, 'e1')], today).today.length, 0);

// Till: cancelled payments are not money, the plan does not pull in debts of earlier months
const wrong = { ...paid, paymentLog: [{ ...entry, cancelledAt: today.toISOString(), cancelledBy: 'x' }] };
const month = takenInMonth([paid, late], today);
assert.equal(sumOf(month), 60);
assert.equal(sumOf(takenInMonth([wrong], today)), 0);
assert.equal(sumOf(takenOn(month, new Date(2026, 11, 28))), 0);
assert.equal(byDays(month, today)[28], 60);
assert.equal(byDays(month, today).length, 31);
assert.equal(monthPlan([paid, late], 60, today), 60 + 40 + 100);
assert.equal(lastMonthTaken([paid], today), null, 'no history that old: nothing to compare with');
assert.equal(lastMonthTaken([applyPayment(late, 100, 'k', new Date(2026, 9, 30)), applyPayment(due, 100, 'k', new Date(2026, 10, 3))], today), 100);

// Search by a phone typed without spaces, by both phones, by a part of the name in any order
for (const q of ['0700000100', '0555112233', '000 100', 'due айг', 'айгерим due', '350000000001000']) assert.ok(matches(due, q), q);
for (const phone of ['+996 700 111 222', '0700111222', '700 111 222']) for (const q of ['0700 111', '+996 700', '700111222']) assert.ok(matches({ ...due, phone }, q), `${q} in ${phone}`);
assert.ok(matches(due, 'айгерим 13') && matches(due, 'due iphone'));
const near = { ...due, guarantor: { name: 'Асанов', phone: '+996 700 000 105' }, kin: [{ who: 'мама', phone: '+996 555 000 306' }] };
assert.ok(matches(near, '0700 000 105') && matches(near, '555000306') && !matches(due, '555000306')); // a call from the family
assert.ok(!matches(due, '0700999') && !matches(due, 'due samsung'));

// Paid before the history began is shown separately, never lost
assert.equal(paidBeforeLog({ ...make('old', [['29.10.2026', 100, 'paid'], ['29.01.2027', 100]]), phonePrice: 200 }), 100);

// Long contracts stay readable: at most 7 rows for 1 to 60 months, no month is lost
for (const n of [1, 2, 6, 7, 12, 24, 60]) for (const done of [0, 1, Math.floor(n / 2), n - 1]) {
  const c = make('long', Array.from({ length: n }, (_, i) => {
    const d = new Date(2026, 11 + i - done, 29);
    return [`${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`, 100, i < done ? 'paid' : 'pending'] as [string, number, 'paid' | 'pending'];
  }));
  const rows = foldRows(layersOf(c, today), new Set());
  assert.equal(rows.flat().length, n);
  assert.ok(rows.length <= 7, `${n} months: ${rows.length} rows`);
  const t = tower(rows.map((r) => r.map((x) => ({ state: x.state, h: 8 }))), { W: 58, span: 200 });
  assert.equal(t.at.length, rows.length);
  assert.ok(t.at.every((y) => y >= 0 && y <= 100), 'every row stands next to its layer');
}
assert.ok(draw({ W: 58, ratio: 2, gap: 9, screen: true, layers: [{ state: 'paid', h: 9 }] }).html.length > 0);

// Invented people of the preview obey the same rules as real contracts, on any day of the year
for (const now of [today, new Date(2027, 0, 1, 9), new Date(2027, 1, 28, 12), new Date(2027, 2, 31, 18)]) {
  const demo = makeDemo(now);
  assert.equal(demo.clients.filter((c) => balanceProblems(c).length).length, 0);
  assert.ok(homeGroups(demo.clients.filter((c) => c.tenantId === 'shop-1'), now).today.length >= 4);
}

// Sums of the shops: every contract is in exactly one of them, one without a shop too
const priced = (c: ClientInstallment, tenantId: string | undefined) => ({ ...c, tenantId, phonePrice: 400 });
const shops = shopTotals([priced(late, 'a'), priced(due, 'a'), priced(closed, 'b'), priced(week, undefined)], today);
assert.deepEqual(shops.get('a'), { deals: 2, left: 500, all: 800, late: 1, lateSum: 100 });
assert.deepEqual([shops.get('b')?.left, shops.get('')?.deals, shops.size], [0, 1, 3]);

console.log('plan: all checks passed');
