/// <reference types="vite/client" />
import { initializeApp, deleteApp, FirebaseOptions } from 'firebase/app';
import { initializeAuth, connectAuthEmulator, createUserWithEmailAndPassword, signInWithEmailAndPassword, browserLocalPersistence, indexedDBLocalPersistence, inMemoryPersistence, Auth } from 'firebase/auth';
import { getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import liveConfig from '../firebase-applet-config.json';

// Local checks only: `VITE_EMULATORS=1 npm run dev` talks to Firebase emulators (demo project), never to the live base.
const useEmulators = !!import.meta.env.VITE_EMULATORS;
const firebaseConfig: FirebaseOptions & { firestoreDatabaseId: string } =
  useEmulators ? { ...liveConfig, projectId: 'demo-mobicredit' } : liveConfig;

const withEmulator = (a: Auth) => {
  if (useEmulators) connectAuthEmulator(a, 'http://127.0.0.1:9099', { disableWarnings: true });
  return a;
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId); /* CRITICAL: The app will break without this line */
// Not getAuth(): on phones it makes every start wait for Google's popup sign-in scripts, which this app never uses.
// Sign-in is kept in localStorage; IndexedDB is listed only to pick up sessions saved there before.
export const auth = withEmulator(initializeAuth(app, { persistence: [browserLocalPersistence, indexedDBLocalPersistence] }));
if (useEmulators) connectFirestoreEmulator(db, '127.0.0.1', 8080);

// Firebase Auth needs an email; each login maps to a fixed hidden address that never receives mail.
export const loginToEmail = (login: string) => {
  const l = login.trim().toLowerCase();
  const local = /^[a-z0-9_-]+(\.[a-z0-9_-]+)*$/.test(l)
    ? l
    : 'x+' + Array.from(new TextEncoder().encode(l), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${local}@${firebaseConfig.authDomain}`;
};

// Firebase wants 6+ characters, old accounts may have 4; the prefix keeps their passwords working.
export const authPassword = (password: string) => `mc-${password}`;

// Creates (or, with the same password, reuses) a login without signing the current user out:
// the sign-up runs in a throwaway second Firebase app.
export async function createLogin(login: string, password: string): Promise<string> {
  const tmp = initializeApp(firebaseConfig, `create-${Date.now()}`);
  try {
    const tmpAuth = withEmulator(initializeAuth(tmp, { persistence: inMemoryPersistence }));
    const email = loginToEmail(login);
    try {
      return (await createUserWithEmailAndPassword(tmpAuth, email, authPassword(password))).user.uid;
    } catch (e: any) {
      if (e?.code !== 'auth/email-already-in-use') throw e;
      try {
        return (await signInWithEmailAndPassword(tmpAuth, email, authPassword(password))).user.uid;
      } catch {
        throw e;
      }
    }
  } finally {
    await deleteApp(tmp);
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  }
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo: auth.currentUser?.providerData?.map(provider => ({
        providerId: provider.providerId,
        email: provider.email,
      })) || []
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
