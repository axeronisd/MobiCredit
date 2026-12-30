// Ways into the service: a login given out by a shop or the admin, a real email with a password, Google.
// Letters, Google and password reset are done by Firebase; a new shop is made by the server (server/index.ts).
import {
  createUserWithEmailAndPassword, EmailAuthProvider, getRedirectResult, GoogleAuthProvider, linkWithCredential, linkWithRedirect,
  reauthenticateWithCredential, sendEmailVerification, sendPasswordResetEmail, signInWithCustomToken, signInWithEmailAndPassword,
  signInWithRedirect, updatePassword, verifyBeforeUpdateEmail, type Auth, type User,
} from 'firebase/auth';
import liveConfig from '../firebase-applet-config.json' with { type: 'json' };

// Firebase Auth needs an email; a login without one maps to a fixed hidden address that never receives mail.
// Always this domain, whatever authDomain the page uses: the addresses are already in the base.
const HIDDEN = `@${liveConfig.authDomain}`;
export const loginToEmail = (login: string) => {
  const l = login.trim().toLowerCase();
  const local = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(l)
    ? l
    : 'x+' + Array.from(new TextEncoder().encode(l), (b) => b.toString(16).padStart(2, '0')).join('');
  return local + HIDDEN;
};
export const realEmail = (user: Pick<User, 'email'>) => (user.email && !user.email.endsWith(HIDDEN) ? user.email : null);

// Firebase wants 6+ characters, old accounts may have 4; the prefix keeps their passwords working.
// A password set from the letter comes without it, so both are tried.
export const authPassword = (password: string) => `mc-${password}`;
export const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text.trim());

export class ApiError extends Error {
  status: number;
  more: { field?: string; used?: 'phone' | 'email' };
  constructor(status: number, { error, ...more }: { error?: string }) {
    super(error || 'Сервис временно недоступен. Попробуйте позже.');
    this.status = status;
    this.more = more;
  }
}
export async function api<T = { ok: true }>(path: string, body: object, user?: User | null): Promise<T> {
  const token = user && await user.getIdToken();
  const r = await fetch(`/api/${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', ...(token && { authorization: `Bearer ${token}` }) }, body: JSON.stringify(body), signal: AbortSignal.timeout?.(30_000),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data);
  return data;
}

// What a refusal means for the person: no connection, too many tries, or something else
export const noAnswer = (e: any) => e?.code === 'auth/network-request-failed' || e?.code === 'auth/timeout' || e?.name === 'TimeoutError' || e instanceof TypeError;
export const tooOften = (e: any) => e?.code === 'auth/too-many-requests' || e?.code === 'auth/quota-exceeded' || e?.status === 429;

const notFit = (e: any) => ['auth/invalid-credential', 'auth/wrong-password', 'auth/user-not-found', 'auth/invalid-login-credentials'].includes(e?.code);
async function fits(auth: Auth, tries: [email: string, password: string][]) {
  for (const [i, [email, password]] of tries.entries()) {
    try { return (await signInWithEmailAndPassword(auth, email, password)).user; } catch (e) { if (!notFit(e) || i === tries.length - 1) throw e; }
  }
  throw new Error('nothing to try');
}

// `server`: is there a server that can find a login after it got an email
export async function enter(auth: Auth, who: string, password: string, server: unknown = true): Promise<User> {
  const hidden = loginToEmail(who), prefixed = authPassword(password);
  // Some old logins look like an email, so they are tried last
  if (isEmail(who)) return fits(auth, [[who.trim(), password], [who.trim(), prefixed], [hidden, prefixed]]);
  try {
    return await fits(auth, [[hidden, prefixed]]);
  } catch (e) {
    if (!notFit(e) || !await server) throw e;
    // The login may have got a real email since: only the server knows which
    // A refusal, or no server at all, is the usual "wrong login or password"; trouble on the way to it is not
    const moved = await api<{ token?: string }>('login', { email: hidden, password }).catch((no) => { throw no.status && no.status !== 429 && no.status < 500 ? e : no; });
    if (!moved.token) throw e;
    return (await signInWithCustomToken(auth, moved.token)).user;
  }
}

// What to show a signed-in person: the shop, "check your mail", "name your shop", or that the access is switched off
export type Step = 'shop' | 'mail' | 'new' | 'closed';
export const stepOf = (user: Pick<User, 'email' | 'emailVerified'>, hasProfile: boolean): Step =>
  hasProfile ? 'shop' : !realEmail(user) ? 'closed' : user.emailVerified ? 'new' : 'mail';

// Logins given out by a shop keep the old rule of 4 characters, nobody is locked out; whoever comes by email needs 8 with letters and digits
export const passwordGaps = (password: string, byEmail: boolean) => ({ short: password.length < (byEmail ? 8 : 4), plain: byEmail && !(/\p{L}/u.test(password) && /\d/.test(password)) });
export const goodPassword = (password: string, byEmail: boolean) => { const g = passwordGaps(password, byEmail); return !g.short && !g.plain; };
const demand = (password: string, byEmail: boolean) => { if (!goodPassword(password, byEmail)) throw Object.assign(new Error('Weak password'), { code: 'auth/weak-password' }); };

const home = (done = 'mail') => ({ url: `${location.origin}/?${done}=ok` }); // where the page behind the letter offers to go next
export async function signUp(auth: Auth, email: string, password: string) {
  demand(password, true);
  const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
  return user; // the letter is sent by the "check your mail" screen, so a failed letter can simply be sent again
}
export const sendLetter = (user: User) => sendEmailVerification(user, home());
// Before the first letter was opened the person noticed a mistake in the address
export const sendLetterTo = (user: User, email: string) => verifyBeforeUpdateEmail(user, email.trim(), home());
export async function letterOpened(user: User) {
  await user.reload();
  if (user.emailVerified) await user.getIdToken(true); // the server and the rules look into the token
  return user.emailVerified;
}
export const sendReset = (auth: Auth, email: string) => sendPasswordResetEmail(auth, email.trim(), home('pass'));

// ---- Google. The page itself goes there and comes back. A window beside it was opened only after Google's scripts had come,
// and by then an iPhone or a slow line had blocked it; opened from the home screen icon it could not answer at all.
const provider = () => { const g = new GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return g; };
// Never ends well: either the page is gone, or this is the way back. "Back" from Google may bring the page as it was left.
const away = (left: Promise<never>) => Promise.race([left, new Promise<never>((_, no) => {
  addEventListener('pageshow', (e) => { if (e.persisted) no({ code: 'auth/user-cancelled' }); }, { once: true });
})]);
export const enterWithGoogle = (auth: Auth) => away(signInWithRedirect(auth, provider()));
export const addGoogle = (user: User) => away(linkWithRedirect(user, provider()));
// Is this page the one Google sends back to. Firebase takes its own mark away as soon as it starts, so this is read before.
export const cameGoogle = Object.keys(globalThis.sessionStorage ?? {}).some((k) => k.startsWith('firebase:pendingRedirect'));
export async function fromGoogle(auth: Auth) {
  const result = await getRedirectResult(auth);
  return result && { user: result.user, linked: result.operationType === 'link', credential: GoogleAuthProvider.credentialFromResult(result) };
}
// Empty when the person has just gone back; 'browser' when Google cannot be opened in this browser at all
export const googleTrouble = (e: any): string =>
  ['auth/user-cancelled', 'auth/redirect-cancelled-by-user'].includes(e?.code) ? '' :
  ['auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'].includes(e?.code) ? 'browser' :
  e?.code === 'auth/credential-already-in-use' ? 'Этот Google уже привязан к другому магазину. Выберите другой.' :
  noAnswer(e) ? 'Нет связи с сервером. Проверьте интернет.' :
  tooOften(e) ? 'Слишком много попыток. Подождите пару минут.' :
  'Google сейчас не отвечает. Войдите с паролем или попробуйте позже.';
// "I already have a shop" after Google made an empty account: give the empty one up, sign in as before, add Google there.
// The password is tried first: a wrong one must leave everything as it was.
export async function joinGoogle(auth: Auth, empty: User, credential: NonNullable<ReturnType<typeof GoogleAuthProvider.credentialFromResult>>, who: string, password: string) {
  const user = await enter(auth, who, password);
  try {
    await empty.delete(); // Firebase signs out after it, so once more below
    return { user: (await linkWithCredential(await enter(auth, who, password), credential)).user, linked: true };
  } catch (e) {
    console.error('Google not linked', e);
    return { user: auth.currentUser ?? await enter(auth, who, password), linked: false };
  }
}
// The address this person can be reached at: their own one, or the one Google gave
export const mailOf = (user: User) => realEmail(user) ?? user.providerData.find((p) => p.providerId === 'google.com')?.email ?? null;
export const hasPassword = (user: User) => user.providerData.some((p) => p.providerId === 'password');

// ---- own account
export const confirm = async (user: User, password: string) => {
  try { await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email!, authPassword(password))); }
  catch (e) {
    if (!notFit(e) || !realEmail(user)) throw e;
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email!, password));
  }
};
export const changePassword = async (user: User, password: string) => {
  demand(password, !!realEmail(user));
  await updatePassword(user, authPassword(password));
};
// ---- a login given out by a shop or the admin. `auth` belongs to a throwaway app, so nobody is signed out.
// A deleted person keeps the account in Firebase, only the profile is gone. Such an account is taken over, but never with the
// password it had: the former person knows it. `shopOf` reads the profile of that account: null when there is none.
// `movedFrom`: the old record that moves here, its own password stays.
const known = new Map<string, { pass: string; own: boolean }>(); // passwords that opened an account without a profile; `own`: this page has made it
export const loginSaved = (login: string) => { known.delete(loginToEmail(login)); }; // the profile is written, from now on the login is taken
export async function takeLogin(auth: Auth, shopOf: (uid: string) => Promise<string | null>, login: string, password: string, movedFrom?: string): Promise<string> {
  const email = loginToEmail(login), pass = authPassword(password), was = known.get(email);
  try {
    const { uid } = (await createUserWithEmailAndPassword(auth, email, pass)).user;
    known.set(email, { pass, own: true });
    return uid;
  } catch (e: any) {
    if (e?.code !== 'auth/email-already-in-use') throw e;
    const by = (p?: string) => (p ? signInWithEmailAndPassword(auth, email, p).then((r) => r.user, (x) => { if (notFit(x)) return null; throw x; }) : null);
    const user = await by(pass) ?? await by(was?.pass);
    if (!user) throw e;
    const shop = await shopOf(user.uid);
    if (shop !== null && shop !== movedFrom) throw e;
    if (movedFrom) return user.uid; // also when it moved last time and only the old record was left
    if (!was?.own && (!was || was.pass === pass)) {
      known.set(email, { pass, own: false });
      throw Object.assign(new Error('The password of a deleted person'), { code: 'former-password' });
    }
    if (was.pass !== pass) await updatePassword(user, pass);
    known.set(email, { pass, own: true });
    return user.uid;
  }
}

// The address changes only when the link in the letter is opened; until then everything is as before.
export async function addEmail(user: User, password: string, email: string) {
  await confirm(user, password);
  await api('keep-login', {}, user); // first: after the letter the server alone can find this login
  await verifyBeforeUpdateEmail(user, email.trim(), home());
}

// Browsers inside other apps: Google refuses to open there
export function inApp(ua = navigator.userAgent, w: object = globalThis): 'Instagram' | 'Facebook' | 'TikTok' | 'Telegram' | null {
  if (/Instagram/.test(ua)) return 'Instagram';
  if (/FBAN|FBAV/.test(ua)) return 'Facebook';
  if (/musical_ly|BytedanceWebview|trill_/i.test(ua)) return 'TikTok';
  return 'TelegramWebviewProxy' in w || /Telegram/.test(ua) ? 'Telegram' : null;
}
