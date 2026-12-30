import React from 'react';
import type { Role } from '../accounts';
import { draw } from '../stack';
import type { Feedback } from '../notes';
import { Bare, Ic, Mark, Notes, StackView, type IconName } from './parts';
import { count, longDate, NB, ROLE, ROLE_SHORT, WEEKDAY } from './words';

export type Tab = 'home' | 'shops' | 'clients' | 'cash' | 'analytics' | 'reports' | 'feedback' | 'users' | 'help' | 'more' | 'new' | 'plan';

export interface NavProps {
  tab: Tab;
  role: Role;
  atShops: boolean; // the admin before he has entered one of the shops
  fresh: number; // messages the admin has not read
  onTab: (t: Tab) => void;
  onNew?: () => void;
  mail?: string; // the address to sign in with; an empty string: none yet; none: it is not told about
  onMail?: () => void;
  plan?: string; // the subscription in a few words; an empty string: free forever, there is nothing to open; none: it is not told about
}
const isStaff = (r: Role) => r === 'cashier' || r === 'viewer';
const Fresh = ({ n }: { n: number }) => (n ? <em className="nw" aria-label={`новых отзывов: ${n}`}>{n}</em> : null);
export type Talk = (kind: Feedback['kind']) => void;
export const TALK: [Feedback['kind'], IconName, string][] = [['idea', 'idea', 'Предложить улучшение'], ['problem', 'flag', 'Сообщить о проблеме']];

export function TabBar({ tab, role, atShops, fresh, onTab, onNew }: NavProps) {
  const at = (k: Tab, icon: IconName, t: string, also: Tab[] = []) => (
    <button type="button" id={`tab_${k}`} aria-current={tab === k || also.includes(tab) ? 'page' : undefined} onClick={() => onTab(k)}><span><Ic n={icon} />{k === 'more' && <Fresh n={fresh} />}</span>{t}</button>
  );
  return (
    <nav className="mc tabs" aria-label="Разделы">
      {atShops ? at('shops', 'shop', 'Магазины') : role !== 'cashier' && at('home', 'trend', 'Аналитика')}
      {at('clients', 'people', 'Клиенты')}
      {onNew && <button type="button" className="new" id="btn_add_client_trigger" onClick={onNew} aria-label="Новая рассрочка"><span><Ic n="plus" /></span>Новая</button>}
      {atShops ? at('users', 'staff', 'Логины') : at('cash', 'till', 'Касса')}
      {at('more', 'more', 'Ещё', ['analytics', 'reports', 'feedback', 'help', ...(atShops || isStaff(role) ? [] : ['users' as const])])}
    </nav>
  );
}

export function Side({ tab, role, atShops, fresh, reads, who, plan, onTab, onNew, onPassword, onExit }: NavProps & { reads: boolean; who: string; onPassword: () => void; onExit: () => void }) {
  const at = (k: Tab, icon: IconName, t: string) => <button type="button" id={`tab_${k}`} aria-current={tab === k ? 'page' : undefined} onClick={() => onTab(k)}><Ic n={icon} /><span>{t}</span>{k === 'feedback' && <Fresh n={fresh} />}</button>;
  return (
    <aside className="mc side">
      <div className="brand"><Mark s={30} /><b>MobileCredit</b></div>
      {onNew && <button type="button" className="btn" id="btn_add_client_trigger" onClick={onNew}><Ic n="plus" s={22} /><span>Новая рассрочка</span></button>}
      <nav aria-label="Разделы">
        {atShops ? at('shops', 'shop', 'Магазины') : role !== 'cashier' && at('home', 'trend', 'Аналитика')}
        {at('clients', 'people', 'Клиенты')}
        {!atShops && at('cash', 'till', 'Касса')}
        {atShops && at('analytics', 'trend', 'Аналитика')}
        {at('reports', 'chart', 'Отчёты')}
        {atShops ? at('users', 'staff', 'Логины') : !isStaff(role) && at('users', 'staff', 'Сотрудники')}
        {isStaff(role) && <button type="button" id="btn_password" onClick={onPassword}><Ic n="key" /><span>Мой пароль</span></button>}
        {plan && at('plan', 'cal', 'Подписка')}
        {atShops && reads && at('feedback', 'idea', 'Отзывы')}
        {at('help', 'help', 'Помощь')}
      </nav>
      <div className="shop"><b>{who}</b><small>{plan === '' ? 'Бесплатно навсегда' : ROLE_SHORT[role]}</small><button type="button" id="btn_logout" onClick={onExit}><Ic n="exit" s={20} /><span>Выйти</span></button></div>
    </aside>
  );
}

// One frame for the screens: on a phone the title and what is under it, on a computer the middle column
export function Page({ title, onBack, close, right, stick, cls = '', id, children }: {
  title: string; onBack?: () => void; close?: boolean; right?: React.ReactNode; stick?: React.ReactNode; cls?: string; id?: string; children: React.ReactNode;
}) {
  return (
    <div className={`mc phone pg ${cls}`} id={id}>
      <header className="top">
        {onBack && <button type="button" className="icb" id="btn_back" onClick={onBack} aria-label={close ? 'Закрыть' : 'Назад'}><Ic n={close ? 'close' : 'back'} /></button>}
        <h1>{title}</h1>{right}
      </header>
      <main><Notes />{children}</main>
      {stick && <div className="stick">{stick}</div>}
    </div>
  );
}
export const WidePage = ({ title, right, id, children }: { title: string; right?: React.ReactNode; id?: string; children: React.ReactNode }) => (
  <main className="mc dm" id={id}><Notes /><header className="ch"><h1>{title}</h1>{right}</header>{children}</main>
);

// The rest of the menu on a phone
export function More({ role, atShops, fresh, reads, who, shop, live, shut, shops, logins, plan, mail, onMail, onTalk, onTab, onPassword, onExit }: Omit<NavProps, 'tab' | 'onNew'> & {
  reads: boolean; onTalk?: Talk; who: string; shop: string; live: number; shut: number; shops: number; logins: number; onPassword: () => void; onExit: () => void;
}) {
  const staff = isStaff(role), all = Math.max(1, live + shut);
  const d = draw({ W: 44, ratio: 1.9, screen: true, gap: 7, layers: [{ state: 'paid', h: 6 + (shut / all) * 34 }, { state: 'wait', h: 6 + (live / all) * 34 }] });
  const at = (icon: IconName, t: string, about: string, go: () => void, id: string, n = 0) => (
    <li><button type="button" id={id} onClick={go}><Ic n={icon} /><span><b>{t}</b>{about && <small>{about}</small>}</span><Fresh n={n} /><Ic n="next" s={20} /></button></li>
  );
  return (
    <Page title="Ещё">
      <section className="blue me2" style={{ '--lit': 0.3 } as React.CSSProperties}>
        <h2>{who}</h2>
        <p className="pale">{staff ? `${ROLE_SHORT[role]}, ${shop}` : ROLE[role]}</p>
        <p className="mk">{atShops ? count(shops, 'магазин', 'магазина', 'магазинов') : <>{count(live, 'активный договор', 'активных договора', 'активных договоров')},<br />{count(shut, 'закрытый', 'закрытых', 'закрытых')}</>}</p>
        <StackView d={d} />
      </section>
      <ul className="lst">
        {atShops && at('trend', 'Аналитика', 'наценка, приход, кто принял', () => onTab('analytics'), 'tab_analytics')}
        {at('chart', 'Отчёты', staff ? 'файлы Excel' : 'файлы Excel, проверка остатков', () => onTab('reports'), 'tab_reports')}
        {!staff && !atShops && at('staff', 'Сотрудники', logins ? count(logins, 'логин', 'логина', 'логинов') + (role === 'manager' ? ' кроме вашего' : '') : 'кассир или только просмотр', () => onTab('users'), 'tab_users')}
        {plan && at('cal', 'Подписка', plan, () => onTab('plan'), 'tab_plan')}
        {plan === '' && <li className="ever"><Ic n="cal" /><span><b>Бесплатно навсегда</b><small>вы из первых магазинов MobileCredit</small></span></li>}
        {mail !== undefined && at('mail', 'Почта для входа', mail || 'добавьте, чтобы вернуть забытый пароль', onMail!, 'btn_mail')}
        {at('key', 'Сменить пароль', '', onPassword, 'btn_password')}
        {at('help', 'Как пользоваться', '', () => onTab('help'), 'tab_help')}
        {atShops && reads && at('idea', 'Отзывы', 'идеи и проблемы из магазинов', () => onTab('feedback'), 'tab_feedback', fresh)}
        {onTalk && TALK.map(([k, icon, t]) => <React.Fragment key={k}>{at(icon, t, '', () => onTalk(k), `btn_${k}`)}</React.Fragment>)}
      </ul>
      <button type="button" className="lnk out" id="btn_logout" onClick={onExit}><Ic n="exit" s={22} />Выйти</button>
    </Page>
  );
}

// While a screen that comes separately is on its way
export const Opening = ({ lost, onRetry }: { lost: boolean; onRetry: () => void }) => (lost
  ? <div className="nob" role="alert"><h2>Раздел не загрузился</h2><p>Проверьте интернет и повторите. Не помогло: обновите страницу.</p><button type="button" className="btn" id="btn_open_again" onClick={onRetry}>Повторить</button></div>
  : <p className="mut none" role="status">Открываем…</p>);

export const glass = () => draw({ W: 58, ratio: 1.95, gap: 9, screen: true, layers: Array.from({ length: 6 }, () => ({ state: 'wait', h: 9 })) });
const Bone = ({ w, h, g, top }: { w: number | string; h: number; g?: boolean; top?: number }) => <span className={g ? 'sk g' : 'sk'} style={{ width: w, height: h, marginTop: top }} aria-hidden="true" />;
const Bones = ({ n }: { n: number }) => <>{Array.from({ length: n }, (_, i) => <div className="skr" key={i} aria-hidden="true"><span className="sq" /><span><i style={{ width: 170 - (i % 3) * 24 }} /><i style={{ width: 120 - (i % 2) * 20 }} /></span><i style={{ width: 56 }} /></div>)}</>;
const unlit = { '--lit': 0 } as React.CSSProperties;

const waiting = (online: boolean) => (online ? 'Загружаем данные с сервера…' : 'Нет связи. Загрузим, как только она вернётся.');

// Places are taken before the sums come, so nothing jumps
export const LoadingPhone = ({ title, today, online }: { title: string; today: Date; online: boolean }) => (
  <div className="mc phone">
    <header className="top"><Mark s={32} /><p><b>{title}</b><small>{WEEKDAY[today.getDay()]}, {longDate(today)}</small></p></header>
    <main aria-busy="true">
      <section className="blue day" style={unlit}>
        <StackView d={glass()} />
        <h1 className="lab">Остаток долга</h1>
        <span className="sk" style={{ width: 190, height: 44, margin: '14px 0' }} />
        <p className="shelf" role="status">{waiting(online)}</p>
      </section>
      <div className="skq" aria-hidden="true"><i /><i /><i /><i /></div>
      <Bones n={5} />
    </main>
  </div>
);
export const LoadingWide = ({ online }: { online: boolean }) => (
  <>
    <main className="mc" aria-busy="true">
      <header className="dh">
        <div className="now"><h1 className="lab" role="status">{waiting(online)}</h1><Bone g w={240} h={60} /><Bone g w={200} h={20} /></div>
        <div><Bone g w="100%" h={128} /></div>
      </header>
      <div className="find"><Bone g w={300} h={44} /></div>
      <Bones n={9} />
    </main>
    <aside className="mc sl" aria-hidden="true"><div className="slab blue" style={unlit}><Bone w={220} h={28} /><Bone w={180} h={18} top={12} /><Bone w={200} h={50} top={36} /><div className="big1"><StackView d={glass()} /></div></div></aside>
  </>
);

export const Trouble = ({ title, text, retry = 'Повторить', exit, onRetry, onExit }: { title: string; text: string; retry?: string; exit?: string; onRetry: () => void; onExit: () => void }) => (
  <main className="mc lost">
    <div>
      <Bare layers={6} W={40} gap={7} h={5} />
      <h1>{title}</h1>
      <p>{text}</p>
      <button type="button" className="btn xl" id="btn_retry" onClick={onRetry}>{retry}</button>
      <button type="button" className="lnk" onClick={onExit}>{exit ?? <><Ic n="exit" s={20} />Выйти</>}</button>
    </div>
  </main>
);

// A shop without contracts yet
const firstWords = (canEdit: boolean) => (canEdit ? 'Оформите первую рассрочку, и здесь появится, кто платит сегодня и кто опаздывает.' : 'Здесь появится, кто платит сегодня и кто опаздывает.');
const FirstSteps = ({ onNew, onHelp }: { onNew?: () => void; onHelp: () => void }) => (
  <>
    {onNew && <button type="button" className="btn xl" id="btn_first_contract" onClick={onNew}><Ic n="plus" s={22} />Новая рассрочка</button>}
    <button type="button" className="lnk full" onClick={onHelp}>Как пользоваться</button>
  </>
);
export const EmptyPhone = (p: { onNew?: () => void; onHelp: () => void }) => (
  <>
    <section className="blue day" style={unlit}>
      <StackView d={glass()} />
      <h1 className="lab">Остаток долга</h1>
      <p className="big">0<i> сом</i></p>
      <p className="pale">Договоров пока нет</p>
    </section>
    <p className="tx1">{firstWords(!!p.onNew)}</p>
    <FirstSteps {...p} />
  </>
);
export const EmptyWide = (p: { onNew?: () => void; onHelp: () => void }) => (
  <main className="mc mid3" id="clients_list">
    <section><Notes /></section>
    <div><Bare layers={6} W={40} gap={7} h={5} /><h1>Договоров пока нет</h1><p>{firstWords(!!p.onNew)}</p><FirstSteps {...p} /></div>
  </main>
);
export const EmptyClients = (p: { onNew?: () => void; onHelp: () => void }) => (
  <Page title="Клиенты" id="clients_list"><div className="nob"><Bare /><h2>Договоров пока нет</h2><p>{firstWords(!!p.onNew)}</p></div><FirstSteps {...p} /></Page>
);
export const EmptySlab = () => (
  <div className="slab blue" style={unlit}>
    <div className="contract"><h2>Первый договор</h2><p className="pale">появится здесь</p><p className="lab">Осталось</p><p className="big">0{NB}<i>сом</i></p></div>
    <div className="big1"><StackView d={glass()} /></div>
  </div>
);
