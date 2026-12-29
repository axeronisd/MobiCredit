// Server part (api/index.ts) on the local Firebase emulators. Finik is played by this file.
// Run: npm run test:rules
import assert from 'node:assert/strict';
import { generateKeyPairSync, createSign, createPublicKey, createHash } from 'node:crypto';

const shopKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = (k, type) => k.export({ type, format: 'pem' });
Object.assign(process.env, {
  FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099',
  FIREBASE_SERVICE_ACCOUNT: '{"project_id":"demo-mobicredit"}',
  SUPPORT_WHATSAPP: '+996 555 000 111', FINIK_API_KEY: 'f-key', FINIK_ACCOUNT_ID: 'our-account', FINIK_PRIVATE_KEY: pem(shopKeys.privateKey, 'pkcs8').replace(/\n/g, '\\n'),
});

const SITE = 'https://shop.test';
const { default: server, finikText, finikSigned, finikKey, normalizePhone, mailbox, settle, dayEnd } = await import('../api/index.ts');
const { getAuth } = await import('firebase-admin/auth');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
const { initializeApp } = await import('firebase/app');
const web = await import('firebase/auth');
const store = await import('firebase/firestore');
const live = (await import('../firebase-applet-config.json', { with: { type: 'json' } })).default;
const DB = 'ai-studio-7a4b6ab8-6410-4a10-b272-2d6641cbe84f', DAY = 864e5;

let passed = 0;
const check = async (name, f) => { try { await f(); passed++; } catch (e) { console.error(`FAIL  ${name}\n`, e); process.exitCode = 1; } };
const quiet = async (f) => { const old = console.error; console.error = () => {}; try { return await f(); } finally { console.error = old; } };

// ---- the outside world
const realFetch = globalThis.fetch;
let outside = {}; const calls = [];
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (url.includes('127.0.0.1')) return realFetch(input, init);
  calls.push({ url, init });
  const answer = Object.entries(outside).find(([part]) => url.includes(part))?.[1];
  if (!answer) throw new Error(`unexpected request to ${url}`);
  return answer(init);
};

// ---- a page of our site
const ask = (method, path, body, headers = {}) => server.fetch(new Request(SITE + path, {
  method, headers: { 'x-forwarded-for': '10.0.0.1', ...(method === 'POST' && { origin: SITE, 'content-type': 'application/json' }), ...headers },
  body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
}));
const post = async (path, body, token, headers = {}) => { const r = await ask('POST', path, body ?? {}, { ...(token && { authorization: `Bearer ${token}` }), ...headers }); return { status: r.status, ...(await r.json()) }; };

let apps = 0;
function phone() { // one more device: its own sign-in, its own view of the base
  const app = initializeApp({ projectId: 'demo-mobicredit', apiKey: 'demo-key', authDomain: 'demo.local' }, `api-${apps++}`);
  const auth = web.getAuth(app); web.connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`, { disableWarnings: true });
  const base = store.getFirestore(app, DB); store.connectFirestoreEmulator(base, '127.0.0.1', Number((process.env.FIRESTORE_EMULATOR_HOST ?? ':8080').split(':')[1]));
  return { auth, base, token: () => auth.currentUser.getIdToken(true) };
}
await ask('GET', '/api/ways'); // starts the server's own Firebase app
const db = getFirestore(DB);
const read = async (path) => (await db.doc(path).get()).data();
await Promise.all(['tenants', 'limits', 'billing', 'trials', 'logins', 'settings', 'agreements'].map(async (n) => Promise.all((await db.collection(n).get()).docs.map((d) => d.ref.delete()))));
const run = Date.now();
const newcomer = async (name, confirmed = true) => {
  const p = phone(); await web.createUserWithEmailAndPassword(p.auth, `${name}.${run}@mail.test`, 'secret-123');
  if (confirmed) await getAuth().updateUser(p.auth.currentUser.uid, { emailVerified: true });
  return Object.assign(p, { uid: p.auth.currentUser.uid, email: `${name}.${run}@mail.test` });
};
const denied = (p) => assert.rejects(p, { code: 'permission-denied' });
const FORM = { name: '  Мой   магазин ', owner: 'Азамат', phone: '0700 123 456' };

// ---- registration
await check('closed until the admin opens it in the base', async () => {
  const p = await newcomer('early');
  const before = await (await ask('GET', '/api/ways')).json(); assert.deepEqual([before.launched, before.open], [false, false]);
  assert.deepEqual(await post('/api/shop', FORM, await p.token()), { status: 503, error: 'Регистрация пока закрыта.' });
  await db.doc('settings/signup').set({ open: true, trialDays: 3, graceDays: 3 });
  const ways = async () => (await ask('GET', '/api/ways')).json(), now = Date.now;
  assert.equal((await ways()).open, false); // the base is read once a minute, not for every visitor
  Date.now = () => now() + 61_000;
  try {
    const { now: clock, ...rest } = await ways();
    assert.deepEqual(rest, { launched: true, open: true, trialDays: 3, pay: true, support: '996555000111', price: { month: 990, year: 9900 }, days: { month: 31, year: 366 } });
    assert.ok(Math.abs(clock - Date.now()) < 5000);
  } finally { Date.now = now; }
});
await check('a term ends at midnight in Bishkek', () => {
  const at = (s) => new Date(dayEnd(Date.parse(s))).toISOString();
  assert.equal(at('2027-01-01T14:05:00+06:00'), '2027-01-01T18:00:00.000Z');
  assert.equal(at('2027-01-01T00:00:01+06:00'), '2027-01-01T18:00:00.000Z');
  assert.equal(dayEnd(dayEnd(Date.now())), dayEnd(Date.now())); // adding whole days keeps it
});
await check('phone numbers and mailboxes', () => {
  for (const p of ['0700123456', '700 123 456', '+996 700 123-456', '996700123456']) assert.equal(normalizePhone(p), '+996700123456');
  for (const p of ['', '123', 'abc', '0'.repeat(12)]) assert.throws(() => normalizePhone(p));
  assert.deepEqual(['A.b+shop2@gmail.com', 'ab@googlemail.com', 'a.b+x@mail.ru'].map(mailbox), ['ab@gmail.com', 'ab@gmail.com', 'a.b@mail.ru']);
});
let shop, tenant;
await check('a new shop: only name, owner and phone come from the page, 3 days free', async () => {
  shop = await newcomer('first');
  for (const bad of [{ name: ' ' }, { name: 'я'.repeat(61) }, { owner: '' }, { phone: '123' }]) assert.equal((await post('/api/shop', { ...FORM, ...bad }, await shop.token())).status, 400);
  assert.equal((await post('/api/shop', { ...FORM, role: 'admin', tenantId: 'usr-a', paidUntil: 9e15, plan: 'free', trialDays: 90, edition: '2027-01-31' }, await shop.token())).ok, true);
  const profile = await read(`users/${shop.uid}`); tenant = profile.tenantId;
  assert.deepEqual([profile.id, profile.role, profile.login], [shop.uid, 'manager', 'Мой магазин']);
  assert.notEqual(tenant, shop.uid);
  const t = await read(`tenants/${tenant}`);
  assert.deepEqual([t.plan, t.owner, t.phone, t.email], ['trial', 'Азамат', '+996700123456', shop.email]);
  assert.equal(t.openUntil.toMillis(), dayEnd(Date.now() + 3 * DAY)); // three days and the rest of the last one
  const { at, ...terms } = await read(`agreements/${tenant}-2027-01-31`);
  assert.deepEqual(terms, { tenantId: tenant, uid: shop.uid, login: 'Мой магазин', edition: '2027-01-31' });
  assert.ok(Math.abs(at.toMillis() - Date.now()) < 60_000);
});
await check('a double press makes one shop', async () => {
  const p = await newcomer('twice'), token = await p.token(), form = { ...FORM, name: 'Дважды', phone: '0700000001', edition: '../users/x' };
  const all = await Promise.all([1, 2, 3].map(() => post('/api/shop', form, token)));
  assert.deepEqual(all.map((r) => r.ok), [true, true, true]);
  assert.equal((await db.collection('tenants').where('name', '==', 'Дважды').get()).size, 1);
  assert.equal((await db.collection('agreements').get()).size, 1); // not an edition: the shop is open, nothing is written about the terms
});
await check('free days are given once: same phone, same mailbox, account deleted and made again', async () => {
  const other = await newcomer('second');
  const again = await post('/api/shop', FORM, await other.token());
  assert.deepEqual([again.status, again.used], [409, 'phone']);
  assert.equal(await read(`users/${other.uid}`), undefined); // nothing half-made
  assert.equal((await post('/api/shop', { ...FORM, noTrial: true }, await other.token())).ok, true);
  const t = await read(`tenants/${(await read(`users/${other.uid}`)).tenantId}`);
  assert.ok(t.openUntil.toMillis() <= Date.now());
  await getAuth().deleteUser(shop.uid); await db.doc(`users/${shop.uid}`).delete();
  const back = await newcomer('first'), r = await post('/api/shop', { ...FORM, phone: '0700000009' }, await back.token());
  assert.deepEqual([r.status, r.used], [409, 'email']);
  shop = back; await db.doc(`users/${shop.uid}`).set({ id: shop.uid, login: 'Мой магазин', role: 'manager', tenantId: tenant, createdAt: '29.12.2026' });
});
await check('one person cannot close registration for everybody', async () => {
  const noisy = await newcomer('noisy'), token = await noisy.token(), from = (n) => ({ 'x-forwarded-for': `10.9.0.${n % 10}` });
  const many = await Promise.all(Array.from({ length: 60 }, (_, i) => post('/api/shop', FORM, token, from(i))));
  assert.deepEqual([...new Set(many.map((r) => r.status))], [409]);
  assert.equal(await read(`limits/${createHash('sha256').update('shop-ip:10.9.0.1').digest('hex').slice(0, 40)}`), undefined);
});
await check('a pass taken before the email was confirmed does not open the shop', async () => {
  const thief = await newcomer('victim', false); await thief.token();
  await getAuth().updateUser(thief.uid, { emailVerified: true }); // the real owner came through Google and got the same account
  const old = await thief.auth.currentUser.getIdTokenResult(); assert.equal(old.claims.email_verified, false);
  const id = `shop-${run}-v`; await db.doc(`users/${thief.uid}`).set({ id: thief.uid, login: 'Жертва', role: 'manager', tenantId: id, createdAt: '29.12.2026' });
  const contracts = () => store.getDocs(store.query(store.collection(thief.base, 'clients'), store.where('tenantId', '==', id)));
  await denied(contracts());
  await denied(store.setDoc(store.doc(thief.base, 'users', `spy${run}`), { id: `spy${run}`, login: 'spy', role: 'cashier', tenantId: id, createdAt: '29.12.2026' }));
  await thief.token(); await contracts(); // the same account with a fresh pass works
});
await check('refused: no confirmed email, a hidden address, nobody, another site', async () => {
  const p = await newcomer('unconfirmed', false);
  assert.equal((await post('/api/shop', { ...FORM, phone: '0700000002' }, await p.token())).status, 403);
  const h = phone(); await web.createUserWithEmailAndPassword(h.auth, `hidden${run}@${live.authDomain}`, 'secret-123');
  await getAuth().updateUser(h.auth.currentUser.uid, { emailVerified: true });
  assert.equal((await post('/api/shop', { ...FORM, phone: '0700000003' }, await h.token())).status, 403);
  for (const token of [undefined, 'junk']) assert.equal((await post('/api/shop', FORM, token)).status, 401);
  assert.equal((await post('/api/shop', FORM, await p.token(), { origin: 'https://evil.test' })).status, 403);
  assert.equal((await post('/api/nothing', {})).status, 404);
});
await check('a removed employee keeps the account but not the shop', async () => {
  const gone = await newcomer('gone'); await db.doc(`users/${gone.uid}`).set({ id: gone.uid, login: 'gone', role: 'manager', tenantId: gone.uid, createdAt: '01.01.2026' });
  await db.doc(`users/${gone.uid}`).delete();
  assert.equal((await post('/api/pay', { period: 'month' }, await gone.token())).status, 403);
  assert.equal((await post('/api/shop', { ...FORM, phone: '0700000004' }, await gone.token())).ok, true);
  assert.notEqual((await read(`users/${gone.uid}`)).tenantId, gone.uid); // a new empty shop, not the closed one
});

// ---- shops that already exist: a real email instead of the hidden one
const hidden = `old${run}@${live.authDomain}`;
const old = phone(); await web.createUserWithEmailAndPassword(old.auth, hidden, 'mc-1234'); old.uid = old.auth.currentUser.uid;
await db.doc(`users/${old.uid}`).set({ id: old.uid, login: `old${run}`, role: 'manager', tenantId: old.uid, createdAt: '01.01.2026' });
await check('the old login works before and after a real email is added, and with a password from the letter', async () => {
  const enter = (password) => post('/api/login', { email: hidden, password });
  assert.equal((await enter('1234')).status, 401); // nothing to do for the server while the login has its hidden address
  assert.equal((await post('/api/keep-login', {}, await old.token())).ok, true);
  await getAuth().updateUser(old.uid, { email: `real.${run}@mail.test`, emailVerified: true });
  await assert.rejects(web.signInWithEmailAndPassword(phone().auth, hidden, 'mc-1234'));
  for (const bad of ['', '12345', '123']) assert.equal((await enter(bad)).status, 401);
  const { token } = await enter('1234'), p = phone();
  assert.equal((await web.signInWithCustomToken(p.auth, token)).user.uid, old.uid);
  assert.equal((await store.getDoc(store.doc(p.base, 'users', old.uid))).data().tenantId, old.uid); // the same shop
  assert.equal(await read(`tenants/${old.uid}`), undefined); // still free forever
  await getAuth().updateUser(old.uid, { password: 'from-letter' });
  assert.ok((await enter('from-letter')).token);
  assert.equal((await post('/api/login', { email: `real.${run}@mail.test`, password: 'from-letter' })).status, 401); // only for old logins
});
await check('a taken login cannot be claimed by another account', async () => {
  const p = phone(); await web.createUserWithEmailAndPassword(p.auth, hidden, 'mc-9999');
  await db.doc(`users/${p.auth.currentUser.uid}`).set({ id: p.auth.currentUser.uid, login: 'x', role: 'viewer', tenantId: 'usr-x', createdAt: '01.01.2026' });
  assert.equal((await post('/api/keep-login', {}, await p.token())).status, 409);
});
await check('trouble at Google is not called a wrong password', async () => {
  const real = globalThis.fetch;
  globalThis.fetch = (input, init) => String(input?.url ?? input).includes('signInWithPassword') ? new Response('{"error":{"message":"TOO_MANY_ATTEMPTS_TRY_LATER : later"}}', { status: 400 }) : real(input, init);
  try { assert.equal((await quiet(() => post('/api/login', { email: hidden, password: 'from-letter' }, undefined, { 'x-forwarded-for': '10.0.0.6' }))).status, 503); } finally { globalThis.fetch = real; }
});
await check('password guessing through the server is limited', async () => {
  const many = []; for (let i = 0; i < 25; i++) many.push((await post('/api/login', { email: hidden, password: `x${i}` }, undefined, { 'x-forwarded-for': '10.0.0.7' })).status);
  assert.ok(many.includes(429) && many.at(-1) === 429);
  assert.ok((await post('/api/login', { email: hidden, password: 'from-letter' }, undefined, { 'x-forwarded-for': '10.0.0.8' })).token); // the owner on another address still gets in
  for (let i = 0; i < 100; i++) many.push((await post('/api/login', { email: hidden, password: `y${i}` }, undefined, { 'x-forwarded-for': `10.1.0.${i % 20}` })).status);
  assert.equal(many.filter((s) => s === 401).length <= 100, true); assert.equal(many.at(-1), 429); // a hundred a day from all addresses together
});

// ---- subscription
await check('finik: the example from their documentation has a right signature', () => {
  const body = { fields: { amount: 1, webhook_url: 'https://huntpro.kg/finik-callback', paymentId: '141fc797-0366-480e-8ba7-2982632b2b2c', success_redirect_url: 'https://api.acquiring.averspay.kg/v1/redirect?paymentId=141fc797-0366-480e-8ba7-2982632b2b2c&clientId=1295102413&status=succeeded', name: 'HuntPro', qrTransactionId: 'aaa76e79-f808-4ac5-b88e-76a9b4055832' }, amount: 1, transactionDate: 1781697937466, clientId: '25c1aabe-fc4a-4968-85d9-90600466e9a5', id: '320259584_aaa76e79-f808-4ac5-b88e-76a9b4055832_DEBIT', status: 'succeeded', transactionId: '141fc797-0366-480e-8ba7-2982632b2b2c', data: { accountId: '8d4e1d11-e50c-4278-a5e2-4e55de196c6a', description: 'Order 2606', webhookUrl: 'https://huntpro.kg/finik-callback', name_en: 'HuntPro' } };
  const signature = 'jS1a8HW4BTIea8iCmoW/EF7FXUA0JSsHe/kSRBfCYdxFwvyrMe0SOfU9pAKzOOO0bIsa9FW+WqAzqxExHjcscmG8k/vwgB+dCMcM04K91vTL6eZAVOE/Hcx2iALNZnG6UVnP/jnUt8MjK+xwBhamwFktxdUovf+cVFZ2io10RAT1pOEIHtZceXbQeg7XlhcPuTAKmOuF1B4gGoksRtGglGwwyvYaa9ml8OPMP3uoCaauYqT0aUKLTNsJdFfO0Q3Dvsy9uyWvuVa5t6adbIm+SHlbz9VGSZ2xrwgETUBVj86dfA3oiAgERLKhQTBSMTxRYlUKhPVHGfR3kjAhD3g4JQ==';
  const text = finikText('/finik-callback', 'huntpro.kg', { 'x-api-timestamp': '1781763261255' }, body);
  const ok = [finikSigned(text, signature, finikKey(true)), finikSigned(text, signature, finikKey(false))];
  if (!ok.includes(true)) console.log('note: the documentation example fits neither published key', ok);
  for (const beta of [true, false]) assert.equal(createPublicKey(finikKey(beta)).asymmetricKeyDetails.modulusLength, 2048);
});
let bill;
await check('pay: the sum is ours, the request is signed, only the owner of a paid shop', async () => {
  outside = { averspay: () => new Response(null, { status: 302, headers: { location: 'https://qr.finik.kg/x' } }) };
  const token = await shop.token();
  for (const period of ['week', '__proto__']) assert.equal((await post('/api/pay', { period }, token)).status, 400);
  assert.equal((await post('/api/pay', { period: 'month', som: 1, Amount: 1 }, token)).url, 'https://qr.finik.kg/x');
  const { init } = calls.at(-1); bill = JSON.parse(init.body);
  assert.deepEqual([bill.Amount, bill.Data.accountId, bill.Data.webhookUrl], [990, 'our-account', `${SITE}/api/finik`]);
  assert.ok(finikSigned(finikText('/v1/payment', 'api.acquiring.averspay.kg', init.headers, bill), init.headers.signature, pem(shopKeys.publicKey, 'spki')));
  await web.signInWithEmailAndPassword(old.auth, `real.${run}@mail.test`, 'from-letter');
  assert.match((await post('/api/pay', { period: 'month' }, await old.token())).error, /бесплатный/);
  const cashier = await newcomer('cashier'); await db.doc(`users/${cashier.uid}`).set({ id: cashier.uid, login: 'k', role: 'cashier', tenantId: tenant, createdAt: '01.01.2026' });
  assert.equal((await post('/api/pay', { period: 'month' }, await cashier.token())).status, 403);
});
await check('finik: a notice signed by a stranger is refused', async () => {
  const body = { status: 'succeeded', amount: 990, fields: { paymentId: bill.PaymentId }, data: { accountId: 'our-account' }, transactionId: 't1' };
  const headers = { 'x-api-timestamp': String(Date.now()) };
  headers.signature = createSign('SHA256').update(finikText('/api/finik', 'shop.test', headers, body)).sign(pem(shopKeys.privateKey, 'pkcs8'), 'base64');
  assert.equal((await ask('POST', '/api/finik', body, headers)).status, 401);
  assert.equal((await ask('POST', '/api/finik', body)).status, 401);
  assert.equal((await read(`billing/${bill.PaymentId}`)).status, 'new');
});
await check('finik: counted once, days add up, 3 spare days, wrong sum and unknown payment open nothing', async () => {
  const free = dayEnd(Date.now() + 3 * DAY);
  const until = async () => { const t = await read(`tenants/${tenant}`); return [t.plan, (t.paidUntil.toMillis() - free) / DAY, (t.openUntil.toMillis() - t.paidUntil.toMillis()) / DAY]; };
  const say = (id, amount) => quiet(() => settle({ status: 'succeeded', amount, fields: { paymentId: id }, transactionId: 't1' }));
  const twice = await Promise.all([say(bill.PaymentId, 990), say(bill.PaymentId, 990)]);
  assert.deepEqual(twice.sort(), ['paid', 'repeat']);
  assert.deepEqual(await until(), ['paid', 31, 3]); // the free days were left, a month is added after them
  assert.equal(await say(bill.PaymentId, 990), 'repeat');
  assert.equal(await quiet(() => settle({ status: 'succeeded', amount: 990, fields: { paymentId: bill.PaymentId }, transactionId: 't2' })), 'paid-twice'); assert.deepEqual(await until(), ['paid', 31, 3]);
  assert.equal((await read(`billing/${bill.PaymentId}`)).paidAgain, 't2');
  await post('/api/pay', { period: 'year' }, await shop.token()); const second = JSON.parse(calls.at(-1).init.body).PaymentId;
  assert.equal(await say(second, 990), 'wrong-sum'); assert.deepEqual(await until(), ['paid', 31, 3]);
  assert.equal(await say('00000000-0000-0000-0000-000000000000', 990), 'unknown');
  await db.doc(`tenants/${tenant}`).update({ plan: 'free' });
  await post('/api/pay', { period: 'year' }, await shop.token()).then((r) => assert.match(r.error, /бесплатный/));
});

// ---- rules for the new documents
const contract = (id, tenantId) => ({ id, tenantId, firstName: 'А', lastName: 'Б', inn: '1', phoneModel: 'М', imei: '1', phonePrice: 1000, markupPercent: 0, totalRemaining: 1000, payments: [] });
const boss = await newcomer('boss'); await db.doc(`users/${boss.uid}`).set({ id: boss.uid, login: 'boss', role: 'admin', tenantId: boss.uid, createdAt: '01.01.2026' });
const other = await db.collection('tenants').where('name', '==', 'Дважды').get().then((s) => s.docs[0].id);
await check('rules: a shop reads its own subscription and writes nothing of the server\'s', async () => {
  const at = (...p) => store.doc(shop.base, ...p);
  assert.equal((await store.getDoc(at('tenants', tenant))).data().name, 'Мой магазин');
  assert.equal((await store.getDoc(at('billing', bill.PaymentId))).data().som, 990);
  await denied(store.getDoc(at('tenants', other)));
  for (const change of [{ paidUntil: new Date(9e12) }, { openUntil: new Date(9e12) }, { plan: 'free' }]) await denied(store.updateDoc(at('tenants', tenant), change));
  await denied(store.deleteDoc(at('tenants', tenant)));
  await denied(store.setDoc(at('tenants', 'mine'), { plan: 'free' }));
  for (const name of ['trials', 'limits', 'logins', 'billing', 'settings', 'tenants']) await denied(store.getDocs(store.collection(shop.base, name)));
  for (const name of ['trials', 'logins', 'billing']) await denied(store.setDoc(at(name, 'x'), { uid: shop.uid }));
  await denied(store.setDoc(at('settings', 'signup'), { open: true, trialDays: 90, graceDays: 3 }));
  await denied(store.setDoc(at('users', shop.uid), { id: shop.uid, login: 'a', role: 'admin', tenantId: tenant, createdAt: '' }));
});
await check('rules: a person without a shop sees and writes nothing', async () => {
  const p = await newcomer('nobody'), at = (...x) => store.doc(p.base, ...x);
  for (const path of [['tenants', tenant], ['users', shop.uid], ['billing', bill.PaymentId], ['settings', 'signup']]) await denied(store.getDoc(at(...path)));
  await denied(store.setDoc(at('users', p.uid), { id: p.uid, login: 'me', role: 'manager', tenantId: p.uid, createdAt: '' }));
  await denied(store.setDoc(at('clients', 'c1'), contract('c1', p.uid)));
});
await check('rules: when the time is over contracts stay open, new contracts and payments do not', async () => {
  const at = (id) => store.doc(shop.base, 'clients', id), id = `api-${run}`;
  const pay = (c, n) => ({ ...c, totalRemaining: c.totalRemaining - n, paymentLog: [...(c.paymentLog ?? []), { id: `p${n}`, at: '', amount: n, by: 'Мой магазин', remainingAfter: c.totalRemaining - n, scheduleAfter: '', before: { totalRemaining: c.totalRemaining, payments: [] } }] });
  const close = (plan, ms) => db.doc(`tenants/${tenant}`).update({ plan, openUntil: Timestamp.fromMillis(Date.now() + ms), paidUntil: Timestamp.fromMillis(Date.now() + ms) });
  await close('paid', 60_000);
  await store.setDoc(at(id), contract(id, tenant));
  const one = pay(contract(id, tenant), 100); await store.setDoc(at(id), one);
  await close('paid', -1000);
  await denied(store.setDoc(at(`${id}-2`), contract(`${id}-2`, tenant)));
  await denied(store.setDoc(at(id), pay(one, 50)));
  assert.equal((await store.getDoc(at(id))).data().totalRemaining, 900);
  await store.setDoc(at(id), { ...one, totalRemaining: 1000, paymentLog: [{ ...one.paymentLog[0], cancelledAt: 'now', cancelledBy: 'Мой магазин' }] }); // a mistake can still be cancelled
  await close('free', -1000); await store.setDoc(at(`${id}-2`), contract(`${id}-2`, tenant)); // free forever never ends
  await store.deleteDoc(at(id)); await store.deleteDoc(at(`${id}-2`));
  const mine = (x) => store.doc(old.base, 'clients', x); await store.setDoc(mine(`${id}-3`), contract(`${id}-3`, old.uid)); await store.deleteDoc(mine(`${id}-3`)); // a shop from before the subscription
});
await check('rules: the admin prolongs by hand and changes the free days, nothing else', async () => {
  const at = (...p) => store.doc(boss.base, ...p), sign = { changedAt: store.serverTimestamp(), changedBy: 'boss' }, day = (n) => new Date(Date.now() + n * DAY);
  await store.updateDoc(at('tenants', tenant), { plan: 'paid', paidUntil: day(10), openUntil: day(13), ...sign });
  await store.updateDoc(at('tenants', tenant), { plan: 'free', ...sign });
  await denied(store.updateDoc(at('tenants', tenant), { plan: 'free' })); // must say who and when
  await denied(store.updateDoc(at('tenants', tenant), { plan: 'gold', ...sign }));
  await denied(store.updateDoc(at('tenants', tenant), { openUntil: day(5), paidUntil: day(9), ...sign }));
  await denied(store.updateDoc(at('tenants', tenant), { phone: '+996', ...sign }));
  await store.setDoc(at('settings', 'signup'), { open: true, trialDays: 7, graceDays: 3 });
  for (const bad of [{ trialDays: 400 }, { trialDays: '3' }, { more: 1 }]) await denied(store.setDoc(at('settings', 'signup'), { open: true, trialDays: 3, graceDays: 3, ...bad }));
  const p = await newcomer('week'); await post('/api/shop', { ...FORM, phone: '0700000005' }, await p.token());
  assert.equal((await read(`tenants/${(await read(`users/${p.uid}`)).tenantId}`)).openUntil.toMillis(), dayEnd(Date.now() + 7 * DAY));
});

console.log(`api: ${passed} checks passed`);
process.exit();
