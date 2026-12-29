import React from 'react';
import { draw } from '../stack';
import { Ic, Mark, StackView, type IconName } from './parts';

export type Tab = 'home' | 'clients' | 'cash' | 'reports' | 'users' | 'more';

export function TabBar({ tab, onTab, onNew }: { tab: Tab; onTab: (t: Tab) => void; onNew?: () => void }) {
  const at = (k: Tab, icon: IconName, t: string, also: Tab[] = []) => (
    <button type="button" id={`tab_${k}`} aria-current={tab === k || also.includes(tab) ? 'page' : undefined} onClick={() => onTab(k)}><span><Ic n={icon} /></span>{t}</button>
  );
  return (
    <nav className="mc tabs" aria-label="Разделы">
      {at('home', 'home', 'Главная')}
      {at('clients', 'people', 'Клиенты')}
      {onNew && <button type="button" className="new" id="btn_add_client_trigger" onClick={onNew} aria-label="Новая рассрочка"><span><Ic n="plus" /></span>Новая</button>}
      {at('cash', 'till', 'Касса')}
      {at('more', 'more', 'Ещё', ['reports', 'users'])}
    </nav>
  );
}

export function Side({ tab, onTab, onNew, users, who, role, onExit }: { tab: Tab; onTab: (t: Tab) => void; onNew?: () => void; users: string; who: string; role: string; onExit: () => void }) {
  const at = (k: Tab, icon: IconName, t: string) => <button type="button" id={`tab_${k}`} aria-current={tab === k ? 'page' : undefined} onClick={() => onTab(k)}><Ic n={icon} /><span>{t}</span></button>;
  return (
    <aside className="mc side">
      <div className="brand"><Mark s={30} /><b>MobiCredit</b></div>
      {onNew && <button type="button" className="btn" id="btn_add_client_trigger" onClick={onNew}><Ic n="plus" s={22} /><span>Новая рассрочка</span></button>}
      <nav aria-label="Разделы">
        {at('home', 'home', 'Главная')}{at('clients', 'people', 'Клиенты')}{at('cash', 'till', 'Касса')}{at('reports', 'chart', 'Отчёты')}{at('users', 'staff', users)}
        <a href="/help.html" id="link_help"><Ic n="help" /><span>Помощь</span></a>
      </nav>
      <div className="shop"><b>{who}</b><small>{role}</small><button type="button" id="btn_logout" onClick={onExit}><Ic n="exit" s={20} /><span>Выйти</span></button></div>
    </aside>
  );
}

// The rest of the menu on a phone
export function More({ who, role, users, onTab, onExit }: { who: string; role: string; users: string; onTab: (t: Tab) => void; onExit: () => void }) {
  return (
    <>
      <header className="top"><Mark s={32} /><p><b>{who}</b><small>{role}</small></p></header>
      <main>
        <ul className="menu">
          <li><button type="button" className="row" id="tab_reports" onClick={() => onTab('reports')}><Ic n="chart" /><span className="who"><b>Отчёты</b><small>Файлы для Excel</small></span><Ic n="next" s={20} /></button></li>
          <li><button type="button" className="row" id="tab_users" onClick={() => onTab('users')}><Ic n="staff" /><span className="who"><b>{users}</b></span><Ic n="next" s={20} /></button></li>
          <li><a className="row" href="/help.html" id="link_help"><Ic n="help" /><span className="who"><b>Как пользоваться</b></span><Ic n="next" s={20} /></a></li>
          <li><button type="button" className="row" id="btn_logout" onClick={onExit}><Ic n="exit" /><span className="who"><b>Выйти</b></span></button></li>
        </ul>
      </main>
    </>
  );
}

const glass = () => draw({ W: 58, ratio: 1.95, gap: 9, screen: true, layers: Array.from({ length: 6 }, () => ({ state: 'wait', h: 9 })) });

// Places are taken before the sums come, so nothing jumps
export const Loading = () => (
  <main className="mc phone load" aria-busy="true">
    <p className="sr" role="status">Загружаем данные с сервера</p>
    <section className="blue day" style={{ '--lit': 0 } as React.CSSProperties} aria-hidden="true">
      <StackView d={glass()} />
      <p className="lab">Осталось собрать сегодня</p>
      <span className="sk" style={{ width: 190, height: 44, margin: '12px 0' }} />
      <p className="shelf"><span className="sk" style={{ width: 180, height: 16 }} /></p>
    </section>
    {[170, 150, 130].map((w) => <div className="skr" key={w} aria-hidden="true"><span className="sq" /><span><i style={{ width: w }} /><i style={{ width: w - 40 }} /></span><i style={{ width: 56 }} /></div>)}
  </main>
);

export const Trouble = ({ title, text, onRetry }: { title: string; text: string; onRetry: () => void }) => (
  <main className="mc phone load">
    <section className="blue day" style={{ '--lit': 0 } as React.CSSProperties}><StackView d={glass()} /><h1 className="lab">{title}</h1></section>
    <p className="tx">{text}</p>
    <button type="button" className="btn xl" onClick={onRetry}>Повторить</button>
  </main>
);
