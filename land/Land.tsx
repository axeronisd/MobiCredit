// The page for those who are here for the first time: what this is, what it costs, how to begin.
// It is drawn once, when the site is built (land/build.ts). Numbers marked with data-now are corrected by the answer of the server (src/land.ts).
import React from 'react';
import { Ic, Mark, type IconName } from '../src/ui/parts';

const NB = '\u00a0';
// "/?in" and "/?new" open the same site at the sign-in and at a new shop, also while the program is still on its way
const Create = ({ white }: { white?: boolean }) => <a className={`btn xl only ${white ? 'white' : ''}`} href="/?new">Создать магазин</a>;
const Free = () => <p className="free"><b data-now="days">30{NB}дней</b> бесплатно, карта не нужна</p>;

const SCREENS: [img: string, h: number, alt: string, title: string, about: string][] = [
  ['remind', 757, 'Готовый текст напоминания и кнопка «Открыть WhatsApp»', 'Напоминание уже написано', 'Имя, сумма, дата и остаток стоят в тексте. Вам остаётся открыть WhatsApp и отправить.'],
  ['paper', 1225, 'Договор: телефон, IMEI, остаток и график платежей', 'Договор как на бумаге', `Покупатель, телефон с IMEI, взнос, график, поручитель. Есть печать с местом для подписей.`],
  ['earned', 844, 'Сколько заработано и сколько денег принято по месяцам', 'Видно, сколько вы заработали', `Долг, маржа, принятые деньги и сколько ещё придёт. За неделю, месяц или всё время.`],
];
const FACTS: [IconName, string, string][] = [
  ['staff', 'Кассиру отдельный вход', 'Принимает платежи, договоры не меняет.'],
  ['check', 'Платёж не запишется дважды', 'Даже если связь пропала посередине.'],
  ['file', 'Всё скачивается в Excel', 'Договоры, должники, график, платежи.'],
  ['phone', 'Телефон и компьютер', 'Устанавливать ничего не надо.'],
];

export interface LandProps { docs: boolean; phone: string } // the terms are on the site; WhatsApp of the service, digits
export const Land = ({ docs, phone }: LandProps) => (
  <div className="mc" id="land">
    <header className="lbar"><div><Mark s={28} /><b>MobileCredit</b><a className="btn line" href="/?in">Войти</a></div></header>
    <main>
      <section className="blue lhero">
        <div className="lin">
          <div className="lsay">
            <p className="pale">Для магазинов, которые продают телефоны в рассрочку</p>
            <h1>Рассрочка без{NB}тетради и калькулятора</h1>
            <p>Вы вписываете покупателя и срок. MobileCredit считает график и остаток, показывает, кто платит сегодня и кто опаздывает.</p>
            <Create white />
            <Free />
            <a className="lnk" href="/demo/">Посмотреть демо <Ic n="next" s={18} /></a>
          </div>
          <div className="lpic">
            <img className="lwide" src="land/wide.webp" width="1520" height="1113" loading="lazy" decoding="async" alt="" />
            <img className="lphone" src="land/today.webp" width="640" height="1385" fetchPriority="high" alt="Первый экран: остаток долга, просрочка, кто платит сегодня и за 7 дней" />
          </div>
        </div>
      </section>

      <section className="lin lscr" aria-label="Что умеет">
        {SCREENS.map(([img, h, alt, title, about]) => (
          <article key={img}><div><img src={`land/${img}.webp`} width="700" height={h} loading="lazy" decoding="async" alt={alt} /></div><h2>{title}</h2><p>{about}</p></article>
        ))}
      </section>
      <ul className="lin lfact">{FACTS.map(([n, t, s]) => <li key={n}><Ic n={n} /><div><b>{t}</b><p>{s}</p></div></li>)}</ul>

      <section className="lin">
        <div className="blue lprice">
          <div>
            <h2><span className="ifree">Сначала <span data-now="days">30{NB}дней</span> бесплатно</span><span className="nfree">Одна цена за весь магазин</span></h2>
            <p className="pale">Потом выбираете, как удобнее</p>
            <dl>
              <div><dt>Месяц</dt><dd data-now="month">990{NB}сом</dd></div>
              <div><dt>Год<small>на <span data-now="save">1{NB}980{NB}сом</span> меньше</small></dt><dd data-now="year">9{NB}900{NB}сом</dd></div>
            </dl>
          </div>
          <div>
            <ul>
              {['За весь магазин, со всеми сотрудниками', 'Деньги сами не списываются, каждый платёж делаете вы', 'Не подошло: в первые 14 дней после первой оплаты вернём всю сумму', 'Не продлили: договоры останутся, их можно смотреть и скачать'].map((t) => <li key={t}><Ic n="check" s={20} />{t}</li>)}
            </ul>
            <Create white />
          </div>
        </div>
      </section>

      <section className="lin lask">
        <h2>Частые вопросы</h2>
        <div>
          {([
            ['Как перенести договоры из тетради?', <>Впишите договор как новый, в графике поставьте прежние даты и одним платежом внесите то, что покупатель уже отдал: остаток станет как в тетради, а в кассе этот платёж встанет сегодняшним днём. Можно начать с новых договоров, а старые добавить потом.</>],
            ['Что будет, когда закончатся бесплатные дни?', <>Выберете месяц или год и оплатите через Финик. Если не оплатите, новые договоры и платежи закроются до оплаты, а прежние останутся: их можно смотреть, печатать и скачать.</>],
            ['Увидят ли моих покупателей другие магазины?', <>Нет, каждый магазин видит только свои договоры. Администратор сервиса может открыть их, чтобы помочь вам или найти ошибку.{docs && <> Подробнее в <a href="/privacy.html">политике данных</a>.</>}</>],
            ['Вы сами даёте телефоны в рассрочку?', <>Нет. Рассрочку даёт магазин, а MobileCredit ведёт её учёт.</>],
          ] as [string, React.ReactNode][]).map(([q, a]) => <details key={q}><summary>{q}<Ic n="down" s={18} /></summary><p>{a}</p></details>)}
        </div>
      </section>

      <section className="lin lend">
        <h2>Начните с одного договора</h2>
        <p className="mut">Впишите сегодняшнюю рассрочку и посмотрите, как всё посчитается.</p>
        <Create /><Free />
      </section>
    </main>
    <footer className="lin lfoot">
      <a href="/?in">Войти</a><a href="/demo/">Демо</a><a href="/?help">Как пользоваться</a>
      {docs && <><a href="/terms.html">Условия</a><a href="/privacy.html">Политика данных</a></>}
      {phone && <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer">Написать в WhatsApp</a>}
      <p>На снимках выдуманные люди и суммы.</p>
    </footer>
  </div>
);
