// Moving the base and closing it (tools/base.mjs) on the local emulators.
// Run: npm run test:rules
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

Object.assign(process.env, { FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099' });
const { all, closed, copy, moved, revoke } = await import('../tools/base.mjs');
const { initializeApp } = await import('firebase/app');
const web = await import('firebase/auth');
const { connectFirestoreEmulator, doc, getDoc, getDocFromServer, getFirestore, setDoc } = await import('firebase/firestore');
const run = Date.now(), A = `from-${run}`, B = `to-${run}`, host = `http://${process.env.FIRESTORE_EMULATOR_HOST}`, root = path.join(import.meta.dirname, '..'), rules = readFileSync(path.join(root, 'firestore.rules'), 'utf8');
const put = (base, id, fields) => fetch(`${host}/v1/projects/demo-mobicredit/databases/${base}/documents/${id}`, { method: fields ? 'PATCH' : 'DELETE', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: fields && JSON.stringify({ fields }) }).then((r) => assert.ok(r.ok));
const contract = (n, left, more) => ({ id: { stringValue: n }, tenantId: { stringValue: 't1' }, totalRemaining: { integerValue: String(left) }, ...more });
let passed = 0; const check = async (name, f) => { try { await f(); passed++; } catch (e) { console.error(`FAIL  ${name}\n`, e); process.exitCode = 1; } };
const pause = () => new Promise((r) => setTimeout(r, 30));
const here = process.cwd(), temp = mkdtempSync(path.join(tmpdir(), 'mc-base-')); process.chdir(temp);

for (const from of [0, 310]) { // more than one page of a list and one write
  const writes = Array.from({ length: 310 }, (_, i) => ({ update: { name: `projects/demo-mobicredit/databases/${A}/documents/clients/c${from + i}`, fields: contract(`c${from + i}`, from + i) } }));
  assert.ok((await fetch(`${host}/v1/projects/demo-mobicredit/databases/${A}/documents:commit`, { method: 'POST', headers: { authorization: 'Bearer owner', 'content-type': 'application/json' }, body: JSON.stringify({ writes }) })).ok);
}
await put(A, 'tenants/t1', { openUntil: { timestampValue: '2027-01-20T18:00:00.123456Z' }, big: { integerValue: '9007199254740993' }, half: { doubleValue: 10.5 }, none: { nullValue: null }, list: { arrayValue: {} } });
await check('without --go nothing is written', async () => { const p = await copy(A, B); assert.equal(p['записать или заменить'], 621); assert.equal((await all(B)).size, 0); });
await check('a copy is exact, the second one finds nothing to do', async () => {
  assert.equal((await copy(A, B, { go: true })).сошлось, true);
  const [a, b] = [await all(A), await all(B)]; b.delete('copies/last'); assert.deepEqual([...b].map(([k, d]) => [k, d.fields]).sort(), [...a].map(([k, d]) => [k, d.fields]).sort());
  const again = await copy(A, B); assert.deepEqual([again['записать или заменить'], again.удалить], [0, 0]);
});
await check('changes and deletions in the old base come over', async () => {
  await put(A, 'clients/c1', contract('c1', 777)); await put(A, 'clients/c2');
  const p = await copy(A, B, { go: true }); assert.deepEqual([p['записать или заменить'], p.удалить, p['пропадёт записанное там позже']], [1, 1, 0]);
});
await check('a base where people already work is not overwritten', async () => {
  await pause(); await put(B, 'clients/new', contract('new', 5)); await put(B, 'clients/c3', contract('c3', 1));
  await assert.rejects(copy(A, B, { go: true }), /изменили записей: 2/); await assert.rejects(copy(A, B, { go: true, lose: '1' }), /изменили записей: 2/);
  assert.ok((await all(B)).has('clients/new'));
});
await check('the way back: payments of the new base return to the old one', async () => {
  assert.equal((await copy(B, A, { go: true })).сошлось, true); assert.equal((await all(A)).get('clients/c3').fields.totalRemaining.integerValue, '1');
  await pause(); await put(A, 'clients/late', contract('late', 9)); await assert.rejects(copy(B, A, { go: true }), /изменили записей: 1/);
  assert.equal((await copy(B, A, { go: true, lose: '1' })).сошлось, true);
});
await check('after a restored minute: only what was written later, once, and only the lines left in the list', async () => {
  const C = `back-${run}`; await copy(A, C, { go: true }); await pause(); const since = new Date().toISOString(); await pause();
  await put(A, 'clients/c10', contract('c10', 1)); await put(A, 'clients/c11', contract('c11', 2)); await put(A, 'clients/c12', contract('c12', 0, { spoiled: { booleanValue: true } }));
  const p = await copy(A, C, { since }); const list = readFileSync(p.список, 'utf8').trim().split('\n'); assert.equal(list.length, 3); assert.match(list[0], /^clients\/c10 {2}\d{4}-\d\d-\d\d \d\d:\d\d {2}изменено$/);
  writeFileSync('changes.txt', list.slice(0, 2).join('\r\n'));
  await assert.rejects(copy(A, C, { list: 'changes.txt', go: true }), /--since/); await assert.rejects(copy(A, C, { since, go: true }), /посмотрите список/);
  for (const n of [2, 0]) assert.equal((await copy(A, C, { since, list: 'changes.txt', go: true }))['записать или заменить'], n);
  const c = await all(C); assert.deepEqual(['c10', 'c11', 'c12'].map((k) => c.get(`clients/${k}`).fields.totalRemaining.integerValue), ['1', '2', '12']);
  await pause(); await put(C, 'clients/c10', contract('c10', 500)); // a shop already works in the restored base
  await assert.rejects(copy(A, C, { since, list: 'changes.txt', go: true }), /этой минуты изменили записей: 1/);
});
await check('written into the first base during the copy: noticed, and the next copy brings it', async () => {
  const D = `during-${run}`, real = globalThis.fetch; let slipped;
  globalThis.fetch = async (url, how) => { if (!slipped && String(url).includes(`${D}/documents:commit`)) { slipped = true; await put(A, 'clients/c20', contract('c20', 3)); await put(A, 'clients/slipped', contract('slipped', 4)); } return real(url, how); };
  try { await assert.rejects(copy(A, D, { go: true }), /Не сошлось записей: 2/); } finally { globalThis.fetch = real; }
  assert.equal((await copy(A, D, { go: true })).сошлось, true); assert.equal((await all(D)).get('clients/slipped').fields.totalRemaining.integerValue, '4');
});
await check('ten minutes after the launch: what shops have made in the new base is not taken for deleted', async () => {
  const N = `launch-${run}`, { начато: since } = await copy(A, N, { go: true }); assert.ok(Date.now() - Date.parse(since) < 120_000); await pause(); await put(N, 'clients/opened', contract('opened', 6));
  const p = await copy(A, N, { since }); assert.deepEqual([p['записать или заменить'], p['есть только в той, куда копируем']], [0, 1]); assert.match(readFileSync(p.список, 'utf8'), /^clients\/opened .+ только в launch-\d+, перенос её УДАЛИТ$/m);
  await assert.rejects(copy(A, N, { since, go: true, lose: '1' }), /посмотрите список/); assert.ok((await all(N)).has('clients/opened'));
});
await check('the copy of the evening after a rehearsal: neither the repeat nor the way back is taken for lost payments', async () => {
  const L = `evening-${run}`; await copy(A, L, { go: true });
  for (const left of [40, 41]) { await pause(); await put(A, 'clients/c40', contract('c40', left)); await pause(); assert.equal((await copy(A, L, { go: true })).сошлось, true); }
  await pause(); await put(L, 'clients/c40', contract('c40', 39)); assert.equal((await copy(L, A, { go: true })).сошлось, true);
});
await check('a payment taken in the second base between the look and the write stays', async () => {
  const E = `race-${run}`, real = globalThis.fetch; await copy(A, E, { go: true }); await pause();
  for (const [id, was] of [['c30', 30], ['c31', 31], ['raced', undefined]]) { // changed, deleted and new in the first base
    was === 31 ? await put(A, `clients/${id}`) : await put(A, `clients/${id}`, contract(id, 1000)); let paid;
    globalThis.fetch = async (url, how) => { if (!paid && String(url).includes(`${E}/documents:commit`)) { paid = true; await put(E, `clients/${id}`, contract(id, 7)); } return real(url, how); };
    try { await assert.rejects(copy(A, E, { go: true }), /Его запись цела/); } finally { globalThis.fetch = real; }
    assert.equal((await all(E)).get(`clients/${id}`).fields.totalRemaining.integerValue, '7'); await copy(A, E, { go: true, lose: '1' });
  }
});
await check('mistakes in the command change nothing', async () => {
  for (const bad of [[A, A], [A, undefined], ['empty', A]]) await assert.rejects(copy(...bad, { go: true })); for (const since of ['вчера', '2027-01-20T18:00', '2027-01-20']) await assert.rejects(copy(A, B, { since }), /Время/);
  assert.match(execFileSync(process.execPath, [path.join(root, 'tools/base.mjs'), 'copy', A, B], { encoding: 'utf8' }), /Ничего не изменено/);
});
await check('closed base: a shop reads its contracts, nobody writes', async () => {
  const publish = (content) => fetch(`${host}/emulator/v1/projects/demo-mobicredit/databases/${A}:securityRules`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }) }).then((r) => assert.ok(r.ok));
  const app = initializeApp({ projectId: 'demo-mobicredit', apiKey: 'demo-key' }, 'closed'), auth = web.getAuth(app); web.connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  const { user } = await web.createUserWithEmailAndPassword(auth, `closed${run}@mail.test`, 'secret-1'), db = getFirestore(app, A); connectFirestoreEmulator(db, ...host.slice(7).split(':').map((x, i) => (i ? Number(x) : x)));
  await put(A, `users/${user.uid}`, { id: { stringValue: user.uid }, login: { stringValue: 'o' }, role: { stringValue: 'manager' }, tenantId: { stringValue: 't1' } });
  const own = { id: 'own', tenantId: 't1', firstName: 'a', lastName: 'b', inn: '', phoneModel: 'x', imei: '', phonePrice: 1, markupPercent: 0, totalRemaining: 1, payments: [] };
  await publish(rules); await setDoc(doc(db, 'clients', 'own'), own);
  await publish(closed(rules)); assert.ok((await getDoc(doc(db, 'clients', 'own'))).exists()); await assert.rejects(setDoc(doc(db, 'clients', 'own'), { ...own, totalRemaining: 0 }), { code: 'permission-denied' });
  assert.ok(!/allow (?!read: if|read, write: if false;)/.test(closed(rules)));
  assert.match(execFileSync(process.execPath, [path.join(root, 'tools/base.mjs'), 'closed', 'old-one'], { encoding: 'utf8' }), /База old-one[^]*--only firestore\n/);
  assert.equal(JSON.parse(readFileSync(path.join(root, 'dist-closed/firebase.json'), 'utf8')).firestore[0].database, 'old-one'); // not the one from the settings
  await publish(closed(rules, true)); await assert.rejects(getDocFromServer(doc(db, 'clients', 'own')), { code: 'permission-denied' });
});
await check('who has not come over, and everybody out at once', async () => {
  await put(A, 'moves/m1', { uid: { stringValue: 'u1' }, movedAt: { timestampValue: '2027-01-20T18:00:00Z' } }); await put(A, 'moves/m2', { uid: { stringValue: 'u2' }, movedAt: { nullValue: null } });
  for (const u of ['u1', 'u2']) await put(A, `users/${u}`, { id: { stringValue: u }, login: { stringValue: u } });
  const m = await moved(A); assert.equal(m['входов перенесено'], 1); assert.ok(m['логины без переноса'].includes('u2') && !m['логины без переноса'].includes('u1'));
  const app = initializeApp({ projectId: 'demo-mobicredit', apiKey: 'demo-key' }, 'out'), auth = web.getAuth(app); web.connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true });
  await web.createUserWithEmailAndPassword(auth, `out${run}@mail.test`, 'secret-1'); await new Promise((r) => setTimeout(r, 1100));
  assert.equal((await revoke(false)).отозвано, 0); await auth.currentUser.reload();
  assert.ok((await revoke(true)).отозвано > 0); await assert.rejects(auth.currentUser.reload(), { code: 'auth/user-token-expired' }); // the local copy notices it here, Google also when the hour of the pass is over
  await web.signInWithEmailAndPassword(auth, `out${run}@mail.test`, 'secret-1');
});
process.chdir(here); rmSync(temp, { recursive: true });
console.log(`base: ${passed} passed`);
process.exit();
