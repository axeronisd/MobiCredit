// Invented shops, people and payments for the preview and for local checks. Nobody here is real.
// Every payment goes through the same rules as in the service, so the sums always add up.
import type { ClientInstallment, UserAccount } from '../src/types.ts';
import { applyPayment, makeSchedule, undoPayment } from '../src/contract.ts';
import { contractTotal, parseDot } from '../src/report.ts';

const PEOPLE = `Касымова Айгерим|Бейшеналиев Нурлан|Токтосунова Эльмира|Сыдыков Данияр|Осмонов Бакыт|Маматова Жылдыз|Абдылдаев Тимур|Шаршеналиева Гүлнур|Ибраимов Руслан|Төлөгөнов Өмүрбек|Кеңешова Айжаң|Жумабекова Салтанат|Исаков Азамат|Орозбекова Чынара|Турдубаев Азиз|Садыков Улан|Асанов Мирлан|Эсенова Нургуль|Жээнбеков Канат|Садырова Айпери|Дүйшеев Эрмек|Мамбетов Талант|Алиева Назгүл|Кубатов Эмил|Сариева Бермет|Джумалиев Максат|Усенова Асель|Байгазиев Илияс|Молдокулова Мээрим|Чороев Кубан|Абдиева Перизат|Курманов Адилет|Токтогулов Нурсултан Абдыкадыр уулу|Рысбекова Динара|Шамшиев Арстан|Калыева Айнура|Бообеков Санжар|Мусаева Гүлзат|Ташиев Бекзат|Окенова Рахат`.split('|');
const PHONES: [string, number][] = [['iPhone 13', 42000], ['Samsung Galaxy A55', 36000], ['Redmi Note 13', 24000], ['iPhone 15', 75000], ['iPhone 14, 128 ГБ', 50000], ['Samsung Galaxy S23', 60000], ['Redmi 13C', 9000], ['POCO X6', 30000], ['Honor X9b', 32000], ['Samsung Galaxy S24 Ultra, 512 ГБ', 118000]];
// When the next unpaid payment stands (days from today), how many months, how many of them were paid
const STORY: [number, number, number][] = [
  [0, 6, 3], [0, 4, 1], [0, 12, 4], [0, 6, 0], [-12, 6, 2], [-5, 6, 3], [-2, 3, 1], [1, 6, 2], [1, 6, 4], [2, 8, 5], [4, 4, 1], [30, 6, 2], [30, 4, 2], [0, 24, 10], [6, 18, 2], [-73, 12, 4], [-37, 6, 2],
  [9, 6, 1], [11, 12, 7], [14, 3, 0], [17, 6, 5], [19, 60, 14], [21, 1, 0], [23, 9, 3], [8, 6, 2], [12, 6, 6], [13, 3, 3], [16, 12, 1], [18, 6, 3], [20, 6, 1], [22, 4, 4], [24, 6, 2], [3, 10, 0], [25, 12, 11], [15, 6, 0], [10, 6, 4], [26, 5, 2], [27, 6, 1], [28, 6, 3], [7, 12, 6],
];

export interface Demo { users: UserAccount[]; clients: ClientInstallment[] }

export function makeDemo(now: Date): Demo {
  const at = (days: number, h = 12, m = 0) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, h, m);
  const back = (d: Date, n: number) => { const last = new Date(d.getFullYear(), d.getMonth() - n + 1, 0).getDate(); return new Date(d.getFullYear(), d.getMonth() - n, Math.min(d.getDate(), last), 11, 20); };
  const shop = (tenantId: string, stories: typeof STORY, from: number, cashiers: string[]) => stories.map(([next, months, paid], i): ClientInstallment => {
    const k = (i + from) % PEOPLE.length, [lastName, ...first] = PEOPLE[k].split(' '), [phoneModel, base] = PHONES[k % PHONES.length];
    const phonePrice = base + (i % 4) * 1000, signed = back(at(next), paid + 1);
    const terms = { phonePrice, markupPercent: 15 };
    // Counted from the next payment, so that «today» stays today on the 29th, 30th and 31st as well
    const onDate = (n: number) => back(at(next), paid - n).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
    let c: ClientInstallment = {
      id: `cl-${signed.getTime()}-${tenantId}-${i}`, tenantId, lastName, firstName: first.join(' '), inn: `1${String(20000000000 + k * 7919 + i)}`.padEnd(14, '0'),
      phoneModel, phone: i % 5 === 1 ? `0700 000 ${100 + k}, 0555 000 ${100 + k}` : `0700 000 ${100 + k}`, imei: `35000000000${1000 + k * 13}`, ...terms,
      totalRemaining: contractTotal(terms), payments: makeSchedule(contractTotal(terms), months, signed).map((p, n) => ({ ...p, date: onDate(n) })), createdAt: signed.toISOString(),
    };
    for (let p = 0; p < paid; p++) {
      const due = parseDot(c.payments[p].date), when = new Date(due.getFullYear(), due.getMonth(), due.getDate() - ((i + p) % 3), 10 + ((i * 3 + p) % 9), (i * 17 + p * 23) % 60);
      c = applyPayment(c, c.payments[p].amount, cashiers[(i + p) % cashiers.length], when > now ? new Date(now.getTime() - (i + 1) * 41 * 60000) : when, `pay-${i}-${p}`);
    }
    if (i === 7) { // one honest mistake with its cancellation, to show how the history looks
      const e = applyPayment(c, 5000, cashiers[0], at(-9, 15, 5), 'pay-wrong');
      c = undoPayment(e, 'pay-wrong', cashiers[0], at(-9, 15, 7)) ?? c;
    }
    return c;
  });
  const user = (id: string, login: string, role: UserAccount['role'], tenantId: string): UserAccount => ({ id, login, role, tenantId, createdAt: '01.09.2026' });
  return {
    users: [
      user('shop-1', 'primer-mobile', 'manager', 'shop-1'), user('kassa-1', 'kassir1', 'cashier', 'shop-1'), user('kassa-2', 'kassir2', 'cashier', 'shop-1'), user('look-1', 'prosmotr', 'viewer', 'shop-1'),
      user('shop-2', 'telefon-osh', 'manager', 'shop-2'), user('shop-3', 'novyi', 'manager', 'shop-3'), user('admin-1', 'admin', 'admin', 'admin-1'),
    ],
    clients: [...shop('shop-1', STORY, 0, ['kassir1', 'kassir2']), ...shop('shop-2', STORY.slice(0, 14).reverse(), 17, ['telefon-osh'])],
  };
}
