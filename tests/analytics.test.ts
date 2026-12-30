// Run: node tests/analytics.test.ts  Periods, money of a period, the markup and the files of the same period
import assert from 'node:assert/strict';
import { aheadOf, countsOf, marginOf, moneyOf, shares, writtenIn } from '../src/analytics.ts';
import { applyPayment, undoPayment } from '../src/contract.ts';
import { inRange, rangeOf, wholeTime, type Period } from '../src/period.ts';
import { paymentsReport } from '../src/files.ts';
import { sumOf } from '../src/plan.ts';
import { makeDemo } from '../demo/people.ts';
import type { ClientInstallment } from '../src/types.ts';

const now = new Date(2026, 11, 29, 15, 30);
const per = (type: Period['type'], from = '', to = ''): Period => ({ type, from, to });
const signed = (c: ClientInstallment) => new Date(c.createdAt!);

// Whole days, both ends included
const week = rangeOf(per('week'), now);
assert.deepEqual([week.from, week.to], [new Date(2026, 11, 23), new Date(2026, 11, 29)]);
assert.deepEqual([new Date(2026, 11, 22, 23, 59), new Date(2026, 11, 23), now, new Date(2026, 11, 29, 23, 59, 59), new Date(2026, 11, 30)].map((d) => inRange(d, week)), [false, true, true, true, false]);
assert.deepEqual(rangeOf(per('month'), now).from, new Date(2026, 10, 30));
assert.deepEqual(rangeOf(per('custom', '2026-12-20', '2026-12-01'), now), { from: new Date(2026, 11, 1), to: new Date(2026, 11, 20) });
assert.deepEqual(rangeOf(per('custom', '', '2026-12-01'), now), { from: null, to: new Date(2026, 11, 1) });
assert.deepEqual([per('all'), per('custom'), per('custom', '2026-12-01')].map(wholeTime), [true, true, false]);

const make = (id: string, dates: string[], over: Partial<ClientInstallment> = {}): ClientInstallment => ({
  id, tenantId: 's', firstName: 'Айгерим', lastName: id, inn: '1', phoneModel: 'iPhone 13', imei: '1', phonePrice: 100 * dates.length, markupPercent: 0,
  totalRemaining: 100 * dates.length, payments: dates.map((date, i) => ({ id: `p${i}`, date, amount: 100, status: 'pending' as const })), createdAt: '2026-09-01T10:00:00.000Z', ...over,
});
let c = make('a', ['01.10.2026', '27.12.2026', '29.12.2026', '31.12.2026', '29.01.2027']);
c = applyPayment(c, 100, 'one', new Date(2026, 9, 1, 12));
c = undoPayment(applyPayment(c, 100, 'two', new Date(2026, 11, 24, 12), 'oops'), 'oops', 'two', new Date(2026, 11, 24, 13))!;
c = applyPayment(c, 30, 'two', new Date(2026, 11, 28, 12));
const money = (p: Period, list = [c]) => moneyOf(list, rangeOf(p, now), now, signed);

// The cancelled payment is not money, but stays in the file; tomorrow's payment is not a debt of this week
const m = money(per('week'));
assert.deepEqual([m.got, m.late, m.today, m.prev, m.days, m.byDay, m.cols.length], [30, 70, 100, 0, 7, true, 7]);
assert.deepEqual(m.cols.at(-2), { date: new Date(2026, 11, 28), sum: 30 });
assert.equal(writtenIn([c], week), 2);
const file = (within?: (d: Date) => boolean) => paymentsReport([c], () => 'shop', within).trim().split('\n').length - 1;
assert.deepEqual([file(), file((d) => inRange(d, week))], [3, 2]);
assert.deepEqual(shares(m.taken, (t) => t.e.by), [['two', 30]]);

// The time before is compared only when payments were already written down then
assert.equal(money(per('month')).prev, 0);
assert.equal(money(per('year')).prev, null);
assert.equal(money(per('all')).prev, undefined);
assert.equal(money(per('all')).byDay, false);
assert.deepEqual(money(per('all')).cols.map((x) => [x.date.getMonth(), x.sum]), [[9, 100], [10, 0], [11, 30]]);

// Days to come, an empty shop, a contract with a spoiled date and old money without days
const later = money(per('custom', '2027-01-10', '2027-02-10'));
assert.deepEqual([later.got, later.late, later.today, later.cols.length], [0, 0, 0, 1]);
assert.equal(money(per('custom', '', '2026-12-20')).cols.at(-1)!.date.getDate(), 1);
assert.equal(money(per('all'), []).cols.length, 7);
assert.ok(money(per('all'), [make('x', ['01.01.2027'], { createdAt: 'oops' })]).cols.length > 0);
const old = make('old', ['01.10.2026', '01.01.2027'], { totalRemaining: 100 });
old.payments[0].status = 'paid';
assert.deepEqual([money(per('all'), [old]).unknown, money(per('all'), [old]).began], [100, null]);

// Nothing is lost between columns, people and the sum, whatever the period; the markup is split without a remainder
const demo = makeDemo(now).clients;
for (const p of [per('week'), per('month'), per('year'), per('all'), per('custom', '2026-11-10', '2026-12-20')]) {
  const x = money(p, demo);
  assert.equal(x.cols.reduce((s, y) => s + y.sum, 0), x.got);
  assert.equal(shares(x.taken, (t) => t.e.by).reduce((s, [, y]) => s + y, 0), x.got);
  assert.equal(sumOf(x.taken), x.got);
}
const profit = marginOf([make('k', ['01.10.2026'], { phonePrice: 1000, markupPercent: 15, totalRemaining: 0 }), { ...old, phonePrice: 174, markupPercent: 15 }]);
assert.deepEqual(profit, { total: 176, earned: 163, expected: 13 });
// Late and paid money is not «ahead», today's is; empty months at the end are cut, a closed contract brings nothing
assert.deepEqual(aheadOf([c, make('z', ['31.12.2026'], { totalRemaining: 0 })], now).map((x) => [x.month!.getMonth(), x.sum]), [[11, 200], [0, 100]]);
assert.deepEqual(aheadOf([make('long', ['30.12.2026', '30.05.2027', '30.06.2027', '30.06.2028'])], now).map((x) => [x.month?.getMonth(), x.sum]), [[11, 100], [0, 0], [1, 0], [2, 0], [3, 0], [4, 100], [undefined, 200]]);
assert.deepEqual(aheadOf([], now), []);
assert.deepEqual(countsOf([old, make('k', ['01.10.2026'], { totalRemaining: 0 })]), { all: 2, open: 1, closed: 1, left: 100 });

console.log('analytics: all checks passed');
