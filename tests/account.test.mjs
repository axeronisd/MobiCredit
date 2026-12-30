// Ways into the service (src/account.ts) with the server (server/index.ts) on the local emulators. Letters are read from the emulator.
// Run: npm run test:rules
import assert from 'node:assert/strict';

Object.assign(process.env, { FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080', FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099', GCLOUD_PROJECT: 'demo-mobicredit' });
const SITE = 'https://shop.test', AUTH = `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}`;
globalThis.location = { origin: SITE };
const { default: server } = await import('../server/index.ts');
const me = await import('../src/account.ts');
const web = await import('firebase/auth');
const { initializeApp } = await import('firebase/app');
const { getFirestore } = await import('firebase-admin/firestore');

let calls = 0, serverOn = true;
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  if (!String(input).startsWith('/api/')) return realFetch(input, init);
  calls++;
  return serverOn ? server.fetch(new Request(SITE + input, { ...init, headers: { ...init.headers, origin: SITE } })) : Promise.resolve(new Response('<html>', { status: 404 }));
};
await server.fetch(new Request(`${SITE}/api/ways`));
const db = getFirestore((await import('../firebase-applet-config.json', { with: { type: 'json' } })).default.firestoreDatabaseId);
await db.doc('settings/signup').set({ open: true, trialDays: 30, graceDays: 3 });

let passed = 0, apps = 0;
const check = async (name, f) => { try { await f(); passed++; } catch (e) { console.error(`FAIL  ${name}\n`, e); process.exitCode = 1; } };
const device = () => { const a = web.getAuth(initializeApp({ projectId: 'demo-mobicredit', apiKey: 'demo-key', authDomain: 'demo.local' }, `acc-${apps++}`)); web.connectAuthEmulator(a, AUTH, { disableWarnings: true }); return a; };
const run = Date.now(), mail = (n) => `${n}.${run}@mail.test`;
const letter = async (email, kind) => {
  const { oobCodes } = await (await realFetch(`${AUTH}/emulator/v1/projects/demo-mobicredit/oobCodes`)).json();
  return oobCodes.filter((c) => (c.email === email || c.newEmail === email) && c.requestType === kind).at(-1);
};
const open = async (l, extra = '') => assert.match((await realFetch(l.oobLink + extra, { redirect: 'manual' })).headers.get('location') ?? '', /^https:\/\/shop\.test\/\?(mail|pass)=ok/);
const profile = (uid, login, role = 'manager') => db.doc(`users/${uid}`).set({ id: uid, login, role, tenantId: uid, createdAt: '01.01.2026' });

await check('email: sign up, letter, shop, in again, forgotten password', async () => {
  const a = device(), user = await me.signUp(a, ` ${mail('new')} `, 'secret-123');
  assert.equal(me.stepOf(user, false), 'mail');
  assert.equal(await me.letterOpened(user), false);
  await assert.rejects(me.api('shop', { name: 'Магазин', owner: 'Азамат', phone: `0701${String(run).slice(-6)}` }, user), { status: 403 });
  await me.sendLetter(user); await me.sendLetter(user);
  await open(await letter(mail('new'), 'VERIFY_EMAIL'));
  assert.equal(await me.letterOpened(user), true); assert.equal(me.stepOf(user, false), 'new');
  await me.api('shop', { name: 'Магазин', owner: 'Азамат', phone: `0701${String(run).slice(-6)}` }, user);
  assert.equal((await db.doc(`users/${user.uid}`).get()).data().role, 'manager');
  assert.equal((await me.enter(device(), mail('new').toUpperCase(), 'secret-123')).uid, user.uid);
  await me.sendReset(a, mail('new')); await open(await letter(mail('new'), 'PASSWORD_RESET'), '&newPassword=from-letter');
  assert.equal((await me.enter(device(), mail('new'), 'from-letter')).uid, user.uid);
  await assert.rejects(me.enter(device(), mail('new'), 'secret-123'));
  await assert.rejects(me.signUp(device(), mail('new'), 'another-1'), { code: 'auth/email-already-in-use' });
});

await check('old logins: nothing changes for them, the server is not needed', async () => {
  const names = [`kassa${run}`, `Касса ${run}`, `shop${run}@old.kg`];
  for (const name of names) await web.createUserWithEmailAndPassword(device(), me.loginToEmail(name), me.authPassword('1234'));
  serverOn = false; calls = 0;
  for (const name of names) assert.equal(me.stepOf(await me.enter(device(), ` ${name} `, '1234'), true), 'shop');
  assert.equal(calls, 0);
  for (const name of names) await assert.rejects(me.enter(device(), name, '9999'), (e) => /credential|password/.test(e.code)); // the usual "wrong login or password", not "404"
  calls = 0;
  await assert.rejects(me.enter(device(), names[0], '9999', Promise.resolve(null)), (e) => /credential|password/.test(e.code));
  assert.equal(calls, 0); // the page knows that there is no server: not even asked
  serverOn = true;
  assert.equal(me.stepOf(await me.enter(device(), names[0], '1234'), false), 'closed'); // switched off by the shop
});

await check('old login adds an email: before the letter as before; after it both the login and the email open the same shop', async () => {
  const login = `Prime${run}`, a = device(), user = (await web.createUserWithEmailAndPassword(a, me.loginToEmail(login), me.authPassword('1234'))).user;
  await profile(user.uid, login);
  await assert.rejects(me.addEmail(user, 'wrong', mail('owner')));
  await me.addEmail(user, '1234', mail('owner'));
  assert.equal((await me.enter(device(), login, '1234')).uid, user.uid);
  await assert.rejects(me.enter(device(), mail('owner'), '1234'));
  await open(await letter(mail('owner'), 'VERIFY_AND_CHANGE_EMAIL'));
  for (const who of [login, login.toLowerCase(), mail('owner')]) assert.equal((await me.enter(device(), who, '1234')).uid, user.uid);
  await assert.rejects(me.enter(device(), login, '4321'));
  // a new password: on the site, then from the letter
  const now = await me.enter(device(), mail('owner'), '1234'); await me.confirm(now, '1234'); await assert.rejects(me.changePassword(now, '5678'), { code: 'auth/weak-password' }); await me.changePassword(now, 'слово-5678');
  for (const who of [login, mail('owner')]) assert.equal((await me.enter(device(), who, 'слово-5678')).uid, user.uid);
  await me.sendReset(a, mail('owner')); await open(await letter(mail('owner'), 'PASSWORD_RESET'), '&newPassword=letter-9');
  for (const who of [login, mail('owner')]) assert.equal((await me.enter(device(), who, 'letter-9')).uid, user.uid);
  const later = await me.enter(device(), login, 'letter-9'); await me.confirm(later, 'letter-9'); await me.changePassword(later, 'last-1111');
  assert.equal((await me.enter(device(), login, 'last-1111')).uid, user.uid);
});

await check('an address of somebody else cannot be added', async () => {
  const user = (await web.createUserWithEmailAndPassword(device(), me.loginToEmail(`other${run}`), me.authPassword('1234'))).user; await profile(user.uid, `other${run}`);
  await me.addEmail(user, '1234', mail('new')).catch(() => {});
  assert.equal(await letter(mail('new'), 'VERIFY_AND_CHANGE_EMAIL'), undefined);
  assert.equal((await me.enter(device(), `other${run}`, '1234')).uid, user.uid);
});

await check('google: a new person, the same email, "I already have a shop"', async () => {
  const google = (sub, email) => web.GoogleAuthProvider.credential(JSON.stringify({ sub, email, email_verified: true, name: 'A' }));
  const a = device(), fresh = (await web.signInWithCredential(a, google(`g1-${run}`, mail('g1')))).user;
  assert.equal(me.stepOf(fresh, false), 'new'); // Google has checked the email, no letter
  await me.api('shop', { name: 'Гугл', owner: 'Азамат', phone: `0702${String(run).slice(-6)}` }, fresh);
  assert.equal((await web.signInWithCredential(device(), google(`g1-${run}`, mail('g1')))).user.uid, fresh.uid);
  const login = `had${run}`, had = (await web.createUserWithEmailAndPassword(device(), me.loginToEmail(login), me.authPassword('1234'))).user; await profile(had.uid, login);
  const b = device(), empty = (await web.signInWithCredential(b, google(`g2-${run}`, mail('g2')))).user;
  await assert.rejects(me.joinGoogle(b, empty, google(`g2-${run}`, mail('g2')), login, 'wrong')); await empty.reload(); // a wrong password leaves everything as it was
  assert.equal((await me.joinGoogle(b, empty, google(`g2-${run}`, mail('g2')), login, '1234')).user.uid, had.uid);
  assert.equal((await web.signInWithCredential(device(), google(`g2-${run}`, mail('g2')))).user.uid, had.uid);
  assert.equal((await me.enter(device(), login, '1234')).uid, had.uid); // the login still works
  await assert.rejects(web.linkWithCredential(had, google(`g1-${run}`, mail('g1')))); // somebody else's Google
});

await check('passwords: 8 with letters and digits by email, 4 as before for logins given out by a shop', async () => {
  for (const bad of ['', 'secret1', 'secretsecret', '12345678']) await assert.rejects(me.signUp(device(), mail('weak'), bad), { code: 'auth/weak-password' });
  assert.deepEqual([me.goodPassword('пароль-77', true), me.goodPassword('1234', false), me.goodPassword('123', false)], [true, true, false]);
  const a = device(), user = (await web.createUserWithEmailAndPassword(a, me.loginToEmail(`short${run}`), me.authPassword('1234'))).user;
  await me.changePassword(user, '4321');
  assert.equal((await me.enter(device(), `short${run}`, '4321')).uid, user.uid);
});
await check('a login given out twice: only a deleted person can be replaced, and not with their password', async () => {
  const shopOf = async (uid) => (await db.doc(`users/${uid}`).get()).data()?.tenantId ?? null, take = (login, password, from) => me.takeLogin(device(), shopOf, login, password, from), can = (login, password) => me.enter(device(), login, password, false).then((u) => u.uid, () => null);
  const taken = { code: 'auth/email-already-in-use' }, former = { code: 'former-password' };
  const login = `kas${run}`, uid = await take(login, '1234'); await profile(uid, login, 'cashier'); me.loginSaved(login);
  await assert.rejects(take(login, '1234'), taken); await assert.rejects(take(login, '9999'), taken); // working: taken, whatever the password
  await db.doc(`users/${uid}`).delete();
  await assert.rejects(take(login, '9999'), taken); // nothing proves that the account is ours to take
  await assert.rejects(take(login, '1234'), former); await assert.rejects(take(login, '1234'), former); assert.equal(await can(login, '1234'), uid);
  assert.equal(await take(login, 'fresh-1'), uid); assert.equal(await can(login, '1234'), null); assert.equal(await can(login, 'fresh-1'), uid);
  assert.equal(await take(login, 'fresh-1'), uid); // the profile was not written: the same page finishes its own work
  // an old record that moves keeps its password; a stranger's profile with the same login stays the stranger's
  const old = `old${run}`, moved = await take(old, '1234', `usr-${run}`); await profile(moved, old);
  await assert.rejects(take(old, '1234', `usr-${run}`), taken); await db.doc(`users/${moved}`).update({ tenantId: `usr-${run}` }); assert.equal(await take(old, '1234', `usr-${run}`), moved); assert.equal(await can(old, '1234'), moved);
});
await check('browsers inside other apps', () => {
  const cases = { Instagram: 'Mozilla/5.0 (iPhone) AppleWebKit Instagram 330.0', Facebook: 'Mozilla/5.0 [FBAN/FBIOS;FBAV/450.0]', TikTok: 'Mozilla/5.0 (Linux; wv) trill_340103' };
  for (const [name, ua] of Object.entries(cases)) assert.equal(me.inApp(ua, {}), name);
  assert.equal(me.inApp('Mozilla/5.0 (iPhone) Safari', { TelegramWebviewProxy: {} }), 'Telegram');
  assert.equal(me.inApp('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1', {}), null);
});

console.log(`account: ${passed} checks passed`);
process.exit();
