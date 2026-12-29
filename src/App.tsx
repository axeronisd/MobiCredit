import React, { useState, useEffect, useMemo, useRef } from 'react';
import { ClientInstallment, PaymentLogEntry, UserAccount } from './types';
import { contractsReport, scheduleReport, paymentsReport, contractStatus, balanceProblems, balanceReport, downloadCsv } from './report';
import { isReadable, applyPayment, undoPayment, editContract, dueWithin, sortClients, SORT_LABEL, SortMode, type ContractTerms } from './contract';
import { printSchedule } from './print';
import { homeGroups, matches, owedNow, shopTotals } from './plan';
import { inRange, rangeOf, type Period } from './period';
import { groupPeople, inOrder, personKey } from './people';
import { type ContactNote, type Feedback } from './notes';
import { markRead, sendFeedback, writePromise, writeReminder } from './contacts';
import { contractOf, newDraft, sameContract, type Draft } from './draft';
import { isLegacy, isStaffRole, migrateLegacyAccount, tenantOf } from './accounts';
import { Ask, Ic, Mini, NotesCtx, Sheet, StackDefs, useWide, type Question } from './ui/parts';
import { Login } from './ui/Login';
import { HomePhone, HomeWide, Picker } from './ui/Home';
import { ClientsPhone, ClientsWide, OrderSheet, PAGE, STATUS, type ClientsProps, type StatusTab } from './ui/Clients';
import { Accepted, ContractPhone, ContractSlab, type ContractProps } from './ui/Contract';
import { ContactCtx, PromiseSheet, ReceiptSheet, RemindSheet, waPhones, type Contact } from './ui/Remind';
import type { ClientProps } from './ui/Client';
import type { Report } from './ui/Reports';
import { ContractMenu, EditSheet } from './ui/Edit';
import { NewContract } from './ui/New';
import { PaySheet } from './ui/PaySheet';
import { CashPhone, CashSlab, CashWide } from './ui/Cash';
import { Shops, type ShopRow } from './ui/Shops';
import { Logins, NewLogin, PasswordSheet, Staff } from './ui/Users';
import { Help } from './ui/Help';
import { EmptyClients, EmptySlab, EmptyWide, LoadingPhone, LoadingWide, More, Opening, Page, Side, TabBar, Trouble, type Tab } from './ui/Shell';
import { fullName, longDate, NB, ROLE_SHORT, som, time } from './ui/words';
import { collection, doc, deleteDoc, onSnapshot, query, where, getDoc, getDocs } from 'firebase/firestore';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { db, auth, handleFirestoreError, OperationType, changeContract, createContract, SaveError, loginToEmail, authPassword } from './firebase';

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

const loginErrorText = (e: any) =>
  e?.code === 'auth/network-request-failed' ? 'Нет связи с сервером. Проверьте интернет.' :
  e?.code === 'auth/too-many-requests' ? 'Слишком много попыток. Подождите пару минут.' :
  e?.code === 'auth/operation-not-allowed' ? 'Вход по паролю не включён в Firebase (Authentication → Sign-in method → Email/Password).' :
  'Неверный логин или пароль. Забыли пароль? Новый вход даст тот, кто выдал вам логин.';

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

  const wide = useWide();
  const [activeTab, setActiveTab] = useState<Tab>('home');
  // What is open for the chosen client: on a phone it covers the list, on a computer it stands on the right
  const [view, setView] = useState<'list' | 'card' | 'done' | 'client'>('list'); // client: the person with all of their contracts
  const [paying, setPaying] = useState(false);
  const [picker, setPicker] = useState<'pay' | 'remind' | 'find' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [ordering, setOrdering] = useState(false); // order and period of the list
  const [adding, setAdding] = useState(false); // new login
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

  // Client's card, analytics, reports and feedback: not needed to take a payment, so they come by themselves after the contracts
  const [extra, setExtra] = useState<typeof import('./ui/extra') | null>(null);
  const [extraLost, setExtraLost] = useState(false);
  const loadExtra = () => { setExtraLost(false); import('./ui/extra').then(setExtra, (e) => { console.error('Screens not loaded', e); setExtraLost(true); }); };

  // Reminders and promises. Null: the rules of the database do not know them yet, and nothing on the screen speaks of them
  const [contacts, setContacts] = useState<Map<string, ContactNote> | null>(null);
  const [feedback, setFeedback] = useState<Feedback[]>([]); // only the admin may read it
  const [reminding, setReminding] = useState<string | null>(null); // number of the contract, so its window shows live data
  const [promising, setPromising] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ c: ClientInstallment; entry: PaymentLogEntry } | null>(null);
  const [writing, setWriting] = useState<Feedback['kind'] | null>(null);
  const [letters, setLetters] = useState({ idea: '', problem: '' }); // what is typed stays after a refusal and a closed window

  // Installments state
  const [clients, setClients] = useState<ClientInstallment[]>([]);
  const [spoiled, setSpoiled] = useState<string[]>([]);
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
  const [dataLoadError, setDataLoadError] = useState(false);
  const [dataRetry, setDataRetry] = useState(0);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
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
        setProfileLoadError(false);
        setAuthReady(true);
        return;
      }

      setAuthReady(false);
      setProfileLoadError(false);
      try {
        // A deleted login has no profile, and the rules answer with a refusal instead of "no such record"
        const snap = await getDoc(doc(db, 'users', user.uid)).catch((e) => { if (e?.code === 'permission-denied') return null; throw e; });
        if (!active) return;
        if (snap?.exists()) {
          const profile = snap.data() as UserAccount;
          if (profile.tenantId) {
            setCurrentUser(profile);
            setAuthReady(true);
            return;
          }
        }

        // A confirmed missing/disabled profile is different from a temporary read failure.
        setCurrentUser(null);
        setLoginError('Доступ для этого логина отключён. Обратитесь к администратору.');
        await signOut(auth);
      } catch (e) {
        if (!active) return;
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
    setContacts(null);
    setFeedback([]);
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
      // The id of the document, not the one written inside: a page deletes and pays by it
      const all = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ClientInstallment);
      // Hidden only from the admin and never silently; the shop itself always gets every contract of its own
      const isAdmin = currentUser.role === 'admin';
      const clientsList = isAdmin ? all.filter(isReadable) : all;
      setSpoiled(isAdmin ? all.filter((c) => !isReadable(c)).map((c) => c.id) : []);
      clientsList.sort((a, b) => b.id.localeCompare(a.id));
      setClients(clientsList);
      // Once loaded, a lost connection must not take the open card and the typed sum away: only warn about it
      setClientsLoaded((was) => was || !snapshot.metadata.fromCache);
      setServerLost(snapshot.metadata.fromCache);
    }, (error) => {
      console.error('Clients subscription failed:', error);
      setDataLoadError(true);
    });

    // A refusal here only means that reminders are not switched on yet: the contracts do not depend on it
    const unsubscribeContacts = onSnapshot(scoped('contacts'), { includeMetadataChanges: true }, (snapshot) => {
      setContacts((was) => (was || !snapshot.metadata.fromCache ? new Map(snapshot.docs.map((d) => [d.id, d.data() as ContactNote])) : was));
    }, () => setContacts(null));

    return () => {
      unsubscribeUsers();
      unsubscribeClients();
      unsubscribeContacts();
    };
  }, [currentUser, dataRetry]);

  // shortcut: all messages at once, ask for the newest hundred when there are thousands of them
  const readsFeedback = currentUser?.role === 'admin' && contacts !== null;
  useEffect(() => {
    if (!readsFeedback) return;
    return onSnapshot(collection(db, 'feedback'), { includeMetadataChanges: true }, (snapshot) => setFeedback(snapshot.docs.map((d) => d.data() as Feedback)), (e) => console.error('Feedback subscription failed:', e));
  }, [readsFeedback]);

  useEffect(() => { if (usersLoaded && clientsLoaded && !extra) loadExtra(); }, [usersLoaded, clientsLoaded]);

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

  const openClient = (c: ClientInstallment, to: 'pay' | 'card') => {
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

  // One period for the list of clients, the analytics and the files
  const [period, setPeriod] = useState<Period>({ type: 'all', from: '', to: '' });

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
    const email = loginToEmail(rawLogin);
    try {
      await signInWithEmailAndPassword(auth, email, authPassword(pass));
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
      await signInWithEmailAndPassword(auth, email, authPassword(pass));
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
    try {
      await signInWithLogin(login, password);
      setPassword('');
    } catch (err) {
      setLoginError(loginErrorText(err));
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    if (!await mayLeave()) return;
    await signOut(auth);
    setClientStatusTab('all');
    setSearchTerm('');
    setSelectedTenantFilter('all');
    setDraft(null);
    setLetters({ idea: '', problem: '' });
    setPeriod({ type: 'all', from: '', to: '' });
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
    if (u.login === 'admin' || u.id === currentUser?.id) return;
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
      if (contacts?.has(c.id)) deleteDoc(doc(db, 'contacts', c.id)).catch((e) => console.error('Marks of a deleted contract stayed', e));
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
  const range = useMemo(() => rangeOf(period, new Date()), [period, new Date().toDateString()]);
  const tenantFilteredClients = useMemo(() => shopClients.filter((c) => inRange(getClientCreatedAt(c), range)), [shopClients, range]);

  const downloadReport = (kind: Report) => {
    const today = new Date();
    const stamp = today.toISOString().slice(0, 10);
    const shopName = (tenantId?: string) => shopLogin(tenantId) || '';
    if (kind === 'payments') {
      downloadCsv(`MobileCredit-принятые-платежи-${stamp}.csv`, paymentsReport(shopClients, shopName, (day) => inRange(day, range)));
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
    return { all: all.length, bad: bad.length };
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

  // What the new screens need
  const today = new Date();
  const isAdmin = currentUser?.role === 'admin';
  const seesMarkup = currentUser?.role !== 'cashier'; // the shop's earnings are not for the cashier
  const atShops = isAdmin && selectedTenantFilter === 'all'; // the admin first sees the list of shops
  const shopOf = atShops ? (c: ClientInstallment) => shopName(c.tenantId) : undefined;
  // The day and the till belong to one shop, so outside a shop the list of shops stands in their place
  const tab: Tab = atShops && (activeTab === 'home' || activeTab === 'cash') || activeTab === 'feedback' && !readsFeedback ? 'shops'
    : !atShops && (activeTab === 'shops' || activeTab === 'feedback') ? 'home'
    : activeTab === 'analytics' && !seesMarkup ? 'reports' : activeTab;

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

  // Contracts of one person. Shops are never mixed: the number of the shop is a part of the key
  const everybody = useMemo(() => groupPeople(clients), [clients]);
  const contractsOf = (c: ClientInstallment) => {
    const all = everybody.get(personKey(c)) ?? [];
    return all.some((x) => x.id === c.id) ? all : [...all, c]; // a contract just created is not in the list yet
  };
  const contact: Contact = {
    today, notes: contacts, canWrite: canPay, off,
    many: (c) => contractsOf(c).length,
    shop: (c) => shopLogin(c.tenantId) || '',
    onClient: (c) => { setSelectedClient(c); setPaying(false); setView('client'); if (!wide) window.scrollTo({ top: 0, behavior: 'instant' }); },
    onRemind: (c) => setReminding(c.id),
    onPromise: (c) => { setReminding(null); setPromising(c.id); },
    onReceipt: (c, entry) => setReceipt({ c, entry }),
  };
  const byId = (id: string | null) => (id && (clients.find((c) => c.id === id) ?? (created?.id === id ? created : null))) || null;
  const remindingNow = byId(reminding), promisingNow = byId(promising);
  // WhatsApp opens by the link itself; the mark is written beside it and never stands in its way
  const reminded = (c: ClientInstallment) => {
    setTimeout(() => setReminding(null)); // the link must stay on the page until the press is over
    if (!contacts || !canPay || !c.tenantId || off) return;
    writeReminder(c, currentUser!.login).then(() => setToast('Напоминание отмечено'), (e) => { console.error('Reminder not saved', e); setToast('Отметка о напоминании не записалась'); });
  };
  const read = (x: Feedback) => markRead(x.id).then(() => { setToast('Отмечено прочитанным'); return true; }, (e) => { console.error('Feedback not marked', e); setToast('Не отмечено: сервер не ответил'); return false; });

  const openPerson = (c: ClientInstallment) => openClient(c, !wide && canPay && c.totalRemaining > 0 && just?.id !== c.id ? 'pay' : 'card');
  const contractProps = (c: ClientInstallment): ContractProps => ({
    c, today, signedOn: getClientCreatedAt(c), shop: shopOf?.(c), canPay, canEdit, markup: seesMarkup,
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
  const clientProps = (c: ClientInstallment): ClientProps => ({
    c, list: inOrder(contractsOf(c), today, getClientCreatedAt), today, signedOn: getClientCreatedAt, shop: shopOf?.(c), canPay,
    onOpen: (x) => openClient(x, 'card'), onPay: (x) => openClient(x, 'pay'), onRemind: contact.onRemind, onBack: () => openClient(c, 'card'),
  });
  // Whose data is on the screen
  const here = isAdmin && !atShops ? shopName(selectedTenantFilter) : shopLogin(currentUser?.tenantId) || currentUser?.login || '';
  const home = {
    clients: shopClients, today, title: here, just, selected: shown?.id, canPay, canEdit, shopOf,
    onPerson: openPerson, onPick: setPicker, onNew: openNew, onHelp: () => goTab('help'), onAll: (k: 'late' | 'today' | 'week') => showTab(k === 'late' ? 'overdue' : k),
    onAnalytics: seesMarkup ? () => goTab('analytics') : undefined, onReports: () => goTab('reports'), onSearch: (term: string) => { showTab('all'); setSearchTerm(term); },
  };
  const cash = { clients: shopClients, today, onPerson: (c: ClientInstallment) => { if (wide) setActiveTab('home'); openClient(c, 'card'); } };

  const pickSort = (m: SortMode) => { setSortMode(m); setRows(PAGE); localStorage.setItem('mc-sort', m); };
  const pickPeriod = (p: Period) => { setPeriod(p); setRows(PAGE); setSelectedClient(null); setView('list'); };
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

  const shopRows = useMemo((): ShopRow[] => {
    if (!isAdmin) return [];
    const totals = shopTotals(clients, new Date());
    return [...new Set([...shops.map(tenantOf), ...totals.keys()])].map((id) => ({
      id, name: shopName(id), note: users.some((u) => u.role === 'admin' && tenantOf(u) === id) && !shops.some((u) => tenantOf(u) === id) ? 'записаны на администратора' : undefined,
      ...(totals.get(id) ?? { deals: 0, left: 0, all: 0, late: 0, lateSum: 0 }),
    })).sort((a, b) => b.left - a.left || a.name.localeCompare(b.name, 'ru'));
  }, [clients, users, isAdmin]);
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
  const people = currentUser && { users: staffHere, me: currentUser, wide, onAdd: () => setAdding(true), onDelete: handleDeleteUserAccount, onPassword: () => setChangingPassword(true) };
  const fresh = readsFeedback ? feedback.filter((x) => !x.readAt).length : 0;
  const nav = currentUser && { tab, role: currentUser.role, atShops, fresh, onTab: goTab, onNew: canEdit ? openNew : undefined };
  const talk = contacts && !atShops ? setWriting : undefined; // the admin outside a shop reads messages instead of writing them

  const notes = (
    <>
      {isAdmin && !atShops && <p className="strip" id="shop_strip"><Ic n="shop" s={22} /><span>Вы смотрите магазин <b>{here}</b></span><button type="button" className="lnk" id="btn_leave_shop" onClick={() => enterShop('all')}>Выйти к{NB}списку</button></p>}
      {atShops && spoiled.length > 0 && <p className="note off" id="spoiled_block"><Ic n="warn" /><span><b>Скрыто испорченных договоров: {spoiled.length}</b><br />Номера: {spoiled.join(', ')}</span></p>}
      {off && currentUser && <p className="note off net" role="status"><Ic n="off" /><span><b>Нет связи с сервером</b><br />{tab === 'new' ? 'Договор можно будет создать, когда она вернётся.' : 'На экране последние загруженные данные, новые платежи не запишутся, пока связь не вернётся.'}</span></p>}
    </>
  );

  const screen = () => {
    if (!authReady) return null;
    if (profileLoadError) {
      return <Trouble title="Не удалось загрузить профиль" text="Вход сохранён. Проверьте соединение и повторите загрузку, пароль вводить заново не нужно." onRetry={() => { setAuthReady(false); setProfileRetry((n) => n + 1); }} onExit={() => { setProfileLoadError(false); handleLogout(); }} />;
    }
    if (!currentUser || !nav || !people) {
      return helpOut ? <Help wide={wide} out onBack={() => setHelpOut(false)} /> : <Login wide={wide} login={login} password={password} shown={showPassword} busy={isLoading} error={loginError}
        onLogin={setLogin} onPassword={setPassword} onShow={() => setShowPassword(!showPassword)} onSubmit={handleLoginSubmit} onDemo={handleDemoSignIn} onHelp={() => setHelpOut(true)} />;
    }
    if (dataLoadError) {
      return <Trouble title="Не удалось загрузить данные" text="Проверьте соединение и повторите загрузку. Пока данные не получены, суммы и количество не показываются как нули." onRetry={() => { setUsersLoaded(false); setClientsLoaded(false); setDataRetry((n) => n + 1); }} onExit={handleLogout} />;
    }
    const loading = !(usersLoaded && clientsLoaded), blank = !shopClients.length, first = { onNew: nav.onNew, onHelp: home.onHelp };
    const exits = { onPassword: people.onPassword, onExit: handleLogout };
    const form = tab === 'new' && draft && <NewContract draft={draft} shops={draftShops} wide={wide} off={off} saving={saving} error={newError} today={today} onDraft={setDraft} onSubmit={handleCreate} onClose={() => goTab('clients')} />;
    const shopsList = <Shops shops={shopRows} wide={wide} onShop={enterShop} onAll={() => goTab('clients')} />;
    const logins = atShops ? <Logins {...people} moving={migrating} onMove={handleMigrateAll} /> : <Staff {...people} onBack={() => goTab('more')} />;
    const help = <Help wide={wide} marks={!!contacts} earnings={seesMarkup} onTalk={talk} onBack={() => goTab('more')} />;
    const opening = <Opening lost={extraLost} onRetry={loadExtra} />;
    const files = { clients: shopClients, book: tenantFilteredClients, range, period, today, wide, onPeriod: pickPeriod, onFile: downloadReport, onBack: () => goTab('more') };
    const more = tab !== 'analytics' && tab !== 'reports' && tab !== 'feedback' ? null
      : !extra ? (wide ? <main className="mc dm">{opening}</main> : <Page title={{ analytics: 'Аналитика', reports: 'Отчёты', feedback: 'Отзывы' }[tab]} onBack={files.onBack}>{opening}</Page>)
      : tab === 'analytics' ? <extra.Analytics {...files} signedOn={getClientCreatedAt} shopOf={shopOf} />
      : tab === 'reports' ? <extra.Reports {...files} cashier={!seesMarkup} onCheck={canEdit ? checkBalances : undefined} />
      : <extra.FeedbackList list={feedback} shopOf={shopName} today={today} wide={wide} onRead={read} onBack={files.onBack} />;

    if (wide) {
      const right = tab === 'home' || tab === 'cash' || tab === 'clients', person = view === 'client' && selectedClient, starts = blank && (tab === 'home' || tab === 'clients');
      return (
        <div className="desk">
          <Side {...nav} {...exits} reads={readsFeedback} who={currentUser.login} />
          {loading ? <LoadingWide online={online} /> : starts ? <EmptyWide {...first} /> : tab === 'home' ? <HomeWide {...home} /> : tab === 'cash' ? <CashWide {...cash} /> : tab === 'clients' ? <ClientsWide {...list} />
            : tab === 'shops' ? shopsList : tab === 'users' ? logins : tab === 'help' ? help : more || form}
          {!loading && right && (
            <aside className="mc sl" aria-label={tab !== 'cash' && shown ? person ? 'Клиент' : 'Договор' : 'Сегодня'}>
              {doneScreen || (person ? extra ? <extra.ClientSlab {...clientProps(person)} /> : <div className="slab blue">{opening}</div> : (starts ? <EmptySlab /> : tab !== 'cash' && shown ? <ContractSlab key={shown.id} {...contractProps(shown)} /> : <CashSlab {...cash} />))}
            </aside>
          )}
        </div>
      );
    }
    if (doneScreen) return doneScreen;
    if (view === 'client' && selectedClient) return extra ? <extra.ClientPhone {...clientProps(selectedClient)} /> : <Page title="Клиент" onBack={() => setView('card')}>{opening}</Page>;
    if (view === 'card' && selectedClient) return <ContractPhone key={selectedClient.id} {...contractProps(selectedClient)} />;
    if (!loading && form) return form;
    if (!loading && tab === 'users' && !atShops) return logins;
    const live = shopClients.filter((c) => c.totalRemaining > 0).length;
    return (
      <>
        {loading ? <LoadingPhone title={currentUser.login} today={today} online={online} />
          : tab === 'home' ? <div className="mc phone"><HomePhone {...home} /></div>
          : tab === 'cash' ? <div className="mc phone"><CashPhone {...cash} /></div>
          : tab === 'clients' ? (blank ? <EmptyClients {...first} /> : <ClientsPhone {...list} />)
          : tab === 'shops' ? shopsList : tab === 'users' ? logins : tab === 'help' ? help
          : tab === 'more' ? <More role={nav.role} atShops={atShops} fresh={fresh} reads={readsFeedback} onTalk={talk} onTab={goTab} {...exits} who={currentUser.login} shop={here} live={live} shut={shopClients.length - live} shops={shopRows.length} logins={staffHere.length - (isAdmin ? 0 : 1)} />
          : more}
        <TabBar {...nav} />
      </>
    );
  };

  const editingNow = editing && (clients.find((c) => c.id === editing.id) ?? editing);
  return (
    <ContactCtx.Provider value={contact}>
    <NotesCtx.Provider value={notes}>
      <div className="app">
        <StackDefs />
        {saving && <div className="mc busy">{!paying && !editing && tab !== 'new' && <p role="status"><span className="spin" />Записываем</p>}</div>}
        {screen()}

        {picker && <Picker kind={picker} clients={shopClients} today={today} shopOf={shopOf} onClose={() => setPicker(null)} onPerson={(c) => { if (picker !== 'remind') return openClient(c, picker === 'pay' ? 'pay' : 'card'); setPicker(null); waPhones(c).length ? setReminding(c.id) : openClient(c, 'card'); }} />}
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
        {remindingNow && <RemindSheet c={remindingNow} onGone={() => reminded(remindingNow)} onClose={() => setReminding(null)} />}
        {promisingNow && <PromiseSheet c={promisingNow} onSave={(day) => writePromise(promisingNow, day, currentUser!.login)} onClose={(done) => { setPromising(null); if (done) setToast(done); }} />}
        {receipt && <ReceiptSheet c={receipt.c} entry={receipt.entry} onClose={() => setReceipt(null)} />}
        {writing && (extra
          ? <extra.FeedbackSheet kind={writing} text={letters[writing]} off={off} onText={(t) => setLetters((l) => ({ ...l, [writing]: t }))} onSend={(t) => sendFeedback(writing, t, currentUser!)} onClose={() => setWriting(null)} />
          : <Sheet label="Открываем" onClose={() => setWriting(null)}><Opening lost={extraLost} onRetry={loadExtra} /></Sheet>)}
        {question && <Ask q={question} />}
        <div role="status">{toast && <p className="mc toast">{toast}</p>}</div>
      </div>
    </NotesCtx.Provider>
    </ContactCtx.Provider>
  );
}
