// Run: node tests/term.test.ts  What a `tenants` document means today: trial, paid, spare days, closed, free
import assert from 'node:assert/strict';
import { afterPayment, day, endOf, given, isShut, monthsTo, termOf, today, type Tenant } from '../src/term.ts';

const at = (iso: string) => new Date(iso).getTime(), when = (iso: string) => ({ toMillis: () => at(iso) });
const shop = (o: Partial<Tenant>): Tenant => ({ id: 't', name: 'Пример', owner: 'А', phone: '', email: '', plan: 'trial', paidUntil: when('2027-01-02T00:00+06:00'), openUntil: when('2027-01-02T00:00+06:00'), createdAt: when('2026-12-29T14:00+06:00'), ...o });
const see = (t: Tenant, now: string) => { const s = termOf(t, at(now)); return [s.kind, day(s.until, today(at(now))), s.left]; };

// The last day works till midnight in Bishkek, whatever zone this computer has
const trial = shop({});
assert.deepEqual(see(trial, '2026-12-29T14:00+06:00'), ['trial', '1\u00a0января', 3]);
assert.deepEqual(see(trial, '2027-01-01T00:00+06:00'), ['trial', '1\u00a0января', 0]);
assert.deepEqual(see(trial, '2027-01-01T23:59:59+06:00'), ['trial', '1\u00a0января', 0]);
assert.deepEqual(see(trial, '2027-01-02T00:00+06:00'), ['expired', '1\u00a0января', 0]);
assert.deepEqual([isShut(trial, at('2027-01-01T23:59+06:00')), isShut(trial, at('2027-01-02T00:00+06:00')), isShut(null, 0), isShut(undefined, 0)], [false, true, false, false]);

// Paid, then spare days, then closed; far dates go with the year
const paid = shop({ plan: 'paid', paidUntil: when('2027-06-16T00:00+06:00'), openUntil: when('2027-06-19T00:00+06:00') });
assert.deepEqual(see(paid, '2026-12-29T14:00+06:00'), ['paid', '15\u00a0июня\u00a02027', 168]);
assert.deepEqual(see(paid, '2027-06-16T00:00+06:00'), ['grace', '18\u00a0июня', 2]);
assert.deepEqual(see(paid, '2027-06-19T00:00+06:00'), ['expired', '15\u00a0июня', 0]);
assert.equal(termOf(paid, at('2027-06-20T00:00+06:00')).was, 'paid');

// It is counted again at the nearest border: the next midnight
assert.equal(termOf(paid, at('2026-12-29T14:00+06:00')).changes, at('2026-12-30T00:00+06:00'));
assert.equal(termOf(trial, at('2027-01-01T23:00+06:00')).changes, at('2027-01-02T00:00+06:00'));

// Free forever, given by the admin, opened without free days
assert.equal(termOf(shop({ plan: 'free' }), at('2030-01-01T00:00+06:00')).kind, 'free');
const hand = shop({ plan: 'paid', changedBy: 'admin', paidUntil: when('2027-02-01T00:00+06:00'), openUntil: when('2027-02-01T00:00+06:00') });
assert.deepEqual([termOf(hand, at('2026-12-29T14:00+06:00')).byHand, termOf(paid, 0).byHand], [true, false]);
const never = shop({ paidUntil: when('2026-12-29T14:00+06:00'), openUntil: when('2026-12-29T14:00+06:00') });
assert.deepEqual([termOf(never, at('2026-12-29T14:00:01+06:00')).kind, termOf(never, at('2026-12-29T14:00:01+06:00')).never, termOf(trial, 0).never], ['expired', true, false]);

// A payment adds to what is left, and starts from today when nothing is (31 and 366 days, as on the server)
assert.equal(day(afterPayment(trial, 31, at('2026-12-29T14:00+06:00')), today(at('2026-12-29T14:00+06:00'))), '1\u00a0февраля');
assert.equal(day(afterPayment(trial, 366, at('2027-03-10T14:00+06:00')), today(at('2027-03-10T14:00+06:00'))), '10\u00a0марта\u00a02028');
assert.deepEqual([monthsTo(new Date(2026, 11, 29), new Date(2027, 7, 29)), monthsTo(new Date(2026, 11, 29), new Date(2027, 7, 28)), monthsTo(new Date(2026, 11, 29), new Date(2026, 11, 30))], [8, 7, 0]);
assert.equal(endOf(new Date(2027, 0, 1)), at('2027-01-02T00:00+06:00'));
assert.equal(endOf(new Date(2027, 0, 1), 3), at('2027-01-05T00:00+06:00'));
// No spare days after it: warned in advance. A shop made free by hand may have no dates at all
assert.deepEqual([termOf(hand, 0).bare, termOf(paid, 0).bare], [true, false]);
const bald = { id: 'x', name: 'x', owner: '', phone: '', email: '', plan: 'free' } as Tenant;
assert.deepEqual([termOf(bald, 0).kind, isShut(bald, at('2030-01-01T00:00+06:00'))], ['free', false]);
// What the admin gives: days go on top of a running term and from today for a closed one; whoever has paid stays "paid"
{
  const now = at('2026-12-29T14:00+06:00'), d = (y: number, m: number, n: number) => new Date(y, m - 1, n);
  assert.deepEqual(given(trial, { days: 7 }, now), { plan: 'trial', till: d(2027, 1, 8), bad: '' });
  assert.deepEqual(given(paid, { days: 7 }, at('2027-08-01T10:00+06:00')), { plan: 'paid', till: d(2027, 8, 8), bad: '' });
  assert.deepEqual(given(shop({ plan: 'free' }), { till: d(2027, 1, 28) }, now), { plan: 'paid', till: d(2027, 1, 28), bad: '' });
  assert.deepEqual(given(paid, 'free', now), { plan: 'free', till: null, bad: '' });
  assert.equal(given(trial, { till: d(2026, 12, 29) }, now).bad, ''); // today may be the last day
  for (const how of [{ days: 0 }, { days: 999_999 }, { till: null }, { till: d(2026, 12, 28) }, { till: d(2199, 1, 1) }]) { const g = given(trial, how, now); assert.ok(g.bad && !g.till, JSON.stringify(how)); }
}

console.log('term: all checks passed');
