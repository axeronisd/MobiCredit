// Which shops have a term. No answer from the base (its new rules are not there yet) means that nobody has one, as it was before.
import { useEffect, useState } from 'react';
import { collection, doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase';
import { termOf, type Tenant } from './term';
import type { UserAccount } from './types';
import { serverNow } from './ways';

export type Tenants = ReadonlyMap<string, Tenant>;
const LIVE = { includeMetadataChanges: true };

// The admin gets every shop, the others only their own. A shop that is not in the map is free forever.
export function useTenants(user: UserAccount | null, again: number) {
  const [got, setGot] = useState<{ map: Tenants | null } | null>(null);
  useEffect(() => {
    setGot(null);
    if (!user?.tenantId) return;
    // From the memory of the page only what the server has already confirmed is shown
    const take = (fromCache: boolean, docs: { id: string; data(): unknown }[]) => { if (!fromCache) setGot({ map: new Map(docs.map((d) => [d.id, d.data() as Tenant])) }); };
    const none = () => setGot({ map: null });
    return user.role === 'admin'
      ? onSnapshot(collection(db, 'tenants'), LIVE, (s) => take(s.metadata.fromCache, s.docs), none)
      : onSnapshot(doc(db, 'tenants', user.tenantId), LIVE, (s) => take(s.metadata.fromCache, s.exists() ? [s] : []), none);
  }, [user, again]);

  // A term ends while the page is open: draw it again at that moment
  const now = serverNow(), next = Math.min(...[...got?.map?.values() ?? []].map((t) => termOf(t, now).changes));
  const [n, tick] = useState(0);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const t = setTimeout(() => tick((x) => x + 1), Math.max(0, next - serverNow()) + 500); // never further than midnight
    return () => clearTimeout(t);
  }, [next, n]);
  return { ready: !!got, map: got?.map ?? null };
}
