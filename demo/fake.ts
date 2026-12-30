// Stands in for Firebase in the preview: logins, people and payments live only in this page's memory, no server is called.
// src/firebase.ts and src/App.tsx stay the same as on the live site; vite.demo.config.ts points their Firebase imports here.
import config from './config.json';
import { makeDemo } from './people.ts';

type Rec = Record<string, any>;
interface Ref { col: string; id: string }
interface Query { col: string; where?: { field: string; value: unknown } }

const demo = makeDemo(new Date());
export const base: Record<string, Map<string, Rec>> = {
  agreements: new Map(), // asked only in a build with the terms
  users: new Map(demo.users.map((u) => [u.id, u])),
  clients: new Map(demo.clients.map((c) => [c.id, c])),
  tenants: new Map(), billing: new Map(), settings: new Map(), // without server.ts every shop is free forever
  contacts: new Map(demo.contacts.map((c) => [c.id, c])),
  feedback: new Map(demo.feedback.map((f) => [f.id, f])),
};
const logins = new Map(demo.users.map((u) => [u.login, u.id]));

let online = true;
Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online });
export function setOnline(on: boolean) {
  online = on;
  window.dispatchEvent(new Event(on ? 'online' : 'offline'));
  watchers.forEach((w) => w());
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const fail = (code: string) => Object.assign(new Error(code), { code });
const reach = async () => { await pause(350); if (!online) throw fail('unavailable'); };
// structuredClone cannot copy a Timestamp
const copy = (v: any): any => (Array.isArray(v) ? v.map(copy) : v && typeof v === 'object' && !v.toMillis ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, copy(x)])) : v);
const snap = (id: string, d?: Rec) => ({ id, exists: () => !!d, data: () => copy(d) });

// ---- firebase/app
export const initializeApp = () => ({});
export const deleteApp = async () => {};

// ---- firebase/firestore
const watchers = new Set<() => void>();
export const getFirestore = () => ({}), initializeFirestore = getFirestore, serverTimestamp = () => null;
export const Timestamp = { fromMillis: (ms: number) => ({ toMillis: () => ms }) };
export const connectFirestoreEmulator = () => {};
export const collection = (_: unknown, col: string): Query => ({ col });
export const where = (field: string, _: '==', value: unknown) => ({ field, value });
export const query = (q: Query, w: Query['where']): Query => ({ ...q, where: w });
export const doc = (_: unknown, col: string, id: string): Ref => ({ col, id });
const readAll = (q: Query) => ({
  metadata: { fromCache: !online },
  docs: [...base[q.col]].filter(([, d]) => !q.where || d[q.where.field] === q.where.value).map(([id, d]) => snap(id, d)),
});
export function onSnapshot(q: Query | Ref, _: unknown, next: (s: any) => void) {
  const read = () => ('id' in q ? { ...snap(q.id, base[q.col].get(q.id)), metadata: { fromCache: !online } } : readAll(q));
  // The first answer always counts as a server one: the preview starts with the data already loaded
  const start = setTimeout(() => { next({ ...read(), metadata: { fromCache: false } }); if (!online) next(read()); }, 300);
  const tell = () => next(read());
  watchers.add(tell);
  return () => { clearTimeout(start); watchers.delete(tell); };
}
export const getDoc = async (r: Ref) => { await pause(150); return snap(r.id, base[r.col].get(r.id)); };
export const getDocs = async (q: Query) => readAll(q);
interface How { merge?: boolean }
export const put = (r: Ref, d: Rec, how?: How) => { base[r.col].set(r.id, copy(how?.merge ? { ...base[r.col].get(r.id), ...d } : d)); if (r.col === 'users') logins.set(d.login.toLowerCase(), r.id); watchers.forEach((w) => w()); };
export const setDoc = async (r: Ref, d: Rec, how?: How) => { await reach(); put(r, d, how); };
export const deleteDoc = async (r: Ref) => { await reach(); base[r.col].delete(r.id); watchers.forEach((w) => w()); };
export async function runTransaction<T>(_: unknown, work: (tx: { get(r: Ref): Promise<ReturnType<typeof snap>>; set(r: Ref, d: Rec, how?: How): void; delete(r: Ref): void }) => Promise<T>) {
  await reach();
  const writes: (() => void)[] = [];
  const result = await work({ get: async (r) => snap(r.id, base[r.col].get(r.id)), set: (r, d, how) => { writes.push(() => put(r, d, how)); }, delete: (r) => { writes.push(() => { base[r.col].delete(r.id); }); } });
  writes.forEach((w) => w());
  watchers.forEach((w) => w());
  return result;
}

// ---- firebase/auth (any password is fine here)
interface User { uid: string; email: string; emailVerified: boolean; providerData: { providerId: string; email: string }[]; getIdToken(): Promise<string>; reload(): Promise<void>; delete(): Promise<void> }
const person = (uid: string, email: string, providerId = 'password'): User => ({ uid, email, emailVerified: providerId !== 'password', providerData: [{ providerId, email }], getIdToken: async () => uid, reload: async () => {}, delete: async () => {} });
interface Auth { currentUser: User | null }
const listeners = new Set<(u: User | null) => void>();
let main: Auth;
export const browserLocalPersistence = {}, inMemoryPersistence = {};
export const connectAuthEmulator = () => {};
export const initializeAuth = (): Auth => { const a = { currentUser: null }; main ??= a; return a; };
const enter = (a: Auth, u: User | null) => { a.currentUser = u; if (a === main) listeners.forEach((l) => l(u)); };
export function onAuthStateChanged(a: Auth, l: (u: User | null) => void) {
  listeners.add(l);
  queueMicrotask(() => listeners.has(l) && l(a.currentUser));
  return () => { listeners.delete(l); };
}
// A login without an email has a hidden address (src/account.ts), a real address is a login by itself
const HIDDEN = `@${config.authDomain}`, nameOf = (email: string) => (email.endsWith(HIDDEN) ? email.slice(0, -HIDDEN.length) : email.toLowerCase());
export async function signInWithEmailAndPassword(a: Auth, email: string) {
  await reach();
  const uid = logins.get(nameOf(email));
  if (!uid) throw fail('auth/invalid-credential');
  enter(a, person(uid, email));
  return { user: a.currentUser! };
}
export async function createUserWithEmailAndPassword(a: Auth, email: string) {
  await reach();
  if (logins.has(nameOf(email))) throw fail('auth/email-already-in-use');
  const uid = `new-${logins.size}`;
  logins.set(nameOf(email), uid);
  enter(a, person(uid, email));
  return { user: a.currentUser! };
}
export const signOut = async (a: Auth) => enter(a, null);
export const EmailAuthProvider = { credential: () => ({}) };
export const reauthenticateWithCredential = reach;
export const updatePassword = async () => {};
// Letters and Google are offered only when the preview has a server (server.ts). `say` tells the visitor what was played.
let say = (_: string) => {};
export const onLetter = (tell: typeof say) => { say = tell; };
const letter = async (then: () => void) => { await reach(); say('Письмо в пробе не уходит. Через три секунды считаем, что ссылку в нём открыли.'); setTimeout(then, 3000); };
export const sendEmailVerification = (u: User) => letter(() => { u.emailVerified = true; });
export const verifyBeforeUpdateEmail = (u: User, email: string) => letter(() => { Object.assign(u, { email, emailVerified: true }); logins.set(email.toLowerCase(), u.uid); });
export const sendPasswordResetEmail = async () => { await reach(); say('Письмо в пробе не уходит. Здесь подойдёт любой пароль.'); };
const GOOGLE = { providerId: 'google.com', email: 'vash.google@gmail.com' };
export const signInWithRedirect = async (a: Auth) => { await reach(); enter(a, person('google-1', GOOGLE.email, GOOGLE.providerId)); };
export const linkWithRedirect = async (u: User) => { await reach(); u.providerData.push(GOOGLE); say('На сайте здесь откроется Google. В пробе считаем, что он привязан.'); };
export const linkWithCredential = async (u: User) => { await linkWithRedirect(u); return { user: u }; };
export const getRedirectResult = async () => null;
export const signInWithCustomToken = async (): Promise<never> => { throw fail('auth/operation-not-allowed'); };
export const browserPopupRedirectResolver = class {};
export class GoogleAuthProvider { static credentialFromResult() { return {}; } setCustomParameters() {} }
