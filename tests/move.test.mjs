// Moving a sign-in from the old address (server/index.ts, leave and arrive) through the wrapper Google runs (server/google.ts).
// Run: npm run test:rules
import assert from 'node:assert/strict';
import express from 'express';

Object.assign(process.env, { FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099', GCLOUD_PROJECT: 'demo-mobicredit', FINIK_API_KEY: 'k', FINIK_ACCOUNT_ID: 'our-account', FINIK_PRIVATE_KEY: 'none' });
const { api } = await import('../server/google.ts');
const { default: address } = await import('../site.json', { with: { type: 'json' } });
const { default: live } = await import('../firebase-applet-config.json', { with: { type: 'json' } });
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
const { initializeApp } = await import('firebase/app');
const web = await import('firebase/auth');

const app = express();
app.use(express.raw({ type: () => true, verify: (req, _, raw) => { req.rawBody = raw; } }), (req, res) => api(req, res)); // as Google hands a request over
const http = await new Promise((up) => { const s = app.listen(0, '127.0.0.1', () => up(s)); }), here = `http://127.0.0.1:${http.address().port}`;
const NEW = address.site, OLD = address.old;
const post = async (path, body, origin) => { const r = await fetch(here + path, { method: 'POST', headers: { origin }, body: JSON.stringify(body) }); return { status: r.status, cors: r.headers.get('access-control-allow-origin'), ...(await r.json()) }; };
const leave = (token, origin = OLD) => post('/api/leave', { token }, origin), arrive = (code, origin = NEW, done) => post('/api/arrive', { code, done }, origin);

const run = Date.now(); let passed = 0, apps = 0;
const check = async (name, f) => { try { await f(); passed++; } catch (e) { console.error(`FAIL  ${name}\n`, e); process.exitCode = 1; } };
const quiet = async (f) => { const old = console.error; console.error = () => {}; try { return await f(); } finally { console.error = old; } };
// Time goes by for one record: moving the clock of this process would break its connection to the base
const later = (ms, code) => db.doc(`moves/${code.slice(0, 40)}`).update({ until: Timestamp.fromMillis(Date.now() + 60_000 - ms) });
const device = () => { const a = web.getAuth(initializeApp({ projectId: 'demo-mobicredit', apiKey: 'demo-key', authDomain: 'demo.local' }, `move-${apps++}`)); web.connectAuthEmulator(a, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`, { disableWarnings: true }); return a; };
await fetch(`${here}/api/ways`); const db = getFirestore(live.firestoreDatabaseId);
await db.doc('settings/signup').delete();
const person = async (name, role = 'manager', email = `${name}${run}@${live.authDomain}`) => {
  const a = device(), { user } = await web.createUserWithEmailAndPassword(a, email, 'mc-1234');
  await db.doc(`users/${user.uid}`).set({ id: user.uid, login: name, role, tenantId: `t-${name}`, createdAt: '01.01.2026' });
  return { a, email, uid: user.uid, token: () => a.currentUser.getIdToken(true) };
};

await check('everybody comes over as they were: owner, cashier, viewer, admin, a login with a real email', async () => {
  for (const p of [await person('owner'), await person('cash', 'cashier'), await person('look', 'viewer'), await person('boss', 'admin'), await person('mail', 'manager', `real${run}@mail.test`)]) {
    const before = (await db.doc(`users/${p.uid}`).get()).data(), given = await leave(await p.token()), there = device();
    assert.equal(given.cors, OLD);
    assert.equal((await web.signInWithCustomToken(there, (await arrive(given.code)).token)).user.uid, p.uid);
    assert.deepEqual((await db.doc(`users/${p.uid}`).get()).data(), before);
    assert.equal(there.currentUser.email, p.email);
    assert.equal((await web.signInWithEmailAndPassword(device(), p.email, 'mc-1234')).user.uid, p.uid); // the same password
    assert.equal((await leave(await there.currentUser.getIdToken())).status, 403); // the new sign-in does not move again
  }
});
const p = await person('one');
await check('a code works once, for a minute, and only on the new address', async () => {
  const { code } = await leave(await p.token());
  assert.equal((await arrive(code, OLD)).status, 403); assert.equal((await arrive(code, 'https://evil.test')).status, 403);
  const both = await Promise.all([arrive(code), arrive(code)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 410]);
  assert.equal((await arrive(code)).status, 410);
  const next = await leave(await p.token()); // the answer was lost: the same sign-in tries again
  await later(61_000, next.code); assert.equal((await arrive(next.code)).status, 410);
  for (const bad of ['', 'x', null, `${next.code}a`, next.code.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), `${next.code.slice(0, 40)}.${'A'.repeat(43)}`]) assert.equal((await arrive(bad)).status, 410);
  const kept = JSON.stringify((await db.collection('moves').get()).docs.map((d) => d.data())); assert.ok(!kept.includes(next.code.slice(41)));
});
await check('one sign-in moves once, counted from the moment the new page is inside', async () => {
  const q = await person('twice'), token = await q.token(), first = await leave(token), state = async () => (await db.doc(`moves/${first.code.slice(0, 40)}`).get()).data().movedAt;
  await arrive(first.code, NEW, true); assert.equal(await state(), null); // says "inside" without having come
  assert.equal((await arrive(first.code)).status, 200);
  const second = await leave(token); assert.ok(second.code); // the answer was lost: the old address tries again, any time later
  await arrive(first.code, NEW, true); assert.equal(await state(), null);
  assert.equal((await arrive(second.code)).status, 200); assert.equal((await arrive(second.code, NEW, true)).token, undefined); assert.ok(await state());
  assert.equal((await arrive(second.code)).status, 410);
  assert.deepEqual(await leave(token), { status: 200, cors: OLD, moved: true, forget: false });
  await db.doc('settings/signup').set({ open: false, trialDays: 30, graceDays: 3 }); // emails and Google are on: no way back
  assert.equal((await leave(token)).forget, true);
  await new Promise((r) => setTimeout(r, 1100));
  await web.signInWithEmailAndPassword(q.a, q.email, 'mc-1234'); assert.ok((await leave(await q.token())).code); // another sign-in of the same login
});
await check('Google fails after the code was taken: the sign-in is not used up', async () => {
  const q = await person('fail'), auth = getAuth(), was = auth.createCustomToken, { code } = await leave(await q.token());
  auth.createCustomToken = async () => { throw new Error('Permission iam.serviceAccounts.signBlob denied'); };
  try { assert.equal((await quiet(() => arrive(code))).status, 500); } finally { auth.createCustomToken = was; }
  assert.equal((await arrive((await leave(await q.token())).code)).status, 200);
});
await check('nobody else gets a code', async () => {
  assert.equal((await leave(await p.token(), NEW)).status, 403);
  const stranger = await leave(await p.token(), 'https://evil.test'); assert.deepEqual([stranger.status, stranger.cors], [403, null]);
  for (const bad of ['', 'junk', undefined]) { const r = await leave(bad); assert.deepEqual([r.status, r.cors], [401, OLD]); }
});
await check('switched off or changed, before and within that minute', async () => {
  const none = await person('gone'); await db.doc(`users/${none.uid}`).delete(); assert.equal((await leave(await none.token())).status, 403);
  const off = await person('off'), pass = await off.token(); await getAuth().updateUser(off.uid, { disabled: true }); assert.equal((await leave(pass)).status, 401);
  for (const [name, act] of [['x1', (u) => db.doc(`users/${u}`).delete()], ['x2', (u) => getAuth().updateUser(u, { disabled: true })], ['x3', (u) => getAuth().deleteUser(u)], ['x4', async (u) => { await new Promise((r) => setTimeout(r, 1100)); await getAuth().updateUser(u, { password: 'mc-other' }); await getAuth().revokeRefreshTokens(u); }]]) {
    const q = await person(name), { code } = await leave(await q.token()); await act(q.uid);
    assert.equal((await arrive(code)).status, 403, name);
  }
});
await check('silence of Google is not "sign in again"', async () => {
  const token = await p.token(), auth = getAuth(), was = auth.verifyIdToken;
  try {
    for (const [code, message] of [['app/network-error', 'Error while making request'], ['auth/argument-error', 'Error fetching public keys for Google certs: ETIMEDOUT'], ['auth/internal-error', '']]) {
      auth.verifyIdToken = async () => { throw Object.assign(new Error(message), { code }); };
      const r = await quiet(() => leave(token)); assert.deepEqual([r.status, r.cors], [500, OLD], code);
    }
  } finally { auth.verifyIdToken = was; }
});
await check('behind Hosting the server knows its own address', async () => {
  assert.equal((await fetch(`${here}/api/finik`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${here}/api/nothing`)).status, 404);
  const ways = await fetch(`${here}/api/ways`); assert.equal(ways.headers.get('content-type'), 'application/json; charset=utf-8'); assert.equal((await ways.json()).pay, true);
});
console.log(`move: ${passed} passed`);
http.close();
process.exit();
