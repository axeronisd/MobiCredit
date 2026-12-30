// Opening a new shop: email or Google, the letter, the name of the shop. Loaded only when somebody comes to do it.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { OAuthCredential, User } from 'firebase/auth';
import { api, ApiError, inApp, isEmail, letterOpened, noAnswer, passwordGaps, sendLetter, sendLetterTo, signUp, tooOften } from '../account';
import { typedPhone, waNumber, fullPhone } from '../contract';
import { auth } from '../firebase';
import { DOCS, EDITION } from '../legal';
import { draw } from '../stack';
import { day, plusDays, today } from '../term';
import { serverNow, type Ways } from '../ways';
import { GoogleLogo } from './Login';
import { BlueTop, closeKeyboard, Field, Ic, Mark, Note, OkDot, StackView } from './parts';
import { daysWord, NB, som, time } from './words';
import './join.css';

export interface JoinProps {
  wide: boolean;
  ways: Ways | null;
  user: User | null; // signed in, but without a shop yet
  step: 'signup' | 'mail' | 'new';
  google: OAuthCredential | null; // came through Google just now
  onGoogle: () => Promise<string | null>; // the answer is what went wrong
  onOldShop: (login: string, password: string) => Promise<string | null>;
  onLogin: (who?: string, note?: string) => void; // back to the sign-in screen, signing out
  onAgain: (email: string, password: string) => Promise<unknown>;
  onOpened: () => Promise<boolean>; // the letter was opened; true when the shop is already there
  onDone: (paid: boolean) => void;
  onForgot: (who: string) => void;
  onDemo: () => void;
}

// What the person accepts by pressing the button above; the server writes down the edition
const Agree = ({ act }: { act: string }) => (DOCS ? <>{act}, вы принимаете <a href={DOCS.terms} target="_blank" rel="noreferrer">условия</a> и <a href={DOCS.privacy} target="_blank" rel="noreferrer">политику данных</a>.</> : null);
const price = (w: Ways | null) => (w ? `${som(w.price.month)}${NB}сом в${NB}месяц` : '');
export const Site = ({ email }: { email: string }) => { const [name, host] = email.split('@'); return <b className="em">{name}{host && <><wbr />@{host}</>}</b>; };

// Three layers are the three steps: sign-in, the letter, the shop
function Frame({ p, step, set, su, onBack, onSubmit, children }: { p: JoinProps; step: number; set?: boolean; su?: boolean; onBack: () => void; onSubmit: () => void; children: React.ReactNode }) {
  const { wide, ways } = p;
  const d = useMemo(() => draw({
    W: 150, steps: 12, ratio: 1.95, gap: 62, lift: 14, screen: true,
    layers: [0, 1, 2].map((i) => ({ state: i < step ? (set && i === step - 1 ? 'paid last' : 'paid') : i === step ? 'due' : 'wait', h: 20 })),
  }), [step, set]);
  const free = ways?.trialDays ? `${daysWord(ways.trialDays)} бесплатно` : '';
  return (
    <main className={`mc ${wide ? 'login wide' : 'auth'} ${su ? 'su' : ''}`} id="join_view">
      <section className={`blue cover ${set ? 'now' : ''}`} style={{ '--lit': (0.4 + step * (wide ? 0.3 : 0.15)).toFixed(2) } as React.CSSProperties}>
        <div className="brand">{wide ? <Mark s={34} /> : <button type="button" className="icb" id="btn_join_back" onClick={onBack} aria-label="Назад"><Ic n="back" /></button>}<b>MobileCredit</b></div>
        <div className="lay" style={{ aspectRatio: `${Math.round(d.w)}/${Math.round(d.h)}` }}>
          <StackView d={d} />
          <ol reversed aria-label="Шаги">
            {[p.google ? 'Google' : 'Вход', 'Почта', 'Магазин'].map((t, i) => <li key={t} style={{ top: `${((d.edge[i] / d.h) * 100).toFixed(1)}%` }}><i>{i < step ? 'готово' : i === step ? 'сейчас' : 'дальше'}</i>{t}</li>).reverse()}
          </ol>
        </div>
        {wide ? ways && <p className="say">{free && <>{free},<br />потом </>}{price(ways)}</p>
          : su && <div className="say"><h1>Новый магазин</h1>{ways && <p>{free && `${free}, потом `}{price(ways)}</p>}</div>}
      </section>
      <form className="enter" noValidate onSubmit={(e) => { e.preventDefault(); closeKeyboard(); onSubmit(); }}>{children}</form>
      {!wide && <BlueTop key={step} />}
    </main>
  );
}
const HaveShop = ({ onLogin }: { onLogin: () => void }) => <div className="quiet one"><span>Уже есть магазин?</span><button type="button" className="lnk" id="btn_join_login" onClick={onLogin}>Войти</button></div>;
const go = (id: string) => setTimeout(() => document.getElementById(id)?.focus());

export const emailTrouble = (v: string) => (!v.trim() ? 'Впишите почту' : isEmail(v) ? '' : 'Почта неполная. Нужно, например, name@gmail.com');
export const EmailField = (p: { id: string; label: string; value: string; error?: string; onValue: (v: string) => void }) => (
  <Field id={p.id} label={p.label} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" spellCheck={false} value={p.value} error={p.error} onChange={(e) => p.onValue(e.target.value)} />
);

export function Join(props: JoinProps) {
  const [ways] = useState(props.ways), p = { ...props, ways: props.ways ?? ways }; // a lost connection must not close the form
  // Lives through all the steps, so that a mistake in the address does not cost typing the password again
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [letter, setLetter] = useState<'' | 'opened' | 'done'>('');
  const was = useRef(p.user), [again, setAgain] = useState(false);
  // Firebase signs out by itself after a letter to a corrected address was opened: sign in with the new one
  useLayoutEffect(() => {
    const before = was.current;
    was.current = p.user;
    if (p.user) return setAgain(false);
    if (!before) return;
    const to = kept(before.uid)?.to ?? before.email!, ask = () => p.onLogin(to, 'Почта подтверждена. Войдите с ней.');
    if (!password) return ask();
    setAgain(true);
    p.onAgain(to, password).catch(ask);
  }, [p.user]);

  if (again) return <Frame p={p} step={1} onBack={() => p.onLogin(email)} onSubmit={() => {}}><h1>Почта подтверждена</h1><p className="wt" role="status"><span className="spin" /><span>Входим</span></p></Frame>;
  if (!p.user) return p.ways?.open ? <SignUp p={p} email={email} password={password} onEmail={setEmail} onPassword={setPassword} /> : <Closed p={p} />;
  if (p.step === 'mail' && letter !== 'done') return <Mail p={p} user={p.user} opened={letter === 'opened'} onOpened={() => setLetter('opened')} onShop={() => setLetter('done')} />;
  return p.ways?.open ? <Shop p={p} user={p.user} /> : <Closed p={p} />;
}

// The admin has closed registration, and the person came by an old link or in the middle of it
const Closed = ({ p }: { p: JoinProps }) => (
  <Frame p={p} step={0} onBack={() => p.onLogin()} onSubmit={p.ways ? p.onDemo : () => location.reload()}>
    <h1>{p.ways ? <>Новые магазины пока не{NB}открываем</> : 'Сервер не отвечает'}</h1>
    <p className="tx4">{p.ways ? 'Загляните позже. Как всё устроено, видно в демо.' : 'Проверьте интернет и попробуйте ещё раз.'}</p>
    <button className="btn xl" id={p.ways ? 'btn_join_demo' : 'btn_join_again'}>{p.ways ? 'Посмотреть демо' : 'Попробовать ещё раз'}</button>
    <HaveShop onLogin={() => p.onLogin()} />
  </Frame>
);

function SignUp({ p, email, password, onEmail, onPassword }: { p: JoinProps; email: string; password: string; onEmail: (v: string) => void; onPassword: (v: string) => void }) {
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({}), [used, setUsed] = useState(false), [fail, setFail] = useState<'off' | string>(''), [busy, setBusy] = useState(false);
  const gaps = passwordGaps(password, true), app = inApp();
  const submit = async () => {
    if (busy) return;
    if (used) return p.onLogin(email.trim());
    const wrong = { email: emailTrouble(email), password: gaps.short || gaps.plain ? (password ? 'Пароль слабый, не хватает того, что ниже' : 'Придумайте пароль') : '' };
    setErrors(wrong);
    if (wrong.email || wrong.password) return go(wrong.email ? 'join_email' : 'join_password');
    setBusy(true);
    setFail('');
    try {
      await signUp(auth, email, password); // the page goes on by itself: App sees a person without a shop
    } catch (e: any) {
      if (e?.code === 'auth/email-already-in-use') { setUsed(true); setErrors({ email: 'Магазин с этой почтой уже есть' }); go('join_email'); }
      else if (e?.code === 'auth/invalid-email') { setErrors({ email: 'Такой почты не бывает, проверьте адрес' }); go('join_email'); }
      else setFail(noAnswer(e) ? 'off' : tooOften(e) ? 'Слишком много попыток. Подождите пару минут.' : 'Магазин не создан: сервер не ответил. Попробуйте ещё раз.');
      setBusy(false);
    }
  };
  const google = async () => { setFail(''); setBusy(true); const wrong = await p.onGoogle(); setBusy(false); if (wrong) setFail(wrong); };
  return (
    <Frame p={p} step={0} su onBack={() => p.onLogin()} onSubmit={submit}>
      {p.wide && <h1>Новый магазин</h1>}
      {app
        ? <button type="button" className="lnk ingo" id="btn_google" onClick={google}><GoogleLogo /><span>Как войти через Google</span></button>
        : <><button type="button" className="btn xl quiet2 gb" id="btn_google" onClick={google} disabled={busy}><GoogleLogo />Продолжить с Google</button><p className="or"><span>или с почтой</span></p></>}
      <EmailField id="join_email" label="Почта" value={email} error={errors.email} onValue={(v) => { onEmail(v); setUsed(false); setErrors({ ...errors, email: '' }); }} />
      <Field secret id="join_password" label="Пароль" autoComplete="new-password" aria-describedby="join_rules" value={password} error={errors.password} onChange={(e) => { onPassword(e.target.value); setErrors({ ...errors, password: '' }); }} />
      <ul className="rules" id="join_rules">
        {([['8 знаков или больше', !gaps.short], ['буквы и цифры', !gaps.plain]] as const).map(([t, ok]) => <li key={t} className={ok ? 'yes' : ''}><Ic n="check" s={16} />{t}{ok && <span className="sr">, есть</span>}</li>)}
      </ul>
      <div className="sub4">
        <div role="alert">{fail && (fail === 'off' ? <Note icon="off"><b>Нет связи, магазин не создан</b><br />Почта и пароль остались в полях. Повторите, когда появится интернет.</Note> : <Note>{fail}</Note>)}</div>
        <button className="btn xl" id="btn_join" disabled={busy}>{busy ? <><span className="spin" />Создаём…</> : used ? 'Войти с этой почтой' : fail ? 'Повторить' : 'Создать магазин'}</button>
        {!used && DOCS && <p className="agree"><Agree act="Создавая магазин" /></p>}
        {used && <button type="button" className="lnk mid" id="btn_join_forgot" onClick={() => p.onForgot(email.trim())}>Забыли пароль?</button>}
      </div>
      <HaveShop onLogin={() => p.onLogin()} />
    </Frame>
  );
}

// When and where the last letter went; kept so that a reloaded page does not send one more
interface Letter { uid: string; to: string; at: number; again?: boolean }
const KEPT = 'mc-letter', WAIT = 60;
const kept = (uid: string): Letter | null => { try { const l = JSON.parse(localStorage.getItem(KEPT) ?? 'null'); return l?.uid === uid ? l : null; } catch { return null; } };

export const useLeft = (at: number) => {
  const left = () => Math.max(0, Math.ceil(WAIT - (Date.now() - at) / 1000)), [n, set] = useState(left);
  useEffect(() => { set(left()); const t = setInterval(() => set(left()), 1000); return () => clearInterval(t); }, [at]);
  return Math.min(n, WAIT);
};
export const againText = (left: number) => (left ? `Отправить ещё раз через ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : 'Отправить ещё раз');

function Mail({ p, user, opened, onOpened, onShop }: { p: JoinProps; user: User; opened: boolean; onOpened: () => void; onShop: () => void }) {
  const [letter, setLetter] = useState(() => kept(user.uid)), [edit, setEdit] = useState<string | null>(null), [wrong, setWrong] = useState(''), [fail, setFail] = useState(''), [busy, setBusy] = useState(false);
  const left = useLeft(letter?.at ?? 0), to = opened ? user.email! : letter?.to ?? user.email!, title = useRef<HTMLHeadingElement>(null), first = useRef(true);
  const note = (l: Letter | null) => { setLetter(l); if (l) localStorage.setItem(KEPT, JSON.stringify(l)); else localStorage.removeItem(KEPT); };

  const send = async (address: string, again?: boolean) => {
    const before = letter;
    setFail('');
    setBusy(true);
    note({ uid: user.uid, to: address, at: Date.now(), again });
    try {
      await (address === user.email ? sendLetter(user) : sendLetterTo(user, address));
      return true;
    } catch (e: any) {
      note(before && { ...before, at: 0 });
      if (e?.code === 'auth/email-already-in-use') setWrong('Магазин с этой почтой уже есть');
      else if (e?.code === 'auth/requires-recent-login') p.onLogin(address, 'Почту меняют сразу после входа. Войдите и измените её ещё раз.');
      else setFail(noAnswer(e) ? 'Письмо не отправлено: нет связи. Повторите, когда появится интернет.' : tooOften(e) ? 'Письмо не отправлено: сегодня их было слишком много. Попробуйте позже.' : 'Письмо не отправлено: сервер не ответил. Попробуйте ещё раз.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { if (first.current && !letter && !opened) send(user.email!); first.current = false; }, []);

  // The link may be opened on another phone: this page asks by itself while it is in sight
  useEffect(() => {
    if (opened) return;
    let live = true, asking = false;
    const look = async () => {
      if (asking || document.hidden || !navigator.onLine) return;
      asking = true;
      try {
        if (await letterOpened(user) && live && !await p.onOpened()) onOpened();
      } catch (e) {
        console.error('Letter not checked', e); // no connection: asks again in a moment
      } finally { asking = false; }
    };
    look();
    const t = setInterval(look, 4000);
    document.addEventListener('visibilitychange', look);
    addEventListener('focus', look);
    return () => { live = false; clearInterval(t); document.removeEventListener('visibilitychange', look); removeEventListener('focus', look); };
  }, [user, opened]);
  useEffect(() => { if (opened || edit !== null) (edit === null ? title.current : document.getElementById('join_other'))?.focus({ preventScroll: true }); }, [opened, edit === null]);

  const change = async () => {
    const bad = emailTrouble(edit!);
    setWrong(bad);
    if (bad) return go('join_other');
    if (!busy && await send(edit!.trim())) setEdit(null);
  };
  const back = () => p.onLogin(to);
  if (opened) {
    return (
      <Frame p={p} step={2} set onBack={back} onSubmit={onShop}>
        <h1 tabIndex={-1} ref={title}>Почта подтверждена</h1>
        <p className="adr"><OkDot /><Site email={to} /></p>
        <p className="tx4">Осталось назвать магазин, и можно оформлять рассрочку.</p>
        <button className="btn xl" id="btn_name_shop">Назвать магазин</button>
        <p className="sr" role="status">Почта подтверждена</p>
      </Frame>
    );
  }
  const failed = <div role="alert">{fail && <Note icon="mail">{fail}</Note>}</div>;
  if (edit !== null) {
    return (
      <Frame p={p} step={1} onBack={() => setEdit(null)} onSubmit={change}>
        <h1>Другая почта</h1>
        <p className="tx4">Отправим письмо на новый адрес.</p>
        <EmailField id="join_other" label="Почта" value={edit} error={wrong} onValue={(v) => { setEdit(v); setWrong(''); }} />
        {failed}
        <button className="btn xl" id="btn_letter_other" disabled={busy}>{busy ? 'Отправляем…' : 'Отправить письмо'}</button>
        <button type="button" className="lnk mid" onClick={() => { setEdit(null); setFail(''); setWrong(''); }}>Оставить прежнюю</button>
      </Frame>
    );
  }
  return (
    <Frame p={p} step={1} onBack={back} onSubmit={() => { if (!left && !busy) send(to, true); }}>
      <h1 tabIndex={-1} ref={title}>Проверьте почту</h1>
      <p className="adr"><Site email={to} /></p>
      <p className="tx4">Откройте ссылку в письме, можно и с{NB}другого телефона. Эта страница сама продолжит.</p>
      {failed}
      <p className="wt" role="status">{letter?.again && left > 0 ? <><OkDot /><span>Отправили ещё раз в{NB}{time(new Date(letter.at))}</span></> : <><span className="spin" /><span>Ждём подтверждения</span></>}</p>
      <button className="btn xl soft" id="btn_letter_again" disabled={left > 0 || busy}>{againText(left)}</button>
      <p className="hint">{letter?.again ? 'Опять нет? Проверьте адрес и папку «Спам», отправитель noreply. Или возьмите другую почту.' : 'Письма нет? Загляните в «Спам», отправитель noreply.'}</p>
      <div className="quiet">
        <button type="button" className="lnk" id="btn_letter_change" onClick={() => setEdit(to)}>Изменить почту</button>
        <button type="button" className="lnk" id="btn_join_exit" onClick={() => p.onLogin()}>Выйти</button>
      </div>
    </Frame>
  );
}

function Shop({ p, user }: { p: JoinProps; user: User }) {
  const [name, setName] = useState(''), [owner, setOwner] = useState(''), [tel, setTel] = useState('');
  const [errors, setErrors] = useState<{ name?: string; owner?: string; phone?: string }>({}), [used, setUsed] = useState<'' | 'phone' | 'email'>(''), [fail, setFail] = useState(''), [busy, setBusy] = useState(false), [old, setOld] = useState(false);
  const free = p.ways!.trialDays, ID = { name: 'shop_name', owner: 'shop_owner', phone: 'shop_phone' };

  const open = async (noTrial: boolean) => {
    if (busy) return;
    const wrong = {
      name: name.trim().length > 1 ? '' : 'Впишите название', owner: owner.trim().length > 1 ? '' : 'Впишите имя',
      phone: waNumber(tel) ? '' : tel.trim() ? 'В номере не хватает цифр' : 'Впишите телефон',
    };
    const first = (Object.keys(wrong) as (keyof typeof wrong)[]).find((k) => wrong[k]);
    setErrors(wrong);
    if (first) return go(ID[first]);
    setBusy(true);
    setFail('');
    try {
      await api('shop', { name, owner, phone: fullPhone(tel), noTrial, edition: EDITION }, user);
      p.onDone(noTrial || !free);
    } catch (e: any) {
      setBusy(false);
      const no = e instanceof ApiError ? e : null, field = no?.more.field as keyof typeof ID | 'email' | undefined;
      if (no?.more.used) { setUsed(no.more.used); go(no.more.used === 'phone' ? ID.phone : 'btn_old_shop'); }
      else if (no?.status === 401 || field === 'email') p.onLogin(user.email!, 'Войдите ещё раз, чтобы закончить.');
      else if (field && field in ID) { setErrors({ [field]: no!.message }); go(ID[field as keyof typeof ID]); }
      else setFail(no ? no.message : 'Нет связи, магазин не создан. Всё, что вы вписали, на месте.');
    }
  };
  if (old) return <OldShop p={p} onBack={() => setOld(false)} />;
  // With Google the old shop gets this Google as one more way in; without it there is nothing to add
  const toOld = () => (p.google ? setOld(true) : p.onLogin(''));
  return (
    <Frame p={p} step={2} onBack={() => p.onLogin(p.google ? '' : user.email!)} onSubmit={() => (used ? toOld() : open(false))}>
      <h1>О магазине</h1>
      <Field id={ID.name} label="Название магазина" autoComplete="organization" maxLength={60} value={name} error={errors.name} hint="Клиенты увидят его в чеках и напоминаниях" onChange={(e) => { setName(e.target.value); setErrors({ ...errors, name: '' }); }} />
      <Field id={ID.owner} label="Как вас зовут" autoComplete="name" autoCapitalize="words" maxLength={60} value={owner} error={errors.owner} onChange={(e) => { setOwner(e.target.value); setErrors({ ...errors, owner: '' }); }} />
      <Field id={ID.phone} label="Телефон с WhatsApp" hint="Для связи с вами. На один номер один бесплатный срок."
        error={used === 'phone' ? 'На этот номер магазин уже открывали, второго бесплатного срока нет. Ошиблись? Поправьте номер.' : errors.phone}>
        {(aria) => (
          <span className={tel.startsWith('+') ? 'tp far' : 'tp'}>
            <i aria-hidden="true">+996</i>
            <input {...aria} type="tel" autoComplete="tel" placeholder="555 123 456" value={tel} aria-label={`Телефон с WhatsApp${tel.startsWith('+') ? '' : ', после +996'}`} onChange={(e) => { setTel(typedPhone(e.target.value)); if (used === 'phone') setUsed(''); setErrors({ ...errors, phone: '' }); }} />
          </span>
        )}
      </Field>
      <div className="sub4">
        <div role="alert">{(fail || used === 'email') && <Note>{fail || 'На эту почту магазин уже открывали, второго бесплатного срока нет.'}</Note>}</div>
        {used ? (
          <>
            <button className="btn xl" id="btn_old_shop" disabled={busy}>Войти в прежний магазин</button>
            <button type="button" className="btn xl quiet2" id="btn_shop_paid" disabled={busy} onClick={() => open(true)}>{busy ? 'Открываем…' : 'Открыть новый с оплатой'}</button>
            {DOCS && <p className="agree"><Agree act="Открывая магазин" /></p>}
          </>
        ) : (
          <>
            <button className="btn xl" id="btn_open_shop" disabled={busy}>{busy ? <><span className="spin" />Открываем…</> : 'Открыть магазин'}</button>
            <p className="agree">{free ? <>Бесплатно до{NB}{day(plusDays(today(serverNow()), free), today(serverNow()))}</> : 'Подписку выберете на следующем шаге'}{DOCS && '. '}<Agree act="Открывая магазин" /></p>
            {p.google && <HaveShop onLogin={toOld} />}
          </>
        )}
      </div>
    </Frame>
  );
}

// "Sign in with Google" was pressed by somebody whose shop has only a login so far
function OldShop({ p, onBack }: { p: JoinProps; onBack: () => void }) {
  const [login, setLogin] = useState(''), [password, setPassword] = useState(''), [fail, setFail] = useState(''), [busy, setBusy] = useState(false);
  const submit = async () => {
    if (busy) return;
    if (!login.trim() || !password) { setFail('Впишите логин и пароль'); return go(login.trim() ? 'old_password' : 'old_login'); }
    setBusy(true);
    setFail(await p.onOldShop(login, password) ?? '');
    setBusy(false);
  };
  return (
    <Frame p={p} step={2} onBack={onBack} onSubmit={submit}>
      <h1>Войти в свой магазин</h1>
      <p className="tx4">Google привяжется к нему. Дальше можно входить через Google, логин и{NB}пароль тоже останутся.</p>
      <Field id="old_login" label="Почта или логин" autoComplete="username" autoCapitalize="none" spellCheck={false} value={login} onChange={(e) => setLogin(e.target.value)} />
      <Field secret id="old_password" label="Пароль" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      <div className="sub4">
        <div role="alert">{fail && <Note>{fail}</Note>}</div>
        <button className="btn xl" id="btn_old_enter" disabled={busy}>{busy ? <><span className="spin" />Входим…</> : 'Войти'}</button>
      </div>
      <button type="button" className="lnk mid" onClick={onBack}>Нет, открыть новый</button>
    </Frame>
  );
}
