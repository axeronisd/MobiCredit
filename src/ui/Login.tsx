import React, { useMemo } from 'react';
import { draw } from '../stack';
import { addMonths } from '../contract';
import { Ic, Mark, Note, StackView } from './parts';
import { longDate, NB } from './words';

export interface LoginProps {
  wide: boolean;
  login: string;
  password: string;
  shown: boolean;
  busy: boolean;
  error: string | null;
  onLogin: (v: string) => void;
  onPassword: (v: string) => void;
  onShow: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onDemo: () => void;
  onHelp: () => void;
}

export function Login({ wide, login, password, shown, busy, error, onLogin, onPassword, onShow, onSubmit, onDemo, onHelp }: LoginProps) {
  const big = useMemo(() => draw({
    W: 150, steps: 12, ratio: 1.95, gap: wide ? 32 : 26, lift: 12, screen: true,
    layers: Array.from({ length: 6 }, (_, i) => ({ state: i < 3 ? 'paid' : i === 3 ? 'due' : 'wait', h: 11 })),
  }), [wide]);
  // An example contract that is being paid today
  const months = Array.from({ length: 6 }, (_, i) => longDate(addMonths(new Date(), i - 3)));
  return (
    <main className={`mc login ${wide ? 'wide' : ''}`} id="login_card">
      <section className="blue cover">
        <div className="brand"><Mark s={34} /><b>MobileCredit</b></div>
        {wide ? (
          <div className="lay" style={{ aspectRatio: `${Math.round(big.w)}/${Math.round(big.h)}` }}>
            <StackView d={big} />
            <ol reversed>
              {months.map((t, i) => (
                <li key={i} style={{ top: `${((big.edge[i] / big.h) * 100).toFixed(1)}%` }}><i>{i < 3 ? 'оплачено' : i === 3 ? 'сегодня' : 'ждём'}</i>{t}</li>
              )).reverse()}
            </ol>
          </div>
        ) : <StackView d={big} />}
        <p className="say">Рассрочка на{NB}телефоны:<br />кто платит{wide ? ' ' : <br />}и{NB}сколько{NB}осталось</p>
      </section>
      <form className="enter" onSubmit={onSubmit}>
        <h1 className={wide ? '' : 'sr'}>Вход</h1>
        <label htmlFor="field_username">Логин</label>
        <input id="field_username" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => onLogin(e.target.value)} disabled={busy} />
        <label htmlFor="field_secure_pass">Пароль</label>
        <div className="eye">
          <input id="field_secure_pass" type={shown ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" spellCheck={false} value={password} onChange={(e) => onPassword(e.target.value)} disabled={busy} />
          <button type="button" id="btn_password_toggle" aria-pressed={shown} aria-label="Показать пароль" onClick={onShow}><Ic n={shown ? 'eyeoff' : 'eye'} /></button>
        </div>
        <div role="alert">{error && <Note id="login_error_alert">{error}</Note>}</div>
        <button className="btn xl" id="btn_signin" type="submit" disabled={busy}>{busy ? <><span className="spin" />Входим…</> : 'Войти'}</button>
        <div className="quiet">
          <button type="button" className="lnk" id="btn_demo_signin" onClick={onDemo} disabled={busy}>Посмотреть демо</button>
          <button type="button" className="lnk" id="link_help_login" onClick={onHelp}>Как пользоваться</button>
        </div>
      </form>
    </main>
  );
}
