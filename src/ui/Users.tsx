import React, { useState } from 'react';
import type { UserAccount } from '../types';
import { goodPassword, hasPassword, noAnswer, realEmail, sendReset, tooOften } from '../account';
import { auth } from '../firebase';
import { changeOwnPassword, checkLogin, createAccount, isLegacy, isStaffRole, tenantOf, type LoginErrors, type Role } from '../accounts';
import { Page, WidePage } from './Shell';
import { daysBetween, type oldPages } from '../plan';
import { Field, Ic, Note, Sheet, SheetHead, type IconName } from './parts';
import { count, longDate, NB, ROLE, ROLE_SHORT, time } from './words';

const CAN = {
  manager: 'Оформляет, меняет и удаляет договоры, принимает платежи, заводит сотрудников.',
  cashier: 'Видит все договоры и принимает платежи. Не оформляет, не меняет и не удаляет договоры.',
  viewer: 'Видит все договоры, ничего не меняет. Для юриста, бухгалтера, консультанта.',
};
const ICON: Record<Role, IconName> = { admin: 'key', manager: 'shop', cashier: 'take', viewer: 'eye' };
const logins = (n: number) => count(n, 'логин', 'логина', 'логинов');

export interface UsersProps {
  users: UserAccount[]; // already only those this person may see
  me: UserAccount;
  wide: boolean;
  onAdd: () => void;
  onDelete: (u: UserAccount) => void;
  onPassword: () => void;
  onMail?: () => void; // the owner may add an email to sign in with
}

function Line({ u, me, sub, onDelete }: { u: UserAccount; me: UserAccount; sub?: boolean; onDelete: (u: UserAccount) => void }) {
  const main = u.login === 'admin' && u.role === 'admin', self = u.id === me.id;
  return (
    <li className={sub ? 'lrow sub' : 'lrow'}>
      <span className="ri"><Ic n={ICON[u.role]} s={22} /></span>
      <span className="who"><b>{u.login}</b><small>{ROLE_SHORT[u.role]}{u.createdAt && `, создан ${u.createdAt}`}{isLegacy(u) && <>, <b>старый вход</b></>}{main && ', главный'}</small></span>
      {self ? <i className="me">это вы</i> : !main && (me.role === 'admin' || isStaffRole(u.role)) && (
        <button type="button" className="icb" id={`btn_delete_login_${u.login}`} onClick={() => onDelete(u)} aria-label={`Удалить логин ${u.login}`}><Ic n="trash" s={22} /></button>
      )}
    </li>
  );
}
const PasswordLink = ({ onPassword }: { onPassword: () => void }) => <button type="button" className="lnk srt" id="btn_password" onClick={onPassword}><Ic n="key" s={20} /><span>Сменить мой пароль</span></button>;
const byRole = (a: UserAccount, b: UserAccount) => Object.keys(ICON).indexOf(a.role) - Object.keys(ICON).indexOf(b.role) || a.login.localeCompare(b.login, 'ru');

// People of one shop
export function Staff({ users, me, wide, onAdd, onDelete, onPassword, onMail, onBack }: UsersProps & { onBack: () => void }) {
  const list = <ul className="grp lgs" id="users_list">{[...users].sort(byRole).map((u) => <Line key={u.id} u={u} me={me} onDelete={onDelete} />)}</ul>;
  const add = <button type="button" className={wide ? 'btn' : 'btn xl'} id="btn_add_user" onClick={onAdd}><Ic n="plus" s={22} />Новый сотрудник</button>;
  if (!wide) {
    return (
      <Page title="Сотрудники" onBack={onBack} stick={add}>
        {list}
        <dl className="can"><div><dt>Кассир</dt><dd>{CAN.cashier}</dd></div><div><dt>Только просмотр</dt><dd>{CAN.viewer}</dd></div></dl>
      </Page>
    );
  }
  return (
    <>
      <WidePage title="Сотрудники" right={onMail ? <span className="rg"><button type="button" className="lnk srt" id="btn_mail" onClick={onMail}><Ic n="mail" s={20} /><span>Почта для входа</span></button><PasswordLink onPassword={onPassword} /></span> : <PasswordLink onPassword={onPassword} />}><div className="col">{list}{add}</div></WidePage>
      <aside className="mc sl" aria-label="Кто что может">
        <div className="slab blue rsl who3">
          <h2>Кто что может</h2>
          <dl>{(['manager', 'cashier', 'viewer'] as const).map((r) => <div key={r}><dt><Ic n={ICON[r]} s={22} />{ROLE[r]}</dt><dd>{CAN[r]}</dd></div>)}</dl>
        </div>
      </aside>
    </>
  );
}

// Every login of every shop: the admin outside a shop
export function Logins({ users, me, wide, pages, moving, onAdd, onDelete, onPassword, onMove }: UsersProps & { pages: ReturnType<typeof oldPages>; moving: boolean; onMove: () => void }) {
  const old = users.filter(isLegacy), admins = users.filter((u) => u.role === 'admin');
  const shops = new Map<string, UserAccount[]>();
  for (const u of users) if (u.role !== 'admin') shops.set(tenantOf(u), [...(shops.get(tenantOf(u)) ?? []), u]);
  const groups: [string, string, UserAccount[]][] = [
    ['admins', 'Администраторы', admins],
    ...[...shops].map(([id, a]): [string, string, UserAccount[]] => [id, a.find((u) => u.role === 'manager')?.login ?? admins.find((u) => tenantOf(u) === id)?.login ?? 'Магазин без логина', a]).sort((a, b) => a[1].localeCompare(b[1], 'ru')),
  ];
  const add = <button type="button" className={wide ? 'btn' : 'btn xl'} id="btn_add_user" onClick={onAdd}><Ic n="plus" s={22} />Новый логин</button>;
  const when = (d: Date) => `${['сегодня', 'вчера'][daysBetween(d, new Date())] ?? longDate(d)} в${NB}${time(d)}`;
  const body = (
    <>
      {pages.length > 0 && (
        <section className="move" id="old_pages">
          <h2>Старая страница ещё у {count(pages.length, 'логина', 'логинов', 'логинов')}</h2>
          <p>{pages.map((x, i) => <React.Fragment key={x.by}>{i > 0 && ', '}<b>{x.by}</b> {!i && 'принял платёж '}{when(x.at)}</React.Fragment>)}. {pages.length > 1 ? 'У них' : 'Там'} сайт открыт с{NB}28{NB}декабря или раньше. {pages.length > 1 ? 'Пусть закроют страницу и откроют' : 'Нужно закрыть страницу и открыть'} снова.</p>
        </section>
      )}
      {old.length > 0 && (
        <section className="move" id="legacy_move_block">
          <h2>Старый вход ещё у {count(old.length, 'логина', 'логинов', 'логинов')}</h2>
          <p>{old.map((u) => u.login).join(', ')}. Перенос сохранит их логины, пароли и договоры. После переноса опубликуйте новые правила базы.</p>
          <button type="button" className="btn" id="btn_migrate_all" onClick={onMove} disabled={moving}>{moving ? 'Переносим…' : 'Перенести все'}</button>
        </section>
      )}
      <div className="lcols" id="users_list">
        {groups.map(([id, title, a]) => (
          <section className="grp" key={id}>
            <header><h2>{title}</h2><span>{logins(a.length)}</span></header>
            <ul className="lgs">{[...a].sort(byRole).map((u) => <Line key={u.id} u={u} me={me} sub={isStaffRole(u.role)} onDelete={onDelete} />)}</ul>
          </section>
        ))}
      </div>
    </>
  );
  return wide
    ? <WidePage title="Логины" right={<span className="rg"><PasswordLink onPassword={onPassword} />{add}</span>}>{body}</WidePage>
    : <Page title="Логины" cls="fabp">{body}<div className="fab">{add}</div></Page>;
}

// A login is made here, shown once with its password, and only then the window closes
export function NewLogin({ users, shops, tenant, onClose }: {
  users: UserAccount[];
  shops?: { id: string; name: string }[]; // the admin outside a shop chooses whose login it is
  tenant: string; // otherwise it is staff of this shop
  onClose: () => void;
}) {
  const [role, setRole] = useState<Role>(shops ? 'manager' : 'cashier'), [login, setLogin] = useState(''), [password, setPassword] = useState(''), [shop, setShop] = useState('');
  const [errors, setErrors] = useState<LoginErrors & { other?: string }>({}), [busy, setBusy] = useState(false), [done, setDone] = useState(false), [copied, setCopied] = useState(false);
  const site = location.host, shopName = shops?.find((s) => s.id === shop)?.name;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const wrong = checkLogin(login, password, users, !!shops && isStaffRole(role) && !shop);
    if (!Object.keys(wrong).length) {
      setBusy(true);
      setErrors({});
      Object.assign(wrong, await createAccount(login, password, role, shops ? shop : tenant));
      setBusy(false);
      if (!Object.keys(wrong).length) return setDone(true);
    }
    setErrors(wrong);
    document.getElementById(wrong.shop ? 'select_staff_shop' : wrong.login ? 'input_admin_new_login' : 'input_admin_new_password')?.focus();
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(`${site}\nЛогин: ${login.trim()}\nПароль: ${password.trim()}`); setCopied(true); } catch { setErrors({ other: 'Браузер не дал скопировать. Перепишите логин и пароль.' }); }
  };

  if (done) {
    return (
      <Sheet label="Логин создан" className="form" onClose={onClose}>
        <SheetHead title="Логин создан" sub={`${ROLE[role]}${role === 'manager' && shopName ? `, вход в магазин ${shopName}` : ''}`} art={<span className="ok lg2" aria-hidden="true"><Ic n="check" /></span>} onClose={onClose} />
        <dl className="give" id="alert_admin_success"><div><dt>Адрес сайта</dt><dd>{site}</dd></div><div><dt>Логин</dt><dd>{login.trim()}</dd></div><div><dt>Пароль</dt><dd>{password.trim()}</dd></div></dl>
        <p className="mut sm">Передайте их человеку сейчас: пароль больше нигде не показывается.{role === 'manager' && shopName && ' Старый логин этого магазина можно удалить.'}</p>
        <div role="alert">{errors.other && <Note>{errors.other}</Note>}</div>
        <div className="pair">
          <button type="button" className="btn xl" id="btn_copy_login" data-first onClick={copy}><Ic n={copied ? 'check' : 'copy'} s={22} /><span aria-live="polite">{copied ? 'Скопировано' : 'Скопировать'}</span></button>
          <button type="button" className="btn xl quiet2" id="btn_login_done" onClick={onClose}>Готово</button>
        </div>
      </Sheet>
    );
  }

  const pick = (r: Role) => { setRole(r); setErrors({}); if (r === 'admin') setShop(''); };
  return (
    <Sheet label={shops ? 'Новый логин' : 'Новый сотрудник'} className="form" onClose={onClose} locked={busy}>
      <SheetHead title={shops ? 'Новый логин' : 'Новый сотрудник'} onClose={onClose} locked={busy} />
      <form noValidate onSubmit={submit}>
        {shops ? (
          <>
            <div className="seg4" role="radiogroup" aria-label="Кто это">
              {([['manager', 'Магазин'], ['cashier', 'Кассир'], ['viewer', 'Просмотр'], ['admin', 'Админ']] as [Role, string][]).map(([r, t]) => <label key={r}><input type="radio" name="role" id={`btn_role_${r}`} checked={role === r} onChange={() => pick(r)} /><span>{t}</span></label>)}
            </div>
            {role === 'admin' ? <p className="mut sm">Видит договоры всех магазинов, создаёт и удаляет логины.</p> : (
              <Field id="select_staff_shop" label={role === 'manager' ? 'Для кого' : 'В каком магазине'} error={errors.shop}>
                {(aria) => (
                  <select {...aria} value={shop} onChange={(e) => { setShop(e.target.value); setErrors({}); }}>
                    <option value="">{role === 'manager' ? 'Новый магазин' : 'Выберите магазин'}</option>
                    {role === 'manager'
                      ? <optgroup label="Новый логин магазину, забывшему пароль">{shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
                      : shops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                )}
              </Field>
            )}
            {role === 'manager' && shopName ? <p className="mut sm">Магазин {shopName} снова войдёт со своими договорами. Старый логин потом удалите в списке.</p>
              : isStaffRole(role) && <p className="mut sm">{CAN[role as 'cashier' | 'viewer']}</p>}
          </>
        ) : (
          <div className="rol" role="radiogroup" aria-label="Кто это">
            {(['cashier', 'viewer'] as const).map((r) => <label key={r}><input type="radio" name="role" id={`btn_staff_${r}`} checked={role === r} onChange={() => pick(r)} /><span><Ic n={ICON[r]} s={22} /><b>{ROLE[r]}</b><small>{CAN[r]}</small></span></label>)}
          </div>
        )}
        <Field id="input_admin_new_login" label="Логин" autoCapitalize="none" spellCheck={false} value={login} error={errors.login} hint="Латинскими буквами без пробелов, от 3 знаков"
          onChange={(e) => { setLogin(e.target.value.replace(/\s+/g, '')); setErrors({ ...errors, login: undefined }); }} />
        <Field id="input_admin_new_password" label="Пароль" autoCapitalize="none" spellCheck={false} value={password} error={errors.password} hint="От 4 знаков"
          onChange={(e) => { setPassword(e.target.value); setErrors({ ...errors, password: undefined }); }} />
        <div role="alert">{errors.other && <Note id="alert_admin_error">{errors.other}</Note>}</div>
        <button type="submit" className="btn xl" id="btn_admin_add_user_submit" disabled={busy}>{busy ? 'Создаём…' : 'Создать'}</button>
      </form>
    </Sheet>
  );
}

export function PasswordSheet({ who, onDone, onClose }: { who: string; onDone: () => void; onClose: () => void }) {
  const [old, setOld] = useState(''), [fresh, setFresh] = useState(''), [busy, setBusy] = useState(false), [errors, setErrors] = useState<{ old?: string; fresh?: string; other?: string }>({});
  // Whoever comes by email needs a longer password; whoever has come through Google has none and gets a letter
  const user = auth.currentUser, email = user && realEmail(user), short = email ? 'От 8 знаков, с буквой и цифрой' : 'От 4 знаков', [sent, setSent] = useState(false);
  if (email && !hasPassword(user)) {
    const send = async () => {
      setBusy(true);
      setErrors({});
      try { await sendReset(auth, email); setSent(true); } catch (e) {
        console.error('Password letter not sent', e);
        setErrors({ other: noAnswer(e) ? 'Нет связи с сервером. Проверьте интернет.' : tooOften(e) ? 'Слишком много попыток. Подождите пару минут.' : 'Письмо не отправлено: сервер не ответил. Попробуйте ещё раз.' });
      }
      setBusy(false);
    };
    return (
      <Sheet label="Пароль для входа" className="form" onClose={onClose} locked={busy}>
        <SheetHead title={sent ? 'Проверьте почту' : 'Пароль для входа'} sub={email} onClose={onClose} locked={busy} />
        <p className="ask" id="password_by_letter">{sent ? 'Нажмите ссылку в письме и придумайте пароль. Вход через Google тоже останется. Письма нет? Загляните в «Спам», отправитель noreply.' : 'Вы входите через Google, пароля у вас ещё нет. Пришлём письмо, по ссылке из него вы его придумаете.'}</p>
        <div role="alert">{errors.other && <Note id="alert_password_error">{errors.other}</Note>}</div>
        <button type="button" className="btn xl" id="btn_password_letter" data-first onClick={sent ? onClose : send} disabled={busy}>{sent ? 'Понятно' : busy ? 'Отправляем…' : 'Отправить письмо'}</button>
      </Sheet>
    );
  }
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    let wrong: typeof errors = { ...(!old && { old: 'Впишите текущий пароль' }), ...(!goodPassword(fresh.trim(), !!email) && { fresh: email ? 'От 8 знаков, нужны буквы и цифры' : 'Новый пароль должен содержать минимум 4 символа' }) };
    if (!wrong.old && !wrong.fresh) {
      setBusy(true);
      setErrors({});
      wrong = await changeOwnPassword(old, fresh);
      setBusy(false);
      if (!Object.keys(wrong).length) return onDone();
    }
    setErrors(wrong);
    document.getElementById(wrong.old ? 'input_old_own_password' : 'input_new_own_password')?.focus();
  };
  return (
    <Sheet label="Сменить пароль" className="form" onClose={onClose} locked={busy}>
      <SheetHead title="Сменить пароль" sub={who} onClose={onClose} locked={busy} />
      <form noValidate id="form_own_password" onSubmit={submit}>
        <Field secret id="input_old_own_password" label="Текущий пароль" autoComplete="current-password" value={old} error={errors.old} onChange={(e) => { setOld(e.target.value); setErrors({ ...errors, old: undefined }); }} />
        <Field secret id="input_new_own_password" label="Новый пароль" autoComplete="new-password" value={fresh} error={errors.fresh} hint={short} onChange={(e) => { setFresh(e.target.value); setErrors({ ...errors, fresh: undefined }); }} />
        <div role="alert">{errors.other && <Note id="alert_password_error">{errors.other}</Note>}</div>
        <button type="submit" className="btn xl" id="btn_change_own_password" disabled={busy}>{busy ? 'Меняем…' : 'Сменить пароль'}</button>
      </form>
    </Sheet>
  );
}
