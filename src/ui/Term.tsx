// The term of a shop where people work: a line on the home screen, and what a closed action says instead of doing nothing.
import React from 'react';
import type { Role } from '../accounts';
import { draw } from '../stack';
import { day, type Term } from '../term';
import { waLink } from './Contract';
import { Ic, Sheet, SheetHead, StackView } from './parts';
import { daysWord, NB, shortDate } from './words';
import './term.css';

export interface TermProps {
  term: Term;
  role: Role;
  today: Date;
  phone: string; // the owner's WhatsApp, for the cashier
  onPlan: () => void; // the owner chooses a subscription, the admin changes the term
}

export const ended = (t: Term, today: Date) =>
  t.never ? 'Бесплатный срок для этого номера уже был' : `${t.byHand ? 'Срок магазина закончился' : t.was === 'paid' ? 'Подписка закончилась' : 'Бесплатный срок закончился'} ${day(t.until, today)}`;

// The same in a few words, for the menu
export const inShort = (t: Term, today: Date) => {
  const till = day(t.until, today);
  return t.kind === 'trial' ? (t.left ? `бесплатно ещё ${daysWord(t.left)}` : 'последний бесплатный день') : t.kind === 'grace' ? `в запас до ${till}`
    : t.kind === 'paid' ? `открыто до ${till}` : t.never ? 'ждёт оплаты' : `закончилась ${till}`;
};

// The same for the admin's list of shops; `short` fits a narrow column
export const inWords = (t: Term, today: Date, short?: boolean) => {
  const till = short ? shortDate(t.until) + (day(t.until, today).match(/\u00a0\d{4}$/)?.[0] ?? '') : day(t.until, today);
  return t.kind === 'free' ? 'бесплатно навсегда' : t.kind === 'expired' ? (t.never ? 'ждёт оплаты' : `срок вышел ${till}`) : `${t.kind === 'trial' ? 'пробный' : t.kind === 'grace' ? 'запас' : t.byHand ? 'продлён' : 'оплачен'} до ${till}`;
};

// Three days left are three solid layers
const Days = ({ n }: { n: number }) => <StackView small d={draw({ W: 12, r: 0.24, ratio: 1.75, k: 0.46, gap: 1.6, pad: 1, small: true, layers: [0, 1, 2].map((i) => ({ state: i < n ? 'paid' : 'wait', h: 4.6 })) })} />;
const Owner = ({ p, className }: { p: TermProps; className: string }) => (p.phone ? <a className={className} href={waLink(p.phone)} target="_blank" rel="noreferrer"><Ic n="chat" s={22} />Написать хозяину</a> : null);
const Choose = ({ p, className }: { p: TermProps; className: string }) => <button type="button" className={className} onClick={p.onPlan}>{p.role === 'admin' ? 'Изменить срок' : 'Выбрать подписку'}</button>;
// The owner pays, the admin prolongs, the cashier can only tell the owner
const decides = (r: Role) => r === 'manager' || r === 'admin', when = (r: Role) => (r === 'admin' ? ', как только вы продлите срок' : ' сразу после оплаты подписки');

// The admin sees the term next to the name of the shop (App), a login that only looks sees nothing
export function TermBar(p: TermProps) {
  const { term: t, role, today } = p, till = day(t.until, today);
  if (t.kind === 'expired' && role === 'manager') {
    return (
      <section className="move cls4" id="term_closed">
        <div><h2>{t.never ? 'Магазин ждёт оплаты' : 'Ничего не удалено'}</h2><p>{t.never ? `${ended(t, today)}. Новые` : `Договоры и история открыты. ${ended(t, today)}, новые`} договоры и платежи откроются сразу после оплаты.</p></div>
        <Choose p={p} className="btn" />
      </section>
    );
  }
  if (t.kind === 'expired' && role === 'cashier') {
    return (
      <section className="move cls4" id="term_closed">
        <div><h2>Платежи пока не записать</h2><p>Срок магазина закончился. Скажите хозяину магазина: платежи откроются сразу после оплаты подписки. Договоры на{NB}месте.</p></div>
        <Owner p={p} className="btn" />
      </section>
    );
  }
  if (role !== 'manager') return null;
  const strip = (text: React.ReactNode, button: string) => <p className="strip term" id="term_strip"><Days n={t.left} /><span>{text}</span><button type="button" className="lnk" id="btn_term_plan" onClick={p.onPlan}>{button}</button></p>;
  const last = (what: string) => <><b className="ln4">{what}</b> Завтра платежи закроются</>;
  if (t.kind === 'trial') return t.left ? strip(<>Бесплатно ещё <b>{daysWord(t.left)}</b></>, 'Подписка') : strip(last('Последний бесплатный день'), 'Подписка');
  if (t.kind === 'grace') return t.left ? strip(<>{t.byHand ? 'Срок закончился' : 'Подписка закончилась'}. Всё работает до{NB}{till}</>, 'Продлить') : strip(last('Последний запасной день'), 'Продлить');
  // Without spare days the shop closes at once, so it is told beforehand
  if (t.kind === 'paid' && t.bare && t.left < 3) return t.left ? strip(<>Магазин открыт ещё <b>{daysWord(t.left)}</b></>, 'Продлить') : strip(last('Последний открытый день'), 'Продлить');
  return null;
}

// A closed action is grey but can be pressed: it says why, and what to do with the money in hand
export function Refuse({ what, onClose, ...p }: TermProps & { what: 'pay' | 'new'; onClose: () => void }) {
  const mine = decides(p.role), title = !mine ? 'Платёж пока не записать' : what === 'new' ? 'Новые договоры закрыты' : 'Новые платежи закрыты';
  return (
    <Sheet label={title} className="form" onClose={onClose}>
      <SheetHead title={title} sub={mine ? ended(p.term, p.today) : 'Срок магазина закончился'} onClose={onClose} />
      <p className="ask" id="term_refuse">{mine ? `${what === 'new' ? 'Новый договор' : 'Платёж'} откроется${when(p.role)}.${p.term.never ? '' : ' Прежние договоры и история на месте.'}` : 'Скажите хозяину магазина: платёж откроется сразу после оплаты подписки.'}</p>
      {mine ? <Choose p={p} className="btn xl" /> : <Owner p={p} className="btn xl" />}
    </Sheet>
  );
}

// Stands where a contract has "Принять платёж"
export const NoPay = ({ look, ...p }: TermProps & { look: string }) => (
  <>
    <p className="line"><b>{decides(p.role) ? 'Платёж пока не записать' : 'Срок магазина закончился'}</b>{decides(p.role) ? `${ended(p.term, p.today)}. Платёж откроется${when(p.role)}.` : 'Скажите хозяину магазина: платёж откроется сразу после оплаты подписки.'}</p>
    {decides(p.role) ? <Choose p={p} className={`btn xl ${look}`} /> : <Owner p={p} className={`btn xl ${look}`} />}
  </>
);
