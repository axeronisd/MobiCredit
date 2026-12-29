// The first days of a new shop: three things to do. Each goes out when it is really done, not when it was pressed.
import React, { useState } from 'react';
import type { ClientInstallment } from '../types';
import { layersOf, owedNow, paidCount } from '../plan';
import { day, type Term } from '../term';
import { fullName } from './Contract';
import { Ic, Mark, Mini, Notes, OkDot, Sheet, SheetHead, StackView, type IconName } from './parts';
import { Labels, Pile, type Part } from './pile';
import { WidePage } from './Shell';
import { draw } from '../stack';
import { longDate, NB, shortDate, som, WEEKDAY } from './words';
import './welcome.css';

export interface WelcomeProps {
  wide: boolean;
  shop: string;
  today: Date;
  term: Term;
  price?: number; // a month, when the server has named it
  clients: ClientInstallment[];
  cashier?: string;
  hidden: boolean; // "Остальное потом" was pressed: only the first contracts are left
  onHide: () => void;
  onNew: () => void;
  onStaff: () => void;
  onPerson: (c: ClientInstallment) => void;
}

// shortcut: only this device knows about its icon, keep it in the shop's record if it has to be the same everywhere
const ICON = 'mc-icon';
const opened = () => matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const nextOf = (c: ClientInstallment, today: Date) => layersOf(c, today).find((x) => x.state !== 'paid')?.date;

export function Welcome(p: WelcomeProps) {
  const { wide, today, term, clients } = p;
  const [icon, setIcon] = useState(() => opened() || !!localStorage.getItem(ICON)), [how, setHow] = useState(false);
  const steps: { id: string; icon: IconName; title: string; about: string; short: string; done: React.ReactNode; go: () => void }[] = [
    { id: 'btn_step_contract', icon: 'plus', title: 'Оформить первую рассрочку', about: 'График посчитается сам', short: 'Рассрочка', done: clients.length > 0 && 'Первая рассрочка оформлена', go: p.onNew },
    { id: 'btn_step_cashier', icon: 'staff', title: 'Добавить кассира', about: 'Будет принимать платежи', short: 'Кассир', done: p.cashier && `Кассир добавлен: ${p.cashier}`, go: p.onStaff },
    { id: 'btn_step_icon', icon: 'home', title: 'Поставить иконку на телефон', about: 'Сайт откроется как приложение', short: 'Иконка', done: icon && 'Иконка на телефоне', go: () => setHow(true) },
  ];
  const now = steps.findIndex((x) => !x.done), n = steps.filter((x) => x.done).length, all = now < 0;
  // What is done goes to the bottom, in whatever order it was done
  const pile: Part[] = [...steps].sort((a, b) => +!a.done - +!b.done).map((x) => ({ n: 1, h: 17, state: x.done ? 'paid' : 'wait', title: x.short, about: x.done ? 'готово' : 'ещё нет' }));
  const till = day(term.until, today), words = all ? ['Всё', 'готово'] : ['Магазин', 'открыт'];

  const list = !p.hidden && (
    <>
      <ol className="ste" id="first_steps">{steps.map((x, i) => (
        <li key={x.id} className={x.done ? 'did' : undefined}>
          {x.done ? <><OkDot /><span>{x.done}</span></> : (
            <button type="button" id={x.id} className={i === now ? 'nowb' : undefined} onClick={x.go}><Ic n={x.icon} /><span><b>{x.title}</b><small>{x.about}</small></span><Ic n="next" s={20} /></button>
          )}
        </li>
      ))}</ol>
      {n > 0 && <button type="button" className="lnk mid" id="btn_hide_steps" onClick={p.onHide}>{all ? 'Убрать шаги' : 'Остальное потом'}</button>}
    </>
  );
  const title = clients.length === 1 ? 'Первый договор' : 'Договоры';
  const contracts = clients.length > 0 && (
    <section className="grp" id="first_contracts">
      {!(wide && p.hidden) && <header><h2>{title}</h2></header>}
      <ul>{clients.map((c) => {
        const next = nextOf(c, today);
        return (
          <li key={c.id}><button type="button" className="row" id={`client_card_${c.id}`} onClick={() => p.onPerson(c)}>
            <Mini c={c} today={today} size={1.12} />
            <span className="who"><b>{fullName(c)}</b><small>{next ? `${paidCount(c) ? 'следующий' : 'первый'} платёж ${shortDate(next)}` : 'рассрочка закрыта'}</small></span>
            {next && <span className="amt">{som(owedNow(c, today))}</span>}
          </button></li>
        );
      })}</ul>
    </section>
  );
  const sheet = how && (
    <Sheet label="Иконка на телефоне" className="form" onClose={() => setHow(false)}>
      <SheetHead title="Иконка на телефоне" onClose={() => setHow(false)} />
      <h3>iPhone, Safari</h3>
      <ol className="stp"><li><i>1</i><span>Нажмите «Поделиться»</span></li><li><i>2</i><span>«На экран Домой», затем «Добавить»</span></li></ol>
      <h3>Android, Chrome</h3>
      <ol className="stp"><li><i>1</i><span>Нажмите три точки <Ic n="dots" s={20} /> вверху справа</span></li><li><i>2</i><span>«Добавить на главный экран»</span></li></ol>
      {wide && <p className="mut sm">Сделать это нужно на самом телефоне: откройте там {location.host}.</p>}
      <button type="button" className="btn xl" id="btn_icon_done" onClick={() => { localStorage.setItem(ICON, '1'); setIcon(true); setHow(false); }}>Иконка стоит</button>
    </Sheet>
  );

  if (wide) {
    return (
      <>
        <WidePage title={p.hidden ? title : all ? 'Всё готово' : 'С чего начать'} id="clients_list"><div className="col wc">{list}{contracts}</div></WidePage>
        <aside className="mc sl" aria-label="Магазин">
          <div className="slab blue rsl ash" style={{ '--lit': (n / 3).toFixed(2) } as React.CSSProperties}>
            <p className="lab">{p.shop}</p>
            <p className="big dt">{words.join(' ')}</p>
            <Labels parts={pile} span={300} most={70} />
            <dl>
              {term.kind === 'free' ? <div><dt>Подписка</dt><dd>бесплатно навсегда</dd></div> : <div><dt>{term.kind === 'trial' ? 'Бесплатно до' : 'Открыт до'}</dt><dd>{till}</dd></div>}
              {term.kind === 'trial' && p.price && <div><dt>Потом</dt><dd>{som(p.price)} сом в месяц</dd></div>}
            </dl>
          </div>
        </aside>
        {sheet}
      </>
    );
  }
  const near = p.hidden && clients.flatMap((c) => nextOf(c, today) ?? []).sort((a, b) => +a - +b)[0];
  return (
    <div className="mc phone">
      <header className="top"><Mark s={32} /><p><b>{p.shop}</b><small>{WEEKDAY[today.getDay()]}, {longDate(today)}</small></p></header>
      <main id="clients_list">
        <Notes />
        {p.hidden ? (
          <section className="blue day" style={{ '--lit': 0.2 } as React.CSSProperties} aria-label="Сегодня">
            <h1 className="lab">Осталось собрать сегодня</h1><p className="big">0<i> сом</i></p>
            <p className="pale">{near ? <>Ближайший платёж{NB}{shortDate(near)}</> : 'Все рассрочки закрыты'}</p>
            <Pile parts={[{ n: Math.min(24, clients[0].payments.length), state: 'wait' }]} W={58} all={88} />
          </section>
        ) : (
          <section className="blue day wel" style={{ '--lit': (n / 3).toFixed(2) } as React.CSSProperties}>
            <h1>{words[0]}<br />{words[1]}</h1>
            <p className="pale">{term.kind === 'free' ? 'Бесплатно навсегда' : `${term.kind === 'trial' ? 'Бесплатно' : 'Открыт'} до ${till}`}</p>
            <StackView d={draw({ W: 58, ratio: 1.95, gap: 15, screen: true, layers: pile.map((x) => ({ state: x.state, h: 17 })) })} />
            <p className="shelf">{n ? <><OkDot /><span>Сделано <b>{n} из 3</b></span></> : <span>Три шага для начала</span>}</p>
          </section>
        )}
        {list}{contracts}
      </main>
      {sheet}
    </div>
  );
}
