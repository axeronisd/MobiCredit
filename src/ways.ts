// What the server allows at this moment: registration, Google, letters, subscription.
// No server, or the admin has never opened registration: the site works exactly as it did before all this.
import { useEffect, useState } from 'react';
import type { Period } from './term.ts';

export interface Ways {
  launched: boolean; // the admin has set registration up at least once
  open: boolean; // new shops may be opened now
  trialDays: number;
  pay: boolean;
  price: Record<Period, number>;
  days: Record<Period, number>; // how much time a payment adds
  support: string; // WhatsApp of the service, digits only; empty when not set
  now: number;
}

// The clock of the server: a phone with a wrong date must not close a shop or keep it open
const KEPT = 'mc-ways'; // the last answer, so that the sign-in screen does not jump when the new one comes
const kept = (): Ways & { shift?: number } | null => { try { return JSON.parse(localStorage.getItem(KEPT) ?? 'null'); } catch { return null; } };
let shift = kept()?.shift ?? 0;
export const serverNow = () => Date.now() + shift;

export async function askWays(): Promise<Ways | null> {
  const asked = Date.now();
  try {
    const r = await fetch('/api/ways', { signal: AbortSignal.timeout?.(10_000) }), w = r.ok ? await r.json() as Ways : null;
    if (!w?.price?.month || !w.now) throw new Error('no server');
    shift = w.now - (asked + Date.now()) / 2;
    localStorage.setItem(KEPT, JSON.stringify({ ...w, shift }));
    return w;
  } catch {
    localStorage.removeItem(KEPT);
    return null;
  }
}

let last: Promise<Ways | null> | undefined;
// What the sign-in screen keeps room for while the very first answer is on its way
export const AWAITED: Ways = { launched: true, open: true, trialDays: 1, pay: false, price: { month: 0, year: 0 }, days: { month: 0, year: 0 }, support: '0', now: 0 };

// One silence, for example while the connection was coming back, is not an answer for the whole visit
export const lastWays = async () => await last ?? (last = askWays());

export function useWays(online: boolean) {
  const [ways, setWays] = useState(kept), [asking, setAsking] = useState(online && !ways);
  useEffect(() => {
    if (!online) return;
    let live = true;
    const first = !last;
    // A later silence is a lost connection, not a switched-off server: what is on the screen stays
    (last = askWays()).then((w) => { if (live) { setWays((was) => w ?? (first ? null : was)); setAsking(false); } });
    return () => { live = false; };
  }, [online]);
  return [ways, asking && online] as const;
}
