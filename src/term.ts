// The term of a shop: what its `tenants` document means at this moment. Days are days of Bishkek, whatever clock and zone the phone has.
// The same limits are kept by the rules of the base (shopIsOpen); this file only explains them.
import { longDate } from './ui/words.ts';

export type Period = 'month' | 'year';
interface Moment { toMillis(): number }
export interface Tenant {
  id: string; name: string; owner: string; phone: string; email: string;
  plan: 'trial' | 'paid' | 'free';
  paidUntil: Moment; openUntil: Moment; // the first moment that is closed: always a midnight
  createdAt?: Moment;
  changedAt?: Moment | null; changedBy?: string; // the last change by an admin
}

const HOUR = 3_600_000, DAY = 24 * HOUR, ZONE = 6 * HOUR;
const dayNo = (ms: number) => Math.floor((ms + ZONE) / DAY); // days of Bishkek since 1970
const dateOf = (no: number) => { const u = new Date(no * DAY); return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate()); };
export const today = (now: number) => dateOf(dayNo(now));
const at = (m?: Moment | null) => m?.toMillis() ?? 0; // a shop made free by hand in the console may have no dates
const lastDay = (until: number) => dayNo(until - 1); // the day of the end works till midnight

export interface Term {
  kind: 'free' | 'trial' | 'paid' | 'grace' | 'expired';
  until: Date; // the last day that is open; for `expired` the last day of the term itself
  left: number; // full days after today; 0 means today is the last one
  was: 'trial' | 'paid'; // what has ended or is going on
  byHand: boolean; // the admin gave this time, nobody paid for it
  bare: boolean; // no spare days after it
  never: boolean; // opened without free days, because they had been used already
  changes: number; // the moment (server's clock) when this stops being true
}

export function termOf(t: Tenant, now: number): Term {
  const paid = at(t.paidUntil), open = at(t.openUntil), was = t.plan === 'paid' ? 'paid' : 'trial';
  const kind = t.plan === 'free' ? 'free' : open <= now ? 'expired' : paid <= now ? 'grace' : was;
  const last = lastDay(kind === 'grace' ? open : paid), midnight = (dayNo(now) + 1) * DAY - ZONE;
  return {
    kind, was, until: dateOf(last), left: Math.max(0, last - dayNo(now)),
    // A payment always adds spare days on top (unless the admin switched them off), a change by hand never does
    byHand: t.plan === 'paid' && !!t.changedBy && paid === open, bare: paid === open,
    never: t.plan === 'trial' && !!t.createdAt && open <= at(t.createdAt),
    changes: Math.min(midnight, ...[paid, open].filter((x) => x > now)),
  };
}
export const isShut = (t: Tenant | null | undefined, now: number) => !!t && termOf(t, now).kind === 'expired';

// What a payment made now would give. The server counts the same way (server/index.ts, settle).
export const afterPayment = (t: Tenant, days: number, now: number) => {
  const end = Math.max(now, at(t.paidUntil)) + days * DAY;
  return dateOf(dayNo(Math.ceil((end + ZONE) / DAY) * DAY - ZONE - 1));
};

// Full months between two dates, for the drawing and "8 months left"
export const monthsTo = (from: Date, to: Date) => Math.max(0, (to.getFullYear() - from.getFullYear()) * 12 + to.getMonth() - from.getMonth() - (to.getDate() < from.getDate() ? 1 : 0));

// The midnight after this day, as the base keeps it; `add` moves the day first
export const endOf = (day: Date, add = 0) => Date.UTC(day.getFullYear(), day.getMonth(), day.getDate() + add + 1) - ZONE;
export const plusDays = (day: Date, n: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + n);

// What the admin gives: a number of days, a last day, or the shop free forever. `bad` says why it cannot be given.
export function given(t: Tenant, how: { days: number } | { till: Date | null } | 'free', now: number): { plan: Tenant['plan']; till: Date | null; bad: string } {
  const term = termOf(t, now), day0 = today(now), days = how !== 'free' && 'days' in how ? how.days : null;
  const till = how === 'free' ? null : 'till' in how ? how.till : days ? plusDays(term.kind === 'free' || term.kind === 'expired' ? day0 : term.until, days) : null;
  const bad = how === 'free' ? '' : !till ? (days === null ? 'Выберите день' : 'Впишите, на сколько дней') : till < day0 ? 'Эта дата уже прошла' : till > plusDays(day0, 3660) ? 'Слишком далеко: не больше десяти лет' : '';
  // Whoever has paid stays "paid", so that the words are about the subscription and not about free days
  return { plan: how === 'free' ? 'free' : t.plan === 'trial' ? 'trial' : 'paid', till: bad ? null : till, bad };
}

// Near dates go without the year: "1 января", but "29 августа 2027"
export const day = (d: Date, now: Date) => longDate(d) + (Math.abs(d.getTime() - now.getTime()) < 60 * DAY ? '' : `\u00a0${d.getFullYear()}`);
