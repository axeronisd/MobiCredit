// The password kept by the site before 10.12.2026 becomes a usual sign-in, loaded only for such phones. False: the password no longer fits.
import { initializeApp } from 'firebase/app';
import { browserLocalPersistence, connectAuthEmulator, initializeAuth, signInWithEmailAndPassword } from 'firebase/auth';
import liveConfig from '../firebase-applet-config.json';
import { authPassword, loginToEmail } from '../src/account';

const emulators = !!import.meta.env.VITE_EMULATORS;
const auth = initializeAuth(initializeApp(emulators ? { ...liveConfig, projectId: 'demo-mobicredit' } : liveConfig), { persistence: browserLocalPersistence });
if (emulators) connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });

const over = ['auth/invalid-credential', 'auth/wrong-password', 'auth/invalid-login-credentials', 'auth/user-not-found', 'auth/user-disabled'];
export const enter = (login: string, password: string) =>
  signInWithEmailAndPassword(auth, loginToEmail(login), authPassword(password)).then(() => true, (e) => { if (over.includes(e?.code)) return false; throw e; });
