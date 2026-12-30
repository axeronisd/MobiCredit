import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { ClientInstallment, PaymentLogEntry, UserAccount } from './types';
import { contractStatus } from './report';
import { isReadable, applyPayment, undoPayment, editContract, dueWithin, sortClients, SORT_LABEL, SortMode } from './contract';
import { printSchedule } from './print';
import { homeGroups, matches, oldPages, shopTotals, takenInMonth, takenOn } from './plan';
import { inRange, rangeOf, type Period } from './period';
import { groupPeople, inOrder, personKey } from './people';
import { type ContactNote, type Feedback } from './notes';
import { markRead, sendFeedback, writePromise, writeReminder } from './contacts';
import { contractOf, newDraft, sameContract, withLines, type Draft } from './draft';
import { isLegacy, isStaffRole, migrateLegacyAccount, tenantOf } from './accounts';
import { Ask, Ic, Mark, Mini, NotesCtx, Sheet, StackDefs, useWide, type Question } from './ui/parts';
import { Login } from './ui/Login';
import { HomeEmpty, Picker } from './ui/Home';
import { Analytics } from './ui/Analytics';
import { ClientsPhone, ClientsWide, OrderSheet, PAGE, type ClientsProps, type StatusTab } from './ui/Clients';
import { Accepted, ContractPhone, ContractSlab, type ContractProps } from './ui/Contract';
import type { Report } from './files';
import { ContactCtx, RemindSheet, waPhones, type Contact } from './ui/Remind';
import type { ClientProps } from './ui/Client';
import { ContractMenu, EditSheet, LinesSheet } from './ui/Edit';
import { NewContract } from './ui/New';
import { PaySheet } from './ui/PaySheet';
import { CashPhone, CashSlab, CashWide } from './ui/Cash';
import type { ShopRow } from './ui/Shops';
import { Help } from './ui/Help';
import { EmptyClients, EmptySlab, EmptyWide, LoadingPhone, LoadingWide, More, Opening, Page, Side, TabBar, Trouble, type Tab } from './ui/Shell';
import { later } from './ui/later';
import { inShort, inWords, NoPay, Refuse, TermBar, type TermProps } from './ui/Term';
import { cap, fullName, longDate, NB, ROLE_SHORT, som, time } from './ui/words';
import { collection, doc, onSnapshot, query, where, getDoc, getDocs } from 'firebase/firestore';
import { onAuthStateChanged, signInWithCustomToken, signInWithEmailAndPassword, signOut, type OAuthCredential, type User } from 'firebase/auth';
import { db, auth, changeContract, createContract, removeForGood, SaveError, loginToEmail, authPassword } from './firebase';
import { cameCode, cameLogin, cameOver, goBack, SITE } from './move';
import { api, ApiError, cameGoogle, enter, enterWithGoogle, fromGoogle, googleTrouble, inApp, joinGoogle, mailOf, noAnswer, realEmail, stepOf, tooOften } from './account';
import { useTenants } from './tenants';
import { termOf, today as bishkek, type Tenant } from './term';
import { lastWays, serverNow, useWays } from './ways';
import { useFreshPage } from './fresh';
import { hasIcon, iconStands } from './icon';
import { cameLand, fillLand, showLand, wantsLand } from './land';
import { accept, agreementOf, EDITION, RELEASE, type Agreement } from './legal';
import { justMoved, linesOpen, windowFor, type Seen } from './news';

// Come later than the first screen: few people need them on a given day
const Join = later(() => import('./ui/Join').then((m) => m.Join));
const Forgot = later(() => import('./ui/Forgot').then((m) => m.Forgot));
const InApp = later(() => import('./ui/Forgot').then((m) => m.InApp));
// The admin's screens and the logins are opened seldom; they are fetched right after the contracts
const users_ = () => import('./ui/Users'), shops_ = () => import('./ui/Shops');
const Staff = later(() => users_().then((m) => m.Staff)), Logins = later(() => users_().then((m) => m.Logins)), NewLogin = later(() => users_().then((m) => m.NewLogin)), PasswordSheet = later(() => users_().then((m) => m.PasswordSheet));
const Shops = later(() => shops_().then((m) => m.Shops));
const ShopTerm = later(() => import('./ui/Admin').then((m) => m.ShopTerm)), NewShops = later(() => import('./ui/Admin').then((m) => m.NewShops));
const Mail = later(() => import('./ui/Mail').then((m) => m.Mail));
const Plan = later(() => import('./ui/Plan').then((m) => m.Plan));
const Welcome = later(() => import('./ui/Welcome').then((m) => m.Welcome));
const NewIcon = later(() => import('./ui/NewIcon').then((m) => m.NewIcon));
const News = later(() => import('./ui/News').then((m) => m.News));

// The page behind a letter from Firebase leads here
const came = new URLSearchParams(location.search);
const cameNote = came.has('mail') ? 'Почта подтверждена. Войдите с ней и своим паролем.' : came.has('pass') ? 'Пароль изменён. Войдите с новым.' : null;
// Back from Finik: the number of the payment stays in the address until its answer has been seen
const cameBill = /^[0-9a-f-]{36}$/.test(came.get('paid') ?? '') ? came.get('paid') : null;
// The old page of instructions, whose link was sent to people, leads here
const cameHelp = came.has('help');
if (cameNote || cameHelp) history.replaceState(null, '', location.pathname);

// The page cannot tell a silent server from a bad line, so it does not send the person to mend their internet
const SILENT = 'Сервер не отвечает. Данные на месте. Если другие сайты открываются, дело не в вашем интернете.';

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
    return cameLogin || localStorage.getItem('installments-saved-login') || '';
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loginNote, setLoginNote] = useState(cameNote ?? (cameBill ? 'Войдите, чтобы увидеть, прошла ли оплата.' : cameOver ? `Сервис переехал на ${SITE}. Войдите здесь с прежним логином и паролем.` : null));
  const moveCode = useRef(cameCode); // the sign-in on its way from the old address
  const [moveTrouble, setMoveTrouble] = useState<'silent' | 'late' | null>(null);
  // Somebody on the way to a shop of their own: filling the form, or already signed in but without a shop
  const [join, setJoin] = useState<{ user: User | null; step: 'signup' | 'mail' | 'new' } | null>(null);
  const [google, setGoogle] = useState<OAuthCredential | null>(null); // came through Google just now
  const [aside, setAside] = useState<'forgot' | 'app' | null>(null); // a window over the sign-in
  const arriving = useRef(true); // until it is known who is here
  const [land, setLand] = useState(cameLand); // the page about the service instead of the sign-in
  const switching = useRef(false); // from an empty Google account to the old shop: the steps in between are not shown

  const wide = useWide();
  const [activeTab, setActiveTab] = useState<Tab>(cameHelp ? 'help' : 'home');
  // What is open for the chosen client: on a phone it covers the list, on a computer it stands on the right
  const [view, setView] = useState<'list' | 'card' | 'done' | 'client'>('list'); // client: the person with all of their contracts
  const [paying, setPaying] = useState(false);
  const [picker, setPicker] = useState<'pay' | 'remind' | 'find' | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [ordering, setOrdering] = useState(false); // order and period of the list
  const [adding, setAdding] = useState(false); // new login
  const [refused, setRefused] = useState<{ what: 'pay' | 'new'; shop?: string } | null>(null); // a closed action was pressed
  const [termShop, setTermShop] = useState<string | null>(null), [newShops, setNewShops] = useState(false), [mailing, setMailing] = useState<string | null>(null); // windows: the term of a shop, settings, "Почта для входа"
  const [changingPassword, setChangingPassword] = useState(false);
  const [helpOut, setHelpOut] = useState(cameHelp); // help opened from the sign-in form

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
  const [ways, asking] = useWays(online), newer = useFreshPage();
  // Brought beforehand, so that "Создать магазин" opens at once even on a slow line
  useEffect(() => { if (ways?.launched && !currentUser) import('./ui/Join').catch(() => {}); }, [ways?.launched, !currentUser]);
  useLayoutEffect(() => { if (cameLand) showLand(land); }, [land]);
  useEffect(() => { if (land) showLand(true); }, [land]); // once more: the sign-in, on leaving, has painted the strip with the clock white
  useEffect(() => { if (land && !asking) fillLand(ways); }, [land, asking, ways]);
  useEffect(() => {
    if (!cameLand) return;
    const walk = (search: string) => {
      const to = new URLSearchParams(search);
      setLand(wantsLand(search) && (!auth.currentUser || to.has('about')));
      if (auth.currentUser) return;
      setJoin(to.has('new') ? { user: null, step: 'signup' } : null);
      setHelpOut(to.has('help'));
    };
    const press = (e: MouseEvent) => {
      const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="/?"]');
      if (!link || e.ctrlKey || e.metaKey || e.shiftKey) return;
      e.preventDefault();
      history.pushState(null, '', link.getAttribute('href'));
      walk(link.search);
      scrollTo(0, 0);
    };
    const back = () => walk(location.search);
    addEventListener('click', press);
    addEventListener('popstate', back);
    return () => { removeEventListener('click', press); removeEventListener('popstate', back); };
  }, []);
  const [dataLoadError, setDataLoadError] = useState(false);
  const [dataRetry, setDataRetry] = useState(0);
  const tenants = useTenants(currentUser, dataRetry);

  // Back from Google. Whoever has signed in is already on the way through the listener below, this is only what it does not know
  useEffect(() => {
    if (cameGoogle) fromGoogle(auth).then((back) => {
      if (back?.linked) tell('Google привязан', `${mailOf(back.user)}. Забудете пароль, войдёте через Google.`);
      else if (back) setGoogle(back.credential);
      else if (!auth.currentUser) setLoginError('Google не подтвердил вход. Нажмите ещё раз.');
    }, (e) => {
      console.error('Google has not let in', e);
      const trouble = googleTrouble(e);
      if (trouble === 'browser') setAside('app');
      else if (trouble && auth.currentUser) tell('Google не привязался', trouble);
      else setLoginError(trouble || null);
    });
  }, []);
  useEffect(() => { if (authReady) arriving.current = false; }, [authReady]);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (switching.current) return;
      if (!user) {
        const code = moveCode.current;
        if (code) {
          try {
            const { token } = await api<{ token: string }>('arrive', { code });
            if (!active || auth.currentUser) return; // somebody has signed in meanwhile in another tab: whoever is in stays
            await signInWithCustomToken(auth, token);
            api('arrive', { code, done: true }).catch(() => {}); // unheard: the old address may bring the same sign-in once more
            return; // the listener fires again with the signed-in user
          } catch (e) {
            console.error('Sign-in not moved', e);
            const status = e instanceof ApiError ? e.status : 0;
            if (status === 403) setLoginError((e as ApiError).message);
            else setMoveTrouble(status === 410 ? 'late' : 'silent');
          }
        }
        setCurrentUser(null);
        setJoin((j) => ((j || (arriving.current && came.has('new'))) ? { user: null, step: 'signup' } : null)); // "/?new" is a link straight to a new shop
        setGoogle(null);
        setProfileLoadError(false);
        setAuthReady(true);
        return;
      }

      moveCode.current = null; // whoever is signed in here stays, also after the move has just worked
      setLand((on) => on && came.has('about'));
      setMoveTrouble(null);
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
            if (!wantsLand()) history.replaceState(null, '', location.pathname);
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
  const [sortMode, setSortMode] = useState<SortMode>(() => (localStorage.getItem('mc-sort') as SortMode) in SORT_LABEL ? localStorage.getItem('mc-sort') as SortMode : 'next');
  const [rows, setRows] = useState(PAGE); // how much of the list is drawn; kept while a contract is open
  const [selectedTenantFilter, setSelectedTenantFilter] = useState<string>('all'); // the shop the admin has entered
  const [openedClient, setSelectedClient] = useState<ClientInstallment | null>(null);
  const [created, setCreated] = useState<ClientInstallment | null>(null); // just written, until the list from the server has it
  // Always the live contract, so the card shows payments taken on other devices
  const selectedClient = openedClient && (clients.find((c) => c.id === openedClient.id) ?? (created?.id === openedClient.id ? created : null));
  const listScrollPos = useRef(0);

  useEffect(() => {
    if (!clientsLoaded) return; // the contracts come first
    if (currentUser?.role === 'admin') shops_().catch(() => {}); // a failed one is asked for again when it is opened
    if (currentUser && !isStaffRole(currentUser.role)) users_().catch(() => {});
  }, [currentUser?.role, clientsLoaded]);

  // The term of the shop on the screen. A shop without a record is free forever and has no term at all.
  const aboutShop = (id?: string): TermProps | null => {
    const t = currentUser && tenants.map?.get(id ?? '');
    return t ? { term: termOf(t, serverNow()), role: currentUser.role, today: bishkek(serverNow()), phone: t.phone ?? '', onPlan: () => { setRefused(null); if (currentUser.role === 'admin') setTermShop(t.id); else goTab('plan'); } } : null;
  };
  // New contracts and payments of a closed shop are refused by the base to everybody, the admin too; the rest works
  const isShut = (id?: string) => aboutShop(id)?.term.kind === 'expired';
  const atShop = currentUser?.role === 'admin' ? selectedTenantFilter : currentUser?.tenantId;
  const tenant = tenants.map?.get(atShop ?? ''), aboutTerm = aboutShop(atShop), term = aboutTerm?.term, shut = term?.kind === 'expired';

  // Has this shop accepted the terms. Null: not yet; undefined: nobody to ask, no answer, or the published rules do not know about them
  const [agreed, setAgreed] = useState<Agreement | null | undefined | 'asking'>();
  const [greeting, setGreeting] = useState<'news' | 'terms' | null>(null);
  useEffect(() => {
    setGreeting(null); // it was for another login
    if (!EDITION || currentUser?.role !== 'manager') return setAgreed(undefined);
    let live = true;
    setAgreed('asking');
    agreementOf(currentUser).then((a) => live && setAgreed(a), () => live && setAgreed(undefined));
    return () => { live = false; };
  }, [currentUser, dataRetry]);
  const greeted = (put: Seen) => {
    const key = `mc-news-${currentUser!.id}`;
    localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) ?? '{}'), ...put }));
    setGreeting(null);
    if (put.news && !iconed) setIconHow(true);
  };
  // An icon put before the move opens the old address. Reminds until there is a new one; a new shop has that among its first steps
  const [iconed, setIconed] = useState(() => hasIcon() || !matchMedia('(pointer: coarse)').matches), [iconHow, setIconHow] = useState(false);

  const [bill, setBill] = useState(cameBill);
  const forgetBill = () => { setBill(null); if (location.search) history.replaceState(null, '', location.pathname); };
  useEffect(() => {
    if (!bill || !currentUser || !tenants.ready) return;
    if (term && term.kind !== 'free' && currentUser.role === 'manager') setActiveTab('plan');
    else forgetBill();
  }, [bill, currentUser, tenants.ready]);

  const openClient = (c: ClientInstallment, to: 'pay' | 'card') => {
    if (to === 'pay' && savingNow.current) return; // the layer over the screen stops a finger, not a keyboard
    if (to === 'pay' && isShut(c.tenantId)) return setRefused({ what: 'pay', shop: c.tenantId });
    if (view === 'list') listScrollPos.current = window.scrollY;
    setPicker(null);
    setSelectedClient(c);
    setPaymentSuccess(null);
    setPaymentError(null);
    setPayAmount(''); // the sum is typed or pressed by the cashier, never put in by us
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

  const [editing, setEditing] = useState<ClientInstallment | null>(null), [inLines, setInLines] = useState(false); // which of the two windows
  const [editError, setEditError] = useState<string | null>(null);

  // One period for the analytics and the files
  const [period, setPeriod] = useState<Period>({ type: 'all', from: '', to: '' });
  const [listPeriod, setListPeriod] = useState<Period>({ type: 'all', from: '', to: '' }); // the list keeps its own: a week in the analytics must not hide clients

  // The next login on this page starts from its own first screen and its own list, also when the last one left without the button
  useEffect(() => (currentUser?.id ? () => { setActiveTab('home'); setListPeriod({ type: 'all', from: '', to: '' }); } : undefined), [currentUser?.id]);

  // Payment dynamic controls
  const [payAmount, setPayAmount] = useState<string>('');
  const [paymentSuccess, setPaymentSuccess] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [saving, setSaving] = useState(''); // what is being written, in words for the screen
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
      await enterWithGoogle(auth); // the page goes away and comes back signed in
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

  // The demo is a separate build on invented data (demo/, vite.demo.config.ts): it knows neither the base nor this sign-in
  const openDemo = () => location.assign('/demo/');

  // Delete user account: the login stops working (rules require a profile); the shop's contracts stay
  const notRemoved = (what: 'Договор' | 'Логин', e: unknown) => {
    const { sent, message } = e as SaveError;
    tell(sent ? `${what}: ответа нет` : `${what} не удалён`, message);
  };
  const handleDeleteUserAccount = async (u: UserAccount) => {
    if ((u.login === 'admin' && u.role === 'admin') || u.id === currentUser?.id) return;
    if (!await ask({
      title: 'Удалить логин?', yes: 'Удалить логин', no: 'Оставить', danger: true,
      text: <><p><b>{u.login}</b>, {ROLE_SHORT[u.role].toLowerCase()}. Войти с ним больше не получится, доступ пропадёт сразу.</p><p>Договоры останутся в базе.</p></>,
    })) return;
    if (off) return void tell('Логин не удалён', 'Нет связи с сервером. Повторите, когда она вернётся.');
    try {
      await removeForGood(doc(db, 'users', u.id));
      setToast(`Логин ${u.login} удалён`);
    } catch (e) {
      notRemoved('Логин', e);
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
      // The marks go in the same write, seen here or not: one may have come from another phone while the question was open.
      // `null` = the published rules know no marks yet and would refuse the whole write
      await removeForGood(doc(db, 'clients', c.id), ...(contacts ? [doc(db, 'contacts', c.id)] : []));
      closeClientCard();
      setToast('Договор удалён');
    } catch (e) {
      notRemoved('Договор', e);
    }
  };

  const handleEdit = async (change: (fresh: ClientInstallment) => ClientInstallment | string) => {
    if (!editing || savingNow.current) return;
    setEditError(null);
    try {
      await saveContract(editing.id, (fresh) => {
        const next = change(fresh);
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
  const saveContract = async (id: string, change: (fresh: ClientInstallment) => ClientInstallment, sentBefore = false, say = 'Записываем') => {
    savingNow.current = true;
    setSaving(say);
    try {
      return await changeContract(id, change, sentBefore);
    } finally {
      savingNow.current = false;
      setSaving('');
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
    setSaving('Записываем');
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
      setSaving('');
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
      }, false, 'Отменяем платёж');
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
  const book = useMemo(() => shopClients.filter((c) => inRange(getClientCreatedAt(c), range)), [shopClients, range]);
  const listRange = useMemo(() => rangeOf(listPeriod, new Date()), [listPeriod, new Date().toDateString()]);
  const tenantFilteredClients = useMemo(() => shopClients.filter((c) => inRange(getClientCreatedAt(c), listRange)), [shopClients, listRange]);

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
    setListPeriod({ type: 'all', from: '', to: '' }); // the number that was pressed counts every contract
    setSearchTerm('');
  };

  // What the new screens need
  const today = new Date();
  const isAdmin = currentUser?.role === 'admin';
  const seesMarkup = currentUser?.role !== 'cashier'; // the shop's earnings are not for the cashier
  const atShops = isAdmin && selectedTenantFilter === 'all'; // the admin first sees the list of shops
  const shopOf = atShops ? (c: ClientInstallment) => shopName(c.tenantId) : undefined;
  // The owner is told about the subscription once there is one; a shop from before it is free forever
  const plan = currentUser?.role !== 'manager' ? undefined : term && term.kind !== 'free' ? inShort(term, bishkek(serverNow())) : tenants.map && (term || ways?.launched) ? '' : undefined;
  // The day and the till belong to one shop, so outside a shop the list of shops stands in their place
  const asked: Tab = !atShops && (activeTab === 'shops' || activeTab === 'feedback') || activeTab === 'plan' && !plan ? 'home'
    : atShops && (activeTab === 'home' || activeTab === 'cash') || activeTab === 'feedback' && !readsFeedback ? 'shops'
    : activeTab === 'analytics' && !atShops ? 'home' : activeTab;
  const tab: Tab = asked === 'home' && !seesMarkup ? 'clients' : asked; // the first screen counts the markup

  // The accepted payment as the server has it now; if another device cancelled it, there is nothing to show
  const paidContract = accepted && (clients.find((c) => c.id === accepted.saved.id && c.paymentLog?.some((e) => e.id === accepted.entryId)) ?? accepted.saved);
  const paidEntry = paidContract?.paymentLog?.find((e) => e.id === accepted?.entryId && !e.cancelledAt);

  // On a computer the right side is never empty: the first person of the day stands there until another is chosen
  const firstOfDay = useMemo(() => {
    const g = homeGroups(shopClients, new Date());
    return (g.today[0] ?? g.late[0] ?? g.week[0])?.c ?? null;
  }, [shopClients]);
  const shown = selectedClient ?? (!wide ? null : tab === 'clients' ? filteredClients[0] ?? null : null);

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
  const clientProps = (c: ClientInstallment): ClientProps => ({
    c, list: inOrder(contractsOf(c), today, getClientCreatedAt), today, signedOn: getClientCreatedAt, shop: shopOf?.(c), canPay,
    onOpen: (x) => openClient(x, 'card'), onPay: (x) => openClient(x, 'pay'), onRemind: contact.onRemind, onBack: () => openClient(c, 'card'),
  });
  // Whose data is on the screen
  const here = isAdmin && !atShops ? shopName(selectedTenantFilter) : shopLogin(currentUser?.tenantId) || currentUser?.login || '';
  const onPick = (k: 'pay' | 'remind' | 'find') => (k === 'pay' && shut ? setRefused({ what: 'pay', shop: atShop }) : setPicker(k));
  const cash = { clients: shopClients, today, onPerson: (c: ClientInstallment) => { if (wide) setActiveTab('clients'); openClient(c, 'card'); } };

  const pickSort = (m: SortMode) => { setSortMode(m); setRows(PAGE); localStorage.setItem('mc-sort', m); };
  const pickPeriod = (p: Period) => { setListPeriod(p); setRows(PAGE); setSelectedClient(null); setView('list'); };
  const list: ClientsProps = {
    list: filteredClients, counts: tabCount, tab: clientStatusTab, term: searchTerm, sort: sortMode, period: listPeriod, shown: rows, today, signedOn: getClientCreatedAt, shopOf, selected: shown?.id,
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
    setListPeriod({ type: 'all', from: '', to: '' });
    setSearchTerm('');
    show(id === 'all' ? 'shops' : 'home');
  };

  const staffHere = isAdmin && !atShops ? users.filter((u) => tenantOf(u) === selectedTenantFilter) : users;
  const people = currentUser && { users: staffHere, me: currentUser, wide, onAdd: () => setAdding(true), onDelete: handleDeleteUserAccount, onPassword: () => setChangingPassword(true),
    ...(currentUser.role === 'manager' && ways?.launched && { onMail: () => setMailing(currentUser.login) }) };
  const loaded = usersLoaded && clientsLoaded && (tenants.ready || !ways?.launched);
  const oldIcon = !iconed && !wide && !!currentUser && currentUser.role !== 'admin' && loaded && !tenant && justMoved(RELEASE, serverNow());
  // Greets on the first screen, over nothing and never in the middle of a payment
  const canGreet = !!currentUser && authReady && loaded && !off && !saving && activeTab === 'home' && view === 'list' && agreed !== 'asking';
  useEffect(() => {
    if (!canGreet || greeting || document.querySelector('dialog[open]')) return;
    setGreeting(windowFor({ user: currentUser, release: RELEASE, ownTerm: !!tenant, agreed, seen: JSON.parse(localStorage.getItem(`mc-news-${currentUser.id}`) ?? '{}'), now: serverNow() }));
  }, [canGreet, agreed]);
  const lines = linesOpen({ edition: EDITION, release: RELEASE, agreed: agreed !== 'asking' && agreed });
  const terms = { agreed: agreed === 'asking' ? undefined : agreed, onTerms: () => setGreeting('terms') };
  // A reload loses what is typed and what is not answered yet, so it is offered only when there is nothing of the kind
  const mayReload = !draft && !letters.idea && !letters.problem && !Object.values<{ sent: boolean }>(unconfirmed.current).some((x) => x.sent);

  const fresh = readsFeedback ? feedback.filter((x) => !x.readAt).length : 0;
  const nav = currentUser && { tab, role: currentUser.role, atShops, fresh, onTab: goTab, onNew: canEdit ? openNew : undefined, plan };
  const talk = contacts && !atShops ? setWriting : undefined; // the admin outside a shop reads messages instead of writing them

  const atHome = tab === (seesMarkup ? 'home' : 'clients') && (wide || view === 'list');
  const notes = (
    <>
      {newer && mayReload && (atHome || tab === 'shops') && <p className="strip" role="status" id="newer_strip"><Ic n="again" s={22} /><span><b>Вышло обновление</b></span><button type="button" className="lnk" id="btn_reload" onClick={() => location.reload()}>Обновить</button></p>}
      {oldIcon && atHome && <p className="strip" id="icon_strip"><Ic n="home" s={22} /><span>Поставьте <b>новую иконку</b> на телефон</span><button type="button" className="lnk" id="btn_icon_how" onClick={() => setIconHow(true)}>Показать</button></p>}
      {isAdmin && !atShops && <p className={atHome && term ? 'strip up' : 'strip'} id="shop_strip"><Ic n="shop" s={22} /><span>Вы смотрите магазин <b>{here}</b></span><button type="button" className="lnk" id="btn_leave_shop" onClick={() => enterShop('all')}>Выйти к{NB}списку</button></p>}
      {isAdmin && atHome && term && <p className="strip term" id="term_admin"><Ic n="cal" s={22} /><span>{cap(inWords(term, bishkek(serverNow())))}</span><button type="button" className="lnk" id="btn_admin_term" onClick={aboutTerm!.onPlan}>Изменить срок</button></p>}
      {atHome && aboutTerm && !(starting && term?.kind === 'trial' && term.left > 0) && <TermBar {...aboutTerm} />}
      {atShops && spoiled.length > 0 && <p className="note off" id="spoiled_block"><Ic n="warn" /><span><b>Скрыто испорченных договоров: {spoiled.length}</b><br />Номера: {spoiled.join(', ')}</span></p>}
      {off && currentUser && <p className="note off net" role="status"><Ic n="off" /><span><b>Нет связи с сервером</b><br />{tab === 'new' ? 'Договор можно будет создать, когда она вернётся.' : 'На экране последние загруженные данные, новые платежи не запишутся, пока связь не вернётся.'}</span></p>}
    </>
  );

  const screen = () => {
    if (land && !currentUser) return null;
    const wait = <main className="mc boot" role="status"><Mark s={44} />{cameGoogle && arriving.current && <p>Входим через Google…</p>}</main>;
    if (join && !join.user && asking) return wait;
    if (join && !profileLoadError) {
      return (
        <Join wide={wide} ways={ways} user={join.user} step={join.step} google={google} onGoogle={handleGoogle} onOldShop={handleOldShop} onLogin={leaveJoin} onOpened={handleOpened}
          onAgain={(who, pass) => enter(auth, who, pass)} onForgot={(who) => { leaveJoin(who); setAside('forgot'); }} onDemo={openDemo} onDone={handleOpenedShop} />
      );
    }
    if (!authReady) return wait;
    if (profileLoadError) {
      return <Trouble title="Не удалось загрузить профиль" text={`${SILENT} Пароль вводить заново не нужно.`} onRetry={() => { setAuthReady(false); setProfileRetry((n) => n + 1); }} onExit={() => { setProfileLoadError(false); handleLogout(); }} />;
    }
    if (moveTrouble) {
      const late = moveTrouble === 'late', byPassword = () => { moveCode.current = null; setMoveTrouble(null); };
      return <Trouble title={late ? 'Вход не перенёсся' : 'Сервис переехал, но ответа нет'} text={late ? 'Так бывает, если связь прервалась. Договоры на месте. Нажмите кнопку, и мы попробуем ещё раз.' : SILENT} retry={late ? 'Попробовать ещё раз' : undefined} exit="Войти с паролем"
        onRetry={late ? goBack : () => { setMoveTrouble(null); setAuthReady(false); setProfileRetry((n) => n + 1); }} onExit={byPassword} />;
    }
    if (!currentUser || !nav || !people) {
      return helpOut ? <Help wide={wide} out mail={ways?.launched} onBack={() => { setHelpOut(false); setActiveTab('home'); }} /> : <Login wide={wide} login={login} password={password} shown={showPassword} busy={isLoading} error={loginError} note={loginNote} ways={ways} asking={asking}
        onGoogle={handleGoogleLogin} onForgot={() => setAside('forgot')} onCreate={() => setJoin({ user: null, step: 'signup' })}
        onLogin={setLogin} onPassword={setPassword} onShow={() => setShowPassword(!showPassword)} onSubmit={handleLoginSubmit} onDemo={openDemo} onHelp={() => setHelpOut(true)} />;
    }
    if (dataLoadError) {
      return <Trouble title="Не удалось загрузить данные" text={SILENT} onRetry={() => { setUsersLoaded(false); setClientsLoaded(false); setDataRetry((n) => n + 1); }} onExit={handleLogout} />;
    }
    const loading = !loaded, blank = !shopClients.length, bare = { onNew: nav.onNew, onHelp: () => goTab('help') };
    const exits = { onPassword: people.onPassword, onExit: handleLogout };
    const form = tab === 'new' && draft && <NewContract draft={draft} shops={draftShops} lines={lines} wide={wide} off={off} saving={!!saving} error={newError} today={today} onDraft={setDraft} onSubmit={handleCreate} onClose={() => goTab('clients')} />;
    // The settings are offered where they can work: the new rules let the admin read the terms, and the server has answered
    const shopsList = <Shops shops={shopRows} wide={wide} today={bishkek(serverNow())} onShop={enterShop} onAll={() => goTab('clients')} onTerm={setTermShop} onSettings={tenants.map && ways ? () => setNewShops(true) : undefined} />;
    const logins = atShops ? <Logins {...people} pages={tab === 'users' ? oldPages(clients, today) : []} moving={migrating} onMove={handleMigrateAll} /> : <Staff {...people} onBack={() => goTab('more')} />;
    const help = <Help wide={wide} mail={ways?.launched} marks={!!contacts} earnings={seesMarkup} lines={lines} onTalk={talk} onBack={() => goTab('more')} {...terms} />;
    const opening = <Opening lost={extraLost} onRetry={loadExtra} />;
    const fileShop = (tenantId?: string) => shopLogin(tenantId) || '';
    const files = { clients: shopClients, book, range, period, today, wide, onPeriod: setPeriod, onFile: (kind: Report) => extra!.saveReport(kind, shopClients, book, range, fileShop, seesMarkup), onBack: () => goTab('more') };
    const first = { title: here, onFind: () => setPicker('find'), onShow: showTab, onCash: () => goTab('cash'), onPay: canPay ? () => onPick('pay') : undefined, onRemind: () => onPick('remind') };
    const firstScreen = <Analytics {...files} signedOn={getClientCreatedAt} first={first} wait={!extra && opening} />;
    const more = tab !== 'analytics' && tab !== 'reports' && tab !== 'feedback' ? null
      : !extra ? (wide ? <main className="mc dm">{opening}</main> : <Page title={{ analytics: 'Аналитика', reports: 'Отчёты', feedback: 'Отзывы' }[tab]} onBack={files.onBack}>{opening}</Page>)
      : tab === 'analytics' ? <extra.Analytics {...files} signedOn={getClientCreatedAt} shopOf={shopOf} />
      : tab === 'reports' ? <extra.Reports {...files} cashier={!seesMarkup} onCheck={canEdit ? () => extra.checkBalances(shopClients, fileShop) : undefined} />
      : <extra.FeedbackList list={feedback} shopOf={shopName} today={today} wide={wide} onRead={read} onBack={files.onBack} />;

    const subscription = tab === 'plan' && tenant && term && (
      <Plan wide={wide} tenant={tenant} term={term} ways={ways} bill={bill} onForget={forgetBill} onBack={() => goTab('more')} onHome={() => goTab('home')} onSay={setToast} />
    );
    const welcome = starting && tab === 'home' && term && (
      <Welcome wide={wide} shop={here} today={today} term={term} price={ways?.price.month} clients={clients} cashier={users.find((u) => u.role === 'cashier')?.login} hidden={stepsOff}
        onHide={() => { localStorage.setItem(stepsKey, '1'); setStepsOff(stepsKey); }} onNew={openNew} onStaff={() => setAdding(true)} onPerson={(c) => { if (wide) show('clients'); openClient(c, 'card'); }} />
    );

    if (wide) {
      const right = (tab === 'home' && blank && !welcome) || tab === 'cash' || tab === 'clients', person = view === 'client' && selectedClient, starts = blank && (tab === 'home' || tab === 'clients');
      return (
        <div className="desk">
          <Side {...nav} {...exits} reads={readsFeedback} who={currentUser.login} />
          {loading ? <LoadingWide online={online} /> : welcome ? welcome : starts ? <EmptyWide {...bare} /> : tab === 'home' ? firstScreen : tab === 'cash' ? <CashWide {...cash} /> : tab === 'clients' ? <ClientsWide {...list} />
            : tab === 'plan' ? subscription : tab === 'shops' ? shopsList : tab === 'users' ? logins : tab === 'help' ? help : more || form}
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
    if (!loading && subscription) return subscription;
    if (!loading && tab === 'users' && !atShops) return logins;
    const live = shopClients.filter((c) => c.totalRemaining > 0).length;
    return (
      <>
        {loading ? <LoadingPhone title={currentUser.login} today={today} online={online} />
          : welcome ? welcome : tab === 'home' ? blank ? <div className="mc phone"><HomeEmpty title={here} today={today} {...bare} /></div> : firstScreen
          : tab === 'cash' ? <div className="mc phone"><CashPhone {...cash} /></div>
          : tab === 'clients' ? (blank ? <EmptyClients {...bare} /> : <ClientsPhone {...list} />)
          : tab === 'shops' ? shopsList : tab === 'users' ? logins : tab === 'help' ? help
          : tab === 'more' ? <More role={nav.role} atShops={atShops} plan={plan} mail={people.onMail && ((auth.currentUser && mailOf(auth.currentUser)) ?? '')} onMail={people.onMail} fresh={fresh} reads={readsFeedback} onTalk={talk} onTab={goTab} {...exits} who={currentUser.login} shop={here} live={live} shut={shopClients.length - live} shops={shopRows.length} logins={staffHere.length - (isAdmin ? 0 : 1)} />
          : more}
        <TabBar {...nav} />
      </>
    );
  };

  const editingNow = editing && (clients.find((c) => c.id === editing.id) ?? editing);
  return (
    <ContactCtx.Provider value={contact}>
    <NotesCtx.Provider value={notes}>
      <div className={shut ? 'app shut4' : 'app'}>
        <StackDefs />
        {saving && <div className="mc busy">{!paying && !editing && tab !== 'new' && <p role="status"><span className="spin" />{saving}</p>}</div>}
        {screen()}

        {picker && <Picker kind={picker} clients={shopClients} today={today} shopOf={shopOf} onClose={() => setPicker(null)} onPerson={(c) => { if (picker !== 'remind') return openClient(c, picker === 'pay' ? 'pay' : 'card'); setPicker(null); waPhones(c).length ? setReminding(c.id) : openClient(c, 'card'); }} />}
        {refused && aboutShop(refused.shop) && <Refuse {...aboutShop(refused.shop)!} what={refused.what} onClose={() => setRefused(null)} />}
        {ordering && <OrderSheet period={listPeriod} count={filteredClients.length} onPeriod={pickPeriod} onClose={() => setOrdering(false)} />}
        {menuOpen && selectedClient && (
          <ContractMenu c={selectedClient} onClose={() => setMenuOpen(false)}
            onEdit={() => { setMenuOpen(false); setEditError(null); setInLines(false); setEditing(selectedClient); }}
            onLines={lines ? () => { setMenuOpen(false); setEditError(null); setInLines(true); setEditing(selectedClient); } : undefined}
            onDelete={() => { setMenuOpen(false); handleDeleteClient(selectedClient); }} />
        )}
        {paying && selectedClient && (
          <PaySheet c={selectedClient} today={today} amount={payAmount} saving={!!saving} error={paymentError} onAmount={setPayAmount} onSubmit={handleMakePayment}
            onOpen={!wide && view === 'list' ? () => openClient(selectedClient, 'card') : undefined}
            onClose={() => { setPaying(false); setPaymentError(null); if (!wide && view === 'list') setSelectedClient(null); }} />
        )}
        {editingNow && (inLines ? <LinesSheet c={editingNow} saving={!!saving} error={editError} onSave={(l) => handleEdit((fresh) => withLines(fresh, l))} onClose={() => setEditing(null)} />
          : <EditSheet c={editingNow} today={today} saving={!!saving} error={editError} onSave={(t) => handleEdit((fresh) => editContract(fresh, t))} onClose={() => setEditing(null)} />)}
        {adding && currentUser && <NewLogin users={users} shops={draftShops} tenant={isAdmin ? selectedTenantFilter : currentUser.tenantId!} onClose={() => setAdding(false)} />}
        {changingPassword && currentUser && <PasswordSheet who={currentUser.login} onDone={() => { setChangingPassword(false); setToast('Пароль изменён'); }} onClose={() => setChangingPassword(false)} />}
        {remindingNow && <RemindSheet c={remindingNow} onGone={() => reminded(remindingNow)} onClose={() => setReminding(null)} />}
        {promisingNow && extra && <extra.PromiseSheet c={promisingNow} onSave={(day) => writePromise(promisingNow, day, currentUser!.login)} onClose={(done) => { setPromising(null); if (done) setToast(done); }} />}
        {receipt && extra && <extra.ReceiptSheet c={receipt.c} entry={receipt.entry} onClose={() => setReceipt(null)} />}
        {writing && extra && <extra.FeedbackSheet kind={writing} text={letters[writing]} off={off} onText={(t) => setLetters((l) => ({ ...l, [writing]: t }))} onSend={(t) => sendFeedback(writing, t, currentUser!)} onClose={() => setWriting(null)} />}
        {!extra && (promisingNow || receipt || writing) && <Sheet label="Открываем" onClose={() => { setPromising(null); setReceipt(null); setWriting(null); }}><Opening lost={extraLost} onRetry={loadExtra} /></Sheet>}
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
        {greeting && currentUser && currentUser.role !== 'admin' && <News key={greeting} kind={greeting} role={currentUser.role} wide={wide} marks={!!contacts} mail={!!ways?.launched && !(auth.currentUser && mailOf(auth.currentUser))} free={!term || term.kind === 'free'} asks={agreed === null}
          onAccept={async () => { setAgreed(await accept(currentUser)); greeted({ news: RELEASE }); setToast('Условия приняты'); }}
          onClose={() => greeted({ news: RELEASE, ...(agreed === null && { later: serverNow() }) })} />}
        {iconHow && oldIcon && <NewIcon login={currentUser.login} onDone={() => { iconStands(); setIconed(true); setIconHow(false); }} onClose={() => setIconHow(false)} />}
        {question && <Ask q={question} />}
        <div role="status">{toast && <p className="mc toast">{toast}</p>}</div>
      </div>
    </NotesCtx.Provider>
    </ContactCtx.Provider>
  );
}
