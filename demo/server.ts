// The server of the preview (server/index.ts plays it on the site): registration, the terms of shops and the subscription, all in the page's memory.
// The demo inside the site goes without it, so nobody there is offered to register or to pay.
import { base, onLetter, put, Timestamp } from './fake.ts';

const HOUR = 3_600_000, DAY = 24 * HOUR, dayEnd = (ms: number) => Math.ceil((ms + 6 * HOUR) / DAY) * DAY - 6 * HOUR;
const price = { month: 990, year: 9900 }, days = { month: 31, year: 366 };
const till = (paid: number, open = paid) => ({ paidUntil: Timestamp.fromMillis(paid), openUntil: Timestamp.fromMillis(open) });
const setup = (): Record<string, any> => ({ open: true, trialDays: 30, graceDays: 3, ...base.settings.get('signup') });

export function serve(say: (text: string) => void) {
  onLetter(say);
  const now = Date.now(), shop = (id: string, name: string, owner: string, plan: string, term: object) =>
    base.tenants.set(id, { id, name, owner, phone: '+996700000000', email: `${name}@example.com`, plan, createdAt: Timestamp.fromMillis(now - 40 * DAY), ...term });
  shop('shop-2', 'telefon-osh', 'Айбек', 'paid', till(dayEnd(now - 5 * DAY), dayEnd(now - 2 * DAY)));
  shop('shop-3', 'novyi', 'Айгуль', 'trial', till(dayEnd(now + 29 * DAY)));

  const answer: Record<string, (uid: string, body: any) => object> = {
    ways: () => ({ launched: true, open: setup().open, trialDays: setup().trialDays, pay: true, price, days, support: '', now: Date.now() }),
    shop: (uid, { name, owner, phone }) => {
      const id = `shop-${uid}`, until = dayEnd(Date.now() + setup().trialDays * DAY);
      put({ col: 'tenants', id }, { id, name, owner, phone, email: '', plan: 'trial', createdAt: Timestamp.fromMillis(Date.now()), ...till(until) });
      put({ col: 'users', id: uid }, { id: uid, login: name, role: 'manager', tenantId: id, createdAt: new Date().toLocaleDateString('ru-RU') });
      return { ok: true };
    },
    pay: (uid, { period }: { period: 'month' | 'year' }) => {
      const id = base.users.get(uid)!.tenantId, was = base.tenants.get(id)!, until = dayEnd(Math.max(Date.now(), was.paidUntil.toMillis()) + days[period] * DAY);
      put({ col: 'billing', id: `bill-${Date.now()}` }, { tenantId: id, period, som: price[period], status: 'paid', paidAt: Timestamp.fromMillis(Date.now()) });
      put({ col: 'tenants', id }, { plan: 'paid', ...till(until, until + setup().graceDays * DAY) }, { merge: true });
      say('На сайте здесь откроется Финик. В пробе деньги не берутся, оплату считаем прошедшей.');
      setTimeout(() => dispatchEvent(new Event('pageshow')), 100); // the page waits to be left for Finik
      return { url: '#' };
    },
    'keep-login': () => ({ ok: true }),
  };
  const real = window.fetch;
  window.fetch = async (to, init) => {
    const what = String(to).match(/^\/api\/([\w-]+)$/)?.[1];
    if (!what) return real(to, init);
    await new Promise((r) => setTimeout(r, 350));
    if (!navigator.onLine) throw new TypeError('offline');
    const uid = new Headers(init?.headers).get('authorization')?.slice(7) ?? '';
    return answer[what] ? Response.json(answer[what](uid, JSON.parse(String(init?.body ?? '{}')))) : Response.json({ error: 'Неверный логин или пароль' }, { status: 401 });
  };
}
