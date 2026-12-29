// Logins: who they are, how they are made, moved from the old sign-in and changed.
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import type { UserAccount } from './types';
import { changePassword, confirm, loginSaved } from './account';
import { auth, createLogin, db } from './firebase';

export type Role = UserAccount['role'];

// Shop (cabinet) a user belongs to; old not-yet-moved records used their own id as the shop id.
export const tenantOf = (u: UserAccount) => u.tenantId || u.id;
export const isLegacy = (u: UserAccount) => !u.tenantId;
export const isStaffRole = (r: Role) => r === 'viewer' || r === 'cashier';

// Transition from the old browser-side login: while the old open rules are still live, an old account
// (users/usr-... with a plain password) moves to Firebase Auth with the same login, password and shop.
// Contracts are not touched: they stay linked to the same shop id.
export const migrateLegacyAccount = async (legacy: UserAccount, pass: string) => {
  const uid = await createLogin(legacy.login, pass, legacy.id);
  // passwordHash: '' keeps the record valid for the old rules that are live during the move
  await setDoc(doc(db, 'users', uid), {
    id: uid, login: legacy.login, role: legacy.role, tenantId: legacy.id, createdAt: legacy.createdAt, passwordHash: '',
  });
  await deleteDoc(doc(db, 'users', legacy.id));
};

// What is wrong with a new login, by field. `shop` is asked only for staff created by the admin.
export type LoginErrors = Partial<Record<'login' | 'password' | 'shop', string>>;
export function checkLogin(login: string, password: string, users: UserAccount[], needsShop: boolean): LoginErrors {
  const l = login.trim(), p = password.trim(), e: LoginErrors = {};
  if (l.length < 3) e.login = l ? 'Логин должен содержать минимум 3 символа' : 'Впишите логин';
  else if (users.some((u) => u.login.toLowerCase() === l.toLowerCase())) e.login = `Логин «${l}» уже занят. Возьмите другой.`;
  if (p.length < 4) e.password = p ? 'Пароль должен содержать минимум 4 символа' : 'Впишите пароль';
  if (needsShop) e.shop = 'Выберите магазин';
  return e;
}

// Admin creates shops, admins and staff for any shop; a shop creates read-only staff and cashiers for itself.
// `tenant`: staff and an extra login of an existing shop join that shop; a new shop or admin gets its own.
export async function createAccount(login: string, password: string, role: Role, tenant: string): Promise<LoginErrors & { other?: string }> {
  const l = login.trim();
  try {
    const uid = await createLogin(l, password.trim());
    await setDoc(doc(db, 'users', uid), {
      id: uid, login: l, role, tenantId: (role !== 'admin' && tenant) || uid, createdAt: new Date().toLocaleDateString('ru-RU'),
    });
    loginSaved(l);
    return {};
  } catch (error: any) {
    console.error('Create login failed', error);
    if (error?.code === 'auth/email-already-in-use') return { login: `Логин «${l}» уже занят: возможно, им пользовался удалённый человек. Возьмите другой.` };
    if (error?.code === 'former-password') return { password: 'Этот пароль был у прежнего человека с таким логином. Придумайте другой.' };
    return { other: error?.code === 'permission-denied'
      ? 'База не разрешила сохранить. Если новые правила базы ещё не опубликованы, сначала опубликуйте их.'
      : 'Логин не создан: сервер не ответил. Проверьте связь и нажмите ещё раз.' };
  }
}

export async function changeOwnPassword(old: string, fresh: string): Promise<{ old?: string; fresh?: string; other?: string }> {
  const user = auth.currentUser;
  if (!user?.email) return { other: 'Вход устарел. Выйдите и войдите снова.' };
  try {
    await confirm(user, old);
    await changePassword(user, fresh.trim());
    return {};
  } catch (error: any) {
    console.error('Password change failed', error);
    if (error?.code === 'auth/invalid-credential' || error?.code === 'auth/wrong-password') return { old: 'Текущий пароль введён неверно' };
    if (error?.code === 'auth/weak-password') return { fresh: 'От 8 знаков, нужны буквы и цифры' };
    return { other: error?.code === 'auth/too-many-requests' ? 'Слишком много попыток. Подождите пару минут.' : 'Не удалось сменить пароль. Проверьте связь и повторите.' };
  }
}
