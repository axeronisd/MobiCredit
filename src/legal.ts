// The terms and the policy (legal/build.ts), and who accepted them. Empty in a build without them: then nobody is asked.
import { doc, getDoc, runTransaction, serverTimestamp } from 'firebase/firestore';
import { inTime } from './contacts';
import { auth, db } from './firebase';
import type { UserAccount } from './types';

export const RELEASE: string = import.meta.env.VITE_RELEASE ?? '';
export const EDITION: string = import.meta.env.VITE_EDITION ?? '';
// The last edition with something new for shops already at work. Later ones speak only to newcomers, and whoever has accepted this one is not asked again
const ASKS = '2026-12-31';
export const DOCS = EDITION ? { terms: '/terms.html', privacy: '/privacy.html' } : null;

export interface Agreement { login: string; edition: string; at: Date }
const place = (me: UserAccount, edition = EDITION) => doc(db, 'agreements', `${me.tenantId}-${edition}`);

// Null: not accepted yet. An error: no connection, or the published rules do not know about the terms, and then nothing is asked.
export async function agreementOf(me: UserAccount): Promise<Agreement | null> {
  for (const edition of new Set([EDITION, ASKS])) {
    const d = (await getDoc(place(me, edition))).data();
    if (d) return { login: d.login, edition: d.edition, at: d.at.toDate() };
  }
  return null;
}
// Pressed again after a lost answer, or accepted meanwhile from another phone: the first record stays
export const accept = (me: UserAccount) => inTime(runTransaction(db, async (tx): Promise<Agreement> => {
  const was = (await tx.get(place(me))).data();
  if (was) return { login: was.login, edition: was.edition, at: was.at.toDate() };
  const mine = { login: me.login, edition: EDITION };
  tx.set(place(me), { ...mine, tenantId: me.tenantId, uid: auth.currentUser!.uid, at: serverTimestamp() });
  return { ...mine, at: new Date() };
}));
