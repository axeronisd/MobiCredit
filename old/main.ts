// All that is left on the old address: takes the sign-in kept in this browser to the new one, without the password (server/index.ts, leave).
// The sign-in stays here too until the server says to forget it, so the previous site can be brought back with everybody still inside.
// Firebase's own code is not used for that: when Google fails, it throws the kept sign-in away at start.
import liveConfig from '../firebase-applet-config.json';
import address from '../site.json';

const emulators = !!import.meta.env.VITE_EMULATORS; // local checks only
const $ = (id: string) => document.getElementById(id)!;
const login = localStorage.getItem('installments-saved-login') ?? '';
const signIn = address.site + location.pathname + location.search + (login && `#login=${encodeURIComponent(login)}`), signInScreen = () => location.replace(signIn);
const post = (url: string, body: BodyInit) => fetch(url, { method: 'POST', body, signal: AbortSignal.timeout?.(20_000) });

// Where Firebase keeps a sign-in: localStorage, and IndexedDB for those who last came before 29.12.2026
const KEY = `firebase:authUser:${liveConfig.apiKey}:[DEFAULT]`, BASE = 'firebaseLocalStorageDb', TABLE = 'firebaseLocalStorage';
const inBase = () => new Promise<any>((found, fail) => {
  setTimeout(() => fail(new Error('IndexedDB is silent')), 5000);
  const opening = indexedDB.open(BASE);
  opening.onupgradeneeded = () => { found(null); opening.transaction!.abort(); }; // there was no such base, do not leave an empty one
  opening.onerror = () => fail(opening.error);
  opening.onsuccess = () => {
    const base = opening.result;
    if (!base.objectStoreNames.contains(TABLE)) { base.close(); return found(null); }
    const reading = base.transaction(TABLE).objectStore(TABLE).get(KEY);
    reading.onsuccess = () => { base.close(); found(reading.result?.value ?? null); };
    reading.onerror = () => fail(reading.error);
  };
});
const kept = async () => JSON.parse(localStorage.getItem(KEY) ?? 'null') ?? await inBase();

// A fresh pass by the kept sign-in; null when Google says the sign-in is over. Any other answer is trouble, not a reason to ask for the password.
async function pass(refresh_token: string): Promise<string | null> {
  const r = await post(`${emulators ? 'http://127.0.0.1:9099/' : 'https://'}securetoken.googleapis.com/v1/token?key=${liveConfig.apiKey}`, new URLSearchParams({ grant_type: 'refresh_token', refresh_token }));
  const answer = await r.json();
  if (r.ok) return answer.id_token;
  if (/^(TOKEN_EXPIRED|USER_DISABLED|USER_NOT_FOUND|INVALID_REFRESH_TOKEN)/.test(answer.error?.message)) return null;
  throw new Error(`Google ${r.status} ${answer.error?.message}`);
}

async function move() {
  $('trouble').hidden = true;
  $('wait').hidden = false;
  try {
    let user = await kept();
    // Until 10.12.2026 the site kept the password itself. Phones that have not opened it since are let in once, as the previous site did.
    const password = localStorage.getItem('isLoggedIn') === 'true' && login && localStorage.getItem('installments-saved-password');
    if (!user && password && await (await import('./password')).enter(login, password)) user = await kept();
    ['installments-users-v1', 'installments-saved-password', 'clients-database-v2', 'isLoggedIn', 'installments-current-user'].forEach((k) => localStorage.removeItem(k));
    const token = user && await pass(user.stsTokenManager.refreshToken);
    if (!token) return signInScreen();

    // Without a content type of JSON the browser asks no permission beforehand: one request instead of two
    const r = await post(`${address.site}/api/leave`, JSON.stringify({ token }));
    if (r.status === 401 || r.status === 403) return signInScreen();
    const { code, forget } = await r.json();
    if (!r.ok) throw new Error(`leave ${r.status}`);
    if (forget) { localStorage.removeItem(KEY); indexedDB.deleteDatabase(BASE); }
    if (code) location.replace(`${address.site}/#move=${code}`); else signInScreen();
  } catch (e) {
    console.error('Sign-in not moved', e);
    ($('password') as HTMLAnchorElement).href = signIn;
    $('wait').hidden = true;
    $('trouble').hidden = false;
  }
}
$('again').addEventListener('click', move);
move();
