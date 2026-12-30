/// <reference types="vite/client" />
import { initializeApp, deleteApp, FirebaseOptions } from 'firebase/app';
import { initializeAuth, connectAuthEmulator, browserLocalPersistence, browserPopupRedirectResolver, inMemoryPersistence, Auth, type PopupRedirectResolver } from 'firebase/auth';
import { getFirestore, initializeFirestore, connectFirestoreEmulator, doc, getDoc, runTransaction, type DocumentReference } from 'firebase/firestore';
import type { ClientInstallment } from './types';
import liveConfig from '../firebase-applet-config.json';
import { SITE } from './move';
import { authPassword, loginToEmail, takeLogin } from './account';
import { isShut, type Tenant } from './term';
import { serverNow } from './ways';

export { authPassword, loginToEmail };

// Local checks only: `VITE_EMULATORS=1 npm run dev` talks to Firebase emulators (demo project), never to the live base.
const useEmulators = !!import.meta.env.VITE_EMULATORS;
const firebaseConfig: FirebaseOptions & { firestoreDatabaseId: string } =
  useEmulators ? { ...liveConfig, projectId: 'demo-mobicredit' }
    // On the live site Google's window works through our own address (Hosting answers /__/ itself) and names it instead of a technical one
    : { ...liveConfig, ...(location.host === SITE && { authDomain: SITE }) };

const withEmulator = (a: Auth) => {
  if (useEmulators) connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true });
  return a;
};

const app = initializeApp(firebaseConfig);
// An empty field that got into a contract as `undefined` is left out instead of stopping the whole write
export const db = initializeFirestore(app, { ignoreUndefinedProperties: true }, firebaseConfig.firestoreDatabaseId); /* CRITICAL: The app will break without this line */
// As it is, Firebase makes every start on a phone wait for Google's scripts. Here only the way back from Google does.
class Google extends (browserPopupRedirectResolver as unknown as new () => object) { get _shouldInitProactively() { return false; } }
export const auth = withEmulator(initializeAuth(app, { persistence: browserLocalPersistence, popupRedirectResolver: Google as unknown as PopupRedirectResolver }));
if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080);

// Creates a login without signing the current user out: the sign-up runs in a throwaway second Firebase app.
export async function createLogin(login: string, password: string, movedFrom?: string): Promise<string> {
  const tmp = initializeApp(firebaseConfig, `create-${Date.now()}`);
  try {
    const tmpAuth = withEmulator(initializeAuth(tmp, { persistence: inMemoryPersistence }));
    return await takeLogin(tmpAuth, async (uid) => {
      const tmpDb = getFirestore(tmp, firebaseConfig.firestoreDatabaseId);
      if (useEmulators) connectFirestoreEmulator(tmpDb, '127.0.0.1', 8080);
      // Without a profile the base refuses even to say that there is none
      const profile = await getDoc(doc(tmpDb, 'users', uid)).catch((e) => { if (e?.code === 'permission-denied') return null; throw e; });
      return profile?.exists() ? profile.data().tenantId ?? '' : null;
    }, login, password, movedFrom);
  } finally {
    await deleteApp(tmp);
  }
}

// Its message is shown to the person as is. `sent`: a write went out and no answer came, so it may still be saved.
export class SaveError extends Error {
  sent: boolean;
  constructor(message: string, sent = false) {
    super(message);
    this.sent = sent;
  }
}

// A closed shop is refused with the same word as a login without the right: look which one it was
const shopClosed = async (tenantId?: string) => !!tenantId && isShut((await getDoc(doc(db, 'tenants', tenantId)).catch(() => null))?.data() as Tenant | undefined, serverNow());

const SAVE_TIMEOUT = 20000;

// The only way to change money in a contract: read it from the server, change it and write it back in one step.
// If another device was faster, Firestore runs `change` again on the new data, so nobody's payment is overwritten.
// `sentBefore`: an earlier try of the same change got no answer, so "nothing is saved" cannot be promised.
export async function changeContract(
  id: string,
  change: (fresh: ClientInstallment) => ClientInstallment,
  sentBefore = false,
): Promise<ClientInstallment> {
  let sent = sentBefore;
  let expired = false;
  let paidFor: string | undefined; // the shop, when the change is a new payment
  const unknown = () => new SaveError(sent
    ? 'Сервер не ответил, поэтому пока неизвестно, записано или нет. Не вводите заново: когда связь вернётся, нажмите ту же кнопку ещё раз, дважды не запишется.'
    : 'Нет связи с сервером. Ничего не записано. Повторите, когда связь появится.', sent);
  if (!navigator.onLine) throw unknown();
  const ref = doc(db, 'clients', id);
  const attempt = () => runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (expired) throw unknown(); // the person already saw the message, do not write behind their back
    if (!snap.exists()) throw new SaveError('Этот договор уже удалён. Ничего не записано.');
    const fresh = snap.data() as ClientInstallment;
    const next = change(fresh);
    paidFor = (next.paymentLog?.length ?? 0) > (fresh.paymentLog?.length ?? 0) ? fresh.tenantId : undefined;
    if (next !== fresh) {
      sent = true;
      tx.set(ref, next);
    }
    return next;
  });
  const work = async () => {
    for (let tries = 1; ; tries++) {
      try {
        return await attempt();
      } catch (e: any) {
        if (e instanceof SaveError) throw e;
        // The rules compare with the newest data, so losing a race to another device may also look like a refusal
        if (e?.code === 'permission-denied' && tries < 4) continue;
        console.error('Contract not saved', e);
        // The newest contract has no such payment, and a closed shop cannot get it later: nothing is written for sure
        if (e?.code === 'permission-denied' && await shopClosed(paidFor)) throw new SaveError('Срок магазина закончился, поэтому платёж не записан. Новые платежи откроются сразу после продления.', sentBefore);
        if (e?.code === 'permission-denied' && !sentBefore) throw new SaveError('Сервер не принял изменение: договор удалён или у вашего логина нет на это права. Ничего не записано.');
        if ((e?.code === 'aborted' || e?.code === 'failed-precondition') && !sentBefore) throw new SaveError('Договор сейчас меняют на другом устройстве. Ничего не записано. Попробуйте ещё раз.');
        throw unknown();
      }
    }
  };
  return Promise.race([
    work(),
    new Promise<never>((_, fail) => setTimeout(() => { expired = true; fail(unknown()); }, SAVE_TIMEOUT)),
  ]);
}

// Writes a new contract under the number its form got when it was opened. A repeat is safe: a number already in the base
// is this very contract, it comes back as it is (`earlier`) and nothing is written the second time.
export async function createContract(contract: ClientInstallment, sentBefore = false): Promise<{ saved: ClientInstallment; earlier: boolean }> {
  let sent = sentBefore;
  let expired = false;
  let earlier: boolean | undefined; // seen by the first try: Firestore itself may repeat after our own write
  const unknown = () => new SaveError(sent
    ? 'Сервер не ответил, поэтому пока неизвестно, создан договор или нет. Не вводите заново: когда связь вернётся, нажмите ту же кнопку ещё раз, второго договора не будет.'
    : 'Нет связи с сервером. Договор не создан. Всё введённое на месте, повторите, когда связь появится.', sent);
  if (!navigator.onLine) throw unknown();
  const ref = doc(db, 'clients', contract.id);
  const work = async () => {
    try {
      return await runTransaction(db, async (tx) => {
        // The rules let a shop read only its own contracts, so for a number not used yet the answer is a refusal
        const snap = await tx.get(ref).catch((e: any) => { if (e?.code === 'permission-denied') return null; throw e; });
        if (expired) throw unknown(); // the person already saw the message, do not write behind their back
        earlier ??= !!snap?.exists();
        if (snap?.exists()) return { saved: snap.data() as ClientInstallment, earlier };
        sent = true;
        tx.set(ref, contract);
        return { saved: contract, earlier };
      });
    } catch (e: any) {
      if (e instanceof SaveError) throw e;
      console.error('Contract not created', e);
      if (e?.code === 'permission-denied' && await shopClosed(contract.tenantId)) throw new SaveError('Срок магазина закончился, поэтому договор не создан. Всё введённое на месте: новые договоры откроются сразу после продления.', sentBefore);
      if (e?.code === 'permission-denied' && !sentBefore) throw new SaveError('Сервер не принял договор: у вашего логина нет на это права. Договор не создан.');
      throw unknown();
    }
  };
  return Promise.race([
    work(),
    new Promise<never>((_, fail) => setTimeout(() => { expired = true; fail(unknown()); }, SAVE_TIMEOUT)),
  ]);
}

// Deleting for good, all or nothing. A plain delete waits in a queue: the screen shows it gone, and with the page closed it never
// happens, so a dismissed cashier would still get in. Here everything stays on the screen until the server has confirmed.
export async function removeForGood(...refs: DocumentReference[]): Promise<void> {
  let expired = false, tries = 0;
  const silent = () => new SaveError('Сервер не ответил, поэтому пока неизвестно, удалено или нет. Когда связь вернётся, посмотрите в список: если запись осталась, удалите ещё раз.', true);
  await Promise.race([
    runTransaction(db, async (tx) => {
      if (expired) throw silent(); // the person already saw the message, do not delete behind their back
      tries++;
      refs.forEach((ref) => tx.delete(ref));
    }).catch((e) => {
      if (e instanceof SaveError) throw e;
      console.error('Not deleted', e);
      // Refused on a second try: the first one may have deleted it, only its answer was lost
      throw e?.code === 'permission-denied' && tries === 1 ? new SaveError('У вашего логина нет на это права. Ничего не удалено.') : silent();
    }),
    new Promise<never>((_, fail) => setTimeout(() => { expired = true; fail(silent()); }, SAVE_TIMEOUT)),
  ]);
}
