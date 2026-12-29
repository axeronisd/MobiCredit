// "Почта для входа": a real address or Google for a login that already works. The old login stays and opens the same shop.
import React, { useEffect, useRef, useState } from 'react';
import { addEmail, addGoogle, confirm, googleTrouble, hasPassword, inApp, letterOpened, mailOf, noAnswer, realEmail, tooOften } from '../account';
import { auth } from '../firebase';
import { againText, EmailField, emailTrouble, Site, useLeft } from './Join';
import { GoogleLogo } from './Login';
import { Field, Ic, Note, Sheet, SheetHead } from './parts';
import { NB } from './words';
import './join.css';

const WRONG = 'Пароль не подходит';
const why = (e: any) => (noAnswer(e) ? 'Письмо не отправлено: нет связи. Повторите, когда появится интернет.' : tooOften(e) ? 'Слишком много попыток. Подождите пару минут.' : (e?.status && e.message) || 'Письмо не отправлено: сервер не ответил. Попробуйте ещё раз.');
const badPassword = (e: any) => ['auth/invalid-credential', 'auth/wrong-password', 'auth/missing-password'].includes(e?.code);

export function Mail({ login, onClose, onAgain, onSaid }: { login: string; onClose: () => void; onAgain: (who: string) => void; onSaid: (text: string) => void }) {
  const [user] = useState(auth.currentUser), [at] = useState(user && realEmail(user)), google = user && !at ? mailOf(user) : null; // `at`: before the letter was opened
  const [email, setEmail] = useState(''), [password, setPassword] = useState(''), [wrong, setWrong] = useState<{ email?: string; password?: string }>({}), [fail, setFail] = useState('');
  const [busy, setBusy] = useState<'' | 'mail' | 'google'>(''), [step, setStep] = useState<'form' | 'sent' | 'mail' | 'google'>('form'), [sent, setSent] = useState({ at: 0, n: 0 }), [linked, setLinked] = useState('');
  const left = useLeft(sent.at), sure = useRef(''); // the password that has already fitted
  const name = at ? '' : login;

  const send = async () => {
    if (busy || !user) return;
    const bad = { email: emailTrouble(email) || (email.trim().toLowerCase() === at?.toLowerCase() ? 'Эта почта уже стоит' : ''), password: password ? '' : 'Впишите пароль' };
    setWrong(bad);
    if (bad.email || bad.password) return document.getElementById(bad.email ? 'mail_new' : 'mail_password')?.focus();
    setBusy('mail');
    setFail('');
    try {
      await addEmail(user, password, email);
      setSent({ at: Date.now(), n: sent.n + 1 });
      setStep('sent');
    } catch (e: any) {
      console.error('Letter not sent', e);
      if (badPassword(e)) { setWrong({ password: WRONG }); setStep('form'); setTimeout(() => document.getElementById('mail_password')?.focus()); }
      else if (e?.code === 'auth/invalid-email') { setWrong({ email: 'Такой почты не бывает, проверьте адрес' }); setStep('form'); }
      // Firebase may say nothing about a taken address (then the letter just does not come), or may say it at once
      else if (e?.code === 'auth/email-already-in-use') { setWrong({ email: 'Эта почта уже входит в другой магазин' }); setStep('form'); }
      else setFail(why(e));
    } finally { setBusy(''); }
  };
  const link = async () => {
    if (busy || !user) return;
    if (inApp()) return setFail('В этом приложении Google не откроется. Откройте сайт в Chrome или Safari.');
    if (!password) { setWrong({ password: 'Сначала впишите пароль' }); return document.getElementById('mail_password')?.focus(); }
    setBusy('google');
    setFail('');
    try {
      // The browser opens a window only right after a press, so a repeated press does not wait for the server
      if (sure.current !== password) { await confirm(user, password); sure.current = password; }
      setLinked(mailOf((await addGoogle(user)).user) ?? '');
      setStep('google');
    } catch (e: any) {
      if (badPassword(e) && sure.current !== password) { setWrong({ password: WRONG }); document.getElementById('mail_password')?.focus(); }
      else { const t = googleTrouble(e); if (t) console.error('Google not linked', e); setFail(t === 'browser' ? 'В этом браузере Google не откроется. Откройте сайт в Chrome или Safari.' : t); }
    } finally { setBusy(''); }
  };

  // The letter may be opened on another phone. The old sign-in ends at that moment, and Firebase tells it by refusing the pass.
  useEffect(() => {
    if (step !== 'sent' || !user) return;
    let live = true, asking = false;
    const look = async () => {
      if (asking || document.hidden || !navigator.onLine) return;
      asking = true;
      try {
        await letterOpened(user);
        if (live && user.email?.toLowerCase() === email.trim().toLowerCase()) setStep('mail');
      } catch (e: any) {
        if (live && e?.code === 'auth/user-token-expired') setStep('mail');
      } finally { asking = false; }
    };
    const t = setInterval(look, 4000);
    document.addEventListener('visibilitychange', look);
    addEventListener('focus', look);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', look); removeEventListener('focus', look); };
  }, [step]);

  if (step === 'mail' || step === 'google') {
    const g = step === 'google', title = g ? 'Google привязан' : 'Почта добавлена', done = g ? onClose : () => onAgain(name || email.trim());
    return (
      <Sheet key="done" label={title} className="form" onClose={done}>
        <SheetHead title={title} art={<span className="ok lg2" aria-hidden="true"><Ic n="check" /></span>} onClose={done} />
        <dl className="give" id="mail_done"><div><dt>Почта</dt><dd className="s4"><Site email={g ? linked : email.trim()} /></dd></div>{name && <div><dt>Логин, работает как раньше</dt><dd className="s4">{name}</dd></div>}</dl>
        <p className="mut sm">{g ? 'Забудете пароль, войдёте через Google.' : `Нужно войти ещё раз, ${name ? `логин и${NB}пароль прежние` : 'пароль прежний'}.`}</p>
        <button type="button" className="btn xl" id="btn_mail_done" data-first onClick={done}>{g ? 'Готово' : 'Войти ещё раз'}</button>
      </Sheet>
    );
  }
  const other = () => { setStep('form'); setFail(''); setTimeout(() => (document.getElementById('mail_new') as HTMLInputElement | null)?.select()); };
  const failed = <div role="alert">{fail && <Note id="mail_fail">{fail}</Note>}</div>;
  if (step === 'sent') {
    const late = sent.n > 1, again = <button type="button" className="btn xl soft" id="btn_mail_again" disabled={left > 0 || !!busy} onClick={async () => { await send(); onSaid('Отправили ещё раз'); }}>{againText(left)}</button>;
    return (
      <Sheet key="sent" label="Проверьте почту" className="form" onClose={onClose}>
        <SheetHead title={late ? 'Письма всё нет?' : 'Проверьте почту'} onClose={onClose} />
        <p className="adr" id="mail_sent"><Site email={email.trim()} /></p>
        {late ? (
          <>
            {/* Firebase does not say that an address is taken, so the reason is named here */}
            <p className="ask m4">Проверьте «Спам», отправитель noreply. Если эта почта уже входит в{NB}другой магазин, письмо не придёт: возьмите другую.</p>
            {failed}
            <button type="button" className="btn xl" id="btn_mail_other" onClick={other}>Взять другую почту</button>
            <div className="g10">{again}</div>
          </>
        ) : (
          <>
            <p className="ask m4">Откройте ссылку в письме. До этого вход остаётся {name ? `только по${NB}логину` : `по${NB}прежней почте`}.</p>
            <p className="hint m4">Письма нет? Загляните в «Спам», отправитель noreply.</p>
            {failed}
            {again}
            <button type="button" className="lnk mid" id="btn_mail_other" onClick={other}>Изменить почту</button>
          </>
        )}
      </Sheet>
    );
  }
  if (!user || !hasPassword(user)) {
    return (
      <Sheet label="Почта для входа" className="form" onClose={onClose}>
        <SheetHead title="Почта для входа" sub={<Site email={google ?? at ?? login} />} onClose={onClose} />
        <p className="ask" id="mail_google_only">Вы входите через Google с этой почтой. Чтобы входить и с паролем, откройте «Сменить пароль»: мы пришлём на неё письмо.</p>
        <button type="button" className="btn xl" data-first onClick={onClose}>Понятно</button>
      </Sheet>
    );
  }
  return (
    <Sheet key="form" label={at ? 'Сменить почту' : 'Почта для входа'} className="form" onClose={onClose} locked={!!busy}>
      <SheetHead title={at ? 'Сменить почту' : 'Почта для входа'} sub={at ? <>Сейчас <Site email={at} /></> : `Логин ${login} продолжит работать`} onClose={onClose} locked={!!busy} />
      <form noValidate id="form_mail" onSubmit={(e) => { e.preventDefault(); send(); }}>
        {!at && <p className="ask m4">{google ? `Уже привязан Google: ${google}. Можно добавить и почту.` : 'Забудете пароль, сами вернёте его через почту.'}</p>}
        <EmailField id="mail_new" label={at ? 'Новая почта' : 'Почта'} value={email} error={wrong.email} onValue={(v) => { setEmail(v); setWrong({ ...wrong, email: '' }); }} />
        <Field secret id="mail_password" label={at ? 'Ваш пароль' : 'Пароль от этого логина'} autoComplete="current-password" value={password} error={wrong.password} onChange={(e) => { setPassword(e.target.value); setWrong({ ...wrong, password: '' }); }} />
        {failed}
        <button type="submit" className="btn xl" id="btn_mail_send" disabled={!!busy}>{busy === 'mail' ? 'Отправляем…' : 'Отправить письмо'}</button>
        {!at && !google && <><p className="or"><span>или</span></p><button type="button" className="btn xl quiet2 gb" id="btn_link_google" onClick={link} disabled={!!busy}><GoogleLogo />Привязать Google</button></>}
      </form>
    </Sheet>
  );
}
