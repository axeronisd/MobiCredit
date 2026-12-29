// Writing down reminders, promises and messages to the admin. Money never waits for these records and never depends on them.
import { doc, runTransaction, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';
import { FEEDBACK_A_DAY, feedbackId, type ContactNote, type Feedback } from './notes';
import type { ClientInstallment } from './types';

const WAIT = 12000;
export const inTime = <T>(answer: Promise<T>) => Promise.race([answer, new Promise<never>((_, fail) => setTimeout(() => fail(new Error('No answer')), WAIT))]);
// A transaction even for one record: without a connection it is refused, a plain write would wait in a queue and say nothing
const put = (name: string, id: string, data: object) => inTime(runTransaction(db, async (tx) => { tx.set(doc(db, name, id), data, { merge: true }); }));
export const refused = (e: unknown) => (e as { code?: string })?.code === 'permission-denied';

// A contract that belongs to no shop has nobody to keep its marks
const own = (c: ClientInstallment) => ({ id: c.id, tenantId: c.tenantId! });

// The reminder itself has already happened, so here the queue is right: opening WhatsApp may put this page to sleep
export const writeReminder = (c: ClientInstallment, by: string) =>
  setDoc(doc(db, 'contacts', c.id), { ...own(c), remindedAt: new Date().toISOString(), remindedBy: by } satisfies ContactNote, { merge: true });

// `day`: 02.01.2027, or empty to take the promise back
export const writePromise = (c: ClientInstallment, day: string, by: string) =>
  put('contacts', c.id, { ...own(c), promise: day, promiseAt: new Date().toISOString(), promiseBy: by } satisfies ContactNote);

// False: ten messages have been sent today. The author cannot read messages, so a taken place is known only by the refusal.
export async function sendFeedback(kind: Feedback['kind'], text: string, me: { login: string; tenantId?: string }) {
  const uid = auth.currentUser!.uid;
  for (let place = 0; place < FEEDBACK_A_DAY; place++) {
    const now = new Date(), id = feedbackId(uid, now, place);
    try {
      await put('feedback', id, { id, kind, text, uid, login: me.login, tenantId: me.tenantId!, at: now.toISOString() } satisfies Feedback);
      return true;
    } catch (e) {
      if (!refused(e)) throw e;
    }
  }
  return false;
}
export const markRead = (id: string) => put('feedback', id, { readAt: new Date().toISOString() });
