// Run: node tests/draft.test.ts  The form of a new contract: sums, schedule, what is missing
import assert from 'node:assert/strict';
import { checkDraft, checkLines, contractOf, extraOf, linesOf, newDraft, recount, sameContract, setDate, setKind, setSum, totalOf, withLines, type Draft } from '../src/draft.ts';
import { contractTotal, balanceProblems } from '../src/report.ts';

const now = new Date(2026, 11, 29, 15, 30);
const full: Draft = { ...newDraft(now), price: '42000', model: 'iPhone 13', imei: '350000000001234', last: ' Касымова ', given: 'Айгерим', inn: '12345678901234', phones: ['700 000 104', ' ', '555000304'] };
const sums = (d: Draft) => d.rows.map((r) => +r.sum), dates = (d: Draft) => d.rows.map((r) => r.date).join();

// Number of the contract: its own for every form, starts with the time (old records take their date from it)
assert.match(full.id, /^cl-\d{13}-[a-z0-9]{1,6}$/);
assert.notEqual(newDraft(now).id, newDraft(now).id);

let d = recount(full, now);
assert.deepEqual(sums(d), [8050, 8050, 8050, 8050, 8050, 8050]);
assert.equal(dates(d), '29.01.2027,28.02.2027,29.03.2027,29.04.2027,29.05.2027,29.06.2027');
assert.deepEqual(checkDraft(d, false), {});

// The first date moves the others and stays when the price or the term changes; another date moves only itself
d = setDate(d, 0, '31.01.2027');
assert.equal(dates(d), '31.01.2027,28.02.2027,31.03.2027,30.04.2027,31.05.2027,30.06.2027');
d = recount({ ...d, months: '3' }, now);
assert.equal(dates(d), '31.01.2027,28.02.2027,31.03.2027');
assert.equal(dates(setDate(d, 1, '05.03.2027')), '31.01.2027,05.03.2027,31.03.2027');

// A sum by hand changes its month and the whole sum; the markup follows
d = setSum(recount(full, now), 1, '20000');
assert.deepEqual([sums(d), totalOf(d), d.kind, d.mark], [[8050, 20000, 8050, 8050, 8050, 8050], 60250, 'fixed', '18250']);

// Percent to som and back: the sum of the contract does not move by a single som
for (const mark of ['5000', '6300', '777', '1', '0']) {
  const som = recount({ ...full, kind: 'fixed', mark }, now), pct = setKind(som, 'percent', now);
  assert.equal(totalOf(pct), 42000 + +mark, mark);
  assert.equal(extraOf(setKind(pct, 'fixed', now)), +mark);
}
assert.equal(totalOf(recount({ ...full, mark: '7,5' }, now)), 45150);

// What goes to the base: the parts give exactly the sum, the percent gives the sum back
for (const x of [recount(full, now), d, recount({ ...full, price: '1117044', months: '60' }, now), recount({ ...full, price: '9999', mark: '33,3', months: '1' }, now)]) {
  const c = contractOf(x, 'shop-1', now);
  assert.equal(c.payments.reduce((s, p) => s + p.amount, 0), c.totalRemaining);
  assert.equal(contractTotal(c), c.totalRemaining);
  assert.deepEqual(balanceProblems(c), []);
  assert.deepEqual([c.id, c.tenantId, c.lastName, c.phone], [x.id, 'shop-1', 'Касымова', '+996 700 000 104, +996 555 000 304']);
}

// Nothing typed: every empty field is named; the shop is asked for only when it is not known
assert.deepEqual(Object.keys(checkDraft(newDraft(now), true)), ['shop', 'price', 'model', 'imei', 'last', 'given', 'inn', 'phones']);
const bad = (over: Partial<Draft>) => Object.keys(checkDraft(recount({ ...full, ...over }, now), false)).join();
assert.deepEqual([bad({ months: '61' }), bad({ months: '' }), bad({ months: '0' }), bad({ mark: '2001' }), bad({ price: '100.5' }), bad({ price: '0' }), bad({ months: '60' })], ['months', 'months', 'months', 'mark', 'price', 'price', '']);
assert.deepEqual(Object.keys(checkDraft(setSum(recount(full, now), 0, '10'), false)), ['rows']); // less than the phone costs
assert.deepEqual(Object.keys(checkDraft(setSum(recount(full, now), 0, '8050.5'), false)), ['mark', 'rows']);
assert.deepEqual(Object.keys(checkDraft(setDate(recount(full, now), 2, '29.03.0027'), false)), ['rows']);

// A number nobody can call is not taken, whichever of them it is; one of another country is
const tels = (...phones: string[]) => checkDraft(recount({ ...full, phones }, now), false).phones;
assert.equal(tels('700 000 10'), 'В номере должно быть 9 цифр после +996');
assert.equal(tels('700 000 104', '555'), 'В номере должно быть 9 цифр после +996');
assert.equal(tels('+7 916 123'), 'В номере не хватает цифр');
assert.equal(tels('', ' '), 'Впишите хотя бы один телефон');
assert.equal(tels('', '700000104'), undefined);
assert.equal(contractOf(recount({ ...full, phones: ['+79161234567', '700000104'] }, now), 's', now).phone, '+79161234567, +996 700 000 104');

// The contract found after a lost answer: the same or changed since
const sent = contractOf(recount(full, now), 's', now);
assert.ok(sameContract(sent, contractOf(recount(full, now), 's', new Date(2026, 11, 29, 16))));
assert.ok(sameContract(sent, contractOf(recount({ ...full, phones: ['700000104', '555 000 304'] }, now), 's', now))); // spaces are not a change
assert.ok(!sameContract(sent, contractOf(recount({ ...full, price: '43000' }, now), 's', now)));

// Paid at once: only the rest goes into the instalments and takes the markup
const part = contractOf(recount({ ...full, down: '12000' }, now), 's', now);
assert.deepEqual([part.down, part.phonePrice, part.totalRemaining, contractTotal(part)], [12000, 30000, 34500, 34500]);
assert.deepEqual([bad({ down: '42000' }), bad({ down: '50000' }), bad({ down: '41999' })], ['down', 'down', '']);
assert.ok(!sameContract(sent, contractOf({ ...recount(full, now), down: '1' }, 's', now)));

// The lines of the paper contract: empty ones are not written at all, a half-filled one is named and not lost
assert.ok(!['down', 'address', 'job', 'guarantor', 'kin'].some((k) => k in sent));
const paper = { address: ' Бишкек ', job: '', surety: 'Асанов Бакыт', suretyPhone: '0700 000 105', kin: [{ who: '', phone: '' }, { who: 'мама', phone: '555000306' }] };
const signed = contractOf({ ...recount(full, now), ...paper }, 's', now);
assert.deepEqual([signed.address, 'job' in signed, signed.guarantor, signed.kin], ['Бишкек', false, { name: 'Асанов Бакыт', phone: '+996 700 000 105' }, [{ who: 'мама', phone: '+996 555 000 306' }]]);
assert.ok(!sameContract(sent, signed));
assert.deepEqual(checkLines(paper), {});
assert.deepEqual(Object.keys(checkLines({ ...paper, surety: ' ' })), ['surety']);
assert.deepEqual(Object.keys(checkLines({ ...paper, suretyPhone: '700', kin: [{ who: 'брат', phone: '' }, { who: '', phone: '55' }] })), ['surety_phone', 'kin_phone_0', 'kin_phone_1']);
// Changed in a ready contract: nothing else moves, and what was wiped out is gone
assert.deepEqual(withLines(sent, linesOf(signed)), { ...sent, address: signed.address, guarantor: signed.guarantor, kin: signed.kin });
assert.deepEqual(withLines(signed, linesOf()), sent);

console.log('draft: ok');
