import React from 'react';
import type { ClientInstallment } from '../types';
import { contractStatus, parseDot } from '../report';
import { applyPayment } from '../contract';
import { owedNow, paidCount, todayToo } from '../plan';
import { Ic, Mini, Note, Sheet } from './parts';
import { dateY, fullName, pays, som } from './words';

// What is typed stays as it is: «100.5» must not silently turn into 1005
export const cleanSum = (typed: string) => typed.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 10);
const shown = (v: string) => (/^\d+$/.test(v) ? som(+v) : v);

export function PaySheet({ c, today, amount, saving, error, onAmount, onSubmit, onOpen, onClose }: {
  c: ClientInstallment; today: Date; amount: string; saving: boolean; error: string | null;
  onAmount: (v: string) => void; onSubmit: (e: React.FormEvent) => void; onOpen?: () => void; onClose: () => void;
}) {
  const s = contractStatus(c, today), owed = owedNow(c, today), first = c.payments.find((p) => p.status === 'pending')?.amount ?? 0;
  const v = parseFloat(amount) || 0, over = v > c.totalRemaining;
  const quick: [string, number][] = [];
  const add = (t: string, sum: number) => { if (sum > 0 && sum <= c.totalRemaining && !quick.some((q) => q[1] === sum)) quick.push([t, sum]); };
  if (owed !== c.totalRemaining) {
    if (s.overdueCount > 1) add(todayToo(c, today) ? 'Просрочка и сегодня' : 'Вся просрочка', owed);
    add(s.overdueCount > 1 ? 'Один платёж' : 'По графику', s.overdueCount > 1 ? first : owed);
  }
  add('Весь остаток', c.totalRemaining);
  const round = [5000, 15000].filter((n) => n < c.totalRemaining && !quick.some((q) => q[1] === n));

  // The same rules that will write it: what the schedule becomes after this sum
  const after = !over && v > 0 ? applyPayment(c, v, '', today) : null;
  const then = after && contractStatus(after, today);
  return (
    <Sheet label={`Приём платежа, ${fullName(c)}`} onClose={onClose} locked={saving}>
      <form onSubmit={onSubmit} id="pay_form">
        <header>
          <div><h2>{fullName(c)}</h2><p className="mut">{c.phoneModel}, {s.overdueCount > 1 ? <>просрочено {pays(s.overdueCount)}</> : <>платёж {Math.min(paidCount(c) + 1, c.payments.length)} из {c.payments.length}</>}</p></div>
          <Mini c={c} today={today} size={1.7} pay />
          <button type="button" className="icb" id="btn_pay_close" onClick={onClose} disabled={saving} aria-label="Закрыть"><Ic n="close" /></button>
        </header>
        <label htmlFor="field_amount">Сумма платежа, сом</label>
        <input id="field_amount" className="am" inputMode="numeric" autoComplete="off" placeholder="Введите сумму" value={shown(amount)}
          onChange={(e) => onAmount(cleanSum(e.target.value))} onFocus={(e) => e.target.select()} readOnly={saving} aria-describedby="pay_after" />
        <div className="seg">
          {quick.map(([t, sum]) => <button type="button" key={t} aria-pressed={v === sum} disabled={saving} onClick={() => onAmount(String(sum))}>{t} <b>{som(sum)}</b></button>)}
        </div>
        {round.length > 0 && <div className="seg low">
          {round.map((n) => <button type="button" key={n} aria-pressed={v === n} disabled={saving} onClick={() => onAmount(String(n))}><b>{som(n)} сом</b></button>)}
        </div>}
        <div id="pay_after" aria-live="polite">
          {over ? <Note>Это больше остатка. Остаток {som(c.totalRemaining)} сом.</Note> : after && then && (
            <dl>
              <div><dt>Останется после платежа</dt><dd>{som(after.totalRemaining)} сом</dd></div>
              {after.totalRemaining === 0 ? <div><dt>Рассрочка</dt><dd>закроется</dd></div>
                : then.overdueSum > 0 ? <div><dt>Останется просрочки</dt><dd>{som(then.overdueSum)} сом</dd></div>
                  : v < owed ? <div><dt>Доплатить за этот месяц</dt><dd>{som(owed - v)} сом</dd></div>
                    : then.next && <div><dt>Следующий платёж</dt><dd>{dateY(parseDot(then.next.date), today)}</dd></div>}
            </dl>
          )}
        </div>
        <div role="alert">{error && <Note id="payment_error">{error}</Note>}</div>
        <button type="submit" className="btn xl" id="btn_apply_payment" disabled={!v || over} aria-disabled={saving}>
          {saving ? <><span className="spin" />Записываем {som(v)} сом</> : v ? `Принять ${som(v)} сом` : 'Введите сумму'}
        </button>
        {onOpen && <button type="button" className="lnk mid" id="btn_open_contract" onClick={onOpen} disabled={saving}>Открыть договор</button>}
      </form>
    </Sheet>
  );
}
