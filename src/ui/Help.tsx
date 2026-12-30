import React from 'react';
import { SITE } from '../move';
import { DOCS, type Agreement } from '../legal';
import { draw, type StackLayer } from '../stack';
import { Page, TALK, WidePage, type Talk } from './Shell';
import { Ic, Mark, StackView } from './parts';
import { longDate, NB, time } from './words';

const STATE: Record<string, StackLayer['state']> = { p: 'paid', d: 'due', l: 'late', w: 'wait' };
const pic = (letters: string, up?: boolean) => (
  <div className="blue hp" style={{ '--lit': 0.5 } as React.CSSProperties}>
    <StackView d={draw({ W: 44, ratio: 1.9, screen: true, gap: 6, lift: up ? 6 : 0, layers: [...letters].map((s) => ({ state: STATE[s], h: 6 })) })} />
  </div>
);

type Topics = [string, React.ReactNode, React.ReactNode[]][];
// `marks`: reminders and promises are kept; `earnings`: this role sees the analytics; `mail`: the server that signs in by mail and Google is on;
// `lines`: the lines of the paper contract are open to this shop
const topics = (marks: boolean, earnings: boolean, mail: boolean, lines: boolean): Topics => [
  ['Вход и иконка на телефоне', <div className="blue hp"><Mark s={72} /></div>, [
    <>Откройте <b>{SITE}</b>, впишите {mail ? 'почту или логин' : 'логин'} и пароль. {mail ? 'Логин сотруднику' : 'Их'} выдаёт магазин{mail ? '' : ' или администратор'}.</>,
    ...(mail ? ['«Войти через Google» откроет магазин без пароля, если он создан с этой почтой или она добавлена в «Почта для входа».'] : []),
    'Сайт запоминает вход. Пароль снова понадобится, только если нажать «Выйти» или войти с другого телефона.',
    'Иконка на iPhone: «Поделиться» (на новых iPhone сначала три точки внизу), «На экран Домой», «Добавить».',
    'Иконка на Android: три точки, «Добавить на главный экран».',
    'На компьютере: значок установки справа в адресной строке.',
    <><b>Осталась старая иконка?</b> Она ведёт на прежний адрес, поставьте новую. На iPhone сначала добавьте новую и войдите, и только потом удалите старую.</>,
  ]],
  ['Новая рассрочка', pic('wwwwww'), [
    'Нажмите «Новая». Впишите цену, начальный взнос, если он был, наценку в процентах или в сомах и срок. Стопка сразу покажет, сколько будет месяцев и по сколько платить.',
    'Затем телефон и клиент. IMEI проще узнать, набрав на телефоне *#06#. ИНН и IMEI вводите без ошибок: по ним клиента ищут.',
    `Код +996 уже стоит, дальше 9 цифр без нуля. Номер другой страны начните с плюса. «Ещё номер» добавит ${lines ? 'второй номер клиента' : 'телефон родственника или поручителя'}.`,
    'В графике можно поправить любую дату и сумму. Дата первого платежа сдвигает остальные.',
    '«Печать» в договоре откроет лист с графиком и местом для подписей.',
    ...(lines ? ['«Ещё из расписки» открывает строки для адреса, работы, поручителя и двух дополнительных номеров. Их можно не заполнять, а в готовом договоре дописать: три точки, «Данные из расписки».'] : []),
    'Изменить или удалить договор: три точки в самом договоре. Новый остаток виден до записи.',
  ]],
  ['Принять платёж', pic('pppdww', true), [
    earnings ? 'Нажмите «Принять платёж» и выберите человека, или откройте его договор.' : 'Найдите человека в списке, откройте его договор и нажмите «Принять платёж».',
    'Впишите, сколько клиент отдал. Кнопки рядом подставят платёж по графику или весь остаток.',
    'Деньги приняты, только когда появилось «Принято». Слой станет сплошным.',
    'Полный платёж закрывает месяц, неполный уменьшает ближайший.',
    'Ошиблись? «Отменить» у последнего платежа в истории. Остаток и график вернутся, как были.',
    'Если написано, что неизвестно, записан ли платёж, не вводите его на другом телефоне. Нажмите ту же кнопку ещё раз: дважды не запишется.',
    'Нет интернета: договоры видны, платежи не записываются. Запишите сумму на бумаге и внесите позже.',
  ]],
  ['Найти клиента', pic('ppppdw'), [
    'Поиск понимает фамилию, имя, модель, ИНН, телефон и IMEI. Хватит начала фамилии или последних цифр.',
    'Вкладки: все, просрочка, сегодня, 7 дней, активные, закрытые.',
    'Порядок меняют кнопки над списком. Нажмите ту же кнопку ещё раз, и список перевернётся.',
    '«Дата договора» оставит договоры за выбранное время.',
  ]],
  ['Просрочка и напоминания', pic('pplwww'), [
    'Красный слой это месяц, который не оплатили вовремя. Рядом число дней.',
    'В списке клиентов просрочка стоит первой, сверху те, кто опаздывает дольше всех.',
    ...(marks ? [
      '«Напомнить» покажет готовый текст и откроет WhatsApp. День и имя того, кто напомнил, останутся в договоре.',
      'Обещали заплатить позже? Нажмите «Записать обещание» и выберите день. Он виден в списке, а после платежа обещание закроется само.',
    ] : ['«Напомнить» покажет готовый текст: имя, модель, сумма, срок и остаток. Потом откроет WhatsApp, отправите вы сами.']),
  ]],
  [earnings ? 'Аналитика и отчёты' : 'Отчёты для Excel', pic('ppppww'), [
    ...(earnings ? ['«Аналитика» это первый экран: остаток долга, просрочка, кто платит сегодня и за 7 дней, маржа, сколько принято, кто принял и сколько ещё придёт. Нажмите на столбик, чтобы увидеть сумму.'] : []),
    'Четыре файла: все договоры, должники, график платежей, принятые платежи.',
    'В файл попадают договоры за выбранный период, а принятые платежи по дню приёма.',
    'На телефоне файл лежит в «Загрузках», оттуда его можно отправить юристу.',
    '«Проверка остатков» ничего не меняет, только показывает, где суммы не сходятся.',
  ]],
  ['Сотрудники и пароль', pic('dww'), [
    <><b>Кассир</b> видит договоры и принимает платежи. <b>Только просмотр</b> ничего не меняет.</>,
    'Создаёт сотрудника магазин: «Сотрудники», «Новый сотрудник». Логин и пароль передайте человеку сразу.',
    'Сменить свой пароль: на телефоне «Ещё», «Сменить пароль», на компьютере «Сотрудники» или «Мой пароль».',
    'Сотрудник забыл пароль: удалите его и создайте с другим логином.',
    mail ? 'Магазин забыл пароль: «Забыли пароль?» на странице входа, письмо придёт на почту магазина. Почты нет: напишите администратору. Договоры останутся.'
      : 'Магазин забыл пароль: напишите администратору MobileCredit, он выдаст новый логин. Договоры останутся.',
    'Пароль магазина сотрудникам не давайте.',
  ]],
  ['Частые вопросы', pic('pppppp'), [
    <><b>Видят ли другие магазины моих клиентов?</b> Нет, каждый магазин видит только свои договоры.</>,
    <><b>Что сказать покупателю о его данных?</b> «Ваше имя, ИНН, телефоны, {lines && 'адрес, место работы, '}данные покупки и платежей мы храним в электронном сервисе MobileCredit, его серверы стоят за пределами Кыргызстана. Это нужно, чтобы вести вашу рассрочку. Узнать, что записано, исправить или удалить можно у нас в магазине».</>,
    <><b>Можно работать с нескольких телефонов?</b> Да, войдите с тем же логином.</>,
    <><b>Нет кнопок «Новая» и «Принять»?</b> Так и должно быть: у просмотра их нет, у кассира нет только «Новой», правки и удаления.</>,
    <><b>«Печать» ничего не открывает?</b> Разрешите всплывающие окна для этого сайта.</>,
    <><b>Сайт пишет ошибку?</b> Обновите страницу. Не помогло: пришлите снимок экрана администратору.</>,
  ]],
];

const Topic = ({ i, all, open }: { i: number; all: Topics; open: boolean }) => (
  <details className="hs" id={`help_${i + 1}`} open={open}>
    <summary><i>{i + 1}</i><h2>{all[i][0]}</h2><Ic n="down" s={16} /></summary>
    <div>{all[i][1]}<ul>{all[i][2].map((x, k) => <li key={k}>{x}</li>)}</ul></div>
  </details>
);
const jump = (i: number) => {
  const h = document.getElementById(`help_${i + 1}`) as HTMLDetailsElement;
  h.open = true;
  h.scrollIntoView({ block: 'start' });
  h.querySelector('summary')?.focus({ preventScroll: true });
};

// `agreed`: when this shop accepted the terms; null: not yet, undefined: not known or not asked of this person
export interface Terms { agreed?: Agreement | null; onTerms?: () => void }
const full = (d: Date) => longDate(d) + NB + d.getFullYear();
const Papers = ({ agreed, onTerms }: Terms) => DOCS && (
  <section className="grp talk" id="help_papers"><header><h2>Условия и данные</h2></header>
    <ul className="lst">
      {([[DOCS.terms, 'Условия сервиса', 'Цена, возврат денег'], [DOCS.privacy, 'Политика данных', 'Что хранится, где и как удалить']] as const).map(([href, title, about]) => <li key={href}><a href={href} target="_blank" rel="noreferrer"><Ic n="page" /><span><b>{title}</b><small>{about}</small></span><Ic n="next" s={20} /></a></li>)}
    </ul>
    {agreed ? <p className="hint" id="help_agreed">Приняты {full(agreed.at)} в{NB}{time(agreed.at)}, логин {agreed.login}. Редакция от {full(new Date(`${agreed.edition}T00:00`))}.</p>
      : agreed === null && onTerms && <button type="button" className="btn soft" id="btn_terms" onClick={onTerms}>Принять условия</button>}
  </section>
);

// `out`: from the sign-in form, without the menu
export function Help({ wide, out, mail = false, marks = false, earnings = true, lines = false, onTalk, onBack, ...terms }: Terms & { wide: boolean; out?: boolean; mail?: boolean; marks?: boolean; earnings?: boolean; lines?: boolean; onTalk?: Talk; onBack: () => void }) {
  const all = topics(marks, earnings, mail, lines);
  if (!wide || out) {
    return (
      <Page title="Как пользоваться" id="help_view" onBack={onBack}>
        {all.map((_, i) => <Topic key={i} i={i} all={all} open={wide || i === 2} />)}
        {onTalk && <section className="grp talk"><header><h2>Написать администратору</h2></header><ul className="lst">{TALK.map(([k, icon, t]) => <li key={k}><button type="button" id={`btn_${k}`} onClick={() => onTalk(k)}><Ic n={icon} /><span><b>{t}</b></span><Ic n="next" s={20} /></button></li>)}</ul></section>}
        <Papers {...terms} />
      </Page>
    );
  }
  return (
    <WidePage title="Как пользоваться" id="help_view">
      <div className="hw">
        <nav className="toc" aria-label="Темы">
          {all.map(([t], i) => <button type="button" key={i} onClick={() => jump(i)}><i>{i + 1}</i>{t}</button>)}
          {onTalk && <><hr />{TALK.map(([k, icon, t]) => <button type="button" className="tk" key={k} id={`btn_${k}`} onClick={() => onTalk(k)}><Ic n={icon} />{t}</button>)}</>}
        </nav>
        <div>{all.map((_, i) => <Topic key={i} i={i} all={all} open />)}<Papers {...terms} /></div>
      </div>
    </WidePage>
  );
}
