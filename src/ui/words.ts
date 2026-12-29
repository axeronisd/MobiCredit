// Sums, dates, names and phones the way people read them.
import type { ClientInstallment } from '../types';
import { waNumber } from '../contract.ts';
import type { Range } from '../period';

export const NB = '\u00a0';
export const som = (n: number) => (Number.isInteger(n) ? String(n) : String(n).replace('.', ',')).replace(/\B(?=(\d{3})+(?!\d))/g, NB);
export const count = (n: number, one: string, few: string, many: string) =>
  n + NB + (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many);
export const people = (n: number) => count(n, 'человек', 'человека', 'человек');
export const pays = (n: number) => count(n, 'платёж', 'платежа', 'платежей');
export const daysWord = (n: number) => count(n, 'день', 'дня', 'дней');

const MONTH_OF = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
export const MONTH = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
export const MONTH_IN = ['январе', 'феврале', 'марте', 'апреле', 'мае', 'июне', 'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре'];
export const WEEKDAY = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
export const WD = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб'];

const months = (d: Date) => d.getFullYear() * 12 + d.getMonth();
// The year is written only when the same month comes round again, otherwise it is noise
export const farYear = (d: Date, today: Date) => (Math.abs(months(d) - months(today)) > 11 ? d.getFullYear() : 0);
export const longDate = (d: Date) => d.getDate() + NB + MONTH_OF[d.getMonth()];
export const dateY = (d: Date, today: Date) => longDate(d) + (farYear(d, today) ? NB + farYear(d, today) : '');
export const shortDate = (d: Date) => d.getDate() + NB + (d.getMonth() === 4 ? 'мая' : MONTH_OF[d.getMonth()].slice(0, 3));
// «с 30 ноября по 29 декабря»; the years are written when there are two of them or when it is not this year
export function spanText({ from, to }: Range, today: Date) {
  const two = !!from && !!to && from.getFullYear() !== to.getFullYear();
  const day = (d: Date, last?: boolean) => longDate(d) + (two || (last && d.getFullYear() !== today.getFullYear()) ? NB + d.getFullYear() : '');
  return [from && `с${NB}${day(from, !to)}`, to && `по${NB}${day(to, true)}`].filter(Boolean).join(' ');
}
export const time = (d: Date) => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
export const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
export const deals = (n: number) => count(n, 'договор', 'договора', 'договоров');
export const ROLE = { admin: 'Администратор', manager: 'Магазин', cashier: 'Кассир', viewer: 'Только просмотр' };
export const ROLE_SHORT = { ...ROLE, admin: 'Админ', viewer: 'Просмотр' };

export const fullName = (c: ClientInstallment) => `${c.lastName} ${c.firstName}`;
export const telLink = (phone: string) => `tel:${waNumber(phone) ? `+${waNumber(phone)}` : phone.replace(/[^\d+]/g, '')}`;
export const waLink = (phone: string, text?: string | null) => `https://wa.me/${waNumber(phone)}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
