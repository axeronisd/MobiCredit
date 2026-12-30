// Once after the release: what is new, and for the owner of a shop the terms. Put off, the terms come back alone.
import React, { useState } from 'react';
import { DOCS, EDITION, RELEASE } from '../legal';
import { SITE } from '../move';
import { draw } from '../stack';
import { Ic, Mark, Note, Sheet, StackView, useLate, type IconName } from './parts';
import './news.css';

export interface NewsProps {
  kind: 'news' | 'terms';
  role: 'manager' | 'cashier' | 'viewer';
  wide: boolean;
  marks: boolean; // reminders and promises are kept
  mail: boolean; // this owner may add an email to sign in with, and has not yet
  free: boolean; // the shop is free forever
  asks: boolean; // the terms are here and this shop has not accepted them
  onAccept: () => Promise<void>;
  onClose: () => void;
}

type Item = [IconName, string, string];
const PILE = draw({ W: 62, ratio: 1.9, screen: true, gap: 11, layers: (['paid', 'paid', 'due', 'wait'] as const).map((state) => ({ state, h: 9 })) });

export function News(p: NewsProps) {
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState(false), late = useLate();
  const accept = late(async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try { await p.onAccept(); } catch (e) { console.error('Terms not accepted', e); setFailed(true); setBusy(false); }
  });

  const news = p.kind === 'news', free = p.free ? 'Для вас сервис остаётся бесплатным навсегда.' : '';
  const card: Item = ['people', 'Карточка клиента', `Все договоры${p.marks ? ', напоминания и обещания' : ' человека вместе'}. Нажмите на имя в договоре.`];
  const sums: Item = ['trend', 'Аналитика', 'Теперь это первый экран: остаток долга, просрочка, маржа и что придёт дальше.'], check: Item = ['chat', 'Чек в WhatsApp', 'Кнопка появится сразу после платежа.'];
  const word: Item = ['cal', 'Обещания', 'Запишите день, когда клиент обещал заплатить.'], find: Item = ['search', 'Поиск по номеру', 'Находит, даже если номер записан без 0 или без 996.'];
  const mail: Item = ['mail', 'Почта для входа', `Добавьте её в разделе «${p.wide ? 'Сотрудники' : 'Ещё'}», чтобы самому вернуть забытый пароль.`];
  const items = p.role === 'manager' ? [card, sums, p.mail ? mail : check] : p.role === 'cashier' ? [card, check, p.marks ? word : find] : [card, sums, find];
  const link = (href: string, text: string) => <a href={href} target="_blank" rel="noreferrer">{text}</a>;

  return (
    <Sheet label={news ? 'MobiCredit теперь MobileCredit' : 'Условия и политика данных'} className={p.asks ? 'news two' : 'news'} onClose={late(p.onClose)} locked={busy}>
      <div className="blue top5">
        <Mark s={26} /><StackView d={PILE} />
        <h2 tabIndex={-1} data-first>{news ? <>MobiCredit теперь<br />MobileCredit</> : <>Условия<br />и политика данных</>}</h2>
        <p>{!news ? EDITION > RELEASE ? <>Новое: в договор можно вписать адрес, работу, поручителя и номера близких. Эти строки откроются, когда примете. {free}</> : <>Прочитайте, когда будет удобно. {free}</> : p.role === 'manager' ? <>Договоры, платежи и сотрудники на месте. Логин и пароль прежние. {free}</> : <>Договоры и платежи на месте.<br />Логин и пароль прежние.</>}</p>
        {news && <p id="new_address">Новый адрес: <b>{SITE}</b>, сохраните его</p>}
      </div>
      {news && <ul>{items.map(([icon, title, about]) => <li key={title}><span><Ic n={icon} /></span><div><b>{title}</b><small>{about}</small></div></li>)}</ul>}
      <div className="go">
        {p.asks && DOCS ? (
          <>
            <p className="law">{news ? <>Появились {link(DOCS.terms, 'условия')} и {link(DOCS.privacy, 'политика данных')}. Принять можно и позже.</> : <>Прочитать {link(DOCS.terms, 'условия')} и {link(DOCS.privacy, 'политику данных')}.</>}</p>
            <div role="alert">{failed && <Note><b>Не записалось</b><br />Проверьте интернет и нажмите ещё раз.</Note>}</div>
            <button type="button" className="btn xl" id="btn_accept_terms" onClick={accept} disabled={busy}>{busy ? 'Записываем…' : 'Принимаю условия'}</button>
            <button type="button" className="lnk" id="btn_news_later" onClick={late(p.onClose)} disabled={busy}>Позже</button>
          </>
        ) : <button type="button" className="btn xl" id="btn_news_ok" onClick={late(p.onClose)}>Понятно</button>}
      </div>
    </Sheet>
  );
}
