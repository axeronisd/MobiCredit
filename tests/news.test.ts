// Run: node tests/news.test.ts  Who is greeted after the release, and whose page is an old one
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { linesOpen, windowFor } from '../src/news.ts';
import { oldPages } from '../src/plan.ts';

const release = '2027-01-31', on = (d: string) => Date.parse(`${d}T09:00:00+06:00`);
const ask = (o: object, user: object = {}) => windowFor({ user: { id: 'u', login: 'shop', role: 'manager', tenantId: 't', createdAt: '10.12.2026', ...user } as never, release, ownTerm: false, agreed: null, seen: {}, now: on('2027-02-01'), ...o });

assert.equal(ask({}), 'news'); // the terms stand inside it
assert.equal(ask({ agreed: undefined }), 'news'); // the base does not know about the terms yet
assert.equal(ask({}, { role: 'cashier' }), 'news');
assert.equal(ask({}, { createdAt: undefined }), 'news'); // an old record without a date
assert.equal(ask({}, { role: 'admin' }), null);
assert.equal(ask({ release: '', agreed: undefined }), null); // the demo
const read = { news: release, later: on('2027-02-01') };
assert.equal(ask({ seen: read }), null); // put off
assert.equal(ask({ seen: read, now: on('2027-02-07') }), null);
assert.equal(ask({ seen: read, now: on('2027-02-09') }), 'terms'); // comes back in a week
assert.equal(ask({ seen: read, now: on('2027-02-09'), agreed: { login: 'shop' } }), null); // accepted, maybe on another phone
assert.equal(ask({ seen: { news: release } }), 'terms'); // read before the base knew about the terms
assert.equal(ask({ now: on('2027-04-10') }), 'terms'); // the news are old, the terms are not
assert.equal(ask({ now: on('2027-04-10'), agreed: undefined }, { role: 'viewer' }), null);
assert.equal(ask({}, { createdAt: '01.02.2027' }), 'terms'); // a shop the admin made after the release has no news to read
assert.equal(ask({ ownTerm: true, agreed: {} }), null); // registered itself, accepted while doing it

// The new lines of a contract: only for a shop that has accepted the edition which speaks about them
const open = (o: object) => linesOpen({ edition: '2027-01-31', release: '2026-12-30', agreed: null, ...o });
assert.deepEqual([open({}), open({ agreed: undefined }), open({ agreed: false }), open({ agreed: { login: 'shop' } })], [false, false, false, true]);
assert.deepEqual([open({ edition: '2026-12-30', agreed: { login: 'shop' } }), open({ edition: '' })], [false, true]);

const now = new Date('2026-12-30T12:00:00Z'), paid = (id: string, at: string, by = 'kassir1') => ({ id, at, by, amount: 1 });
const pages = (...log: object[]) => oldPages([{ paymentLog: log }, {}] as never, now).map((x) => x.by);
assert.deepEqual(pages(paid('pay-1767000000000', '2026-12-30T05:00:00.000Z')), ['kassir1']);
assert.deepEqual(pages(paid('pay-1767000000000-ab12cd', '2026-12-30T05:00:00.000Z')), []); // a new page
assert.deepEqual(pages(paid('pay-1', '2026-12-30T05:00:00.000Z'), paid('pay-2-ab12cd', '2026-12-30T06:00:00.000Z')), []); // reloaded since
assert.deepEqual(pages(paid('pay-2-ab12cd', '2026-12-30T06:00:00.000Z'), paid('pay-3', '2026-12-30T07:00:00.000Z', 'telefon'), paid('pay-4', '2026-12-30T08:00:00.000Z')), ['kassir1', 'telefon']); // the latest first
assert.deepEqual(pages(paid('pay-1', '2026-12-28T20:00:00.000Z')), []); // everybody's page was like that
assert.deepEqual(oldPages([{ paymentLog: [paid('pay-1', '2026-12-30T05:00:00.000Z')] }] as never, new Date('2027-01-07T12:00:00Z')), []); // a week without it
console.log('news: ok');

// Tabs of the previous site opened before the move look for this title and then leave (src/main.tsx of main)
assert(readFileSync(new URL('../old/index.html', import.meta.url), 'utf8').includes('<title>MobileCredit переехал</title>'), 'the page of the old address has lost the title');
