// Checks firestore.rules on the local Firebase emulators (never the live base).
// Run: npm run test:rules
import live from '../firebase-applet-config.json' with { type: 'json' };
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, getDocs, setDoc, deleteDoc, writeBatch, collection, query, where, serverTimestamp,
} from 'firebase/firestore';

const PROJECT = 'demo-mobicredit';
const DB = live.firestoreDatabaseId;
const REST = `http://${process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080'}/v1/projects/${PROJECT}/databases/${DB}/documents`;

// Seeding bypasses the rules ("Bearer owner" works only on the emulator).
const val = (x) => typeof x === 'string' ? { stringValue: x }
  : typeof x === 'number' ? (Number.isInteger(x) ? { integerValue: String(x) } : { doubleValue: x })
  : Array.isArray(x) ? { arrayValue: { values: x.map(val) } }
  : { mapValue: { fields: fields(x) } };
const fields = (o) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, val(x)]));
async function seed(path, data) {
  const r = await fetch(`${REST}/${path}`, {
    method: 'PATCH',
    headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: fields(data) }),
  });
  if (!r.ok) throw new Error(`seed ${path}: ${r.status} ${await r.text()}`);
}

let appNo = 0;
async function session(email) {
  const app = initializeApp({ projectId: PROJECT, apiKey: 'demo-key', authDomain: 'demo.local' }, `s${appNo++}`);
  const auth = getAuth(app);
  connectAuthEmulator(auth, `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST ?? '127.0.0.1:9099'}`, { disableWarnings: true });
  const db = getFirestore(app, DB);
  connectFirestoreEmulator(db, '127.0.0.1', Number((process.env.FIRESTORE_EMULATOR_HOST ?? ':8080').split(':')[1]));
  const uid = email ? (await createUserWithEmailAndPassword(auth, email, 'secret123')).user.uid : null;
  return { db, uid };
}

const results = [];
async function ok(name, run) {
  try { await run(); results.push([true, name]); } catch (e) { results.push([false, name, e.code || e.message]); }
}
async function denied(name, run) {
  try { await run(); results.push([false, name, 'was ALLOWED']); } catch (e) {
    results.push([e.code === 'permission-denied', name, e.code || e.message]);
  }
}

const contract = (id, tenantId, extra = {}) => ({
  id, tenantId, firstName: 'Азамат', lastName: 'Тестов', inn: '12345678901234', phoneModel: 'iPhone 15',
  imei: '356789012345678', phonePrice: 60000, markupPercent: 20, totalRemaining: 72000,
  payments: [{ id: 'p1', date: '10.01.2027', amount: 12000, status: 'pending' }], createdAt: '2026-12-10T10:00:00.000Z',
  ...extra,
});
const profile = (uid, login, role, tenantId) => ({ id: uid, login, role, tenantId, createdAt: '10.12.2026' });

const anon = await session(null);
const admin = await session('admin@t.local');
const shopA = await session('shopa@t.local');
const shopB = await session('shopb@t.local');
const staffA = await session('staffa@t.local');
const cashA = await session('casha@t.local');
const shopA2 = await session('shopa2@t.local'); // second login of shop A after a forgotten password
const gone = await session('gone@t.local'); // Auth account left after the profile was deleted
const stranger = await session('stranger@t.local'); // signed up by itself, no profile

await seed(`users/${admin.uid}`, profile(admin.uid, 'admin', 'admin', 'usr-admin'));
await seed(`users/${shopA.uid}`, profile(shopA.uid, 'shopa', 'manager', 'usr-a'));
await seed(`users/${shopB.uid}`, profile(shopB.uid, 'shopb', 'manager', 'usr-b'));
await seed(`users/${staffA.uid}`, profile(staffA.uid, 'staffa', 'viewer', 'usr-a'));
await seed(`users/${cashA.uid}`, profile(cashA.uid, 'casha', 'cashier', 'usr-a'));
await seed('clients/cl-a', contract('cl-a', 'usr-a'));
await seed('clients/cl-b', contract('cl-b', 'usr-b'));

const clientsOf = (s, t) => getDocs(query(collection(s.db, 'clients'), where('tenantId', '==', t)));
const usersOf = (s, t) => getDocs(query(collection(s.db, 'users'), where('tenantId', '==', t)));

// Without login: nothing at all
await denied('anon: read contract', () => getDoc(doc(anon.db, 'clients/cl-a')));
await denied('anon: list contracts', () => getDocs(collection(anon.db, 'clients')));
await denied('anon: list users', () => getDocs(collection(anon.db, 'users')));
await denied('anon: create contract', () => setDoc(doc(anon.db, 'clients/cl-x'), contract('cl-x', 'usr-a')));
await denied('anon: delete contract', () => deleteDoc(doc(anon.db, 'clients/cl-a')));

// Staff (read-only) of shop A
await ok('staff: list own shop contracts', async () => {
  const s = await clientsOf(staffA, 'usr-a');
  if (s.size !== 1) throw new Error(`expected 1, got ${s.size}`);
});
await ok('staff: read own shop contract', () => getDoc(doc(staffA.db, 'clients/cl-a')));
await ok('staff: list own shop users', () => usersOf(staffA, 'usr-a'));
await denied('staff: read other shop contract', () => getDoc(doc(staffA.db, 'clients/cl-b')));
await denied('staff: list all contracts', () => getDocs(collection(staffA.db, 'clients')));
await denied('staff: list all users', () => getDocs(collection(staffA.db, 'users')));
await denied('staff: take a payment (update)', () =>
  setDoc(doc(staffA.db, 'clients/cl-a'), contract('cl-a', 'usr-a', { totalRemaining: 0 })));
await denied('staff: create contract', () => setDoc(doc(staffA.db, 'clients/cl-s'), contract('cl-s', 'usr-a')));
await denied('staff: delete contract', () => deleteDoc(doc(staffA.db, 'clients/cl-a')));
await denied('staff: make self manager', () =>
  setDoc(doc(staffA.db, `users/${staffA.uid}`), profile(staffA.uid, 'staffa', 'manager', 'usr-a')));
await denied('staff: create another staff', () =>
  setDoc(doc(staffA.db, 'users/newstaff1'), profile('newstaff1', 'x1', 'viewer', 'usr-a')));
await denied('staff: delete shop owner', () => deleteDoc(doc(staffA.db, `users/${shopA.uid}`)));

// Cashier of shop A: payments only
const sched = (status) => [{ id: 'p1', date: '10.01.2027', amount: 12000, status }];
const logEntry = (extra = {}) => ({
  id: 'pay-1', at: '2026-12-10T10:00:00.000Z', amount: 12000, by: 'casha', remainingAfter: 60000, scheduleAfter: 'x',
  before: { totalRemaining: 72000, payments: sched('pending') }, ...extra,
});
await ok('cashier: take a payment', () => setDoc(doc(cashA.db, 'clients/cl-a'),
  contract('cl-a', 'usr-a', { totalRemaining: 60000, payments: sched('paid'), paymentLog: [logEntry()] })));
await ok('cashier: cancel the payment', () => setDoc(doc(cashA.db, 'clients/cl-a'),
  contract('cl-a', 'usr-a', { paymentLog: [logEntry({ cancelledAt: '2026-12-10T10:05:00.000Z', cancelledBy: 'casha' })] })));
await denied('cashier: erase payment history', () => setDoc(doc(cashA.db, 'clients/cl-a'),
  contract('cl-a', 'usr-a', { paymentLog: [] })));
await denied('cashier: change client name', () => setDoc(doc(cashA.db, 'clients/cl-a'),
  contract('cl-a', 'usr-a', { firstName: 'Другой', paymentLog: [logEntry({ cancelledAt: '2026-12-10T10:05:00.000Z', cancelledBy: 'casha' })] })));
await denied('cashier: change price', () => setDoc(doc(cashA.db, 'clients/cl-a'),
  contract('cl-a', 'usr-a', { phonePrice: 1, paymentLog: [logEntry({ cancelledAt: '2026-12-10T10:05:00.000Z', cancelledBy: 'casha' })] })));
await denied('cashier: payment in other shop', () => setDoc(doc(cashA.db, 'clients/cl-b'),
  contract('cl-b', 'usr-b', { totalRemaining: 60000, paymentLog: [logEntry()] })));
await denied('cashier: create contract', () => setDoc(doc(cashA.db, 'clients/cl-c'), contract('cl-c', 'usr-a')));
await denied('cashier: delete contract', () => deleteDoc(doc(cashA.db, 'clients/cl-a')));
await denied('cashier: create staff', () => setDoc(doc(cashA.db, 'users/newstaff9'), profile('newstaff9', 'x9', 'cashier', 'usr-a')));
await denied('cashier: delete staff', () => deleteDoc(doc(cashA.db, `users/${staffA.uid}`)));


// Accepted payments cannot be erased: neither by a stale page of the old site (it writes the whole contract back) nor by the shop
const took = (id, amount, was, by, extra = {}) => ({
  id, at: '2026-12-29T10:00:00.000Z', amount, by, remainingAfter: was - amount, scheduleAfter: 'x',
  before: { totalRemaining: was, payments: sched('pending') }, ...extra,
});
const longSched = [...sched('pending'), { id: 'p2', date: '10.02.2027', amount: 500, status: 'pending' }];
const mark = { cancelledAt: '2026-12-29T11:00:00.000Z', cancelledBy: 'casha' };
const one = took('m1', 1000, 72000, 'casha');
const two = took('m2', 2000, 71000, 'shopa');
const write = (s, totalRemaining, paymentLog, extra = {}) => () =>
  setDoc(doc(s.db, 'clients/cl-m'), contract('cl-m', 'usr-a', { totalRemaining, ...(paymentLog && { paymentLog }), ...extra }));
await seed('clients/cl-m', contract('cl-m', 'usr-a'));
await ok('history: cashier takes the first payment', write(cashA, 71000, [one]));
await denied('history: stale cashier page overwrites it', write(cashA, 70000, [took('m2', 2000, 72000, 'casha')]));
await denied('history: stale shop page overwrites it', write(shopA, 70000, [took('m2', 2000, 72000, 'shopa')]));
await denied('history: stale shop page saves the contract without it', write(shopA, 72000, null));
await denied('history: admin erases it', write(admin, 72000, []));
await denied('history: payment counted from an old sum', write(shopA, 70000, [one, took('m2', 2000, 72000, 'shopa')]));
await denied('history: payment counted from an old schedule', write(cashA, 69000, [one, took('m2', 2000, 71000, 'casha', { before: { totalRemaining: 71000, payments: longSched } })]));
await denied('history: payment that is born cancelled', write(cashA, 69000, [one, { ...took('m2', 2000, 71000, 'casha'), ...mark }]));
await denied('history: remaining lower than the payment', write(cashA, 1, [one, took('m2', 2000, 71000, 'casha')]));
await denied('history: negative payment', write(cashA, 72000, [one, took('m2', -1000, 71000, 'casha')]));
await denied('history: cashier changes the sum without a payment', write(cashA, 1, [one]));
await denied('history: rewrite an accepted payment', write(shopA, 71000, [{ ...one, amount: 5 }]));
await ok('history: shop takes the second payment', write(shopA, 69000, [one, two]));
await denied('history: cancel with a wrong sum', write(cashA, 72000, [one, { ...two, ...mark }]));
await ok('history: cancel the second payment', write(cashA, 71000, [one, { ...two, ...mark }]));
await denied('history: take the cancel mark back', write(cashA, 69000, [one, two]));
await denied('history: cancel signed with another login', write(shopA, 72000, [{ ...one, ...mark }, { ...two, ...mark }]));
await denied('history: cancel that spoils the schedule', write(cashA, 72000, [{ ...one, ...mark }, { ...two, ...mark }], { payments: longSched }));
await ok('history: then cancel the first, which is not the last entry', write(cashA, 72000, [{ ...one, ...mark }, { ...two, ...mark }]));
await denied('history: payment signed with another login', write(cashA, 71500, [{ ...one, ...mark }, { ...two, ...mark }, took('m3', 500, 72000, 'shopa')]));
await ok('history: payment after the cancelled ones', write(cashA, 71500, [{ ...one, ...mark }, { ...two, ...mark }, took('m3', 500, 72000, 'casha')]));
await ok('history: shop changes the price and keeps the history', write(shopA, 80000, [{ ...one, ...mark }, { ...two, ...mark }, took('m3', 500, 72000, 'casha')], { phonePrice: 70000 }));
await denied('history: staff takes a payment', write(staffA, 79000, [{ ...one, ...mark }, { ...two, ...mark }, took('m3', 500, 72000, 'casha'), took('m4', 1000, 80000, 'staffa')]));
await seed('clients/cl-m', contract('cl-m', 'usr-a', { totalRemaining: 70999.5 }));
await ok('history: sum with a fraction', write(cashA, 70000, [took('m5', 999.5, 70999.5, 'casha')]));
await ok('admin: remove the check contract', () => deleteDoc(doc(admin.db, 'clients/cl-m')));

// Shop A owner
const cancelled = [logEntry({ cancelledAt: '2026-12-10T10:05:00.000Z', cancelledBy: 'casha' })];
await ok('shop: update own contract', () =>
  setDoc(doc(shopA.db, 'clients/cl-a'), contract('cl-a', 'usr-a', { totalRemaining: 60000, paymentLog: cancelled })));
await ok('shop: create own contract', () => setDoc(doc(shopA.db, 'clients/cl-a2'), contract('cl-a2', 'usr-a')));
{ // One spoiled contract must not break the pages of the admin, nor lead him to somebody else's contract
  const make = (id, extra) => () => setDoc(doc(shopA.db, 'clients', id), contract(id, 'usr-a', extra));
  await denied('spoiled: id inside points to a contract of another shop', make('cl-z', { id: 'cl-b' }));
  await denied('spoiled: id changed later', () => setDoc(doc(shopA.db, 'clients/cl-a2'), contract('cl-b', 'usr-a')));
  await denied('spoiled: born with a payment history', make('cl-z', { paymentLog: [took('m1', 1, 72001, 'shopa')] }));
  await denied('spoiled: history is not a list', () => setDoc(doc(shopA.db, 'clients/cl-a2'), contract('cl-a2', 'usr-a', { paymentLog: 5 })));
  for (const [name, bad] of Object.entries({ 'phone is a number': { phone: 5 }, 'date is a number': { createdAt: 5 }, 'negative sum': { totalRemaining: -1 }, 'huge price': { phonePrice: 1e12 }, '121 payments': { payments: Array(121).fill(sched('pending')[0]) } })) await denied(`spoiled: ${name}`, make('cl-z', bad));
  // The lines of the paper contract: any of them or none; a wrong one would break the page of the contract
  const paper = { down: 5000, address: 'Бишкек', job: 'рынок', guarantor: { name: 'Асанов', phone: '+996 700 000 105' }, kin: [{ who: 'мама', phone: '+996 555 000 306' }, { who: 'брат', phone: '+996 555 000 307' }] };
  await ok('paper: a contract with all its lines', make('cl-p', paper));
  await ok('paper: a guarantor without a phone', make('cl-p2', { guarantor: { name: 'Асанов' }, kin: [] }));
  await ok('paper: added to a contract that had none', () => setDoc(doc(shopA.db, 'clients/cl-a2'), contract('cl-a2', 'usr-a', paper)));
  await ok('paper: wiped out again', () => setDoc(doc(shopA.db, 'clients/cl-a2'), contract('cl-a2', 'usr-a')));
  await ok('paper: the cashier takes a payment', () => setDoc(doc(cashA.db, 'clients/cl-p'), contract('cl-p', 'usr-a', { ...paper, totalRemaining: 60000, payments: sched('paid'), paymentLog: [logEntry()] })));
  await denied('paper: the cashier changes the address', () => setDoc(doc(cashA.db, 'clients/cl-p'), contract('cl-p', 'usr-a', { ...paper, address: 'Ош', paymentLog: [logEntry({ cancelledAt: '2026-12-10T10:05:00.000Z', cancelledBy: 'casha' })] })));
  const undone = { ...paper, paymentLog: [logEntry({ cancelledAt: '2026-12-10T10:05:00.000Z', cancelledBy: 'casha' })] };
  await ok('paper: the cashier cancels it, the longest way through the rules', () => setDoc(doc(cashA.db, 'clients/cl-p'), contract('cl-p', 'usr-a', undone)));
  await ok('paper: and takes it once more', () => setDoc(doc(cashA.db, 'clients/cl-p'), contract('cl-p', 'usr-a', { ...undone, totalRemaining: 60000, payments: sched('paid'), paymentLog: [...undone.paymentLog, logEntry({ id: 'pay-2' })] })));
  await denied('paper: another shop writes it', () => setDoc(doc(shopB.db, 'clients/cl-p2'), contract('cl-p2', 'usr-a', paper)));
  for (const [name, bad] of Object.entries({
    'down is a text': { down: '5' }, 'down below zero': { down: -1 }, 'address is a number': { address: 5 }, 'endless address': { address: 'x'.repeat(201) }, 'job is a list': { job: [] },
    'guarantor is a text': { guarantor: 'x' }, 'guarantor without a name': { guarantor: { phone: '1' } }, 'guarantor with more fields': { guarantor: { name: 'x', inn: '1' } }, 'guarantor phone is a number': { guarantor: { name: 'x', phone: 5 } },
    'kin is a text': { kin: 'x' }, 'three of the kin': { kin: Array(3).fill(paper.kin[0]) }, 'kin without a phone': { kin: [{ who: 'x' }] }, 'the second of the kin is a number': { kin: [paper.kin[0], 5] },
  })) await denied(`paper: ${name}`, make('cl-z', bad));
  for (const id of ['cl-p', 'cl-p2']) await deleteDoc(doc(shopA.db, 'clients', id)); // the counts below know nothing about them
}
await denied('shop: staff profile with extra fields', () => setDoc(doc(shopA.db, 'users/newstaff4'), { ...profile('newstaff4', 'x6', 'viewer', 'usr-a'), note: 'x'.repeat(1000) }));
await denied('shop: read other shop contract', () => getDoc(doc(shopA.db, 'clients/cl-b')));
await denied('shop: update other shop contract', () => setDoc(doc(shopA.db, 'clients/cl-b'), contract('cl-b', 'usr-b')));
await denied('shop: create contract for other shop', () => setDoc(doc(shopA.db, 'clients/cl-a3'), contract('cl-a3', 'usr-b')));
await denied('shop: move contract to other shop', () => setDoc(doc(shopA.db, 'clients/cl-a'), contract('cl-a', 'usr-b')));
await ok('shop: create own staff', () => setDoc(doc(shopA.db, 'users/newstaff2'), profile('newstaff2', 'x2', 'viewer', 'usr-a')));
await ok('shop: delete own staff', () => deleteDoc(doc(shopA.db, 'users/newstaff2')));
await ok('shop: create own cashier', () => setDoc(doc(shopA.db, 'users/newcash1'), profile('newcash1', 'c1', 'cashier', 'usr-a')));
await ok('shop: delete own cashier', () => deleteDoc(doc(shopA.db, 'users/newcash1')));
await denied('shop: create cashier for other shop', () =>
  setDoc(doc(shopA.db, 'users/newcash2'), profile('newcash2', 'c2', 'cashier', 'usr-b')));
await denied('shop: create staff for other shop', () =>
  setDoc(doc(shopA.db, 'users/newstaff3'), profile('newstaff3', 'x3', 'viewer', 'usr-b')));
await denied('shop: create manager', () => setDoc(doc(shopA.db, 'users/newmgr'), profile('newmgr', 'x4', 'manager', 'usr-a')));
await denied('shop: create admin', () => setDoc(doc(shopA.db, 'users/newadm'), profile('newadm', 'x5', 'admin', 'usr-a')));
await denied('shop: delete other shop', () => deleteDoc(doc(shopA.db, `users/${shopB.uid}`)));

// Someone who signed up to Firebase Auth by himself
await denied('stranger: make own admin profile', () =>
  setDoc(doc(stranger.db, `users/${stranger.uid}`), profile(stranger.uid, 'hacker', 'admin', 'usr-h')));
await denied('stranger: make own staff profile in shop A', () =>
  setDoc(doc(stranger.db, `users/${stranger.uid}`), profile(stranger.uid, 'hacker', 'viewer', 'usr-a')));
await denied('stranger: list shop A contracts', () => clientsOf(stranger, 'usr-a'));

// Admin
await ok('admin: list all contracts', () => getDocs(collection(admin.db, 'clients')));
await ok('admin: list all users', () => getDocs(collection(admin.db, 'users')));
await ok('admin: update any contract', () => setDoc(doc(admin.db, 'clients/cl-b'), contract('cl-b', 'usr-b', { totalRemaining: 1 })));
await ok('admin: create shop', () => setDoc(doc(admin.db, 'users/shopc'), profile('shopc', 'shopc', 'manager', 'shopc')));
await ok('admin: create staff for shop B', () => setDoc(doc(admin.db, 'users/staffb'), profile('staffb', 'staffb', 'viewer', 'usr-b')));
await denied('admin: delete himself', () => deleteDoc(doc(admin.db, `users/${admin.uid}`)));
await ok('admin: new login for existing shop A', () =>
  setDoc(doc(admin.db, `users/${shopA2.uid}`), profile(shopA2.uid, 'shopa2', 'manager', 'usr-a')));
await ok('new shop A login: sees shop A contracts', async () => {
  const s = await clientsOf(shopA2, 'usr-a');
  if (s.size !== 2) throw new Error(`expected 2, got ${s.size}`);
});
await ok('new shop A login: may change them', () =>
  setDoc(doc(shopA2.db, 'clients/cl-a'), contract('cl-a', 'usr-a', { totalRemaining: 50000, paymentLog: cancelled })));

// Deleted staff loses access immediately
await seed(`users/${gone.uid}`, profile(gone.uid, 'gone', 'viewer', 'usr-a'));
await ok('gone: reads while profile exists', () => getDoc(doc(gone.db, 'clients/cl-a')));
await ok('admin: delete staff', () => deleteDoc(doc(admin.db, `users/${gone.uid}`)));
await denied('gone: read after delete', () => getDoc(doc(gone.db, 'clients/cl-a')));

// Reminders and promises: the shop and its cashier write them, signed with their own login, only for their own contracts
{
  const t = '2026-12-29T10:00:00.000Z', t2 = '2026-12-29T11:00:00.000Z';
  const note = (id, tenantId, extra) => ({ id, tenantId, ...extra });
  const put = (who, id, data, merge = true) => setDoc(doc(who.db, 'contacts', id), data, { merge });
  const cash = await session('note-cash@t.local');
  await seed(`users/${cash.uid}`, profile(cash.uid, 'notecash', 'cashier', 'usr-a'));
  const look = await session('note-look@t.local');
  await seed(`users/${look.uid}`, profile(look.uid, 'notelook', 'viewer', 'usr-a'));
  await ok('note: cashier writes a reminder', () => put(cash, 'cl-a', note('cl-a', 'usr-a', { remindedAt: t, remindedBy: 'notecash' })));
  await ok('note: shop adds a promise, the reminder stays signed by the cashier', () => put(shopA, 'cl-a', note('cl-a', 'usr-a', { promise: '02.01.2027', promiseAt: t, promiseBy: 'shopa' })));
  await ok('note: both marks are there', async () => {
    const d = (await getDoc(doc(look.db, 'contacts/cl-a'))).data();
    if (d.remindedBy !== 'notecash' || d.promise !== '02.01.2027') throw new Error(JSON.stringify(d));
  });
  await ok('note: cashier takes the promise back', () => put(cash, 'cl-a', note('cl-a', 'usr-a', { promise: '', promiseAt: t2, promiseBy: 'notecash' })));
  await denied('note: viewer writes', () => put(look, 'cl-a', note('cl-a', 'usr-a', { remindedAt: t2, remindedBy: 'notelook' })));
  await denied('note: signed with another login', () => put(cash, 'cl-a', note('cl-a', 'usr-a', { remindedAt: t2, remindedBy: 'shopa' })));
  await denied('note: another shop reads', () => getDoc(doc(shopB.db, 'contacts/cl-a')));
  await denied('note: another shop writes', () => put(shopB, 'cl-a', note('cl-a', 'usr-a', { remindedAt: t2, remindedBy: 'shopb' })));
  await denied('note: a contract of another shop under own shop', () => put(shopB, 'cl-a2', note('cl-a2', 'usr-b', { remindedAt: t, remindedBy: 'shopb' })));
  await denied('note: no such contract', () => put(shopA, 'cl-none', note('cl-none', 'usr-a', { remindedAt: t, remindedBy: 'shopa' })));
  await denied('note: any other field', () => put(cash, 'cl-a', note('cl-a', 'usr-a', { totalRemaining: 0 })));
  await denied('note: promise is not a date', () => put(cash, 'cl-a', note('cl-a', 'usr-a', { promise: 'когда-нибудь', promiseAt: t2, promiseBy: 'notecash' })));
  await denied('note: cannot move to another shop', () => put(cash, 'cl-a', note('cl-a', 'usr-b', {})));
  await denied('note: cashier deletes', () => deleteDoc(doc(cash.db, 'contacts/cl-a')));
  await denied('note: a stranger without a profile', () => getDoc(doc(anon.db, 'contacts/cl-a')));
  await ok('note: list of own shop', async () => { const s = await getDocs(query(collection(cash.db, 'contacts'), where('tenantId', '==', 'usr-a'))); if (s.size !== 1) throw new Error(`got ${s.size}`); });
  await denied('note: list of everything', () => getDocs(collection(cash.db, 'contacts')));
  // A contract and its marks go in one write, also when there are no marks
  const whole = (who, id) => { const b = writeBatch(who.db); b.delete(doc(who.db, 'clients', id)); b.delete(doc(who.db, 'contacts', id)); return b.commit(); };
  for (const id of ['cl-marked', 'cl-plain']) await seed(`clients/${id}`, contract(id, 'usr-a'));
  await ok('note: reminder on a contract to delete', () => put(cash, 'cl-marked', note('cl-marked', 'usr-a', { remindedAt: t, remindedBy: 'notecash' })));
  await denied('note: cashier deletes a contract with its marks', () => whole(cash, 'cl-marked'));
  await denied('note: another shop deletes a contract with its marks', () => whole(shopB, 'cl-marked'));
  await denied('note: a stranger deletes marks that are not there', () => deleteDoc(doc(anon.db, 'contacts/cl-plain')));
  await ok('note: shop deletes a contract with its marks', () => whole(shopA, 'cl-marked'));
  await ok('note: shop deletes a contract without marks', () => whole(shopA, 'cl-plain'));
  await denied('note: no marks on a deleted contract', () => put(cash, 'cl-marked', note('cl-marked', 'usr-a', { remindedAt: t2, remindedBy: 'notecash' })));
  await denied('contract itself still takes no marks from the cashier', () => setDoc(doc(cash.db, 'clients/cl-a'), { remindedAt: t }, { merge: true }));

  // Accepted terms: the owner of the shop, once per edition, for good
  const yes = (who, login, tenantId, extra = {}, id) => { const data = { tenantId, uid: who.uid, login, edition: '2027-01-31', at: serverTimestamp(), ...extra }; return setDoc(doc(who.db, 'agreements', id ?? `${tenantId}-${data.edition}`), data); };
  const terms = (who, id = 'usr-a-2027-01-31') => getDoc(doc(who.db, 'agreements', id));
  await ok('terms: owner asks before accepting', async () => { if ((await terms(shopA)).exists()) throw new Error('already there'); });
  await denied('terms: cashier accepts', () => yes(cash, 'notecash', 'usr-a'));
  await denied('terms: viewer accepts', () => yes(look, 'notelook', 'usr-a'));
  await denied('terms: for another shop', () => yes(shopB, 'shopb', 'usr-a'));
  await denied('terms: under another login', () => yes(shopA, 'shopb', 'usr-a'));
  await denied('terms: with a date of their own', () => yes(shopA, 'shopa', 'usr-a', { at: new Date(2020, 1, 1) }));
  await denied('terms: an edition that is not a day', () => yes(shopA, 'shopa', 'usr-a', { edition: 'x' }));
  await denied('terms: another number of the record', () => yes(shopA, 'shopa', 'usr-a', {}, 'usr-a-2027-02-28'));
  await denied('terms: any other field', () => yes(shopA, 'shopa', 'usr-a', { note: 'x' }));
  await ok('terms: owner accepts', () => yes(shopA, 'shopa', 'usr-a'));
  await denied('terms: accepted twice', () => yes(shopA, 'shopa', 'usr-a'));
  await ok('terms: the next edition', () => yes(shopA, 'shopa', 'usr-a', { edition: '2027-06-30' }));
  await ok('terms: second login of the shop sees it', async () => { if ((await terms(shopA2)).data().login !== 'shopa') throw new Error('not seen'); });
  await denied('terms: another shop reads', () => terms(shopB));
  await denied('terms: cashier reads', () => terms(cash));
  await denied('terms: a stranger without a profile asks', () => terms(anon, 'usr-x-2027-01-31'));
  for (const [name, who] of [['owner', shopA], ['admin', admin]]) await denied(`terms: ${name} deletes`, () => deleteDoc(doc(who.db, 'agreements/usr-a-2027-01-31')));
  await denied('terms: admin accepts for a shop', () => yes(admin, 'admin', 'usr-b'));
  await ok('terms: admin reads all', async () => { const s = await getDocs(collection(admin.db, 'agreements')); if (s.size !== 2) throw new Error(`got ${s.size}`); });

  const d = new Date(), day = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}-${d.getUTCDate()}`, fb = (who, n = 0) => `${who.uid}-${day}-${n}`;
  const say = (who, login, tenantId, extra = {}, id = fb(who)) => setDoc(doc(who.db, 'feedback', id), { id, kind: 'idea', text: 'Хочу поиск по дате', uid: who.uid, login, tenantId, at: t, ...extra });
  await ok('feedback: viewer sends', () => say(look, 'notelook', 'usr-a'));
  await ok('feedback: shop sends a problem', () => say(shopB, 'shopb', 'usr-b', { kind: 'problem' }));
  await denied('feedback: under another login', () => say(cash, 'shopa', 'usr-a'));
  await denied('feedback: under another shop', () => say(cash, 'notecash', 'usr-b'));
  await denied('feedback: empty', () => say(cash, 'notecash', 'usr-a', { text: '' }));
  await denied('feedback: longer than 1000', () => say(cash, 'notecash', 'usr-a', { text: 'а'.repeat(1001) }));
  await denied('feedback: author cannot rewrite', () => say(look, 'notelook', 'usr-a', { text: 'другое' }));
  await denied('feedback: author cannot read', () => getDoc(doc(look.db, 'feedback', fb(look))));
  await denied('feedback: another shop cannot read', () => getDocs(collection(shopB.db, 'feedback')));
  for (const [name, id] of [['eleventh of the day', fb(cash, 10)], ['another day', `${cash.uid}-2026-1-1-0`], ['under the number of another person', fb(look, 1)], ['any other id', 'fb-1']]) await denied(`feedback: ${name}`, () => say(cash, 'notecash', 'usr-a', {}, id));
  await denied('feedback: date is not a date', () => say(cash, 'notecash', 'usr-a', { at: 'вчера' }));
  await denied('feedback: a stranger without a profile', () => say(anon, 'x', 'usr-a', { uid: 'x' }));
  await ok('feedback: admin reads all', async () => { const s = await getDocs(collection(admin.db, 'feedback')); if (s.size !== 2) throw new Error(`got ${s.size}`); });
  await ok('feedback: admin marks as read', () => setDoc(doc(admin.db, 'feedback', fb(shopB)), { readAt: t2 }, { merge: true }));
  await denied('feedback: admin cannot rewrite the text', () => setDoc(doc(admin.db, 'feedback', fb(shopB)), { text: 'x' }, { merge: true }));
}

// Nothing was lost on the way
await ok('contracts still there', async () => {
  const s = await getDocs(collection(admin.db, 'clients'));
  if (s.size !== 3) throw new Error(`expected 3, got ${s.size}`);
});

let failed = 0;
for (const [pass, name, why] of results) {
  if (!pass) failed++;
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${pass ? '' : `  (${why})`}`);
}
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
