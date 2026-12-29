// Stands in for Firebase in the preview: logins, people and payments live only in this page's memory, no server is called.
// src/firebase.ts and src/App.tsx stay the same as on the live site; vite.demo.config.ts points their Firebase imports here.
import { makeDemo } from './people.ts';

type Rec = Record<string, any>;
interface Ref { col: string; id: string }
interface Query { col: string; where?: { field: string; value: unknown } }

const demo = makeDemo(new Date());
const base: Record<string, Map<string, Rec>> = {
  users: new Map(demo.users.map((u) => [u.id, u])),
  clients: new Map(demo.clients.map((c) => [c.id, c])),
  tenants: new Map(), billing: new Map(), // the shops of the preview are free forever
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
const snap = (id: string, d?: Rec) => ({ id, exists: () => !!d, data: () => structuredClone(d) });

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
const put = (r: Ref, d: Rec, how?: How) => { base[r.col].set(r.id, structuredClone(how?.merge ? { ...base[r.col].get(r.id), ...d } : d)); if (r.col === 'users') logins.set(d.login.toLowerCase(), r.id); watchers.forEach((w) => w()); };
export const setDoc = async (r: Ref, d: Rec, how?: How) => { await reach(); put(r, d, how); };
export const deleteDoc = async (r: Ref) => { await reach(); base[r.col].delete(r.id); watchers.forEach((w) => w()); };
export async function runTransaction<T>(_: unknown, work: (tx: { get(r: Ref): Promise<ReturnType<typeof snap>>; set(r: Ref, d: Rec, how?: How): void }) => Promise<T>) {
  await reach();
  let write = () => {};
  const result = await work({ get: async (r) => snap(r.id, base[r.col].get(r.id)), set: (r, d, how) => { write = () => put(r, d, how); } });
  write();
  return result;
}

// ---- firebase/auth (any password is fine here)
interface User { uid: string; email: string }
interface Auth { currentUser: User | null }
const listeners = new Set<(u: User | null) => void>();
let main: Auth;
export const browserLocalPersistence = {}, indexedDBLocalPersistence = {}, inMemoryPersistence = {};
export const connectAuthEmulator = () => {};
export const initializeAuth = (): Auth => { const a = { currentUser: null }; main ??= a; return a; };
const enter = (a: Auth, u: User | null) => { a.currentUser = u; if (a === main) listeners.forEach((l) => l(u)); };
export function onAuthStateChanged(a: Auth, l: (u: User | null) => void) {
  listeners.add(l);
  queueMicrotask(() => listeners.has(l) && l(a.currentUser));
  return () => { listeners.delete(l); };
}
const local = (email: string) => email.slice(0, email.lastIndexOf('@'));
export async function signInWithEmailAndPassword(a: Auth, email: string) {
  await reach();
  const uid = logins.get(local(email));
  if (!uid) throw fail('auth/invalid-credential');
  enter(a, { uid, email });
  return { user: a.currentUser! };
}
export async function createUserWithEmailAndPassword(_: Auth, email: string) {
  await reach();
  if (logins.has(local(email))) throw fail('auth/email-already-in-use');
  const uid = `new-${logins.size}`;
  logins.set(local(email), uid);
  return { user: { uid, email } };
}
export const signOut = async (a: Auth) => enter(a, null);
export const EmailAuthProvider = { credential: () => ({}) };
export const reauthenticateWithCredential = reach;
export const updatePassword = async () => {};
// Letters and Google: the preview has no server, so the site does not offer them (src/ways.ts)
const none = async (): Promise<never> => { throw fail('auth/operation-not-allowed'); };
export const linkWithCredential = none, linkWithPopup = none, sendEmailVerification = none, sendPasswordResetEmail = none, signInWithCustomToken = none, signInWithPopup = none, verifyBeforeUpdateEmail = none;
export const browserPopupRedirectResolver = {};
export class GoogleAuthProvider { static credentialFromResult() { return null; } setCustomParameters() {} }
