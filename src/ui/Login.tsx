import React, { useMemo } from 'react';
import { draw } from '../stack';
import { addMonths } from '../contract';
import { BlueTop, closeKeyboard, Ic, Mark, Note, StackView } from './parts';
import { daysWord, longDate, NB, waLink } from './words';
import { AWAITED, type Ways } from '../ways';
import './login.css';

// Google's own sign: its colours and shape may not be changed
export const GoogleLogo = () => (
  <svg viewBox="0 0 48 48" width="20" height="20" aria-hidden="true" focusable="false">
    <path fill="#EA4335" d="M24 9.500c3.540 0 6.710 1.220 9.210 3.600l6.850-6.850C35.900 2.380 30.470 0 24 0 14.620 0 6.510 5.380 2.560 13.220l7.980 6.190C12.430 13.720 17.740 9.500 24 9.500z" />
    <path fill="#4285F4" d="M46.980 24.550c0-1.570-.15-3.090-.38-4.550H24v9.020h12.940c-.58 2.960-2.260 5.480-4.780 7.180l7.730 6c4.510-4.180 7.090-10.360 7.090-17.650z" />
    <path fill="#FBBC05" d="M10.530 28.590c-.48-1.450-.76-2.990-.76-4.590s.27-3.140.76-4.590l-7.980-6.190C.92 16.460 0 20.120 0 24c0 3.880.92 7.540 2.560 10.780z" />
    <path fill="#34A853" d="M24 48c6.480 0 11.930-2.130 15.890-5.810l-7.730-6c-2.150 1.450-4.920 2.300-8.160 2.300-6.260 0-11.570-4.220-13.470-9.910l-7.980 6.190C6.510 42.620 14.620 48 24 48z" />
  </svg>
);

export interface LoginProps {
  wide: boolean;
  login: string;
  password: string;
  shown: boolean;
  busy: boolean;
  error: string | null;
  note: string | null; // good news: the email is confirmed, the password is changed
  ways: Ways | null; // null: only a login and a password, as before
  asking: boolean; // the server has not answered yet, this browser is here for the first time
  onGoogle: () => void;
  onForgot: () => void;
  onCreate: () => void;
  onLogin: (v: string) => void;
  onPassword: (v: string) => void;
  onShow: () => void;
  onSubmit: (e: React.FormEvent) => void;
  onDemo: () => void;
  onHelp: () => void;
}

export function Login({ wide, login, password, shown, busy, error, note, ways: known, asking, onGoogle, onForgot, onCreate, onLogin, onPassword, onShow, onSubmit, onDemo, onHelp }: LoginProps) {
  const ways = asking ? AWAITED : known;
  const big = useMemo(() => draw({
    W: 150, steps: 12, ratio: 1.95, gap: wide ? 32 : 26, lift: 12, screen: true,
    layers: Array.from({ length: 6 }, (_, i) => ({ state: i < 3 ? 'paid' : i === 3 ? 'due' : 'wait', h: 11 })),
  }), [wide]);
  // An example contract that is being paid today
  const months = Array.from({ length: 6 }, (_, i) => longDate(addMonths(new Date(), i - 3)));
  return (
    <main className={`mc login ${wide ? 'wide' : ''}`} id="login_card">
      <section className="blue cover">
        <a className="brand" id="link_about" href="/?about" aria-label="MobileCredit, о сервисе"><Mark s={34} /><b>MobileCredit</b></a>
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
      <form className={`enter ${asking ? 'asking' : ''}`} onSubmit={(e) => { closeKeyboard(); onSubmit(e); }}>
        <h1 className={wide ? '' : 'sr'}>Вход</h1>
        {note && !error && <p className="note" role="status" id="login_note"><Ic n="check" /><span>{note}</span></p>}
        <label htmlFor="field_username">{ways?.launched ? 'Почта или логин' : 'Логин'}</label>
        <input id="field_username" type="text" inputMode={ways?.launched ? 'email' : undefined} autoComplete="username" autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => onLogin(e.target.value)} disabled={busy} />
        {ways?.launched
          ? <div className="lbl"><label htmlFor="field_secure_pass">Пароль</label><button type="button" className="lnk" id="btn_forgot_password" onClick={onForgot} disabled={busy}>Забыли пароль?</button></div>
          : <label htmlFor="field_secure_pass">Пароль</label>}
        <div className="eye">
          <input id="field_secure_pass" type={shown ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" spellCheck={false} value={password} onChange={(e) => onPassword(e.target.value)} disabled={busy} />
          <button type="button" id="btn_password_toggle" aria-pressed={shown} aria-label="Показать пароль" onClick={onShow}><Ic n={shown ? 'eyeoff' : 'eye'} /></button>
        </div>
        <div role="alert">{error && <Note id="login_error_alert">{error}</Note>}</div>
        <button className="btn xl" id="btn_signin" type="submit" disabled={busy}>{busy ? <><span className="spin" />Входим…</> : 'Войти'}</button>
        {ways?.launched && <button type="button" className="btn xl quiet2 gb" id="btn_google" onClick={onGoogle} disabled={busy}><GoogleLogo />Войти через Google</button>}
        {ways?.launched && ways.open && (
          <ul className="lst first1"><li><button type="button" id="btn_create_shop" onClick={onCreate} disabled={busy}><Ic n="shop" /><span><b>Создать магазин</b>{ways.trialDays > 0 && <small>{daysWord(ways.trialDays)} бесплатно</small>}</span><Ic n="next" s={20} /></button></li></ul>
        )}
        <div className="quiet">
          <button type="button" className="lnk" id="btn_demo_signin" onClick={onDemo} disabled={busy}>Посмотреть демо</button>
          <button type="button" className="lnk" id="link_help_login" onClick={onHelp}>Как пользоваться</button>
          {ways?.support && <a className="lnk" id="link_support_login" href={waLink(ways.support, 'Не получается войти в MobileCredit')} target="_blank" rel="noreferrer">Не получается войти? WhatsApp</a>}
        </div>
      </form>
      {!wide && <BlueTop />}
    </main>
  );
}
