import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ClientInstallment, UserAccount } from './types';
import { contractsReport, scheduleReport, paymentsReport, contractStatus, balanceProblems, balanceReport, downloadCsv } from './report';
import { applyPayment, undoPayment, editContract, dueWithin, sortClients, SORT_LABEL, SortMode, type ContractTerms } from './contract';
import { printSchedule } from './print';
import { homeGroups, matches, owedNow, shopTotals, takenInMonth, takenOn } from './plan';
import { contractOf, newDraft, sameContract, type Draft } from './draft';
import { isLegacy, isStaffRole, migrateLegacyAccount, tenantOf } from './accounts';
import { Ask, Ic, Mini, Note, NotesCtx, StackDefs, useWide, type Question } from './ui/parts';
import { Login } from './ui/Login';
import { HomePhone, HomeWide, Picker } from './ui/Home';
import { ClientsPhone, ClientsWide, OrderSheet, PAGE, STATUS, type ClientsProps, type Period, type StatusTab } from './ui/Clients';
import { Accepted, ContractPhone, ContractSlab, fullName, type ContractProps } from './ui/Contract';
import { ContractMenu, EditSheet } from './ui/Edit';
import { NewContract } from './ui/New';
import { PaySheet } from './ui/PaySheet';
import { CashPhone, CashSlab, CashWide } from './ui/Cash';
import type { ShopRow } from './ui/Shops';
import { Help } from './ui/Help';
import { EmptyClients, EmptySlab, EmptyWide, LoadingPhone, LoadingWide, More, Side, TabBar, Trouble, type Tab } from './ui/Shell';
import { later } from './ui/later';
import { inShort, inWords, NoPay, Refuse, TermBar, type TermProps } from './ui/Term';
import { cap, longDate, NB, ROLE_SHORT, som, time } from './ui/words';
import { collection, doc, deleteDoc, onSnapshot, query, where, getDoc, getDocs } from 'firebase/firestore';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, type OAuthCredential, type User } from 'firebase/auth';
import { db, auth, handleFirestoreError, OperationType, changeContract, createContract, SaveError, loginToEmail, authPassword } from './firebase';
import { ApiError, enter, enterWithGoogle, googleTrouble, inApp, joinGoogle, mailOf, noAnswer, realEmail, stepOf, tooOften } from './account';
import { useTenants } from './tenants';
import { termOf, today as bishkek, type Tenant } from './term';
import { lastWays, serverNow, useWays } from './ways';

// Come later than the first screen: few people need them on a given day
const Join = later(() => import('./ui/Join').then((m) => m.Join));
const Forgot = later(() => import('./ui/Forgot').then((m) => m.Forgot));
const InApp = later(() => import('./ui/Forgot').then((m) => m.InApp));
// The admin's screens and the logins are opened seldom; they are fetched while the contracts are loading
const users_ = () => import('./ui/Users'), shops_ = () => import('./ui/Shops');
const Staff = later(() => users_().then((m) => m.Staff)), Logins = later(() => users_().then((m) => m.Logins)), NewLogin = later(() => users_().then((m) => m.NewLogin)), PasswordSheet = later(() => users_().then((m) => m.PasswordSheet));
const Shops = later(() => shops_().then((m) => m.Shops));
const ShopTerm = later(() => import('./ui/Admin').then((m) => m.ShopTerm)), NewShops = later(() => import('./ui/Admin').then((m) => m.NewShops));
const Mail = later(() => import('./ui/Mail').then((m) => m.Mail));
const Plan = later(() => import('./ui/Plan').then((m) => m.Plan));
const Welcome = later(() => import('./ui/Welcome').then((m) => m.Welcome));

// The page behind a letter from Firebase leads here
const came = new URLSearchParams(location.search);
const cameNote = came.has('mail') ? 'Почта подтверждена. Войдите с ней и своим паролем.' : came.has('pass') ? 'Пароль изменён. Войдите с новым.' : null;
// Back from Finik: the number of the payment stays in the address until its answer has been seen
const cameBill = /^[0-9a-f-]{36}$/.test(came.get('paid') ?? '') ? came.get('paid') : null;
if (cameNote) history.replaceState(null, '', location.pathname);

// The old version kept users signed in with the password saved in the browser: take it once so the update
// does not log anyone out (many never typed it again), then wipe every old copy of passwords and contracts.
let oldSession: { login: string; password: string; signedIn: boolean } | null = {
  login: localStorage.getItem('installments-saved-login') || '',
  password: localStorage.getItem('installments-saved-password') || '',
  signedIn: localStorage.getItem('isLoggedIn') === 'true',
};
if (!oldSession.login || !oldSession.password) oldSession = null;
['installments-users-v1', 'installments-saved-password', 'clients-database-v2', 'isLoggedIn', 'installments-current-user']
  .forEach((k) => localStorage.removeItem(k));

const loginErrorText = (e: any, ways?: unknown) =>
  noAnswer(e) ? 'Нет связи с сервером. Проверьте интернет.' :
  tooOften(e) ? 'Слишком много попыток. Подождите пару минут.' :
  e instanceof ApiError ? e.message :
  e?.code === 'auth/operation-not-allowed' ? 'Вход по паролю не включён в Firebase (Authentication → Sign-in method → Email/Password).' :
  ways ? 'Неверный логин или пароль. Попробуйте снова.' : 'Неверный логин или пароль. Забыли пароль? Новый вход даст тот, кто выдал вам логин.';

const getClientCreatedAt = (client: ClientInstallment): Date => {
  if (client.createdAt) {
    return new Date(client.createdAt);
  }
  // Safe Fallback if client has no createdAt timestamp in DB yet
  const idParts = client.id.split('-');
  if (idParts[0] === 'cl' && idParts[1] && !isNaN(Number(idParts[1])) && idParts[1].length > 6) {
    return new Date(Number(idParts[1]));
  }
  // For cl-1, cl-2, cl-3 from INITIAL_CLIENTS which represent historic samples from May 2026
  if (client.id === 'cl-1') return new Date('2026-05-15T12:00:00Z');
  if (client.id === 'cl-2') return new Date('2026-05-10T12:00:00Z');
  if (client.id === 'cl-3') return new Date('2026-05-20T12:00:00Z');
  
  return new Date(); // fallback safe
};

export default function App() {
  const [users, setUsers] = useState<UserAccount[]>([]);

  // Authentication: Firebase Auth keeps the session, the profile users/{uid} gives role and shop
  const [authReady, setAuthReady] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState(false);
  const [profileRetry, setProfileRetry] = useState(0);
  const [currentUser, setCurrentUser] = useState<UserAccount | null>(null);
  const canEdit = currentUser?.role === 'admin' || currentUser?.role === 'manager';
  const canPay = canEdit || currentUser?.role === 'cashier'; // cashier: accepts payments, nothing else

  const [login, setLogin] = useState(() => {
    return localStorage.getItem('installments-saved-login') || '';
  });
  // Old version kept the password typed in on the login form after «Выйти»: keep that once
  const [password, setPassword] = useState(() => (oldSession && !oldSession.signedIn ? oldSession.password : ''));
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNote, setLoginNote] = useState(cameNote ?? (cameBill && 'Войдите, чтобы увидеть, прошла ли оплата.'));
  // Somebody on the way to a shop of their own: filling the form, or already signed in but without a shop
  const [join, setJoin] = useState<{ user: User | null; step: 'signup' | 'mail' | 'new' } | null>(null);
  const [google, setGoogle] = useState<OAuthCredential | null>(null); // came through Google just now
  const [aside, setAside] = useState<'forgot' | 'app' | null>(null); // a window over the sign-in
  const switching = useRef(false); // from an empty Google account to the old shop: the steps in between are not shown

  const wide = useWide();
  const [activeTab, setActiveTab] = useState<Tab>('home');
  // What is open for the chosen client: on a phone it covers the list, on a computer it stands on the right
  const [view, setView] = useState<'list' | 'card' | 'done'>('list');
  const [paying, setPaying] = useState(false);
  const [picker, setPicker] = useState<'pay' | 'remind' | 'find' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [ordering, setOrdering] = useState(false); // order and period of the list
  const [adding, setAdding] = useState(false); // new login
  const [refused, setRefused] = useState<{ what: 'pay' | 'new'; shop?: string } | null>(null); // a closed action was pressed
  const [termShop, setTermShop] = useState<string | null>(null), [newShops, setNewShops] = useState(false), [mailing, setMailing] = useState<string | null>(null); // windows: the term of a shop, settings, "Почта для входа"
  const [changingPassword, setChangingPassword] = useState(false);
  const [helpOut, setHelpOut] = useState(false); // help opened from the sign-in form

  // Our own windows instead of confirm() and alert()
  const [question, setQuestion] = useState<Question | null>(null);
  const ask = (q: Omit<Question, 'done'>) => new Promise<boolean>((answer) => {
    setQuestion({ ...q, done: (ok) => { setQuestion(null); answer(ok); } });
  });
  const tell = (title: string, text?: string) => ask({ title, text, yes: 'Понятно' });

  // A short word that it is done; it goes away by itself
  const [toast, setToast] = useState('');
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const [migrating, setMigrating] = useState(false);

  // Installments state
  const [clients, setClients] = useState<ClientInstallment[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [serverLost, setServerLost] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const see = () => setOnline(navigator.onLine);
    addEventListener('online', see);
    addEventListener('offline', see);
    return () => { removeEventListener('online', see); removeEventListener('offline', see); };
  }, []);
  const off = serverLost || !online;
  const ways = useWays(online);
  // Brought beforehand, so that "Создать магазин" opens at once even on a slow line
  useEffect(() => { if (ways?.launched && !currentUser) import('./ui/Join').catch(() => {}); }, [ways?.launched, !currentUser]);
  const [dataLoadError, setDataLoadError] = useState(false);
  const [dataRetry, setDataRetry] = useState(0);
  const tenants = useTenants(currentUser, dataRetry);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (switching.current) return;
      if (!user) {
        const old = oldSession?.signedIn ? oldSession : null;
        oldSession = null;
        if (old) {
          try {
            await signInWithLogin(old.login, old.password);
            return; // the listener fires again with the signed-in user
          } catch {
            // saved password no longer valid: show the login form
          }
        }
        setCurrentUser(null);
        setJoin((j) => j && { user: null, step: 'signup' });
        setGoogle(null);
        setProfileLoadError(false);
        setAuthReady(true);
        return;
      }

      setAuthReady(false);
      setProfileLoadError(false);
      try {
        // A deleted login has no profile, and the rules answer with a refusal instead of "no such record"
        const read = () => getDoc(doc(db, 'users', user.uid)).catch((e) => { if (e?.code === 'permission-denied') return null; throw e; });
        let snap = await read();
        if (!snap?.exists() && realEmail(user)) {
          // The letter may have been opened on another device: this one's pass does not know it yet
          await user.reload();
          await user.getIdToken(true);
          snap = await read();
        }
        if (!active) return;
        if (snap?.exists()) {
          const profile = snap.data() as UserAccount;
          if (profile.tenantId) {
            setCurrentUser(profile);
            setJoin(null);
            setLoginNote(null);
            setAuthReady(true);
            return;
          }
        }

        // A confirmed missing/disabled profile is different from a temporary read failure.
        setCurrentUser(null);
        const step = stepOf(user, false);
        if (step === 'mail' || step === 'new') return setJoin({ user, step });
        setLoginError('Доступ для этого логина отключён. Обратитесь к администратору.');
        await signOut(auth);
      } catch (e) {
        if (!active || auth.currentUser !== user) return; // signed out meanwhile: the listener is called for that
        console.error('Profile read failed; keeping the Firebase session:', e);
        setProfileLoadError(true);
      } finally {
        if (active) setAuthReady(true);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [profileRetry]);

  // Sync users and clients with Firestore: admin sees everything, others only their shop (rules enforce the same)
  useEffect(() => {
    if (!currentUser) {
      setUsers([]);
      setClients([]);
      return;
    }
    setUsersLoaded(false);
    setClientsLoaded(false);
    setDataLoadError(false);
    const scoped = (name: string) => currentUser.role === 'admin'
      ? collection(db, name)
      : query(collection(db, name), where('tenantId', '==', currentUser.tenantId));

    const unsubscribeUsers = onSnapshot(scoped('users'), { includeMetadataChanges: true }, (snapshot) => {
      setUsers(snapshot.docs.map((d) => d.data() as UserAccount));
      setUsersLoaded((was) => was || !snapshot.metadata.fromCache);
    }, (error) => {
      console.error('Users subscription failed:', error);
      setDataLoadError(true);
    });

    const unsubscribeClients = onSnapshot(scoped('clients'), { includeMetadataChanges: true }, (snapshot) => {
      const clientsList = snapshot.docs.map((d) => d.data() as ClientInstallment);
      clientsList.sort((a, b) => b.id.localeCompare(a.id));
      setClients(clientsList);
      // Once loaded, a lost connection must not take the open card and the typed sum away: only warn about it
      setClientsLoaded((was) => was || !snapshot.metadata.fromCache);
      setServerLost(snapshot.metadata.fromCache);
    }, (error) => {
      console.error('Clients subscription failed:', error);
      setDataLoadError(true);
    });

    return () => {
      unsubscribeUsers();
      unsubscribeClients();
    };
  }, [currentUser, dataRetry]);

  const shopLogin = (tenantId?: string) => users.find((u) => !isStaffRole(u.role) && tenantOf(u) === tenantId)?.login;
  // One entry per shop, even when a shop got a second login after a forgotten password
  const shops = users.filter((u) => u.role === 'manager' && shopLogin(tenantOf(u)) === u.login);

  // Contracts whose shop has no login any more, or never had one, must stay in sight of the admin
  const shopName = (tenantId?: string) => shopLogin(tenantId) || (tenantId ? 'Магазин без логина' : 'Без магазина');
  const shopList = shops.map((u) => ({ id: tenantOf(u), name: u.login }));

  // General dashboard controls
  const [searchTerm, setSearchTerm] = useState('');
  const [clientStatusTab, setClientStatusTab] = useState<StatusTab>('all');
  const [sortMode, setSortMode] = useState<SortMode>(() => (localStorage.getItem('mc-sort') as SortMode) in SORT_LABEL ? localStorage.getItem('mc-sort') as SortMode : 'debt');
  const [rows, setRows] = useState(PAGE); // how much of the list is drawn; kept while a contract is open
  const [selectedTenantFilter, setSelectedTenantFilter] = useState<string>('all'); // the shop the admin has entered
  const [openedClient, setSelectedClient] = useState<ClientInstallment | null>(null);
  const [created, setCreated] = useState<ClientInstallment | null>(null); // just written, until the list from the server has it
  // Always the live contract, so the card shows payments taken on other devices
  const selectedClient = openedClient && (clients.find((c) => c.id === openedClient.id) ?? (created?.id === openedClient.id ? created : null));
  const listScrollPos = useRef(0);

  useEffect(() => {
    if (currentUser?.role === 'admin') shops_().catch(() => {}); // a failed one is asked for again when it is opened
    if (currentUser && !isStaffRole(currentUser.role)) users_().catch(() => {});
  }, [currentUser?.role]);

  // The term of the shop on the screen. A shop without a record is free forever and has no term at all.
  const aboutShop = (id?: string): TermProps | null => {
    const t = currentUser && tenants.map?.get(id ?? '');
    return t ? { term: termOf(t, serverNow()), role: currentUser.role, today: bishkek(serverNow()), phone: t.phone ?? '', onPlan: () => { setRefused(null); if (currentUser.role === 'admin') setTermShop(t.id); else goTab('plan'); } } : null;
  };
  // New contracts and payments of a closed shop are refused by the base to everybody, the admin too; the rest works
  const isShut = (id?: string) => aboutShop(id)?.term.kind === 'expired';
  const atShop = currentUser?.role === 'admin' ? selectedTenantFilter : currentUser?.tenantId;
  const tenant = tenants.map?.get(atShop ?? ''), aboutTerm = aboutShop(atShop), term = aboutTerm?.term, shut = term?.kind === 'expired';

  const [bill, setBill] = useState(cameBill);
  const forgetBill = () => { setBill(null); if (location.search) history.replaceState(null, '', location.pathname); };
  useEffect(() => {
    if (!bill || !currentUser || !tenants.ready) return;
    if (term && term.kind !== 'free' && currentUser.role === 'manager') setActiveTab('plan');
    else forgetBill();
  }, [bill, currentUser, tenants.ready]);

  const openClient = (c: ClientInstallment, to: 'pay' | 'card') => {
    if (to === 'pay' && isShut(c.tenantId)) return setRefused({ what: 'pay', shop: c.tenantId });
    if (view === 'list') listScrollPos.current = window.scrollY;
    setPicker(null);
    setSelectedClient(c);
    setPaymentSuccess(null);
    setPaymentError(null);
    setPayAmount(to === 'pay' ? String(owedNow(c, new Date())) : '');
    setPaying(to === 'pay');
    if (to === 'card' || view === 'done') setView(to === 'card' ? 'card' : 'list');
    if (to === 'card' && !wide) window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // A new contract with an unknown outcome is not left silently: the answer decides whether its number is given up
  const mayLeave = async () => {
    if (activeTab !== 'new' || !draft?.sent) return true;
    const ok = await ask({
      title: 'Закрыть договор?', no: 'Вернуться к договору', yes: 'Закрыть',
      text: 'Сервер не ответил, создан он или нет. Если закрыть, введённое пропадёт. Прежде чем вводить заново, посмотрите в «Клиентах», нет ли там этого договора.',
    });
    if (ok) setDraft(null);
    return ok;
  };

  const goTab = async (tab: Tab) => {
    if (!await mayLeave()) return;
    show(tab);
  };
  const show = (tab: Tab) => {
    setActiveTab(tab);
    setRows(PAGE);
    setNewError(null);
    setView('list');
    setSelectedClient(null);
    setPaying(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
  };

  const closeClientCard = () => {
    setSelectedClient(null);
    setView('list');
    setPaying(false);
    if (!wide) {
      setTimeout(() => {
        window.scrollTo({ top: listScrollPos.current, behavior: 'instant' });
      }, 0);
    }
  };

  const [editing, setEditing] = useState<ClientInstallment | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Time & custom range analytics filter states
  const [dateFilterType, setDateFilterType] = useState<'all' | 'week' | 'month' | 'year' | 'custom'>('all');
  const [customStartDate, setCustomStartDate] = useState<string>('');
  const [customEndDate, setCustomEndDate] = useState<string>('');

  // Payment dynamic controls
  const [payAmount, setPayAmount] = useState<string>('');
  const [paymentSuccess, setPaymentSuccess] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false); // state is too slow for a double press
  // The payment just written: its screen, and the mark on the row it came from
  const [accepted, setAccepted] = useState<{ saved: ClientInstallment; entryId: string; earlier: boolean } | null>(null);
  // Payment of a contract the server has not confirmed yet: pressing again repeats the same id, so it cannot be written twice
  const unconfirmed = useRef<Record<string, { id: string; sent: boolean }>>({});

  const showAccepted = (saved: ClientInstallment, entryId: string, earlier: boolean) => {
    setAccepted({ saved, entryId, earlier });
    setPayAmount('');
    setPaying(false);
    setView('done');
    if (!wide) window.scrollTo({ top: 0, behavior: 'instant' });
  };

  // The answer was lost, but the live contract already shows the payment: say so and let the next one be a new payment
  useEffect(() => {
    if (saving) return;
    for (const c of clients) {
      const entry = unconfirmed.current[c.id] && c.paymentLog?.find((p) => p.id === unconfirmed.current[c.id].id);
      if (!entry) continue;
      delete unconfirmed.current[c.id];
      if (openedClient?.id !== c.id) continue;
      setPaymentError(null);
      if (paying && parseFloat(payAmount) === entry.amount) showAccepted(c, entry.id, false);
      else if (paying) setPaymentError(`Прошлый платёж ${entry.amount.toLocaleString()} сом всё-таки записан, осталось ${c.totalRemaining.toLocaleString()} сом. Если нужна и новая сумма, нажмите «Принять» ещё раз.`);
      else setPaymentSuccess(`Платёж ${entry.amount.toLocaleString()} сом записан, осталось ${c.totalRemaining.toLocaleString()} сом`);
    }
  }, [clients, saving, openedClient]);

  // The new contract lives here, not in its form: what is typed stays when another screen is opened
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newError, setNewError] = useState<string | null>(null);

  const signInWithLogin = async (rawLogin: string, pass: string) => {
    try {
      await enter(auth, rawLogin, pass, lastWays());
    } catch (err) {
      let legacy: UserAccount | undefined;
      try {
        const all = await getDocs(collection(db, 'users'));
        legacy = all.docs
          .map((d) => d.data() as UserAccount)
          .find((u) => isLegacy(u) && u.login.toLowerCase() === rawLogin.trim().toLowerCase() && u.passwordHash === pass);
      } catch {
        // new rules are live: old records are no longer readable, nothing to move
      }
      if (!legacy) throw err;
      await migrateLegacyAccount(legacy, pass);
      await signInWithEmailAndPassword(auth, loginToEmail(rawLogin), authPassword(pass));
    }
    localStorage.setItem('installments-saved-login', rawLogin.trim());
  };

  // Authentication submission
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);

    if (!login.trim()) {
      setLoginError('Пожалуйста, введите логин');
      return;
    }
    if (!password) {
      setLoginError('Пожалуйста, введите пароль');
      return;
    }

    setIsLoading(true);
    setLoginNote(null);
    try {
      await signInWithLogin(login, password);
      setPassword('');
    } catch (err) {
      setLoginError(loginErrorText(err, ways?.launched));
    } finally {
      setIsLoading(false);
    }
  };

  // The answer is what went wrong, for the screen where it was pressed
  const handleGoogle = async (): Promise<string | null> => {
    if (inApp()) { setAside('app'); return null; }
    try {
      setGoogle((await enterWithGoogle(auth)).credential); // the listener takes it from here
      return null;
    } catch (e) {
      const trouble = googleTrouble(e);
      console.error('Google sign-in failed', e);
      if (trouble !== 'browser') return trouble || null;
      setAside('app');
      return null;
    }
  };
  const handleGoogleLogin = async () => {
    setLoginError(null);
    setLoginNote(null);
    setIsLoading(true);
    setLoginError(await handleGoogle());
    setIsLoading(false);
  };
  const leaveJoin = async (who?: string, note?: string) => {
    setJoin(null);
    setGoogle(null);
    if (who !== undefined) setLogin(who);
    setLoginError(null);
    setLoginNote(note ?? null);
    if (auth.currentUser) await signOut(auth);
  };
  // Google was pressed by somebody whose shop already has a login: they become one
  const handleOldShop = async (who: string, pass: string): Promise<string | null> => {
    switching.current = true;
    try {
      const { linked } = await joinGoogle(auth, join!.user!, google!, who, pass);
      localStorage.setItem('installments-saved-login', who.trim());
      if (!linked) tell('Вы вошли, но Google не привязался', 'Чтобы привязать его, выйдите, нажмите «Войти через Google», а потом «Уже есть магазин? Войти».');
      return null;
    } catch (e) {
      if (auth.currentUser) return loginErrorText(e, ways);
      leaveJoin(who); // the empty account is gone, and the connection with it
      setLoginError(loginErrorText(e));
      return null;
    } finally {
      switching.current = false;
      if (auth.currentUser && auth.currentUser !== join!.user) setProfileRetry((n) => n + 1);
    }
  };
  const handleOpenedShop = (paid: boolean) => {
    localStorage.setItem('installments-saved-login', join!.user!.email ?? '');
    setActiveTab(paid ? 'plan' : 'home'); // opened without free days: the first thing it needs is the subscription
    setProfileRetry((n) => n + 1);
  };
  const handleOpened = async () => {
    const snap = await getDoc(doc(db, 'users', auth.currentUser!.uid)).catch(() => null);
    if (snap?.exists()) setProfileRetry((n) => n + 1);
    return !!snap?.exists();
  };

  const handleLogout = async () => {
    if (!await mayLeave()) return;
    setJoin(null);
    await signOut(auth);
    setClientStatusTab('all');
    setSearchTerm('');
    setSelectedTenantFilter('all');
    setDraft(null);
    setHelpOut(false);
    setLogin(localStorage.getItem('installments-saved-login') || '');
    setPassword('');
    setSelectedClient(null);
    setActiveTab('home');
    setView('list');
    setAccepted(null);
  };

  // Perform quick login for the qwerty/qwerty demo account
  const handleDemoSignIn = async () => {
    setLoginError(null);
    setIsLoading(true);
    setLogin('qwerty');
    setPassword('qwerty');
    try {
      await signInWithLogin('qwerty', 'qwerty');
      setPassword('');
    } catch (err) {
      setLoginError(loginErrorText(err));
    } finally {
      setIsLoading(false);
    }
  };

  // Delete user account: the login stops working (rules require a profile); the shop's contracts stay
  const handleDeleteUserAccount = async (u: UserAccount) => {
    if ((u.login === 'admin' && u.role === 'admin') || u.id === currentUser?.id) return;
    if (!await ask({
      title: 'Удалить логин?', yes: 'Удалить логин', no: 'Оставить', danger: true,
      text: <><p><b>{u.login}</b>, {ROLE_SHORT[u.role].toLowerCase()}. Войти с ним больше не получится, доступ пропадёт сразу.</p><p>Договоры останутся в базе.</p></>,
    })) return;
    if (off) return void tell('Логин не удалён', 'Нет связи с сервером. Повторите, когда она вернётся.');
    try {
      await deleteDoc(doc(db, 'users', u.id));
      setToast(`Логин ${u.login} удалён`);
    } catch (error) {
      console.error('Delete login failed', error);
      tell('Логин не удалён', 'Сервер не ответил или у вашего логина нет на это права. Попробуйте ещё раз.');
    }
  };

  // Admin: move every old-style account at once (old records still hold their plain passwords)
  const handleMigrateAll = async () => {
    setMigrating(true);
    const failed: string[] = [];
    for (const u of users.filter(isLegacy)) {
      try {
        await migrateLegacyAccount(u, u.passwordHash || '');
      } catch (e) {
        console.error('Move failed', u.login, e);
        failed.push(u.login);
      }
    }
    setMigrating(false);
    if (failed.length) tell('Перенесены не все', `Не удалось перенести: ${failed.join(', ')}. Нажмите «Перенести все» ещё раз.`);
    else tell('Все логины перенесены', 'Теперь можно публиковать новые правила базы.');
  };

  const handleDeleteClient = async (c: ClientInstallment) => {
    if (!await ask({
      title: 'Удалить договор?', yes: 'Удалить навсегда', no: 'Оставить договор', danger: true, art: <Mini c={c} today={new Date()} size={1.7} />,
      text: <><p><b>{fullName(c)}</b>, {c.phoneModel}. {c.totalRemaining > 0 ? <>Остаток <b>{som(c.totalRemaining)} сом</b>.</> : 'Рассрочка закрыта.'}</p><p>Договор и вся история платежей удалятся навсегда. Вернуть их нельзя.</p></>,
    })) return;
    if (off) return void tell('Договор не удалён', 'Нет связи с сервером. Повторите, когда она вернётся.');
    try {
      await deleteDoc(doc(db, 'clients', c.id));
      closeClientCard();
      setToast('Договор удалён');
    } catch (e) {
      handleFirestoreError(e, OperationType.DELETE, `clients/${c.id}`);
      tell('Договор не удалён', 'Сервер не ответил или у вашего логина нет на это права. Попробуйте ещё раз.');
    }
  };

  const handleEdit = async (terms: ContractTerms) => {
    if (!editing || savingNow.current) return;
    setEditError(null);
    try {
      await saveContract(editing.id, (fresh) => {
        const next = editContract(fresh, terms);
        if (typeof next === 'string') throw new SaveError(next);
        return next;
      });
      setEditing(null);
      setToast('Договор изменён');
    } catch (error) {
      setEditError((error as Error).message);
    }
  };

  // Every change of money goes through here, one at a time
  const saveContract = async (id: string, change: (fresh: ClientInstallment) => ClientInstallment, sentBefore = false) => {
    savingNow.current = true;
    setSaving(true);
    try {
      return await changeContract(id, change, sentBefore);
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  };

  // Whose contract it will be. The admin outside a shop has to say; his own login is not a shop.
  const draftShops = currentUser?.role === 'admin' && !shopList.some((s) => s.id === selectedTenantFilter) ? shopList : undefined;
  const draftTenant = draftShops ? draft?.shop ?? '' : currentUser?.role === 'admin' ? selectedTenantFilter : currentUser?.tenantId ?? '';

  const openNew = () => {
    if (shut) return setRefused({ what: 'new', shop: atShop });
    setDraft((d) => d ?? newDraft(new Date()));
    if (activeTab !== 'new') show('new');
  };

  // `typed`: what is in the form now; after a lost answer the server may hold what was typed before
  const showCreated = (saved: ClientInstallment, earlier: boolean, typed: ClientInstallment) => {
    setDraft(null);
    setCreated(saved);
    show('clients');
    setClientStatusTab('all');
    setSearchTerm('');
    openClient(saved, 'card');
    if (!earlier) setToast('Договор создан');
    else if (sameContract(saved, typed)) tell('Этот договор уже создан', 'Он записан с прошлого нажатия, второго договора нет.');
    else tell('Этот договор уже создан', 'Он записан с прошлого нажатия, второго договора нет. То, что вы поменяли после этого, не записалось: проверьте договор и поправьте его через «Изменить договор».');
  };

  const handleCreate = async () => {
    if (!draft || savingNow.current) return;
    savingNow.current = true;
    setSaving(true);
    setNewError(null);
    const contract = contractOf(draft, draftTenant, new Date());
    try {
      const { saved, earlier } = await createContract(contract, draft.sent);
      showCreated(saved, earlier, contract);
    } catch (error) {
      setDraft((d) => d && { ...d, sent: (error as SaveError).sent });
      setNewError((error as Error).message);
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  };

  // The answer was lost, but the contract is already in the list: say so instead of waiting for another press
  useEffect(() => {
    if (created && clients.some((c) => c.id === created.id)) setCreated(null);
    const found = !saving && draft?.sent && clients.find((c) => c.id === draft.id);
    if (found) showCreated(found, true, contractOf(draft!, draftTenant, new Date()));
  }, [clients, saving, draft?.sent]);

  // Process payment on selected client
  const handleMakePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient || savingNow.current) return;
    setPaymentSuccess(null);
    setPaymentError(null);

    const amount = parseFloat(payAmount);
    if (isNaN(amount) || amount <= 0) {
      setPaymentError('Введите корректную сумму для списания');
      return;
    }
    if (!Number.isInteger(amount) && amount !== selectedClient.totalRemaining) {
      setPaymentError('Введите сумму целыми сомами');
      return;
    }

    const clientId = selectedClient.id;
    const attempt = (unconfirmed.current[clientId] ??= { id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, sent: false });
    let savedEarlier: boolean | undefined; // true: an earlier press was saved, its answer never came
    try {
      const saved = await saveContract(clientId, (fresh) => {
        const known = !!fresh.paymentLog?.some((p) => p.id === attempt.id);
        savedEarlier ??= known;
        if (!known && amount > fresh.totalRemaining) {
          throw new SaveError(`Сумма платежа превышает остаток к погашению (${fresh.totalRemaining.toLocaleString()} сом). Платёж не записан.`);
        }
        return applyPayment(fresh, amount, currentUser?.login || '', new Date(), attempt.id);
      }, attempt.sent);
      delete unconfirmed.current[clientId];
      const entry = saved.paymentLog!.find((p) => p.id === attempt.id)!;
      if (entry.amount !== amount) {
        setPaymentError(`Прошлый платёж ${entry.amount.toLocaleString()} сом всё-таки записан, а сумма ${amount.toLocaleString()} сом нет. Проверьте историю платежей. Если нужна и эта сумма, нажмите «Принять» ещё раз.`);
        return;
      }
      showAccepted(saved, attempt.id, !!savedEarlier);
    } catch (error) {
      attempt.sent = (error as SaveError).sent;
      setPaymentError((error as Error).message);
    }
  };

  const handleUndoPayment = async (client: ClientInstallment, entryId: string) => {
    const entry = client.paymentLog?.find((e) => e.id === entryId);
    if (!entry || savingNow.current || !await ask({
      title: 'Отменить платёж?', yes: 'Отменить платёж', no: 'Оставить платёж', art: <Mini c={client} today={new Date()} size={1.7} />,
      text: <><p><b>{som(entry.amount)} сом</b>, {longDate(new Date(entry.at))}, {time(new Date(entry.at))}{entry.by && `, принял ${entry.by}`}.</p><p>Остаток и график вернутся, как были до него. В истории платёж останется зачёркнутым.</p></>,
    })) return;
    if (savingNow.current) return;
    setSelectedClient(client);
    setView('card');
    setPaymentSuccess(null);
    setPaymentError(null);
    try {
      await saveContract(client.id, (fresh) => {
        if (fresh.paymentLog?.find((e) => e.id === entryId)?.cancelledAt) return fresh; // a repeat, or another device did it
        const undone = undoPayment(fresh, entryId, currentUser?.login || '', new Date());
        if (!undone) throw new SaveError('Этот платёж уже нельзя отменить: после него договор менялся.');
        return undone;
      });
      setAccepted(null);
      setPaymentSuccess(`Платёж ${entry.amount.toLocaleString()} сом отменён`);
    } catch (error) {
      setPaymentError((error as Error).message);
    }
  };

  // 1. ISOLATED TENANT FILTERING (The core multi-tenant engine) with integrated Date & Period filter
  const shopClients = useMemo(() => {
    if (!currentUser) return [];
    if (currentUser.role !== 'admin') return clients.filter((c) => c.tenantId === currentUser.tenantId);
    return selectedTenantFilter === 'all' ? clients : clients.filter((c) => (c.tenantId ?? '') === selectedTenantFilter);
  }, [clients, currentUser, selectedTenantFilter]);

  // The list and the reports also take the chosen period; the day and the till never depend on it
  const tenantFilteredClients = useMemo(() => {
    const baseClients = shopClients;
    // Apply time-range filters (week, month, year, custom range)
    const now = new Date();
    return baseClients.filter(c => {
      const createdAt = getClientCreatedAt(c);
      
      if (dateFilterType === 'week') {
        const diffTime = now.getTime() - createdAt.getTime();
        const diffDays = diffTime / (1000 * 60 * 60 * 24);
        return diffDays >= 0 && diffDays <= 7;
      }
      
      if (dateFilterType === 'month') {
        const diffTime = now.getTime() - createdAt.getTime();
        const diffDays = diffTime / (1000 * 60 * 60 * 24);
        return diffDays >= 0 && diffDays <= 30;
      }
      
      if (dateFilterType === 'year') {
        const diffTime = now.getTime() - createdAt.getTime();
        const diffDays = diffTime / (1000 * 60 * 60 * 24);
        return diffDays >= 0 && diffDays <= 365;
      }
      
      if (dateFilterType === 'custom') {
        if (customStartDate) {
          const start = new Date(customStartDate);
          start.setHours(0, 0, 0, 0);
          if (createdAt < start) return false;
        }
        if (customEndDate) {
          const end = new Date(customEndDate);
          end.setHours(23, 59, 59, 999);
          if (createdAt > end) return false;
        }
        return true;
      }
      
      return true; // 'all'
    });
  }, [shopClients, dateFilterType, customStartDate, customEndDate]);

  const downloadReport = (kind: 'contracts' | 'debtors' | 'schedule' | 'payments') => {
    const today = new Date();
    const stamp = today.toISOString().slice(0, 10);
    const shopName = (tenantId?: string) => shopLogin(tenantId) || '';
    if (kind === 'payments') {
      downloadCsv(`MobileCredit-принятые-платежи-${stamp}.csv`, paymentsReport(tenantFilteredClients, shopName));
      return;
    }
    if (kind === 'schedule') {
      downloadCsv(`MobileCredit-график-платежей-${stamp}.csv`, scheduleReport(tenantFilteredClients, shopName, today));
      return;
    }
    const list = kind === 'debtors'
      ? tenantFilteredClients.filter((c) => contractStatus(c, today).overdueCount > 0)
      : tenantFilteredClients;
    downloadCsv(`MobileCredit-${kind === 'debtors' ? 'должники' : 'договоры'}-${stamp}.csv`, contractsReport(list, shopName, today, currentUser?.role !== 'cashier'));
  };

  // Looks for contracts whose sums do not add up. All of them, whatever period is chosen; the file stays on this device.
  const checkBalances = () => {
    const all = shopClients;
    const bad = all.filter((c) => balanceProblems(c).length > 0);
    if (bad.length) downloadCsv(`MobileCredit-проверка-остатков-${new Date().toISOString().slice(0, 10)}.csv`, balanceReport(bad, (id) => shopLogin(id) || ''));
    if (bad.length) tell(`Не сходится: ${bad.length}`, `Проверено договоров: ${all.length}. Список скачан файлом, сайт ничего не менял.`);
    else tell('Остатки сходятся', `Проверено договоров: ${all.length}. Остатки сходятся с графиком и историей платежей.`);
  };

  // 2. Search query filter applied on the isolated/active tenant dataset
  const [filteredClients, tabCount] = useMemo(() => {
    const today = new Date();
    const inTab: Record<StatusTab, (c: ClientInstallment) => boolean> = {
      all: () => true,
      overdue: (c) => contractStatus(c, today).overdueCount > 0,
      today: (c) => dueWithin(c, today, 1).count > 0,
      week: (c) => dueWithin(c, today, 7).count > 0,
      active: (c) => c.totalRemaining > 0,
      closed: (c) => c.totalRemaining === 0,
    };
    const count = Object.fromEntries(Object.entries(inTab).map(([k, f]) => [k, tenantFilteredClients.filter(f).length])) as Record<StatusTab, number>;
    const term = searchTerm.trim();
    const list = tenantFilteredClients.filter((c) => inTab[clientStatusTab](c) && (!term || matches(c, term)));
    return [sortClients(list, sortMode, today, getClientCreatedAt), count];
  }, [tenantFilteredClients, searchTerm, clientStatusTab, sortMode]);

  const showTab = (tab: StatusTab) => {
    show('clients');
    setClientStatusTab(tab);
    setSearchTerm('');
  };

  // 3. Compute detailed profit metrics / margins (total margins, earned margin, scheduled expected margin)
  const marginMetrics = useMemo(() => {
    let total = 0;
    let earned = 0;
    let expected = 0;
    tenantFilteredClients.forEach((c) => {
      const marginTotal = Math.round(c.phonePrice * (c.markupPercent / 100));
      const totalCost = Math.round(c.phonePrice * (1 + c.markupPercent / 100));
      
      let marginEarned = 0;
      if (c.totalRemaining === 0) {
        // Fully ended contract represents 100% earned margin
        marginEarned = marginTotal;
      } else {
        // Otherwise, calculate proportionally using payments labeled 'paid' in the schedule
        const paidPaymentsAmount = c.payments
          .filter((p) => p.status === 'paid')
          .reduce((sum, p) => sum + p.amount, 0);
        
        marginEarned = totalCost > 0 ? Math.round((paidPaymentsAmount / totalCost) * marginTotal) : 0;
        marginEarned = Math.max(0, Math.min(marginTotal, marginEarned));
      }

      const marginExpected = Math.max(0, marginTotal - marginEarned);

      total += marginTotal;
      earned += marginEarned;
      expected += marginExpected;
    });
    return { total, earned, expected };
  }, [tenantFilteredClients]);

  // What the new screens need
  const today = new Date();
  const isAdmin = currentUser?.role === 'admin';
  const seesMarkup = currentUser?.role !== 'cashier'; // the shop's earnings are not for the cashier
  const atShops = isAdmin && selectedTenantFilter === 'all'; // the admin first sees the list of shops
  const shopOf = atShops ? (c: ClientInstallment) => shopName(c.tenantId) : undefined;
  // The owner is told about the subscription once there is one; a shop from before it is free forever
  const plan = currentUser?.role !== 'manager' ? undefined : term && term.kind !== 'free' ? inShort(term, bishkek(serverNow())) : tenants.map && (term || ways?.launched) ? '' : undefined;
  // The day and the till belong to one shop, so outside a shop the list of shops stands in their place
  const tab: Tab = atShops && (activeTab === 'home' || activeTab === 'cash') ? 'shops' : (!atShops && activeTab === 'shops') || (activeTab === 'plan' && !plan) ? 'home' : activeTab;

  // The accepted payment as the server has it now; if another device cancelled it, there is nothing to show
  const paidContract = accepted && (clients.find((c) => c.id === accepted.saved.id && c.paymentLog?.some((e) => e.id === accepted.entryId)) ?? accepted.saved);
  const paidEntry = paidContract?.paymentLog?.find((e) => e.id === accepted?.entryId && !e.cancelledAt);
  const just = paidContract && paidEntry ? { id: paidContract.id, entry: paidEntry } : undefined;

  // On a computer the right side is never empty: the first person of the day stands there until another is chosen
  const firstOfDay = useMemo(() => {
    const g = homeGroups(shopClients, new Date());
    return (g.today[0] ?? g.late[0] ?? g.week[0])?.c ?? null;
  }, [shopClients]);
  const shown = selectedClient ?? (!wide ? null : tab === 'home' ? firstOfDay : tab === 'clients' ? filteredClients[0] ?? null : null);

  const openPerson = (c: ClientInstallment) => openClient(c, !wide && canPay && !isShut(c.tenantId) && c.totalRemaining > 0 && just?.id !== c.id ? 'pay' : 'card');
  // The first days of a shop: few contracts and nobody to wait for yet. "Остальное потом" is remembered by this device.
  const stepsKey = `mc-steps-${currentUser?.tenantId}`, [, setStepsOff] = useState(''), stepsOff = !!localStorage.getItem(stepsKey);
  const starting = currentUser?.role === 'manager' && !!term && !shut && clients.length <= 5 && !firstOfDay && (!stepsOff || (clients.length > 0 && !takenOn(takenInMonth(clients, today), today).length));
  const contractTerm = (c: ClientInstallment) => { const a = canPay && aboutShop(c.tenantId); return a && a.term.kind === 'expired' ? a : null; };
  const contractProps = (c: ClientInstallment): ContractProps => ({
    c, today, signedOn: getClientCreatedAt(c), shop: shopOf?.(c), canPay, canEdit, markup: seesMarkup,
    // On the home screen the same button already stands above, so this one is quieter
    noPay: contractTerm(c) && <NoPay {...contractTerm(c)!} look={!wide ? '' : tab === 'home' && currentUser?.role !== 'admin' ? 'line' : 'white'} />,
    message: paymentError && !paying ? { bad: true, text: paymentError } : paymentSuccess ? { bad: false, text: paymentSuccess } : null,
    onPay: () => openClient(c, 'pay'),
    onUndo: (id) => handleUndoPayment(c, id),
    onPrint: () => { if (!printSchedule(c, shopLogin(c.tenantId) || '')) tell('Окно печати не открылось', 'Браузер его не пустил. Разрешите этому сайту всплывающие окна.'); },
    onMenu: () => { setSelectedClient(c); setMenuOpen(true); },
    onBack: closeClientCard,
  });
  const doneScreen = view === 'done' && accepted && paidContract && paidEntry && (
    <Accepted c={paidContract} entry={paidEntry} earlier={accepted.earlier} today={today} slab={wide}
      onBack={wide ? () => setView('card') : closeClientCard} onUndo={() => handleUndoPayment(paidContract, paidEntry.id)} />
  );
  // Whose data is on the screen
  const here = isAdmin && !atShops ? shopName(selectedTenantFilter) : shopLogin(currentUser?.tenantId) || currentUser?.login || '';
  const home = {
    clients: shopClients, today, title: here, just, selected: shown?.id, canPay, canEdit, shopOf,
    onPerson: openPerson, onPick: (k: 'pay' | 'remind' | 'find') => (k === 'pay' && shut ? setRefused({ what: 'pay', shop: atShop }) : setPicker(k)), onNew: openNew, onHelp: () => goTab('help'), onAll: (k: 'late' | 'today' | 'week') => showTab(k === 'late' ? 'overdue' : k),
    onReports: () => goTab('reports'), onSearch: (term: string) => { showTab('all'); setSearchTerm(term); },
  };
  const cash = { clients: shopClients, today, onPerson: (c: ClientInstallment) => { if (wide) setActiveTab('home'); openClient(c, 'card'); } };

  const pickSort = (m: SortMode) => { setSortMode(m); setRows(PAGE); localStorage.setItem('mc-sort', m); };
  const pickPeriod = (p: Period) => { setDateFilterType(p.type); setCustomStartDate(p.from); setCustomEndDate(p.to); setRows(PAGE); setSelectedClient(null); };
  const period: Period = { type: dateFilterType, from: customStartDate, to: customEndDate };
  const list: ClientsProps = {
    list: filteredClients, counts: tabCount, tab: clientStatusTab, term: searchTerm, sort: sortMode, period, shown: rows, today, signedOn: getClientCreatedAt, shopOf, selected: shown?.id,
    onTab: (t) => { setClientStatusTab(t); setRows(PAGE); setSelectedClient(null); },
    onTerm: (v) => { setSearchTerm(v); setRows(PAGE); setSelectedClient(null); },
    onSort: pickSort,
    onOrder: () => setOrdering(true),
    onReset: () => { setSearchTerm(''); setClientStatusTab('all'); pickPeriod({ type: 'all', from: '', to: '' }); },
    onMore: () => setRows(rows + PAGE),
    onPerson: (c) => openClient(c, 'card'),
  };

  const shopSums = useMemo((): ShopRow[] => {
    if (!isAdmin) return [];
    const totals = shopTotals(clients, new Date());
    return [...new Set([...shops.map(tenantOf), ...totals.keys()])].map((id) => ({
      id, name: shopName(id), note: users.some((u) => u.role === 'admin' && tenantOf(u) === id) && !shops.some((u) => tenantOf(u) === id) ? 'записаны на администратора' : undefined,
      ...(totals.get(id) ?? { deals: 0, left: 0, all: 0, late: 0, lateSum: 0 }),
    })).sort((a, b) => b.left - a.left || a.name.localeCompare(b.name, 'ru'));
  }, [clients, users, isAdmin]);
  const shopRows = shopSums.map((s): ShopRow => {
    const t: Tenant | undefined = tenants.map?.get(s.id);
    return t ? { ...s, tenant: t, term: termOf(t, serverNow()), opened: t.createdAt && bishkek(t.createdAt.toMillis()) } : s;
  });
  // A started contract belongs to the shop it was started in
  const enterShop = async (id: string) => {
    if (!await mayLeave()) return;
    setDraft(null);
    setSelectedTenantFilter(id);
    setClientStatusTab('all');
    setSearchTerm('');
    show(id === 'all' ? 'shops' : 'home');
  };

  const staffHere = isAdmin && !atShops ? users.filter((u) => tenantOf(u) === selectedTenantFilter) : users;
  const people = currentUser && { users: staffHere, me: currentUser, wide, onAdd: () => setAdding(true), onDelete: handleDeleteUserAccount, onPassword: () => setChangingPassword(true),
    ...(currentUser.role === 'manager' && ways?.launched && { onMail: () => setMailing(currentUser.login) }) };
  const nav = currentUser && { tab, role: currentUser.role, atShops, onTab: goTab, onNew: canEdit ? openNew : undefined, plan };

  const atHome = tab === 'home' && (wide || view === 'list');
  const notes = (
    <>
      {isAdmin && !atShops && <p className={atHome && term ? 'strip up' : 'strip'} id="shop_strip"><Ic n="shop" s={22} /><span>Вы смотрите магазин <b>{here}</b></span><button type="button" className="lnk" id="btn_leave_shop" onClick={() => enterShop('all')}>Выйти к{NB}списку</button></p>}
      {isAdmin && atHome && term && <p className="strip term" id="term_admin"><Ic n="cal" s={22} /><span>{cap(inWords(term, bishkek(serverNow())))}</span><button type="button" className="lnk" id="btn_admin_term" onClick={aboutTerm!.onPlan}>Изменить срок</button></p>}
      {atHome && aboutTerm && !(starting && term?.kind === 'trial' && term.left > 0) && <TermBar {...aboutTerm} />}
      {off && currentUser && <p className="note off net" role="status"><Ic n="off" /><span><b>Нет связи с сервером</b><br />{tab === 'new' ? 'Договор можно будет создать, когда она вернётся.' : 'На экране последние загруженные данные, новые платежи не запишутся, пока связь не вернётся.'}</span></p>}
    </>
  );

  /* The reports are still in the old look: their new one is being drawn */
  const periodBar = (
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-stone-50 p-3 rounded-xl border border-stone-200/60 text-xs shadow-xxs">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                  <span className="font-bold text-stone-500 uppercase tracking-wider text-[10px]">Период создания:</span>
                  <div className="flex flex-wrap gap-1 p-0.5 bg-stone-200/60 rounded-lg">
                    <button
                      type="button"
                      onClick={() => {
                        setDateFilterType('all');
                        setSelectedClient(null);
                      }}
                      className={`px-3 py-1 py-1.5 rounded-md font-sans font-bold transition-all text-[11px] cursor-pointer ${
                        dateFilterType === 'all'
                          ? 'bg-stone-900 text-stone-50 shadow-xxs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Все время
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDateFilterType('week');
                        setSelectedClient(null);
                      }}
                      className={`px-3 py-1 py-1.5 rounded-md font-sans font-bold transition-all text-[11px] cursor-pointer ${
                        dateFilterType === 'week'
                          ? 'bg-stone-900 text-stone-50 shadow-xxs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Неделя
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDateFilterType('month');
                        setSelectedClient(null);
                      }}
                      className={`px-3 py-1 py-1.5 rounded-md font-sans font-bold transition-all text-[11px] cursor-pointer ${
                        dateFilterType === 'month'
                          ? 'bg-stone-900 text-stone-50 shadow-xxs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Месяц
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDateFilterType('year');
                        setSelectedClient(null);
                      }}
                      className={`px-3 py-1 py-1.5 rounded-md font-sans font-bold transition-all text-[11px] cursor-pointer ${
                        dateFilterType === 'year'
                          ? 'bg-stone-900 text-stone-50 shadow-xxs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Год
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDateFilterType('custom');
                        setSelectedClient(null);
                      }}
                      className={`px-3 py-1.5 rounded-md font-sans font-bold transition-all text-[11px] cursor-pointer ${
                        dateFilterType === 'custom'
                          ? 'bg-stone-900 text-stone-50 shadow-xxs'
                          : 'text-stone-600 hover:text-stone-900'
                      }`}
                    >
                      Выбрать период
                    </button>
                  </div>
                </div>

                {dateFilterType === 'custom' && (
                  <div className="flex flex-wrap items-center gap-2.5 animate-fadeIn font-medium text-stone-600">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-stone-400">С:</span>
                      <input
                        type="date"
                        value={customStartDate}
                        onChange={(e) => {
                          setCustomStartDate(e.target.value);
                          setSelectedClient(null);
                        }}
                        className="px-2.5 py-1.5 border border-stone-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-stone-950 font-mono bg-white shadow-xxs cursor-pointer"
                      />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[10px] font-bold text-stone-400">По:</span>
                      <input
                        type="date"
                        value={customEndDate}
                        onChange={(e) => {
                          setCustomEndDate(e.target.value);
                          setSelectedClient(null);
                        }}
                        className="px-2.5 py-1.5 border border-stone-200 rounded-lg text-xs font-semibold focus:outline-none focus:border-stone-950 font-mono bg-white shadow-xxs cursor-pointer"
                      />
                    </div>
                  </div>
                )}
              </div>
  );
  const reports = (
    <div className="p-4 max-w-4xl w-full flex flex-col gap-4" id="reports_view">
      <h1 className="text-xl font-bold">Отчёты</h1>
      {periodBar}
              {/* Portfolio Summary Widgets (Highly Requested UX Improvement) */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1 border-t border-stone-100">
                <div className="bg-stone-50/60 p-3 rounded-xl border border-stone-150/40 text-left">
                  <span className="text-[10px] text-stone-450 font-bold uppercase tracking-wider block">Договоров</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-stone-900 mt-0.5">{tenantFilteredClients.length}</p>
                </div>
                <div className="bg-stone-50/60 p-3 rounded-xl border border-stone-150/40 text-left">
                  <span className="text-[10px] text-stone-450 font-bold uppercase tracking-wider block">Активных</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-stone-900 mt-0.5">
                    {tenantFilteredClients.filter(c => c.totalRemaining > 0).length}
                  </p>
                </div>
                <div className="bg-stone-900 p-3 rounded-xl text-left text-white col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-stone-300 font-bold uppercase tracking-wider block">Остаток долга</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-stone-50 mt-0.5 truncate">
                    {tenantFilteredClients.reduce((sum, c) => sum + c.totalRemaining, 0).toLocaleString()} сом
                  </p>
                </div>
                <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-100 text-left col-span-2 sm:col-span-1">
                  <span className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider block">Закрытых</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-emerald-800 mt-0.5">
                    {tenantFilteredClients.filter(c => c.totalRemaining === 0).length}
                  </p>
                </div>
              </div>
              {seesMarkup && <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-dotted border-stone-200">
                <div className="bg-emerald-50/30 p-3 rounded-xl border border-emerald-100 text-left">
                  <span className="text-[10px] text-emerald-800 font-bold uppercase tracking-wider block">Общая маржа (наценка)</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-emerald-900 mt-0.5">
                    {marginMetrics.total.toLocaleString()} сом
                  </p>
                  <span className="text-[9px] text-stone-400 block mt-0.5 font-medium">Общий потенциальный доход</span>
                </div>
                <div className="bg-emerald-600 p-3 rounded-xl text-left text-emerald-50 shadow-xs">
                  <span className="text-[10px] text-emerald-200 font-bold uppercase tracking-wider block">Уже заработано (выплачено)</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-white mt-0.5">
                    {marginMetrics.earned.toLocaleString()} сом
                  </p>
                  <span className="text-[9px] text-emerald-200/80 block mt-0.5 font-medium">Списанная доля наценки</span>
                </div>
                <div className="bg-stone-50 p-3 rounded-xl border border-stone-200/80 text-left">
                  <span className="text-[10px] text-stone-550 font-bold uppercase tracking-wider block">Ожидается заработать</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-stone-850 mt-0.5">
                    {marginMetrics.expected.toLocaleString()} сом
                  </p>
                  <span className="text-[9px] text-stone-400 block mt-0.5 font-medium">Маржа в активных договорах</span>
                </div>
              </div>}
              {/* Reports for the legal department: CSV for Excel, same period and shop as on screen */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-dotted border-stone-200 text-xs" id="legal_reports">
                <span className="font-bold text-stone-500 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                  <Ic n="file" s={16} />
                  Отчёт для юристов (Excel):
                </span>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => downloadReport('contracts')} className="px-3 py-1.5 bg-white hover:bg-stone-100 border border-stone-200 rounded-lg font-bold text-stone-700 cursor-pointer" id="btn_report_contracts">
                    Все договоры
                  </button>
                  <button type="button" onClick={() => downloadReport('debtors')} className="px-3 py-1.5 bg-white hover:bg-red-50 border border-stone-200 rounded-lg font-bold text-red-700 cursor-pointer" id="btn_report_debtors">
                    Только должники
                  </button>
                  <button type="button" onClick={() => downloadReport('schedule')} className="px-3 py-1.5 bg-white hover:bg-stone-100 border border-stone-200 rounded-lg font-bold text-stone-700 cursor-pointer" id="btn_report_schedule">
                    График платежей
                  </button>
                  <button type="button" onClick={() => downloadReport('payments')} className="px-3 py-1.5 bg-white hover:bg-stone-100 border border-stone-200 rounded-lg font-bold text-stone-700 cursor-pointer" id="btn_report_payments">
                    Принятые платежи
                  </button>
                  {canEdit && <button type="button" onClick={checkBalances} className="px-3 py-1.5 bg-white hover:bg-stone-100 border border-stone-200 rounded-lg font-bold text-stone-700 cursor-pointer" id="btn_check_balances">
                    Проверка остатков
                  </button>}
                </div>
                <span className="text-[10px] text-stone-400">Учитывает выбранный период{currentUser?.role === 'admin' ? ' и магазин' : ''}</span>
              </div>
    </div>
  );

  const screen = () => {
    if (join && !profileLoadError) {
      return (
        <Join wide={wide} ways={ways} user={join.user} step={join.step} google={google} onGoogle={handleGoogle} onOldShop={handleOldShop} onLogin={leaveJoin} onOpened={handleOpened}
          onAgain={(who, pass) => enter(auth, who, pass)} onForgot={(who) => { leaveJoin(who); setAside('forgot'); }} onDemo={handleDemoSignIn} onDone={handleOpenedShop} />
      );
    }
    if (!authReady) return <div className="flex-1" />;
    if (profileLoadError) {
      return <Trouble title="Не удалось загрузить профиль" text="Вход сохранён. Проверьте соединение и повторите загрузку, пароль вводить заново не нужно." onRetry={() => { setAuthReady(false); setProfileRetry((n) => n + 1); }} onExit={() => { setProfileLoadError(false); handleLogout(); }} />;
    }
    if (!currentUser || !nav || !people) {
      return helpOut ? <Help wide={wide} out onBack={() => setHelpOut(false)} /> : <Login wide={wide} login={login} password={password} shown={showPassword} busy={isLoading} error={loginError} note={loginNote} ways={ways}
        onGoogle={handleGoogleLogin} onForgot={() => setAside('forgot')} onCreate={() => setJoin({ user: null, step: 'signup' })}
        onLogin={setLogin} onPassword={setPassword} onShow={() => setShowPassword(!showPassword)} onSubmit={handleLoginSubmit} onDemo={handleDemoSignIn} onHelp={() => setHelpOut(true)} />;
    }
    if (dataLoadError) {
      return <Trouble title="Не удалось загрузить данные" text="Проверьте соединение и повторите загрузку. Пока данные не получены, суммы и количество не показываются как нули." onRetry={() => { setUsersLoaded(false); setClientsLoaded(false); setDataRetry((n) => n + 1); }} onExit={handleLogout} />;
    }
    const loading = !(usersLoaded && clientsLoaded && tenants.ready), blank = !shopClients.length, first = { onNew: nav.onNew, onHelp: home.onHelp };
    const exits = { onPassword: people.onPassword, onExit: handleLogout };
    const form = tab === 'new' && draft && <NewContract draft={draft} shops={draftShops} wide={wide} off={off} saving={saving} error={newError} today={today} onDraft={setDraft} onSubmit={handleCreate} onClose={() => goTab('clients')} />;
    // The settings are offered where they can work: the new rules let the admin read the terms, and the server has answered
    const shopsList = <Shops shops={shopRows} wide={wide} today={bishkek(serverNow())} onShop={enterShop} onAll={() => goTab('clients')} onTerm={setTermShop} onSettings={tenants.map && ways ? () => setNewShops(true) : undefined} />;
    const logins = atShops ? <Logins {...people} moving={migrating} onMove={handleMigrateAll} /> : <Staff {...people} onBack={() => goTab('more')} />;
    const help = <Help wide={wide} onBack={() => goTab('more')} />;
    const subscription = tab === 'plan' && tenant && term && (
      <Plan wide={wide} tenant={tenant} term={term} ways={ways} bill={bill} onForget={forgetBill} onBack={() => goTab('more')} onHome={() => goTab('home')} onSay={setToast} />
    );
    const welcome = starting && tab === 'home' && term && (
      <Welcome wide={wide} shop={here} today={today} term={term} price={ways?.price.month} clients={clients} cashier={users.find((u) => u.role === 'cashier')?.login} hidden={stepsOff}
        onHide={() => { localStorage.setItem(stepsKey, '1'); setStepsOff(stepsKey); }} onNew={openNew} onStaff={() => setAdding(true)} onPerson={(c) => { if (wide) show('clients'); openClient(c, 'card'); }} />
    );

    if (wide) {
      const right = (tab === 'home' && !welcome) || tab === 'cash' || tab === 'clients', starts = blank && (tab === 'home' || tab === 'clients');
      return (
        <div className={loading || right || welcome || tab === 'plan' || tab === 'shops' || tab === 'new' || (tab === 'users' && !atShops) ? 'desk' : 'desk two'}>
          <Side {...nav} {...exits} who={currentUser.login} />
          {loading ? <LoadingWide online={online} /> : welcome ? welcome : starts ? <EmptyWide {...first} /> : tab === 'home' ? <HomeWide {...home} /> : tab === 'cash' ? <CashWide {...cash} /> : tab === 'clients' ? <ClientsWide {...list} />
            : tab === 'plan' ? subscription : tab === 'shops' ? shopsList : tab === 'users' ? logins : tab === 'help' ? help : form || <main>{notes}{reports}</main>}
          {!loading && right && (
            <aside className="mc sl" aria-label={tab !== 'cash' && shown ? 'Договор' : 'Сегодня'}>
              {doneScreen || (starts ? <EmptySlab /> : tab !== 'cash' && shown ? <ContractSlab key={shown.id} {...contractProps(shown)} /> : <CashSlab {...cash} />)}
            </aside>
          )}
        </div>
      );
    }
    if (doneScreen) return doneScreen;
    if (view === 'card' && selectedClient) return <ContractPhone key={selectedClient.id} {...contractProps(selectedClient)} />;
    if (!loading && form) return form;
    if (!loading && subscription) return subscription;
    if (!loading && tab === 'users' && !atShops) return logins;
    const live = shopClients.filter((c) => c.totalRemaining > 0).length;
    return (
      <>
        {loading ? <LoadingPhone title={currentUser.login} today={today} online={online} />
          : welcome ? welcome : tab === 'home' ? <div className="mc phone"><HomePhone {...home} /></div>
          : tab === 'cash' ? <div className="mc phone"><CashPhone {...cash} /></div>
          : tab === 'clients' ? (blank ? <EmptyClients {...first} /> : <ClientsPhone {...list} />)
          : tab === 'shops' ? shopsList : tab === 'users' ? logins : tab === 'help' ? help
          : tab === 'more' ? <More role={nav.role} atShops={atShops} plan={plan} mail={people.onMail && ((auth.currentUser && mailOf(auth.currentUser)) ?? '')} onMail={people.onMail} onTab={goTab} {...exits} who={currentUser.login} shop={here} live={live} shut={shopClients.length - live} shops={shopRows.length} logins={staffHere.length - (isAdmin ? 0 : 1)} />
          : <div className="was"><div className="mc">{notes}</div>{reports}</div>}
        <TabBar {...nav} />
      </>
    );
  };

  const editingNow = editing && (clients.find((c) => c.id === editing.id) ?? editing);
  return (
    <NotesCtx.Provider value={notes}>
      <div className={shut ? 'app shut4' : 'app'}>
        <StackDefs />
        {saving && <div className="mc busy">{!paying && !editing && tab !== 'new' && <p role="status"><span className="spin" />Записываем</p>}</div>}
        {screen()}

        {picker && <Picker kind={picker} clients={shopClients} today={today} shopOf={shopOf} onClose={() => setPicker(null)} onPerson={(c) => openClient(c, picker === 'pay' ? 'pay' : 'card')} />}
        {refused && aboutShop(refused.shop) && <Refuse {...aboutShop(refused.shop)!} what={refused.what} onClose={() => setRefused(null)} />}
        {ordering && <OrderSheet sort={sortMode} period={period} count={filteredClients.length} onSort={pickSort} onPeriod={pickPeriod} onClose={() => setOrdering(false)} />}
        {menuOpen && selectedClient && (
          <ContractMenu c={selectedClient} onClose={() => setMenuOpen(false)}
            onEdit={() => { setMenuOpen(false); setEditError(null); setEditing(selectedClient); }}
            onDelete={() => { setMenuOpen(false); handleDeleteClient(selectedClient); }} />
        )}
        {paying && selectedClient && (
          <PaySheet c={selectedClient} today={today} amount={payAmount} saving={saving} error={paymentError} onAmount={setPayAmount} onSubmit={handleMakePayment}
            onOpen={!wide && view === 'list' ? () => openClient(selectedClient, 'card') : undefined}
            onClose={() => { setPaying(false); setPaymentError(null); if (!wide && view === 'list') setSelectedClient(null); }} />
        )}
        {editingNow && <EditSheet c={editingNow} today={today} saving={saving} error={editError} onSave={handleEdit} onClose={() => setEditing(null)} />}
        {adding && currentUser && <NewLogin users={users} shops={draftShops} tenant={isAdmin ? selectedTenantFilter : currentUser.tenantId!} onClose={() => setAdding(false)} />}
        {changingPassword && currentUser && <PasswordSheet who={currentUser.login} onDone={() => { setChangingPassword(false); setToast('Пароль изменён'); }} onClose={() => setChangingPassword(false)} />}
        {termShop && currentUser && tenants.map?.get(termShop) && <ShopTerm name={shopName(termShop)} tenant={tenants.map.get(termShop)!} by={currentUser.login} onSaid={setToast} onClose={() => setTermShop(null)} />}
        {newShops && currentUser && <NewShops ways={ways} onSaid={setToast} onClose={() => setNewShops(false)} />}
        {/* Lives longer than the sign-in: the opened letter ends it, and the window says why */}
        {mailing && <Mail login={mailing} onSaid={setToast} onClose={() => setMailing(null)} onAgain={async (who) => {
          setMailing(null);
          if (auth.currentUser) await signOut(auth);
          localStorage.setItem('installments-saved-login', who);
          setLogin(who);
        }} />}
        {aside === 'forgot' && <Forgot login={login} onLogin={setLogin} onClose={() => setAside(null)} />}
        {aside === 'app' && <InApp make={!!join} onSaid={setToast} onClose={() => setAside(null)} />}
        {question && <Ask q={question} />}
        <div role="status">{toast && <p className="mc toast">{toast}</p>}</div>
      </div>
    </NotesCtx.Provider>
  );
}
