// Two windows of the sign-in screen: a forgotten password and "Google does not open inside another app".
import React, { useState } from 'react';
import { inApp, noAnswer, sendReset, tooOften } from '../account';
import { auth } from '../firebase';
import { Field, Ic, Note, Sheet, SheetHead } from './parts';
import { useLeft } from './Join';
import { NB } from './words';
import './join.css';

export function Forgot({ login, onLogin, onClose }: { login: string; onLogin: (v: string) => void; onClose: () => void }) {
  const [v, setV] = useState(login.trim()), [wrong, setWrong] = useState(''), [step, setStep] = useState<'' | 'off' | 'limit' | 'trouble' | 'sent' | 'login'>(''), [at, setAt] = useState(0), [busy, setBusy] = useState(false);
  const left = useLeft(at);
  const send = async () => {
    const who = v.trim();
    if (busy) return;
    const bad = !who ? 'Впишите почту или логин' : who.includes('@') && !/^\S+@\S+\.\S{2,}$/.test(who) ? 'Почта написана не до конца' : '';
    if (bad) { setWrong(bad); return document.getElementById('forgot_who')?.focus(); }
    if (!who.includes('@')) return setStep('login');
    setBusy(true);
    try {
      // Whether this address is known here is not said: anybody could then ask about anybody
      await sendReset(auth, who).catch((e) => { if (e?.code !== 'auth/user-not-found') throw e; });
      setAt(Date.now());
      setStep('sent');
    } catch (e) {
      console.error('Reset letter not sent', e);
      if ((e as any)?.code === 'auth/invalid-email') setWrong('Такой почты не бывает, проверьте адрес');
      else setStep(noAnswer(e) ? 'off' : tooOften(e) ? 'limit' : 'trouble');
    }
    setBusy(false);
  };
  const other = () => { setStep(''); setTimeout(() => (document.getElementById('forgot_who') as HTMLInputElement | null)?.select()); };
  const back = () => { if (v.trim()) onLogin(v.trim()); onClose(); };

  if (step === 'sent') {
    return (
      <Sheet label="Проверьте почту" className="form" onClose={onClose}>
        <SheetHead title="Проверьте почту" sub={v.trim()} art={<span className="ri big3"><Ic n="mail" s={26} /></span>} onClose={onClose} />
        <p className="ask">Если эта почта есть в MobileCredit, письмо уже идёт. Нажмите ссылку в нём и придумайте новый пароль.</p>
        <p className="ask">Письма нет? Посмотрите в папке «Спам»: оно приходит с технического адреса, который начинается с{NB}noreply.</p>
        <div className="pair">
          <button type="button" className="btn xl" id="btn_forgot_back" data-first onClick={back}>Вернуться ко входу</button>
          <button type="button" className="btn xl quiet2" id="btn_forgot_again" disabled={left > 0 || busy} onClick={send}>{left ? `Отправить ещё раз через ${left} с` : 'Отправить ещё раз'}</button>
        </div>
        <button type="button" className="lnk mid" onClick={other}>Другая почта</button>
      </Sheet>
    );
  }
  if (step === 'login') {
    return (
      <Sheet label="Кто поменяет пароль" className="form" onClose={onClose}>
        <SheetHead title="Кто поменяет пароль" onClose={onClose} />
        <p className="ask">Письмо со ссылкой приходит только на почту, а <b>{v.trim()}</b> это логин.</p>
        <dl className="can fg">
          <div><dt>Вы кассир или только смотрите</dt><dd>Попросите свой магазин: он меняет пароли сотрудникам.</dd></div>
          <div><dt>Вы магазин</dt><dd>Напишите администратору MobileCredit: он выдаст новый. Договоры останутся на месте.</dd></div>
        </dl>
        <div className="pair">
          <button type="button" className="btn xl" id="btn_forgot_back" data-first onClick={back}>Вернуться ко входу</button>
          <button type="button" className="btn xl quiet2" id="btn_forgot_mail" onClick={other}>Ввести почту</button>
        </div>
      </Sheet>
    );
  }
  return (
    <Sheet label="Забыли пароль?" className="form" onClose={onClose} locked={busy}>
      <SheetHead title="Забыли пароль?" onClose={onClose} locked={busy} />
      <form noValidate onSubmit={(e) => { e.preventDefault(); send(); }}>
        <Field id="forgot_who" label="Почта или логин" autoComplete="username" autoCapitalize="none" spellCheck={false} inputMode="email" data-first="" value={v} error={wrong} onChange={(e) => { setV(e.target.value); setWrong(''); setStep(''); }} />
        <div role="alert">
          {step === 'off' && <Note icon="off"><b>Письмо не отправлено</b><br />Нет связи с сервером. Повторите, когда связь появится.</Note>}
          {step === 'limit' && <Note icon="mail"><b>Письмо не отправлено</b><br />Сегодня писем было слишком много. Попробуйте завтра, а если нужно сейчас, напишите администратору MobileCredit.</Note>}
          {step === 'trouble' && <Note><b>Письмо не отправлено</b><br />Сервер не ответил. Попробуйте ещё раз.</Note>}
        </div>
        <button className="btn xl" id="btn_forgot" disabled={busy}>{busy ? 'Отправляем…' : step === 'off' || step === 'trouble' ? 'Повторить' : 'Сбросить пароль'}</button>
      </form>
    </Sheet>
  );
}

// `make`: from the sign-up form, otherwise from the sign-in
export function InApp({ make, onSaid, onClose }: { make: boolean; onSaid: (t: string) => void; onClose: () => void }) {
  const app = inApp();
  const copy = async () => {
    try { await navigator.clipboard.writeText(location.origin); onSaid('Адрес скопирован'); } catch { onSaid(`Наберите в браузере: ${location.host}`); }
  };
  return (
    <Sheet label="Google здесь не откроется" className="form" onClose={onClose}>
      <SheetHead title="Google здесь не откроется" sub={`${app ? `Вы внутри ${app}. ` : ''}Откройте сайт в Safari или Chrome.`} onClose={onClose} />
      <ol className="stp">
        <li><i>1</i><span>Нажмите <Ic n="dots" s={22} /> вверху справа</span></li>
        <li><i>2</i><span>Выберите «Открыть в браузере»</span></li>
      </ol>
      <p className="mut sm">Такой строки нет? Скопируйте адрес и вставьте его в браузер.</p>
      <button type="button" className="btn xl" id="btn_copy_address" onClick={copy}><Ic n="copy" s={22} />Скопировать адрес</button>
      <p className="or"><span>или останьтесь здесь</span></p>
      <button type="button" className="btn xl quiet2" id="btn_with_mail" onClick={() => { onClose(); setTimeout(() => document.getElementById(make ? 'join_email' : 'field_username')?.focus()); }}>{make ? 'Создать' : 'Войти'} с почтой и паролем</button>
    </Sheet>
  );
}
