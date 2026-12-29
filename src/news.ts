// Which window greets a login after the release: what is new, only the terms, or none.
import type { UserAccount } from './types';

const DAY = 86_400_000;
const SHOWN = 60 * DAY; // whoever comes later than this has already found everything out
const AGAIN = 7 * DAY; // the terms that were put off come back in a week
const dot = (s = '') => { const [d, m, y] = s.split('.').map(Number); return Date.UTC(y, m - 1, d); };

export const justMoved = (release: string, now: number) => now - Date.parse(release) < SHOWN;
export interface Seen { news?: string; later?: number } // on this device: the release whose news were read, when the terms were put off
export function windowFor(o: { user: UserAccount; release: string; ownTerm: boolean; agreed: unknown; seen: Seen; now: number }): 'news' | 'terms' | null {
  if (o.user.role === 'admin') return null;
  const from = Date.parse(o.release);
  // Whoever came with the release or after it has nothing to compare with: a login made later, a shop that registered itself
  if (justMoved(o.release, o.now) && o.seen.news !== o.release && !o.ownTerm && !(dot(o.user.createdAt) > from)) return 'news';
  return o.agreed === null && !(o.now - (o.seen.later ?? 0) < AGAIN) ? 'terms' : null;
}
