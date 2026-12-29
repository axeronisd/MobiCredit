import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { ClientInstallment, PaymentLogEntry } from '../types';
import { contractStatus, contractTotal, parseDot } from '../report';
import { lastUndoable, phonesOf, reminderText, waNumber } from '../contract';
import { lastReceipt } from '../notes';
import { draw, tower } from '../stack';
import { daysBetween, foldRows, layersOf, owedNow, paidBeforeLog, paidCount, todayToo, type Layer, type LayerState } from '../plan';
import { BlueTop, Ic, Note, Notes, OkDot, StackView } from './parts';
import { Marks, ReceiptButton, useContact, waPhones } from './Remind';
import { count, dateY, daysWord, deals, farYear, fullName, NB, pays, shortDate, som, telLink, time, waLink } from './words';

const lateWord = (n: number) => (n > 99 ? `${Math.floor(n / 30)}${NB}мес.` : daysWord(n));
const PACK: Record<LayerState, (n: number) => string> = {
  paid: (n) => `оплачено ${pays(n)}`, late: (n) => `просрочено ${pays(n)}`, due: (n) => pays(n), wait: (n) => `ещё ${pays(n)}`,
};

// Schedule and the phone cut into layers, one thing: each row stands against its layer, the first month is at the bottom.
// `fresh`: the contract is only being written, no month stands out yet.
export function Plan({ c, today, fresh }: { c: ClientInstallment; today: Date; fresh?: boolean }) {
  const [opened, setOpened] = useState<ReadonlySet<LayerState>>(new Set());
  const list = useMemo(() => layersOf(c, today).map((x) => (fresh && x.state !== 'late' ? { ...x, state: 'wait' as const } : x)), [c, today.toDateString()]);
  const rows = foldRows(list, opened);
  const n = list.length, some = opened.size > 0;
  const { d, at, pitch } = useMemo(() => {
    const h = n > 6 ? Math.max(2.5, 60 / n) : 12;
    // Above 24 months a pack is drawn with fewer layers, otherwise it leaves no room for the rows
    const drawn = (r: Layer[]) => (n > 24 && r.length > 4 ? r.slice(0, Math.max(4, Math.round((r.length * 24) / n))) : r);
    const shown = rows.map(drawn);
    const span = some ? Math.max(196, (rows.length - 1) * 28 + shown.flat().length * (h + 1) + 9) : 196;
    return tower(shown.map((r) => r.map((x) => ({ state: x.state, h }))), { W: 68, span, lift: 9, tight: n > 12 ? 0.6 : 1, most: some ? 99 : 28 });
  }, [list, opened]);
  if (!n) return null;

  const word = (x: Layer) => {
    const away = daysBetween(today, x.date);
    if (x.state === 'late') return lateWord(-away);
    if (x.state === 'due') return away === 0 ? 'сегодня' : away === 1 ? 'завтра' : away < 7 ? 'скоро' : 'ждём';
    const said = x.state === 'paid' ? 'оплачено' : 'ждём', y = farYear(x.date, today);
    return y ? <><span className="sr">{said}</span>{y}{NB}год</> : said;
  };
  const late = list.filter((x) => x.state === 'late').length;
  return (
    <>
      <ol className={late > 1 ? 'plan lates' : 'plan'} reversed style={{ height: Math.round(d.h), '--p': `${pitch.toFixed(1)}px` } as React.CSSProperties}>
        {rows.map((r, i) => {
          const x = r[0], top = { top: `${at[i].toFixed(2)}%` };
          return r.length > 1 ? (
            <li key={x.i} className={`pk ${x.state}`} style={top}>
              <button type="button" aria-expanded={false} onClick={() => setOpened(new Set([...opened, x.state]))}>
                <span>{PACK[x.state](r.length)}{x.state === 'wait' && <small>до {dateY(r[r.length - 1].date, today)}</small>}</span><Ic n="down" s={16} />
              </button>
            </li>
          ) : (
            <li key={x.i} className={x.state} style={top}>
              <span className="d">{shortDate(x.date)}</span><span className="s">{word(x)}</span><span className="m">{som(x.sum)}</span>
            </li>
          );
        }).reverse()}
      </ol>
      <StackView d={d} />
      {some && <button type="button" className="lnk shut" aria-expanded onClick={() => setOpened(new Set())}>Свернуть график</button>}
    </>
  );
}

const litOf = (c: ClientInstallment) => ({ '--lit': (paidCount(c) / Math.max(1, c.payments.length)).toFixed(2) }) as React.CSSProperties;

export function ContractObject({ c, today, signedOn, shop, slab, menu }: {
  c: ClientInstallment; today: Date; signedOn: Date; shop?: string; slab?: boolean; menu?: React.ReactNode;
}) {
  const { many, onClient } = useContact();
  const H = slab ? 'h2' : 'h1', late = contractStatus(c, today).overdueCount, n = c.payments.length, more = many(c) - 1;
  const words = fullName(c).trim().split(' '), end = words.pop(); // the arrow never goes to a line of its own
  return (
    <div className={slab ? 'contract' : 'contract blue'} style={litOf(c)}>
      <div className="ttl"><H><button type="button" id="btn_client" aria-label={`${fullName(c)}, карточка клиента`} onClick={() => onClient(c)}>{words.map((w) => `${w} `)}<span className={end!.length < 15 ? 'lw' : ''}>{end}<Ic n="next" s={20} /></span></button></H>{menu}</div>
      <p className="pale">{c.phoneModel}, договор от{NB}{dateY(signedOn, today)}{shop && <>, магазин {shop}</>}</p>
      {more > 0 && <button type="button" className="lnk oth" id="btn_more_contracts" onClick={() => onClient(c)}>Ещё {deals(more)}</button>}
      <p className="lab">Осталось</p>
      <p className={`big ${c.totalRemaining >= 1e5 ? 'six' : ''}`}>{som(c.totalRemaining)} <i>из{NB}{som(contractTotal(c))}{NB}сом</i></p>
      <div className="sch">
        <p className="prog">{c.totalRemaining === 0 ? <b>Рассрочка закрыта</b> : late > 1 ? <>Просрочено <b>{pays(late)}</b></> : <>Оплачено <b>{paidCount(c)} из {n}</b></>}</p>
        <Plan key={c.id} c={c} today={today} />
      </div>
      {n > 1 && <p className="pale way">Первый платёж внизу</p>}
    </div>
  );
}

function History({ c, today, canPay, onUndo }: { c: ClientInstallment; today: Date; canPay: boolean; onUndo: (id: string) => void }) {
  const [all, setAll] = useState(false);
  const log = [...(c.paymentLog ?? [])].reverse(), before = paidBeforeLog(c), undoable = canPay && lastUndoable(c)?.id, receipt = canPay && lastReceipt(c);
  const when = (iso: string) => { const at = new Date(iso); return `${dateY(at, today)}, ${time(at)}`; };
  if (!log.length && !before) return <p className="mut none">Платежей ещё не было.</p>;
  return (
    <>
      <ul className="hist" id="payment_history">
        {(all || log.length <= 4 ? log : log.slice(0, 3)).map((e) => (
          <li key={e.id} className={e.cancelledAt ? 'gone' : ''}>
            <span>{when(e.at)}<small>{e.by}{e.cancelledAt && <>, отменил {e.cancelledBy} {when(e.cancelledAt)}</>}</small></span>
            {e.cancelledAt ? <b><span className="sr">отменён </span><s>{som(e.amount)}</s></b> : <b>{som(e.amount)}</b>}
            {(undoable === e.id || (receipt && receipt.id === e.id && waPhones(c).length > 0)) && (
              <div className="la">
                {receipt && receipt.id === e.id && <ReceiptButton c={c} entry={e} />}
                {undoable === e.id && <button type="button" className="lnk" id="btn_undo_payment" aria-label={`Отменить платёж ${som(e.amount)} сом`} onClick={() => onUndo(e.id)}>Отменить</button>}
              </div>
            )}
          </li>
        ))}
        {before > 0 && (all || log.length <= 4) && <li><span>Внесено раньше<small>без времени и кассира</small></span><b>{som(before)}</b></li>}
      </ul>
      {!all && log.length > 4 && <button type="button" className="lnk allh" aria-expanded={false} onClick={() => setAll(true)}>Показать все {log.length}</button>}
    </>
  );
}

function Details({ c, markup, shop }: { c: ClientInstallment; markup: boolean; shop?: string }) {
  return (
    <dl className="data">
      {phonesOf(c.phone).map((p, i) => (
        <div key={i} className="tel">
          <dt>Телефон</dt>
          <dd>{p}
            <span>
              <a className="icb" href={telLink(p)} aria-label={`Позвонить ${p}`}><Ic n="call" s={22} /></a>
              {waNumber(p) && <a className="icb" id={`btn_whatsapp_${i}`} href={waLink(p)} target="_blank" rel="noopener noreferrer" aria-label={`Открыть WhatsApp ${p}`}><Ic n="chat" s={22} /></a>}
            </span>
          </dd>
        </div>
      ))}
      <div><dt>Модель</dt><dd>{c.phoneModel}</dd></div>
      <div><dt>IMEI</dt><dd>{c.imei}</dd></div>
      <div><dt>ИНН, паспорт</dt><dd>{c.inn}</dd></div>
      {markup && <div><dt>Цена телефона</dt><dd>{som(c.phonePrice)} сом</dd></div>}
      {markup && <div><dt>Наценка, {som(+c.markupPercent.toFixed(2))}%</dt><dd>{som(contractTotal(c) - c.phonePrice)} сом</dd></div>}
      <div><dt>Срок</dt><dd>{count(c.payments.length, 'месяц', 'месяца', 'месяцев')}</dd></div>
      {shop && <div><dt>Магазин</dt><dd>{shop}</dd></div>}
    </dl>
  );
}

function Actions({ c, today, onPrint }: { c: ClientInstallment; today: Date; onPrint: () => void }) {
  // An old record may hold only a number WhatsApp cannot open: it can still be dialled
  const { onRemind } = useContact(), phone = waPhones(c)[0], call = phone ?? phonesOf(c.phone)[0];
  return (
    <div className="acts">
      {call && <a href={telLink(call)}><Ic n="call" s={22} /><span>Позвонить</span></a>}
      {phone && reminderText(c, today) && <button type="button" id="btn_remind" onClick={() => onRemind(c)}><Ic n="chat" s={22} /><span>Напомнить</span></button>}
      <button type="button" onClick={onPrint} id="btn_print_schedule"><Ic n="print" s={22} /><span>Печать</span></button>
    </div>
  );
}

export interface ContractProps {
  c: ClientInstallment;
  today: Date;
  signedOn: Date;
  shop?: string; // only the admin sees whose contract it is
  canPay: boolean;
  noPay?: React.ReactNode; // the shop is closed: this stands in place of the payment button
  canEdit: boolean;
  markup: boolean; // the cashier does not see the shop's earnings
  message: { bad: boolean; text: string } | null;
  onPay: () => void;
  onUndo: (id: string) => void;
  onPrint: () => void;
  onMenu: () => void;
  onBack: () => void;
}
const payLabel = (c: ClientInstallment, today: Date, late = '') => `Принять ${contractStatus(c, today).overdueCount && !todayToo(c, today) ? late : ''}${som(owedNow(c, today))} сом`;
// What the sum on the button is made of; for today's payment the schedule above already says it
function PayLine({ c, today }: { c: ClientInstallment; today: Date }) {
  const s = contractStatus(c, today), next = s.next && parseDot(s.next.date);
  const too = todayToo(c, today);
  if (too) return <p className="line">Просрочено {som(s.overdueSum)}, сегодня ещё {som(too)} сом</p>;
  if (s.firstOverdue) return <p className="line">Просрочено {som(s.overdueSum)} сом, срок был {dateY(s.firstOverdue, today)}</p>;
  return next && daysBetween(today, next) > 0 ? <p className="line">Следующий платёж {dateY(next, today)}</p> : null;
}
const Message = ({ m }: { m: ContractProps['message'] }) => (
  <div role="status">{m && (m.bad ? <Note>{m.text}</Note> : <p className="note"><OkDot /><span>{m.text}</span></p>)}</div>
);

export function ContractPhone(p: ContractProps) {
  const { c, today } = p, log = c.paymentLog?.length ?? 0;
  return (
    <div className="mc phone cardp" id="client_details_view">
      <header className="top">
        <button type="button" className="icb" id="btn_back_to_list" onClick={p.onBack} aria-label="Назад к списку"><Ic n="back" /></button>
        <p><b>Договор</b></p>
        {p.canEdit && <button type="button" className="icb" id="btn_contract_menu" onClick={p.onMenu} aria-label="Изменить или удалить договор"><Ic n="dots" /></button>}
      </header>
      <main>
        <Notes />
        <ContractObject c={c} today={today} signedOn={p.signedOn} shop={p.shop} />
        <Message m={p.message} />
        <Actions c={c} today={today} onPrint={p.onPrint} />
        <Marks list={[c]} />
        <section className="grp"><header><h2>История</h2>{log > 0 && <span>{pays(log)}</span>}</header><History key={c.id} c={c} today={today} canPay={p.canPay} onUndo={p.onUndo} /></section>
        <section className="grp"><header><h2>Данные</h2></header><Details c={c} markup={p.markup} shop={p.shop} /></section>
      </main>
      {p.noPay && c.totalRemaining > 0 ? <div className="stick no4">{p.noPay}</div> : p.canPay && c.totalRemaining > 0 && <div className="stick"><PayLine c={c} today={today} /><button type="button" className="btn xl" id="btn_take_payment" onClick={p.onPay}>{payLabel(c, today, 'просрочку ')}</button></div>}
    </div>
  );
}

export function ContractSlab(p: ContractProps) {
  const { c, today } = p;
  return (
    <div className="slab blue" id="client_details_view" style={litOf(c)}>
      <ContractObject slab c={c} today={today} signedOn={p.signedOn} shop={p.shop}
        menu={p.canEdit && <button type="button" className="icb" id="btn_contract_menu" onClick={p.onMenu} aria-label="Изменить или удалить договор"><Ic n="dots" /></button>} />
      <Message m={p.message} />
      {p.noPay && c.totalRemaining > 0 ? <div className="pay no4">{p.noPay}</div> : p.canPay && c.totalRemaining > 0 && <div className="pay"><PayLine c={c} today={today} /><button type="button" className="btn white xl" id="btn_take_payment" onClick={p.onPay}>{payLabel(c, today)}</button></div>}
      <Actions c={c} today={today} onPrint={p.onPrint} />
      <Marks list={[c]} />
      <section className="old"><h3>История</h3><History key={c.id} c={c} today={today} canPay={p.canPay} onUndo={p.onUndo} /></section>
      <section className="old"><h3>Данные</h3><Details c={c} markup={p.markup} shop={p.shop} /></section>
    </div>
  );
}

// The payment is written: the layer has just become solid.
export function Accepted({ c, entry, earlier, today, slab, onBack, onUndo }: {
  c: ClientInstallment; entry: PaymentLogEntry; earlier: boolean; today: Date; slab?: boolean; onBack: () => void; onUndo?: () => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus({ preventScroll: true }); }, [entry.id]);
  const s = contractStatus(c, today), rows = layersOf(c, today), before = { ...c, ...entry.before }, asked = owedNow(before, today);
  const last = rows.filter((x) => x.state === 'paid').length - 1, h = Math.min(14, 90 / rows.length);
  const d = draw({ W: slab ? 92 : 112, steps: 12, gap: h, screen: true, layers: rows.map((x, i) => ({ state: x.state === 'due' ? 'wait' : x.state + (i === last ? ' last' : ''), h })) });
  const body = (
    <>
      <div className="fin now" id="payment_accepted">
        <span className="flash" /><StackView d={d} /><OkDot lg />
        <h1 tabIndex={-1} ref={title}>{earlier ? 'Уже записано' : 'Принято'} {som(entry.amount)}{NB}сом</h1>
        <p className="pale">{fullName(c)}, {c.phoneModel}</p>
        {earlier && <p className="line">Платёж был записан с{NB}прошлого нажатия, второй раз не{NB}списан.</p>}
        <dl>
          <div><dt>{c.totalRemaining ? 'Осталось' : 'Договор'}</dt><dd>{c.totalRemaining ? `${som(c.totalRemaining)} сом` : 'закрыт'}</dd></div>
          {c.totalRemaining > 0 && (s.overdueSum > 0
            ? <div><dt>Останется просрочки</dt><dd>{som(s.overdueSum)} сом</dd></div>
            : entry.amount < asked
              ? <div><dt>Доплатить за этот месяц</dt><dd>{som(asked - entry.amount)} сом</dd></div>
              : s.next && <div><dt>Следующий платёж</dt><dd>{dateY(rows.find((x) => x.state !== 'paid')!.date, today)}</dd></div>)}
        </dl>
      </div>
      <div className="after">
        <button type="button" className="btn xl white" id="btn_done_back" onClick={onBack}>{slab ? 'К договору' : 'К списку'}</button>
        <ReceiptButton c={c} entry={entry} big />
        {onUndo && <button type="button" className="lnk" id="btn_undo_payment" onClick={onUndo}>Отменить платёж</button>}
      </div>
    </>
  );
  return slab
    ? <div className="slab blue acc" style={litOf(c)}>{body}</div>
    : <main className="mc phone blue donep" style={litOf(c)}><BlueTop />{body}</main>;
}
