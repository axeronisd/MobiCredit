import React, { useEffect, useRef, useState } from 'react';
import { FEEDBACK_MAX, type Feedback } from '../notes';
import { daysBetween } from '../plan';
import { Page, WidePage } from './Shell';
import { Ic, Note, Sheet, SheetHead } from './parts';
import { count, dateY, NB, shortDate, som, time } from './words';

type Kind = Feedback['kind'];
const KIND: Record<Kind, [string, string, string]> = {
  idea: ['Предложить улучшение', 'Предложение', 'Чего не хватает и зачем это вам'],
  problem: ['Сообщить о проблеме', 'Проблема', 'Что вы нажали и что увидели на экране'],
};
const room = (t: string) => (t.length >= FEEDBACK_MAX ? `Поместилось ${som(FEEDBACK_MAX)} знаков, больше нельзя` : t.length >= 800 ? `Осталось ${count(FEEDBACK_MAX - t.length, 'знак', 'знака', 'знаков')}` : '');

// `text` lives outside: a closed window or a refusal must not lose what was typed
export function FeedbackSheet({ kind, text, off, onText, onSend, onClose }: {
  kind: Kind; text: string; off: boolean; onText: (t: string) => void; onSend: (t: string) => Promise<boolean>; onClose: () => void;
}) {
  const [title, , hint] = KIND[kind], done = useRef<HTMLHeadingElement>(null);
  const [state, setState] = useState<'' | 'busy' | 'off' | 'full' | 'sent'>(''), [error, setError] = useState('');
  useEffect(() => { if (state === 'sent') done.current?.focus(); }, [state]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) { setError('Напишите хотя бы пару слов'); document.getElementById('feedback_text')?.focus(); return; }
    if (off) return setState('off');
    setState('busy');
    try {
      if (!await onSend(text.trim())) return setState('full');
      onText('');
      setState('sent');
    } catch (err) {
      console.error('Feedback not sent', err);
      setState('off');
    }
  };
  if (state === 'sent') {
    return (
      <Sheet key="sent" label="Спасибо" className="form" onClose={onClose}>
        <div className="ty" id="feedback_sent">
          <span className="ok lg2" aria-hidden="true"><Ic n="check" /></span>
          <h2 tabIndex={-1} ref={done}>Спасибо, что помогаете улучшить сервис</h2>
          <p>Сообщение прочитает администратор MobileCredit.</p>
          <button type="button" className="btn xl" id="btn_feedback_done" onClick={onClose}>Готово</button>
        </div>
      </Sheet>
    );
  }
  const note = error ? 'feedback_error' : 'feedback_room';
  return (
    <Sheet key="form" label={title} className="form" onClose={onClose} locked={state === 'busy'}>
      <SheetHead title={title} onClose={onClose} locked={state === 'busy'} />
      <form onSubmit={send} noValidate>
        <div className="f">
          <label htmlFor="feedback_text" className="sr">{hint}</label>
          <textarea id="feedback_text" data-first rows={6} maxLength={FEEDBACK_MAX} placeholder={hint} value={text} readOnly={state === 'busy'} aria-invalid={error ? true : undefined} aria-describedby={note}
            onChange={(e) => { onText(e.target.value); setError(''); }} />
          <p className="hint" id="feedback_room" aria-live="polite">{room(text) || 'Имена и телефоны клиентов писать не нужно.'}</p>
          {error && <p className="er" id="feedback_error"><Ic n="warn" s={18} /><span>{error}</span></p>}
        </div>
        <div role="alert">
          {state === 'off' && <Note icon="off"><b>Не отправлено</b><br />Нет связи с сервером. Текст сохранён, повторите, когда связь появится.</Note>}
          {state === 'full' && <Note><b>Не отправлено</b><br />Сегодня вы отправили уже десять сообщений, больше за день нельзя. Текст сохранён, отправьте его завтра.</Note>}
        </div>
        <button type="submit" className="btn xl" id="btn_feedback_send" disabled={state === 'busy'}>{state === 'busy' ? 'Отправляем…' : state === 'off' || state === 'full' ? 'Повторить' : 'Отправить'}</button>
      </form>
    </Sheet>
  );
}

const LONG = 260;
function Item({ x, shop, today, onRead }: { x: Feedback; shop: string; today: Date; onRead: () => void }) {
  const [whole, setWhole] = useState(false), at = new Date(x.at), ago = daysBetween(at, today), cut = x.text.length > LONG && !whole;
  return (
    <li className={x.readAt ? 'read' : ''}>
      <p className="fh"><b>{KIND[x.kind]?.[1] ?? 'Сообщение'}</b><span>{shop}{x.login !== shop && `, ${x.login}`}</span><time dateTime={x.at}>{ago === 0 ? 'сегодня' : ago === 1 ? 'вчера' : ago < 300 ? shortDate(at) : dateY(at, today)}, {time(at)}</time></p>
      <p className="ft">{cut ? `${x.text.slice(0, LONG).replace(/\s\S*$/, '')}…` : x.text}</p>
      {(cut || !x.readAt) && (
        <div className="la">
          {!x.readAt && <button type="button" className="lnk" data-read={x.id} onClick={onRead}><Ic n="check" s={20} />Отметить прочитанным</button>}
          {cut && <button type="button" className="lnk" onClick={() => setWhole(true)}>Весь текст</button>}
        </div>
      )}
    </li>
  );
}

export function FeedbackList({ list, shopOf, today, wide, onRead, onBack }: {
  list: Feedback[]; shopOf: (tenantId: string) => string; today: Date; wide: boolean; onRead: (x: Feedback) => Promise<boolean>; onBack: () => void;
}) {
  const sorted = [...list].sort((a, b) => b.at.localeCompare(a.at)), fresh = sorted.filter((x) => !x.readAt), old = sorted.filter((x) => x.readAt);
  // The button goes away together with the mark, so the focus goes to the next one
  const read = async (x: Feedback) => { if (await onRead(x)) setTimeout(() => (document.querySelector<HTMLElement>('[data-read]') ?? document.getElementById('feedback_none'))?.focus(), 60); };
  const group = (title: string, a: Feedback[]) => a.length > 0 && (
    <section className="grp"><header><h2>{title}</h2><span>{a.length}</span></header><ul className="fbs">{a.map((x) => <Item key={x.id} x={x} shop={shopOf(x.tenantId)} today={today} onRead={() => read(x)} />)}</ul></section>
  );
  const body = list.length
    ? <div className="col">{fresh.length ? group('Новые', fresh) : <p className="mut none" id="feedback_none" tabIndex={-1}>Новых отзывов нет, всё прочитано.</p>}{group('Прочитанные', old)}</div>
    : <div className="nob"><h2>Отзывов пока нет</h2><p>Здесь появится всё, что магазины и кассиры напишут из{NB}«Помощи».</p></div>;
  return wide ? <WidePage title="Отзывы" id="feedback_view">{body}</WidePage> : <Page title="Отзывы" id="feedback_view" onBack={onBack}>{body}</Page>;
}
