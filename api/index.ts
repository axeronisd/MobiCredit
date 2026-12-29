// Server part (Vercel function): a new shop with free days, the old login after a real email was added, subscription through Finik.
// Firebase Auth itself does sign-up, letters, Google and password reset. Role, shop and "open until" of a new shop are written only here.
// Until settings/signup exists in the base and says open, registration is off (see /api/ways).
import { createHash, createSign, createVerify, randomUUID } from 'node:crypto';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import liveConfig from '../firebase-applet-config.json' with { type: 'json' };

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
  if (!env.FIREBASE_SERVICE_ACCOUNT) throw new Error('FIREBASE_SERVICE_ACCOUNT is not set');
  const account = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const app = getApps()[0] ?? initializeApp({ projectId: account.project_id, ...(account.private_key && { credential: cert(account) }) });
  return { auth: getAuth(app), db: getFirestore(app, liveConfig.firestoreDatabaseId) };
}

const json = (data: object, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 40);

// How many free days a new shop gets: settings/signup in the base, so the admin changes it without a release
async function settings() {
  const s = (await admin().db.doc('settings/signup').get()).data();
  return { launched: !!s, open: s?.open === true, trialDays: (s?.trialDays ?? 3) as number, graceDays: (s?.graceDays ?? 3) as number };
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

// Vercel overwrites this header. Many phones of one mobile operator share an address, so limits by it are not tight.
const ipOf = (request: Request) => (request.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';

// ---- who is asking
async function person(request: Request) {
  const signedOut = new Say(401, 'Войдите ещё раз.');
  const token = request.headers.get('authorization')?.replace(/^Bearer /, '');
  if (!token) throw signedOut;
  return admin().auth.verifyIdToken(token, true).catch(() => { throw signedOut; });
}
async function me(request: Request) {
  const { uid } = await person(request);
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
  const who = await person(request);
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
  await take(`shop-ip:${ipOf(request)}`, 100, DAY, 'С этого адреса сегодня создано слишком много магазинов. Попробуйте завтра.');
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
async function oldLogin(request: Request, url: URL, body: any) {
  const wrong = new Say(401, 'Неверный логин или пароль.');
  const email = String(body.email ?? ''), password = String(body.password ?? '');
  if (!email.endsWith(HIDDEN) || !password || password.length > 200) throw wrong;
  const { auth, db } = admin();
  const uid = (await db.doc(`logins/${hash(email)}`).get()).data()?.uid;
  if (!uid) throw wrong;
  const often = 'Слишком много попыток. Войдите по почте или попробуйте позже.';
  await take(`login:${uid}:${ipOf(request)}`, 20, HOUR, often);
  await take(`login:${uid}`, 100, DAY, often); // from any addresses: a four digit password must not be found by trying
  const now = (await auth.getUser(uid).catch(() => { throw wrong; })).email;
  // Passwords set by the site have a prefix (src/firebase.ts, authPassword), those set from the letter do not
  if (!now || !(await passwordFits(now, `mc-${password}`, url.origin) || await passwordFits(now, password, url.origin))) throw wrong;
  return json({ token: await auth.createCustomToken(uid) });
}

// ---- subscription. A shop without a tenants document is free forever: every shop opened before the subscription.
// Finik: https://www.finik.kg/en/documentation/web-sdk/
const BETA = !!env.FINIK_BETA && env.VERCEL_ENV !== 'production'; // the live site must never trust the test key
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
  const headers = { 'x-api-key': env.FINIK_API_KEY!, 'x-api-timestamp': String(Date.now()) };
  const signature = createSign('SHA256').update(finikText('/v1/payment', FINIK_HOST, headers, order)).sign(env.FINIK_PRIVATE_KEY!.replace(/\\n/g, '\n'), 'base64');
  const answer = await fetch(`https://${FINIK_HOST}/v1/payment`, { method: 'POST', headers: { ...headers, signature, 'content-type': 'application/json' }, body: JSON.stringify(order), redirect: 'manual' });
  const page = answer.headers.get('location');
  if (answer.status !== 302 || !page) {
    console.error('Finik refused a payment:', answer.status);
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
  if (request.headers.get('origin') !== url.origin) throw new Say(403, 'Откройте сайт заново.'); // only our own page may ask
  const body = await request.json().catch(() => ({})) ?? {};
  switch (what) {
    case 'POST /api/shop': return createShop(request, body);
    case 'POST /api/keep-login': return keepLogin(request);
    case 'POST /api/login': return oldLogin(request, url, body);
    case 'POST /api/pay': return pay(request, url, body);
  }
  throw new Say(404, 'Такой страницы нет.');
}

export default {
  async fetch(request: Request) {
    try {
      return await route(request);
    } catch (e) {
      if (e instanceof Say) return json({ error: e.message, ...e.more }, e.status);
      console.error('Server error', e);
      return json({ error: 'Сервис временно недоступен. Попробуйте позже.' }, 500);
    }
  },
};
