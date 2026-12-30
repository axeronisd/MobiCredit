// Server part: a new shop with free days, the old login after a real email was added, subscription through Finik, moving a sign-in from the old address.
// Google runs it through server/google.ts; its own answers do not depend on where it stands.
// Firebase Auth itself does sign-up, letters, Google and password reset. Role, shop and "open until" of a new shop are written only here.
// Until settings/signup exists in the base and says open, registration is off (see /api/ways).
import { createHash, createSign, createVerify, randomBytes, randomUUID } from 'node:crypto';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import liveConfig from '../firebase-applet-config.json' with { type: 'json' };
import address from '../site.json' with { type: 'json' };

const env = process.env;
const HOUR = 3_600_000, DAY = 24 * HOUR;
const MONTH = 31 * DAY; // the longest month: a shop never gets less than it paid for
const PLANS = { month: { som: 990, time: MONTH }, year: { som: 9900, time: 366 * DAY } };

// A term ends at midnight in Bishkek (UTC+6), never in the middle of a working day
export const dayEnd = (ms: number) => Math.ceil((ms + 6 * HOUR) / DAY) * DAY - 6 * HOUR;

// The message is shown to the person as is; `more` tells the page what to offer next
class Say extends Error {
  status: number;
  more: object;
  constructor(status: number, message: string, more = {}) { super(message); this.status = status; this.more = more; }
}

function admin() {
  const app = getApps()[0] ?? initializeApp(); // Google itself gives the access and the name of the project: there is no key to keep
  return { auth: getAuth(app), db: getFirestore(app, liveConfig.firestoreDatabaseId) };
}

const json = (data: object, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 40);

// How many free days a new shop gets: settings/signup in the base, so the admin changes it without a release
async function settings() {
  const s = (await admin().db.doc('settings/signup').get()).data();
  return { launched: !!s, open: s?.open === true, trialDays: (s?.trialDays ?? 30) as number, graceDays: (s?.graceDays ?? 3) as number };
}

// ---- limits: one counter document per key, closed for the browser by the rules
async function take(key: string, max: number, life: number, message: string) {
  const { db } = admin();
  const ref = db.doc(`limits/${hash(key)}`);
  const ok = await db.runTransaction(async (tx) => {
    const now = Date.now();
    const old = (await tx.get(ref)).data();
    const n = old && old.until.toMillis() > now ? old.n : 0;
    if (n >= max) return false;
    tx.set(ref, { n: n + 1, until: n ? old!.until : Timestamp.fromMillis(now + life) });
    return true;
  });
  if (!ok) throw new Say(429, message);
}

// Not counted by the address of the visitor: Google does not say which of the headers behind Hosting cannot be forged.

// ---- who is asking
// Trouble at Google is not "signed out": the person would type a password for nothing, and the old address would forget the sign-in
const notSignedIn = (e: any) => /^auth\/(id-token-(expired|revoked)|user-(disabled|not-found)|invalid-id-token|(invalid-)?argument(-error)?)$/.test(e?.code) && !/fetching public keys/i.test(e.message);
async function person(token?: string) {
  const signedOut = new Say(401, 'Войдите ещё раз.');
  if (!token) throw signedOut;
  return admin().auth.verifyIdToken(token, true).catch((e) => { throw notSignedIn(e) ? signedOut : e; });
}
const bearer = (request: Request) => request.headers.get('authorization')?.replace(/^Bearer /, '');
async function me(request: Request) {
  const { uid } = await person(bearer(request));
  const profile = (await admin().db.doc(`users/${uid}`).get()).data();
  if (!profile?.tenantId) throw new Say(403, 'Доступ для этого логина отключён.');
  return { uid, role: profile.role as string, tenantId: profile.tenantId as string };
}

// Logins without a real email live in Firebase under a hidden address of our own domain (src/firebase.ts, loginToEmail)
const HIDDEN = `@${liveConfig.authDomain}`;

// ---- a new shop
export function normalizePhone(raw: unknown) {
  let d = String(raw ?? '').replace(/\D/g, '');
  if (/^0\d{9}$/.test(d)) d = `996${d.slice(1)}`;
  if (/^\d{9}$/.test(d)) d = `996${d}`;
  if (!/^[1-9]\d{9,14}$/.test(d)) throw new Say(400, 'Проверьте номер. Пример: 0700 123 456.', { field: 'phone' });
  return `+${d}`;
}
// a.b+shop2@gmail.com and ab@gmail.com are one mailbox, so one set of free days
export function mailbox(email: string) {
  const [name, host] = email.toLowerCase().split('@'), gmail = host === 'gmail.com' || host === 'googlemail.com', bare = name.split('+')[0];
  return `${gmail ? bare.replaceAll('.', '') : bare}@${gmail ? 'gmail.com' : host}`;
}
const words = (raw: unknown) => String(raw ?? '').replace(/[\p{C}\s]+/gu, ' ').trim();

async function createShop(request: Request, body: any) {
  const who = await person(bearer(request));
  const { db } = admin();
  const profile = db.doc(`users/${who.uid}`), edition = String(body.edition ?? ''); // of the terms named next to the button
  if ((await profile.get()).exists) return json({ ok: true }); // a second press, or a person who already has a shop
  const { open, trialDays } = await settings();
  if (!open) throw new Say(503, 'Регистрация пока закрыта.');
  if (!who.email || !who.email_verified || who.email.endsWith(HIDDEN)) throw new Say(403, 'Сначала подтвердите почту: откройте письмо и нажмите ссылку.', { field: 'email' });
  const name = words(body.name), owner = words(body.owner), phone = normalizePhone(body.phone);
  if (name.length < 2 || name.length > 60) throw new Say(400, 'Напишите название магазина, от 2 до 60 знаков.', { field: 'name' });
  if (owner.length < 2 || owner.length > 60) throw new Say(400, 'Напишите, как вас зовут.', { field: 'owner' });
  // Free days are given once: the same mailbox or the same phone does not get them again.
  // Looked at before the limits, or one person repeating refused requests would close registration for everybody.
  const marks = [`mail:${mailbox(who.email)}`, `phone:${phone}`].map((m) => db.doc(`trials/${hash(m)}`));
  const given = (used: { exists: boolean }[]) => { if (body.noTrial !== true && used.some((m) => m.exists)) throw new Say(409, 'Бесплатные дни на эту почту или этот телефон уже были.', { used: used[1].exists ? 'phone' : 'email' }); };
  given(await db.getAll(...marks));
  await take(`shop-mail:${mailbox(who.email)}`, 5, DAY, 'С этой почты сегодня создано слишком много магазинов. Попробуйте завтра.');
  await take('shop-all', 300, DAY, 'Сегодня регистрация больше не принимается. Попробуйте завтра.');
  // Not the person's own id: contracts of a shop the admin closed must not come back to its owner through a new sign-up
  const tenantId = `shop-${randomUUID()}`, now = Date.now();
  await db.runTransaction(async (tx) => {
    const [mine, ...used] = await tx.getAll(profile, ...marks);
    if (mine.exists) return;
    given(used);
    const again = used.some((m) => m.exists);
    const until = Timestamp.fromMillis(again || !trialDays ? now : dayEnd(now + trialDays * DAY));
    marks.forEach((m, i) => used[i].exists || tx.create(m, { tenantId, at: Timestamp.fromMillis(now) }));
    tx.create(profile, { id: who.uid, login: name, role: 'manager', tenantId, createdAt: new Date(now + 6 * HOUR).toISOString().slice(0, 10).split('-').reverse().join('.') });
    tx.create(db.doc(`tenants/${tenantId}`), { id: tenantId, name, owner, phone, email: who.email, plan: 'trial', paidUntil: until, openUntil: until, createdAt: Timestamp.fromMillis(now) });
    if (/^\d{4}-\d\d-\d\d$/.test(edition)) tx.create(db.doc(`agreements/${tenantId}-${edition}`), { tenantId, uid: who.uid, login: name, edition, at: Timestamp.fromMillis(now) });
  });
  return json({ ok: true });
}

// ---- the old login keeps working after a real email replaced the hidden one
// Called before the letter is sent, while the account still has its hidden address: remembers whose login it is.
async function keepLogin(request: Request) {
  const { uid } = await me(request);
  const { auth, db } = admin();
  const email = (await auth.getUser(uid)).email ?? '';
  if (!email.endsWith(HIDDEN)) return json({ ok: true }); // already a real one
  const ref = db.doc(`logins/${hash(email)}`), owner = (await ref.get()).data()?.uid;
  if (owner && owner !== uid && await auth.getUser(owner).catch((e) => { if (e.code === 'auth/user-not-found') return null; throw e; })) throw new Say(409, 'К этому логину уже привязана другая почта. Напишите администратору.');
  await ref.set({ uid });
  return json({ ok: true });
}

const IDENTITY = env.FIREBASE_AUTH_EMULATOR_HOST ? `http://${env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com` : 'https://identitytoolkit.googleapis.com';
async function passwordFits(email: string, password: string, origin: string) {
  const r = await fetch(`${IDENTITY}/v1/accounts:signInWithPassword?key=${liveConfig.apiKey}`, {
    method: 'POST', headers: { 'content-type': 'application/json', referer: `${origin}/` }, body: JSON.stringify({ email, password, returnSecureToken: false }),
  });
  if (r.ok) return true;
  const why = String((await r.json().catch(() => null))?.error?.message ?? r.status);
  if (/^(INVALID_|EMAIL_NOT_FOUND|USER_DISABLED)/.test(why)) return false;
  console.error('Password check failed:', why); // Google's own limit or trouble: do not call a right password wrong
  throw new Say(503, 'Вход по логину сейчас не отвечает. Попробуйте через несколько минут или войдите по почте.');
}
async function oldLogin(url: URL, body: any) {
  const wrong = new Say(401, 'Неверный логин или пароль.');
  const email = String(body.email ?? ''), password = String(body.password ?? '');
  if (!email.endsWith(HIDDEN) || !password || password.length > 200) throw wrong;
  const { auth, db } = admin();
  const uid = (await db.doc(`logins/${hash(email)}`).get()).data()?.uid;
  if (!uid) throw wrong;
  const often = 'Слишком много попыток. Войдите по почте или попробуйте позже.';
  await take(`login:${uid}`, 100, DAY, often); // a four digit password must not be found by trying; whoever is shut out by it still enters by email
  const now = (await auth.getUser(uid).catch(() => { throw wrong; })).email;
  // Passwords set by the site have a prefix (src/firebase.ts, authPassword), those set from the letter do not
  if (!now || !(await passwordFits(now, `mc-${password}`, url.origin) || await passwordFits(now, password, url.origin))) throw wrong;
  return json({ token: await auth.createCustomToken(uid) });
}

// ---- moving a sign-in from the old address to this one, without the password. The browser keeps it for each address apart.
// The old page (old/) brings its pass and gets a code for one minute; the new page changes the code for a sign-in of its own.
// One sign-in moves once: the pass of the new address is "custom" and does not move again, so a forgotten old icon does not
// open the shop after its owner has signed out here. The base keeps a print of the code, never the code.
const cut = new Say(403, 'Доступ для этого логина отключён. Обратитесь к администратору.');
async function leave(body: any) {
  const who = await person(String(body.token ?? ''));
  const { db } = admin();
  if (who.firebase.sign_in_provider !== 'password') throw cut;
  const profile = (await db.doc(`users/${who.uid}`).get()).data();
  if (!profile?.tenantId) throw cut;
  const id = hash(`${who.uid}:${who.auth_time}`), secret = randomBytes(32).toString('base64url');
  const moved = await db.runTransaction(async (tx) => {
    const ref = db.doc(`moves/${id}`);
    if ((await tx.get(ref)).data()?.movedAt) return true;
    tx.set(ref, { uid: who.uid, login: profile.login, signedAt: who.auth_time, code: hash(secret), until: Timestamp.fromMillis(Date.now() + 60_000), movedAt: null });
    return false;
  });
  // `forget`: once an email or Google may be added here, the previous site cannot be brought back, and the sign-in left there is only a danger
  return json(moved ? { moved, forget: (await settings()).launched } : { code: `${id}.${secret}` });
}
async function arrive(body: any) {
  const [, id, secret] = /^([0-9a-f]{40})\.([\w-]{43})$/.exec(String(body.code ?? '')) ?? [];
  const late = new Say(410, 'Код переноса устарел.');
  if (!id) throw late;
  const { auth, db } = admin(), ref = db.doc(`moves/${id}`), print = hash(secret);
  // The page has signed in and says so: only now the move is over. Google failed or the answer was lost: the old address may try again
  if (body.done === true) {
    await db.runTransaction(async (tx) => { if ((await tx.get(ref)).data()?.used === print) tx.update(ref, { movedAt: Timestamp.now() }); });
    return json({ ok: true });
  }
  const move = await db.runTransaction(async (tx) => {
    const was = (await tx.get(ref)).data();
    if (!was?.code || was.code !== print || was.until.toMillis() < Date.now()) return null;
    tx.update(ref, { code: null, used: print });
    return was;
  });
  if (!move) throw late;
  // A minute is enough to switch a login off or to change its password
  const user = await auth.getUser(move.uid).catch((e) => { throw notSignedIn(e) ? cut : e; });
  const profile = (await db.doc(`users/${move.uid}`).get()).data();
  if (user.disabled || !profile?.tenantId || Date.parse(user.tokensValidAfterTime ?? '') > move.signedAt * 1000) throw cut;
  return json({ token: await auth.createCustomToken(move.uid) });
}

// ---- subscription. A shop without a tenants document is free forever: every shop opened before the subscription.
// Finik: https://www.finik.kg/en/documentation/web-sdk/
const BETA = !!env.FINIK_BETA && !!env.GCLOUD_PROJECT && env.GCLOUD_PROJECT !== liveConfig.projectId; // the live site must never trust the test key
const FINIK_HOST = BETA ? 'beta.api.acquiring.averspay.kg' : 'api.acquiring.averspay.kg';
const FINIK_KEYS = {
  live: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAuF/PUmhMPPidcMxhZBPbBSGJoSphmCI+h6ru8fG8guAlcPMVlhs+ThTjw2LHABvciwtpj51ebJ4EqhlySPyThqSfXI6Jp5dPGJNDguxfocohaz98wvT+WAF86DEglZ8dEsfoumojFUy5sTOBdHEug94B4BbrJvjmBa1YIx9Azse4HFlWhzZoYPgyQpArhokeHOHIN2QFzJqeriANO+wVaUMta2AhRVZHbfyJ36XPhGO6A5FYQWgjzkI65cxZs5LaNFmRx6pjnhjIeVKKgF994OoYCzhuR9QmWkPl7tL4Kd68qa/xHLz0Psnuhm0CStWOYUu3J7ZpzRK8GoEXRcr8tQIDAQAB',
  beta: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAwlrlKz/8gLWd1ARWGA/8o3a3Qy8G+hPifyqiPosiTY6nCHovANMIJXk6DH4qAqqZeLu8pLGxudkPbv8dSyG7F9PZEAryMPzjoB/9P/F6g0W46K/FHDtwTM3YIVvstbEbL19m8yddv/xCT9JPPJTbLsSTVZq5zCqvKzpupwlGS3Q3oPyLAYe+ZUn4Bx2J1WQrBu3b08fNaR3E8pAkCK27JqFnP0eFfa817VCtyVKcFHb5ij/D0eUP519Qr/pgn+gsoG63W4pPHN/pKwQUUiAyuLSHqL5S2yu1dffyMcMVi9E/Q2HCTcez5OvOllgOtkNYHSv9pnrMRuws3u87+hNTZwIDAQAB',
};
export const finikKey = (beta: boolean) => `-----BEGIN PUBLIC KEY-----\n${FINIK_KEYS[beta ? 'beta' : 'live'].replace(/(.{64})/g, '$1\n')}\n-----END PUBLIC KEY-----`;

const byName = (a: string, b: string) => a.localeCompare(b);
export function finikText(path: string, host: string, headers: Record<string, string>, body: object) {
  const signed = Object.keys(headers).filter((h) => h.toLowerCase().startsWith('x-api-')).sort().map((h) => `${h.toLowerCase()}:${headers[h]}`);
  return ['post', path, [`host:${host}`, ...signed].join('&'), JSON.stringify(Object.fromEntries(Object.entries(body).sort((a, b) => byName(a[0], b[0]))))].join('\n');
}
export const finikSigned = (text: string, signature: string, key: string) => createVerify('SHA256').update(text).verify(key, signature, 'base64');

const canPay = () => !!(env.FINIK_API_KEY && env.FINIK_ACCOUNT_ID && env.FINIK_PRIVATE_KEY);
async function pay(request: Request, url: URL, body: any) {
  const { uid, role, tenantId } = await me(request);
  if (role !== 'manager') throw new Say(403, 'Подписку оплачивает владелец магазина.');
  const plan = Object.hasOwn(PLANS, String(body.period)) && PLANS[body.period as keyof typeof PLANS];
  if (!plan) throw new Say(400, 'Выберите месяц или год.');
  const { db } = admin();
  const tenant = (await db.doc(`tenants/${tenantId}`).get()).data();
  if (!tenant || tenant.plan === 'free') throw new Say(400, 'Для вашего магазина сервис бесплатный, платить не нужно.');
  if (!canPay()) throw new Say(503, 'Оплата пока не работает. Попробуйте позже.');
  await take(`pay:${uid}`, 20, DAY, 'Слишком много попыток оплаты. Попробуйте завтра.');
  const id = randomUUID();
  await db.doc(`billing/${id}`).create({ tenantId, period: body.period, som: plan.som, status: 'new', by: uid, at: Timestamp.now() });
  const order = { Amount: plan.som, CardType: 'FINIK_QR', PaymentId: id, RedirectUrl: `${url.origin}/?paid=${id}`, Data: { accountId: env.FINIK_ACCOUNT_ID, name_en: 'MobileCredit', webhookUrl: `${url.origin}/api/finik`, description: body.period === 'year' ? 'Подписка на год' : 'Подписка на месяц' } };
  // A line break pasted along with the key would be signed but not sent, and Finik would refuse
  const headers = { 'x-api-key': env.FINIK_API_KEY!.trim(), 'x-api-timestamp': String(Date.now()) };
  const signature = createSign('SHA256').update(finikText('/v1/payment', FINIK_HOST, headers, order)).sign(env.FINIK_PRIVATE_KEY!.replace(/\\n/g, '\n'), 'base64');
  // Hosting itself gives up after a minute, with a page of its own
  const answer = await fetch(`https://${FINIK_HOST}/v1/payment`, { method: 'POST', headers: { ...headers, signature, 'content-type': 'application/json' }, body: JSON.stringify(order), redirect: 'manual', signal: AbortSignal.timeout(20_000) }).catch((e) => { console.error('Finik is silent:', e); return null; });
  const page = answer?.headers.get('location');
  if (answer?.status !== 302 || !page) {
    if (answer) console.error('Finik refused a payment:', answer.status, (await answer.text().catch(() => '')).slice(0, 200)); // 403 "Forbidden" is an unknown FINIK_API_KEY, 403 "Permission Denied" a known key and an account it may not use, 401 a wrong signature
    throw new Say(502, 'Финик не ответил. Деньги не списаны, попробуйте ещё раз.');
  }
  return json({ url: page });
}

// Finik repeats this until it gets 200, so a payment is counted once by its own id, and a refusal is not lost money
async function finik(request: Request, url: URL) {
  const raw = await request.text();
  let body: any;
  try { body = JSON.parse(raw); } catch { return json({ error: 'bad body' }, 400); }
  const headers = Object.fromEntries(request.headers);
  if (!finikSigned(finikText(url.pathname, url.host, headers, body), headers.signature ?? '', finikKey(BETA))) return json({ error: 'bad signature' }, 401);
  // The signature proves that Finik sent it, not that the money came to us
  if (!env.FINIK_ACCOUNT_ID || body.data?.accountId !== env.FINIK_ACCOUNT_ID) {
    console.error('Finik: a payment to another account');
    return json({ error: 'another account' }, 403);
  }
  if (String(body.status).toLowerCase() !== 'succeeded') return json({ ok: true });
  const result = await settle(body);
  if (result !== 'paid' && result !== 'repeat') console.error('Finik payment', result); // the money came, somebody has to look
  return result === 'unknown' ? json({ error: 'unknown payment' }, 404) : json({ ok: true });
}

export async function settle(body: any) {
  const id = String(body.fields?.paymentId ?? '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return 'unknown';
  const { db } = admin(), { graceDays } = await settings();
  return db.runTransaction(async (tx) => {
    const ref = db.doc(`billing/${id}`);
    const bill = (await tx.get(ref)).data();
    if (!bill) return 'unknown';
    if (bill.status === 'paid') {
      if (bill.finik === String(body.transactionId ?? '')) return 'repeat';
      tx.update(ref, { paidAgain: String(body.transactionId ?? '') });
      return 'paid-twice';
    }
    if (Number(body.amount) !== bill.som) {
      tx.update(ref, { status: 'wrong-sum', got: Number(body.amount) || 0 });
      return 'wrong-sum';
    }
    const tenant = db.doc(`tenants/${bill.tenantId}`);
    const was = (await tx.get(tenant)).data();
    const paidUntil = dayEnd(Math.max(Date.now(), was?.paidUntil?.toMillis() ?? 0) + PLANS[bill.period as keyof typeof PLANS].time);
    tx.update(ref, { status: 'paid', paidAt: Timestamp.now(), finik: String(body.transactionId ?? '') });
    // Free forever, given by the admin meanwhile, stays free
    tx.set(tenant, { plan: !was || was.plan === 'free' ? 'free' : 'paid', paidUntil: Timestamp.fromMillis(paidUntil), openUntil: Timestamp.fromMillis(paidUntil + graceDays * DAY) }, { merge: true });
    return 'paid';
  });
}

let ways: { till: number; launched: boolean; open: boolean; trialDays: number } | undefined;
async function route(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const what = `${request.method} ${url.pathname.replace(/\/$/, '')}`;
  if (what === 'GET /api/ways') {
    // Asked by every visitor without signing in, so the base is read at most once a minute
    if (!ways || ways.till < Date.now()) ways = { till: Date.now() + 60_000, ...await settings() };
    const { launched, open, trialDays } = ways;
    // `now`: the page counts days by this clock, a phone may be wrong; `support`: WhatsApp for payments that got lost
    return json({
      launched, open, trialDays, pay: canPay(), now: Date.now(), support: (env.SUPPORT_WHATSAPP ?? '').replace(/\D/g, ''),
      price: { month: PLANS.month.som, year: PLANS.year.som }, days: { month: PLANS.month.time / DAY, year: PLANS.year.time / DAY },
    });
  }
  if (what === 'POST /api/finik') return finik(request, url);
  if (request.method !== 'POST') throw new Say(404, 'Такой страницы нет.');
  // Only our own page may ask, and the old address only for a move
  if (request.headers.get('origin') !== (what === 'POST /api/leave' ? address.old : url.origin)) throw new Say(403, 'Откройте сайт заново.');
  const body = await request.json().catch(() => ({})) ?? {};
  switch (what) {
    case 'POST /api/shop': return createShop(request, body);
    case 'POST /api/keep-login': return keepLogin(request);
    case 'POST /api/login': return oldLogin(url, body);
    case 'POST /api/leave': return leave(body);
    case 'POST /api/arrive': return arrive(body);
    case 'POST /api/pay': return pay(request, url, body);
  }
  throw new Say(404, 'Такой страницы нет.');
}

export default {
  async fetch(request: Request) {
    const answer = await route(request).catch((e) => {
      if (e instanceof Say) return json({ error: e.message, ...e.more }, e.status);
      console.error('Server error', e);
      return json({ error: 'Сервис временно недоступен. Попробуйте позже.' }, 500);
    });
    // The old address reads refusals too, or "switched off" would look there like a lost connection
    if (request.headers.get('origin') === address.old) answer.headers.set('access-control-allow-origin', address.old);
    return answer;
  },
};
