// Contact with a client besides money: reminders, promises, the receipt. Reminders and promises live next to the contract
// (contacts/{contract id}), not inside it: they never get in the way of a payment, and an old open page cannot erase them.
import type { ClientInstallment, PaymentLogEntry } from './types';
import { contractStatus, fmt, parseDot } from './report.ts';
import { daysBetween } from './plan.ts';

export interface ContactNote {
  id: string; // the contract
  tenantId: string;
  remindedAt?: string; // ISO
  remindedBy?: string;
  promise?: string; // the day the client promised to pay, 02.01.2027; empty when it was taken back
  promiseAt?: string; // ISO, when it was written down
  promiseBy?: string;
}

export interface Feedback {
  id: string;
  kind: 'idea' | 'problem';
  text: string;
  uid: string;
  login: string;
  tenantId: string;
  at: string; // ISO
  readAt?: string; // the admin has read it
}

export const FEEDBACK_MAX = 1000;
export const FEEDBACK_A_DAY = 10;
// The number of a message is its author, the day and the place in it: this is how the rules allow only ten a day
export const feedbackId = (uid: string, at: Date, place: number) => `${uid}-${at.getUTCFullYear()}-${at.getUTCMonth() + 1}-${at.getUTCDate()}-${place}`;

// A payment answers both the reminder and the promise. If it is cancelled later, they come back by themselves.
const answered = (c: ClientInstallment, at: string) => c.totalRemaining === 0 || !!c.paymentLog?.some((e) => !e.cancelledAt && e.at > at);

export interface NoteState { reminded: Date | null; promise: Date | null }
export const noteState = (c: ClientInstallment, n?: ContactNote): NoteState => ({
  reminded: n?.remindedAt && !answered(c, n.remindedAt) ? new Date(n.remindedAt) : null,
  promise: n?.promise && n.promiseAt && !answered(c, n.promiseAt) ? parseDot(n.promise) : null,
});

const som = (n: number) => `${n.toLocaleString('ru-RU')} сом`;

// Ready WhatsApp text after a payment. The sums are the ones written with this payment.
export function receiptText(shop: string, c: ClientInstallment, e: PaymentLogEntry, today: Date) {
  const s = contractStatus(c, today);
  return [
    `Здравствуйте, ${c.firstName}!`,
    `${shop ? `Магазин ${shop} принял` : 'Принят'} платёж ${som(e.amount)} за ${c.phoneModel}, ${fmt(new Date(e.at))}.`,
    e.remainingAfter === 0 ? 'Рассрочка полностью закрыта. Спасибо!' : `Остаток ${som(e.remainingAfter)}.`,
    e.remainingAfter === 0 || e.remainingAfter !== c.totalRemaining ? ''
      : s.overdueSum > 0 ? `Из них просрочено ${som(s.overdueSum)}.`
        : s.next ? `Следующий платёж ${som(s.next.amount)} до ${s.next.date}.` : '',
  ].filter(Boolean).join(' ');
}

// The latest payment whose receipt still tells the truth about the contract
export function lastReceipt(c: ClientInstallment): PaymentLogEntry | null {
  const last = (c.paymentLog ?? []).filter((e) => !e.cancelledAt).at(-1);
  return last && last.remainingAfter === c.totalRemaining ? last : null;
}

// «сегодня», «вчера», «2 дня назад», «через 3 дня»; far days are better as a date, so the caller gets null
export function nearDay(d: Date, today: Date): string | null {
  const n = daysBetween(today, d);
  if (n === 0) return 'сегодня';
  if (n === 1) return 'завтра';
  if (n === -1) return 'вчера';
  if (n > 1 || n < -30) return null;
  const k = -n, w = k % 10 === 1 && k % 100 !== 11 ? 'день' : k % 10 > 1 && k % 10 < 5 && (k % 100 < 12 || k % 100 > 14) ? 'дня' : 'дней';
  return `${k}\u00a0${w} назад`;
}
