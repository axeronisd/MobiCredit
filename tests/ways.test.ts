// Run: node tests/ways.test.ts  One silence of the server is not an answer for the whole visit
import assert from 'node:assert/strict';

const kept = new Map<string, string>();
Object.assign(globalThis, { localStorage: { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => kept.set(k, v), removeItem: (k: string) => kept.delete(k) } });
let on = false, asked = 0;
globalThis.fetch = (async () => { asked++; return on ? Response.json({ launched: true, open: true, trialDays: 30, pay: true, price: { month: 990, year: 9900 }, days: { month: 31, year: 366 }, support: '', now: Date.now() + 3_600_000 }) : new Response('<html>', { status: 404 }); }) as typeof fetch;
const { lastWays, serverNow } = await import('../src/ways.ts');

assert.equal(await lastWays(), null); // no server: works as before it
assert.ok(Math.abs(serverNow() - Date.now()) < 1000);
on = true;
assert.equal((await lastWays())?.launched, true); // it has come back
assert.ok(Math.abs(serverNow() - Date.now() - 3_600_000) < 2000); // the clock is the server's
assert.equal((await lastWays())?.launched, true);
assert.equal(asked, 2); // an answer is not asked for again
console.log('ways: ok');
