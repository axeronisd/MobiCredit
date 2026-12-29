// One period for the list of clients, the analytics and the files. Counted in whole days, both ends are included.
export interface Period { type: 'all' | 'week' | 'month' | 'year' | 'custom'; from: string; to: string } // from and to: 2026-12-29 or empty
export interface Range { from: Date | null; to: Date | null } // null: no limit on this side

// Nothing is chosen, so everything is shown
export const wholeTime = (p: Period) => p.type === 'all' || (p.type === 'custom' && !p.from && !p.to);

const LENGTH = { week: 7, month: 30, year: 365 };
export const dayPlus = (d: Date, n = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const parseIso = (s: string) => { const [y, m, d] = s.split('-').map(Number); return s ? new Date(y, m - 1, d) : null; };

export function rangeOf(p: Period, today: Date): Range {
  if (p.type === 'all') return { from: null, to: null };
  if (p.type !== 'custom') return { from: dayPlus(today, 1 - LENGTH[p.type]), to: dayPlus(today) };
  const from = parseIso(p.from), to = parseIso(p.to);
  return from && to && from > to ? { from: to, to: from } : { from, to };
}
export const inRange = (d: Date, r: Range) => (!r.from || d >= r.from) && (!r.to || d < dayPlus(r.to, 1));
