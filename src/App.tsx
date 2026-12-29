import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Eye, 
  EyeOff, 
  ArrowRight, 
  Search, 
  Plus, 
  X, 
  CreditCard, 
  Smartphone, 
  CheckCircle2, 
  Percent, 
  LogOut, 
  ChevronRight,
  Coins,
  Inbox,
  ArrowLeft,
  DollarSign,
  Phone,
  Trash2,
  Users,
  Shield,
  KeyRound,
  UserPlus,
  Lock,
  UserCheck,
  Edit,
  CalendarDays,
  Download,
  HelpCircle,
  Printer,
  Undo2,
  History,
  BellRing,
  ArrowDownUp
} from 'lucide-react';
import { ClientInstallment, Payment, UserAccount } from './types';
import { contractsReport, scheduleReport, paymentsReport, contractStatus, contractTotal, paidSum, balanceProblems, balanceReport, downloadCsv, parseDot, fmt } from './report';
import { applyPayment, undoPayment, lastUndoable, addMonths, makeSchedule, markupFor, editContract, dueWithin, acceptedThisMonth, sortClients, SORT_LABEL, SortMode, reminderText, waNumber } from './contract';
import { printSchedule } from './print';
import { collection, doc, setDoc, deleteDoc, onSnapshot, query, where, getDoc, getDocs } from 'firebase/firestore';
import { onAuthStateChanged, signInWithEmailAndPassword, signOut, updatePassword, reauthenticateWithCredential, EmailAuthProvider } from 'firebase/auth';
import { db, auth, handleFirestoreError, OperationType, changeContract, SaveError, createLogin, loginToEmail, authPassword } from './firebase';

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

const paidText = (amount: number, remaining: number) =>
  `Сумма ${amount.toLocaleString()} сом успешно списана с остатка. Осталось ${remaining.toLocaleString()} сом`;

// Shop (cabinet) a user belongs to; old not-yet-moved records used their own id as the shop id.
const tenantOf = (u: UserAccount) => u.tenantId || u.id;
const isLegacy = (u: UserAccount) => !u.tenantId;

const ROLE_LABEL: Record<UserAccount['role'], string> = {
  admin: 'Администратор',
  manager: 'Магазин',
  viewer: 'Сотрудник (просмотр)',
  cashier: 'Кассир',
};
const isStaffRole = (r: UserAccount['role']) => r === 'viewer' || r === 'cashier';

const loginErrorText = (e: any) =>
  e?.code === 'auth/network-request-failed' ? 'Нет связи с сервером. Проверьте интернет.' :
  e?.code === 'auth/too-many-requests' ? 'Слишком много попыток. Подождите пару минут.' :
  e?.code === 'auth/operation-not-allowed' ? 'Вход по паролю не включён в Firebase (Authentication → Sign-in method → Email/Password).' :
  'Неверный логин или пароль. Попробуйте снова.';

const toInputDate = (dotDate: string): string => {
  if (!dotDate) return '';
  const parts = dotDate.split('.');
  if (parts.length === 3) {
    const [d, m, y] = parts;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }
  return '';
};

const fromInputDate = (dashDate: string): string => {
  if (!dashDate) return '';
  const parts = dashDate.split('-');
  if (parts.length === 3) {
    const [y, m, d] = parts;
    return `${d.padStart(2, '0')}.${m.padStart(2, '0')}.${y}`;
  }
  return '';
};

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
  const isAuthenticated = !!currentUser;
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

  // Active workspace tab ('reestr' | 'users' (Admin-control panel))
  const [activeTab, setActiveTab] = useState<'reestr' | 'users'>('reestr');

  // New User Account Admin fields state
  const [newAdminLogin, setNewAdminLogin] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [newAdminRole, setNewAdminRole] = useState<UserAccount['role']>('manager');
  const [newStaffTenant, setNewStaffTenant] = useState('');
  const [adminPanelSuccess, setAdminPanelSuccess] = useState<string | null>(null);
  const [adminPanelError, setAdminPanelError] = useState<string | null>(null);
  const [migrating, setMigrating] = useState(false);
  const [oldOwnPassword, setOldOwnPassword] = useState('');
  const [newOwnPassword, setNewOwnPassword] = useState('');

  // Installments state
  const [clients, setClients] = useState<ClientInstallment[]>([]);
  const [usersLoaded, setUsersLoaded] = useState(false);
  const [clientsLoaded, setClientsLoaded] = useState(false);
  const [serverLost, setServerLost] = useState(false);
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
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (!active) return;
        if (snap.exists()) {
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

  // General dashboard controls
  const [searchTerm, setSearchTerm] = useState('');
  const [clientStatusTab, setClientStatusTab] = useState<'all' | 'active' | 'overdue' | 'today' | 'week' | 'closed'>('all');
  const [sortMode, setSortMode] = useState<SortMode>(() => (localStorage.getItem('mc-sort') as SortMode) in SORT_LABEL ? localStorage.getItem('mc-sort') as SortMode : 'debt');
  const [selectedTenantFilter, setSelectedTenantFilter] = useState<string>('all');
  const [openedClient, setSelectedClient] = useState<ClientInstallment | null>(null);
  // Always the live contract, so the card shows payments taken on other devices
  const selectedClient = openedClient && (clients.find((c) => c.id === openedClient.id) ?? null);
  const listScrollPos = useRef(0);

  const closeClientCard = () => {
    setSelectedClient(null);
    if (window.innerWidth < 1024) {
      setTimeout(() => {
        window.scrollTo({ top: listScrollPos.current, behavior: 'instant' });
      }, 0);
    }
  };

  // Edit Existing Client states
  const [editingClient, setEditingClient] = useState<ClientInstallment | null>(null);
  const [editPhonePrice, setEditPhonePrice] = useState('');
  const [editMarkupPercent, setEditMarkupPercent] = useState('');
  const [editDuration, setEditDuration] = useState('6');
  const [editStartDate, setEditStartDate] = useState('');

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
  // Payment of a contract the server has not confirmed yet: pressing again repeats the same id, so it cannot be written twice
  const unconfirmed = useRef<Record<string, { id: string; sent: boolean }>>({});

  // The answer was lost, but the live contract already shows the payment: say so and let the next one be a new payment
  useEffect(() => {
    if (saving) return;
    for (const c of clients) {
      const entry = unconfirmed.current[c.id] && c.paymentLog?.find((p) => p.id === unconfirmed.current[c.id].id);
      if (!entry) continue;
      delete unconfirmed.current[c.id];
      if (openedClient?.id !== c.id) continue;
      setPaymentError(null);
      setPaymentSuccess(paidText(entry.amount, c.totalRemaining));
      setPayAmount((typed) => (parseFloat(typed) === entry.amount ? '' : typed));
    }
  }, [clients, saving, openedClient]);

  // New Client creation modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newInn, setNewInn] = useState(''); // ИНН (паспортные данные)
  const [newPhoneModel, setNewPhoneModel] = useState('');
  const [newImei, setNewImei] = useState(''); // IMEI телефона
  const [newPhonePrice, setNewPhonePrice] = useState('');
  const [newMarkupPercent, setNewMarkupPercent] = useState('15'); // 15% default markup max 50
  const [markupType, setMarkupType] = useState<'percent' | 'fixed'>('percent');
  const [newMarkupFixed, setNewMarkupFixed] = useState('');
  const [isManualSchedule, setIsManualSchedule] = useState(false);
  const [newDuration, setNewDuration] = useState('6'); // Срок рассрочки в месяцах (по умолчанию 6)
  const [newPhones, setNewPhones] = useState<string[]>(['']); // Номера телефонов заемщика
  const [customPayments, setCustomPayments] = useState<Payment[]>([]);

  const handleCustomPaymentDateChange = (index: number, newDate: string) => {
    setCustomPayments((prev) => {
      const next = [...prev];
      if (!next[index]) return prev;

      next[index] = { ...next[index], date: newDate };

      // If editing the first payment, automatically cascade to subsequent payments month-by-month
      if (index === 0) {
        for (let i = 1; i < next.length; i++) next[i] = { ...next[i], date: fmt(addMonths(parseDot(newDate), i)) };
      }
      return next;
    });
  };

  useEffect(() => {
    if (!isAddModalOpen) {
      setCustomPayments([]);
      setNewMarkupPercent('15');
      setNewMarkupFixed('');
      setMarkupType('percent');
      setIsManualSchedule(false);
      return;
    }
    
    if (isManualSchedule) return;

    const price = parseFloat(newPhonePrice) || 0;
    
    let margin = 0;
    if (markupType === 'percent') {
      const markup = parseFloat(newMarkupPercent) || 0;
      margin = Math.round(price * (markup / 100));
    } else {
      margin = parseFloat(newMarkupFixed) || 0;
    }
    
    const duration = parseInt(newDuration) || 6;
    if (price <= 0 || duration <= 0) {
      setCustomPayments([]);
      return;
    }
    
    setCustomPayments(makeSchedule(Math.round(price + margin), duration, new Date()));
  }, [newPhonePrice, newMarkupPercent, newMarkupFixed, markupType, newDuration, isAddModalOpen, isManualSchedule]);

  const handleCustomPaymentAmountChange = (index: number, newAmount: string) => {
    const nextAmount = Math.round(parseFloat(newAmount) || 0);
    
    setCustomPayments((prev) => {
      const next = prev.map((p, i) => (i === index ? { ...p, amount: nextAmount } : p));
      
      const price = parseFloat(newPhonePrice) || 0;
      const totalAmount = next.reduce((sum, p) => sum + p.amount, 0);
      const newMargin = totalAmount - price;
      
      // We asynchronously update the global fields and lock away auto-generation
      setTimeout(() => {
        setIsManualSchedule(true);
        setMarkupType('fixed');
        setNewMarkupFixed(String(newMargin));
        if (price > 0) {
          const newPercent = (newMargin / price) * 100;
          setNewMarkupPercent(newPercent.toFixed(2).replace(/\.00$/, '')); // clean format
        }
      }, 0);
      
      return next;
    });
  };

  // Handles helper for phones array
  const handleAddPhoneField = () => {
    setNewPhones([...newPhones, '']);
  };

  const handlePhoneChange = (index: number, value: string) => {
    const updated = [...newPhones];
    updated[index] = value;
    setNewPhones(updated);
  };

  const handleRemovePhoneField = (index: number) => {
    if (newPhones.length > 1) {
      setNewPhones(newPhones.filter((_, i) => i !== index));
    } else {
      setNewPhones(['']);
    }
  };

  // Transition from the old browser-side login: while the old open rules are still live, an old account
  // (users/usr-... with a plain password) moves to Firebase Auth with the same login, password and shop.
  // Contracts are not touched: they stay linked to the same shop id.
  const migrateLegacyAccount = async (legacy: UserAccount, pass: string) => {
    const uid = await createLogin(legacy.login, pass);
    // passwordHash: '' keeps the record valid for the old rules that are live during the move
    await setDoc(doc(db, 'users', uid), {
      id: uid, login: legacy.login, role: legacy.role, tenantId: legacy.id, createdAt: legacy.createdAt, passwordHash: '',
    });
    await deleteDoc(doc(db, 'users', legacy.id));
  };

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
    await signOut(auth);
    setAdminPanelSuccess(null);
    setAdminPanelError(null);
    setClientStatusTab('all');
    setLogin(localStorage.getItem('installments-saved-login') || '');
    setPassword('');
    setSelectedClient(null);
    setActiveTab('reestr');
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

  // Create a login: admin creates shops, admins and staff for any shop; a shop creates read-only staff for itself
  const handleAddUserAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPanelError(null);
    setAdminPanelSuccess(null);
    if (!currentUser) return;

    const rawLogin = newAdminLogin.trim();
    const rawPass = newAdminPassword.trim();

    if (!rawLogin || !rawPass) {
      setAdminPanelError('Логин и пароль не могут быть пустыми');
      return;
    }

    if (rawLogin.length < 3) {
      setAdminPanelError('Логин должен содержать минимум 3 символа');
      return;
    }

    if (rawPass.length < 4) {
      setAdminPanelError('Пароль должен содержать минимум 4 символа');
      return;
    }

    // Check uniqueness
    const loginExists = users.some(u => u.login.toLowerCase() === rawLogin.toLowerCase());
    if (loginExists) {
      setAdminPanelError(`Пользователь с логином "${rawLogin}" уже существует!`);
      return;
    }

    const isAdmin = currentUser.role === 'admin';
    const role: UserAccount['role'] = isAdmin ? newAdminRole : newAdminRole === 'cashier' ? 'cashier' : 'viewer';
    const staffTenant = isAdmin ? newStaffTenant : currentUser.tenantId;
    if (isStaffRole(role) && !staffTenant) {
      setAdminPanelError('Выберите магазин, к которому относится сотрудник');
      return;
    }

    try {
      const uid = await createLogin(rawLogin, rawPass);
      const newUser: UserAccount = {
        id: uid,
        login: rawLogin,
        role,
        // staff and an extra login of an existing shop join that shop; a new shop or admin gets its own
        tenantId: (role !== 'admin' && staffTenant) || uid,
        createdAt: new Date().toLocaleDateString('ru-RU')
      };
      await setDoc(doc(db, 'users', uid), newUser);
      setAdminPanelSuccess(role === 'manager' && staffTenant
        ? `Логин "${rawLogin}" создан для магазина ${shopLogin(staffTenant)}. Старый логин этого магазина можно удалить.`
        : `Логин "${rawLogin}" создан: ${ROLE_LABEL[role]}.`);

      // Reset inputs
      setNewAdminLogin('');
      setNewAdminPassword('');
      setNewAdminRole('manager');
      setNewStaffTenant('');
    } catch (error: any) {
      console.error('Create login failed', error);
      setAdminPanelError(
        error?.code === 'auth/email-already-in-use'
          ? `Логин "${rawLogin}" уже занят (возможно, им пользовался удалённый человек). Возьмите другой логин.`
          : error?.code === 'permission-denied'
            ? 'База не разрешила сохранить. Если новые правила базы ещё не опубликованы, сначала опубликуйте их.'
            : 'Ошибка сохранения в Базу Данных'
      );
    }
  };

  // Delete user account: the login stops working (rules require a profile); the shop's contracts stay
  const handleDeleteUserAccount = async (userId: string) => {
    setAdminPanelError(null);
    setAdminPanelSuccess(null);

    const targetUser = users.find(u => u.id === userId);
    if (!targetUser) return;

    if (targetUser.login === 'admin') {
      setAdminPanelError('Нельзя удалить главного администратора "admin"!');
      return;
    }

    if (currentUser && currentUser.id === userId) {
      setAdminPanelError('Вы не можете удалить свою собственную учетную запись!');
      return;
    }

    if (confirm(`Вы уверены, что хотите удалить пользователя "${targetUser.login}"? Его договоры останутся в базе.`)) {
      try {
        await deleteDoc(doc(db, 'users', userId));
        setAdminPanelSuccess(`Пользователь "${targetUser.login}" успешно удален.`);
      } catch (error) {
        console.error('Delete login failed', error);
        setAdminPanelError('Ошибка удаления из базы данных');
      }
    }
  };

  // Admin: move every old-style account at once (old records still hold their plain passwords)
  const legacyUsers = users.filter(isLegacy);
  const handleMigrateAll = async () => {
    setAdminPanelError(null);
    setAdminPanelSuccess(null);
    setMigrating(true);
    const failed: string[] = [];
    for (const u of legacyUsers) {
      try {
        await migrateLegacyAccount(u, u.passwordHash || '');
      } catch (e) {
        console.error('Move failed', u.login, e);
        failed.push(u.login);
      }
    }
    setMigrating(false);
    if (failed.length) setAdminPanelError(`Не удалось перенести: ${failed.join(', ')}`);
    else setAdminPanelSuccess('Все логины перенесены. Теперь можно публиковать новые правила базы.');
  };

  const handleChangeOwnPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPanelError(null);
    setAdminPanelSuccess(null);
    const user = auth.currentUser;
    if (!user?.email || !currentUser) return;
    if (newOwnPassword.trim().length < 4) {
      setAdminPanelError('Новый пароль должен содержать минимум 4 символа');
      return;
    }
    try {
      await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, authPassword(oldOwnPassword)));
      await updatePassword(user, authPassword(newOwnPassword.trim()));
      setOldOwnPassword('');
      setNewOwnPassword('');
      setAdminPanelSuccess('Пароль изменён.');
    } catch (error: any) {
      console.error('Password change failed', error);
      setAdminPanelError(
        error?.code === 'auth/invalid-credential' || error?.code === 'auth/wrong-password'
          ? 'Текущий пароль введён неверно'
          : 'Не удалось сменить пароль'
      );
    }
  };

  // Delete client function
  const handleDeleteClient = async (clientId: string) => {
    if (confirm('Вы уверены, что хотите удалить эту карточку заемщика навсегда? Все связанные финансовые записи будут удалены.')) {
      try {
        await deleteDoc(doc(db, 'clients', clientId));
        if (selectedClient?.id === clientId) {
          closeClientCard();
        }
      } catch (e) {
        handleFirestoreError(e, OperationType.DELETE, `clients/${clientId}`);
        alert('Ошибка при удалении карточки');
      }
    }
  };

  // Open Edit modal
  const openEditClientModal = (client: ClientInstallment) => {
    setEditingClient(client);
    setEditPhonePrice(client.phonePrice.toString());
    setEditMarkupPercent(client.markupPercent.toString());
    setEditDuration(client.payments.length.toString());
    if (client.payments.length > 0) {
      setEditStartDate(toInputDate(client.payments[0].date));
    } else {
      setEditStartDate(toInputDate(new Date().toLocaleDateString('ru-RU')));
    }
  };

  // Edit client function
  const handleEditClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClient || !editPhonePrice || !editMarkupPercent || !editDuration || !editStartDate) {
      alert('Пожалуйста, заполните основные поля для перерасчета!');
      return;
    }
    
    if (savingNow.current) return;
    const months = parseInt(editDuration);
    const terms = { phonePrice: parseFloat(editPhonePrice), markupPercent: parseFloat(editMarkupPercent), months, firstDate: fromInputDate(editStartDate) };
    if (!(terms.phonePrice > 0) || !(terms.markupPercent >= 0) || !(months >= 1 && months <= 60) || !terms.firstDate) {
      alert('Некорректные параметры!');
      return;
    }

    const preview = editContract(clients.find((c) => c.id === editingClient.id) ?? editingClient, terms);
    if (typeof preview === 'string') {
      alert(preview);
      return;
    }
    if (!confirm(`Новая сумма договора ${contractTotal(preview).toLocaleString()} сом, внесено ${paidSum(preview).toLocaleString()} сом, останется ${preview.totalRemaining.toLocaleString()} сом. Оплаченные платежи и история не изменятся. Сохранить?`)) return;

    try {
      await saveContract(editingClient.id, (fresh) => {
        const next = editContract(fresh, terms);
        if (typeof next === 'string') throw new SaveError(next);
        return next;
      });
      setEditingClient(null);
    } catch (error) {
      alert((error as Error).message);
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

  // Add new client
  const handleAddClientSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newFirstName.trim() || !newLastName.trim() || !newInn.trim() || !newPhoneModel.trim() || !newImei.trim() || !newPhonePrice.trim()) {
      alert('Пожалуйста, заполните все поля!');
      return;
    }

    const price = parseFloat(newPhonePrice);
    const markup = parseFloat(newMarkupPercent) || 0;
    const duration = parseInt(newDuration) || 6;
    
    if (isNaN(price) || price <= 0) {
      alert('Стоимость телефона должна быть корректным числом');
      return;
    }

    if (markup < 0 || markup > 2000) {
      alert('Наценка должна быть в диапазоне от 0% до 2000%');
      return;
    }

    if (duration < 1 || duration > 60) {
      alert('Срок рассрочки должен быть в диапазоне от 1 до 60 месяцев');
      return;
    }

    // Use custom payments schedule edited by the user, with standard fallback if length differs
    const finalPayments = customPayments.length === duration
      ? customPayments
      : makeSchedule(Math.round(price + price * (markup / 100)), duration, new Date());

    const trueCalculatedTotal = finalPayments.reduce((sum, p) => sum + p.amount, 0);

    const joinedPhones = newPhones
      .map((p) => p.trim())
      .filter((p) => p !== '')
      .join(', ');

    const newClient: ClientInstallment = {
      id: `cl-${Date.now()}`,
      tenantId: currentUser?.tenantId,
      firstName: newFirstName.trim(),
      lastName: newLastName.trim(),
      inn: newInn.trim(),
      phoneModel: newPhoneModel.trim(),
      phone: joinedPhones || undefined,
      imei: newImei.trim(),
      phonePrice: price,
      markupPercent: markupFor(price, trueCalculatedTotal),
      totalRemaining: trueCalculatedTotal,
      payments: finalPayments,
      createdAt: new Date().toISOString()
    };

    try {
      await setDoc(doc(db, 'clients', newClient.id), newClient);
      
      // Reset form states
      setNewFirstName('');
      setNewLastName('');
      setNewInn('');
      setNewPhoneModel('');
      setNewImei('');
      setNewPhonePrice('');
      setNewMarkupPercent('15');
      setNewDuration('6');
      setNewPhones(['']);
      setCustomPayments([]);
      setIsAddModalOpen(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `clients/${newClient.id}`);
      alert('Ошибка при сохранении договора в Базу Данных');
    }
  };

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
        setPaymentError(`Прошлый платёж ${entry.amount.toLocaleString()} сом всё-таки записан, а сумма ${amount.toLocaleString()} сом нет. Проверьте историю платежей. Если нужна и эта сумма, нажмите «Погасить» ещё раз.`);
        return;
      }
      setPaymentSuccess(savedEarlier
        ? `Платёж ${amount.toLocaleString()} сом уже был записан с прошлого нажатия, второй раз не списан. Осталось ${saved.totalRemaining.toLocaleString()} сом`
        : paidText(amount, saved.totalRemaining));
      setPayAmount('');
    } catch (error) {
      attempt.sent = (error as SaveError).sent;
      setPaymentError((error as Error).message);
    }
  };

  const handleUndoPayment = async (entryId: string) => {
    if (!selectedClient || savingNow.current) return;
    const entry = selectedClient.paymentLog?.find((e) => e.id === entryId);
    if (!entry || !confirm(`Отменить платёж ${entry.amount.toLocaleString()} сом? Остаток и график вернутся как были до него.`)) return;
    setPaymentSuccess(null);
    setPaymentError(null);
    try {
      await saveContract(selectedClient.id, (fresh) => {
        if (fresh.paymentLog?.find((e) => e.id === entryId)?.cancelledAt) return fresh; // a repeat, or another device did it
        const undone = undoPayment(fresh, entryId, currentUser?.login || '', new Date());
        if (!undone) throw new SaveError('Этот платёж уже нельзя отменить: после него договор менялся.');
        return undone;
      });
      setPaymentSuccess(`Платёж ${entry.amount.toLocaleString()} сом отменён`);
    } catch (error) {
      setPaymentError((error as Error).message);
    }
  };

  // 1. ISOLATED TENANT FILTERING (The core multi-tenant engine) with integrated Date & Period filter
  const tenantFilteredClients = useMemo(() => {
    if (!currentUser) return [];
    
    // First, isolate database records by user role and selected tenant filter
    let baseClients: ClientInstallment[] = [];
    if (currentUser.role === 'admin') {
      if (selectedTenantFilter === 'all') {
        baseClients = clients;
      } else {
        baseClients = clients.filter(c => c.tenantId === selectedTenantFilter);
      }
    } else {
      baseClients = clients.filter(c => c.tenantId === currentUser.tenantId);
    }

    // Second, apply time-range filters (week, month, year, custom range)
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
  }, [clients, currentUser, selectedTenantFilter, dateFilterType, customStartDate, customEndDate]);

  const downloadReport = (kind: 'contracts' | 'debtors' | 'schedule' | 'payments') => {
    const today = new Date();
    const stamp = today.toISOString().slice(0, 10);
    const shopName = (tenantId?: string) => shopLogin(tenantId) || '';
    if (kind === 'payments') {
      downloadCsv(`MobiCredit-принятые-платежи-${stamp}.csv`, paymentsReport(tenantFilteredClients, shopName));
      return;
    }
    if (kind === 'schedule') {
      downloadCsv(`MobiCredit-график-платежей-${stamp}.csv`, scheduleReport(tenantFilteredClients, shopName, today));
      return;
    }
    const list = kind === 'debtors'
      ? tenantFilteredClients.filter((c) => contractStatus(c, today).overdueCount > 0)
      : tenantFilteredClients;
    downloadCsv(`MobiCredit-${kind === 'debtors' ? 'должники' : 'договоры'}-${stamp}.csv`, contractsReport(list, shopName, today));
  };

  // Looks for contracts whose sums do not add up. All of them, whatever period is chosen; the file stays on this device.
  const checkBalances = () => {
    const all = clients.filter((c) => currentUser?.role !== 'admin' || selectedTenantFilter === 'all' || c.tenantId === selectedTenantFilter);
    const bad = all.filter((c) => balanceProblems(c).length > 0);
    if (bad.length) downloadCsv(`MobiCredit-проверка-остатков-${new Date().toISOString().slice(0, 10)}.csv`, balanceReport(bad, (id) => shopLogin(id) || ''));
    alert(bad.length
      ? `Проверено договоров: ${all.length}. Не сходится: ${bad.length}. Список скачан файлом, сайт ничего не менял.`
      : `Проверено договоров: ${all.length}. Остатки сходятся с графиком и историей платежей.`);
  };

  // 2. Search query filter applied on the isolated/active tenant dataset
  const filteredClients = useMemo(() => {
    const today = new Date();
    const list = tenantFilteredClients.filter((c) => {
      if (clientStatusTab === 'active' && c.totalRemaining === 0) return false;
      if (clientStatusTab === 'closed' && c.totalRemaining > 0) return false;
      if (clientStatusTab === 'overdue' && contractStatus(c, today).overdueCount === 0) return false;
      if (clientStatusTab === 'today' && dueWithin(c, today, 1).count === 0) return false;
      if (clientStatusTab === 'week' && dueWithin(c, today, 7).count === 0) return false;

      const combined = `${c.firstName} ${c.lastName} ${c.phoneModel} ${c.imei} ${c.inn} ${c.phone || ''}`.toLowerCase();
      return combined.includes(searchTerm.toLowerCase());
    });
    return sortClients(list, sortMode, today, getClientCreatedAt);
  }, [tenantFilteredClients, searchTerm, clientStatusTab, sortMode]);

  // Today's picture for the shop: who is late, who pays today and this week, what came in this month
  const todaySummary = useMemo(() => {
    const today = new Date();
    const pick = (f: (c: ClientInstallment) => { count: number; sum: number }) => {
      const hits = tenantFilteredClients.map(f).filter((x) => x.count > 0);
      return { people: hits.length, sum: hits.reduce((s, x) => s + x.sum, 0) };
    };
    return {
      overdue: pick((c) => { const s = contractStatus(c, today); return { count: s.overdueCount, sum: s.overdueSum }; }),
      today: pick((c) => dueWithin(c, today, 1)),
      week: pick((c) => dueWithin(c, today, 7)),
      month: acceptedThisMonth(tenantFilteredClients, today),
    };
  }, [tenantFilteredClients]);

  const showTab = (tab: typeof clientStatusTab) => {
    setClientStatusTab(tab);
    setSelectedClient(null);
    document.getElementById('clients_list')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  return (
    <div className="min-h-screen bg-[#F6F6F9] text-stone-900 flex flex-col font-sans selection:bg-stone-900 selection:text-white antialiased">
      
      {/* Neutral Clean Header without "РассрочкаКонтроль" */}
      <header className="bg-white border-b border-stone-200/60 py-3.5 px-4 sm:px-6 sticky top-0 z-30 shadow-[0_1px_3px_rgba(0,0,0,0.01)] flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex items-center justify-between md:justify-start gap-4">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-lg bg-stone-900 flex items-center justify-center">
              <Coins className="w-4.5 h-4.5 text-stone-50" strokeWidth={2} />
            </div>
            <span className="font-semibold tracking-tight text-stone-900 text-sm md:text-base">Учет рассрочек</span>
          </div>

          {isAuthenticated && currentUser && (
            <div className="flex items-center gap-1.5 bg-stone-50 px-2.5 py-1 rounded-xl border border-stone-150">
              <UserCheck className="w-3.5 h-3.5 text-stone-550" />
              <span className="text-[11px] font-bold text-stone-700 capitalize">
                {currentUser.login}
              </span>
              <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider ${
                currentUser.role === 'admin' ? 'bg-amber-100 text-amber-800' : currentUser.role === 'viewer' ? 'bg-sky-100 text-sky-800' : currentUser.role === 'cashier' ? 'bg-violet-100 text-violet-800' : 'bg-stone-200 text-stone-700'
              }`}>
                {currentUser.role === 'admin' ? 'Админ' : currentUser.role === 'viewer' ? 'Только просмотр' : currentUser.role === 'cashier' ? 'Кассир' : 'Менеджер'}
              </span>
            </div>
          )}
        </div>

        {isAuthenticated && (
          <div className="flex items-center justify-between md:justify-end gap-3 w-full md:w-auto">
            {/* Tabs Selector for Admin mode */}
            <div className="flex items-center bg-stone-50 p-1 rounded-xl border border-stone-150 text-xs shadow-inner">
              <button
                onClick={() => {
                  setActiveTab('reestr');
                  setSelectedClient(null);
                }}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold tracking-tight transition-all cursor-pointer ${
                  activeTab === 'reestr'
                    ? 'bg-stone-900 text-white shadow-sm'
                    : 'text-stone-550 hover:text-stone-850 hover:bg-stone-105/50'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span>Реестр</span>
              </button>

              {/* Logins: admin (all), shop (its staff); staff see only their own password */}
              {(
                <button
                  onClick={() => {
                    setActiveTab('users');
                    setSelectedClient(null);
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold tracking-tight transition-all cursor-pointer ${
                    activeTab === 'users'
                      ? 'bg-stone-900 text-white shadow-sm'
                      : 'text-stone-550 hover:text-stone-850 hover:bg-stone-105/50'
                  }`}
                  id="tab_access_control"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span>{currentUser?.role === 'admin' ? 'Управление заходами (Админка)' : canEdit ? 'Сотрудники' : 'Мой пароль'}</span>
                </button>
              )}
            </div>

            <a
              href="/help.html"
              title="Инструкция"
              aria-label="Инструкция"
              className="text-xs font-bold px-3 py-2 bg-stone-50 hover:bg-stone-100 text-stone-600 border border-stone-200/75 rounded-lg inline-flex items-center gap-1.5 transition-all"
              id="link_help"
            >
              <HelpCircle className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Инструкция</span>
            </a>

            <button
              onClick={handleLogout}
              className="text-xs font-bold px-3 py-2 bg-stone-50 hover:bg-red-50/50 hover:text-red-750 hover:border-red-150 text-stone-600 border border-stone-200/75 rounded-lg inline-flex items-center gap-1.5 transition-all cursor-pointer"
              id="btn_logout"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Выйти</span>
            </button>
          </div>
        )}
      </header>

      {/* Main Layout Workspace Wrapper */}
      <main className="flex-1 flex flex-col">
        {currentUser && clientsLoaded && serverLost && (
          <p role="status" className="bg-amber-100 text-amber-950 text-xs font-semibold text-center px-4 py-3 border-t border-amber-300 fixed bottom-0 inset-x-0 z-40">
            Нет связи с сервером. На экране последние загруженные данные, новые платежи не запишутся, пока связь не вернётся.
          </p>
        )}
        {saving && <div className="fixed inset-0 z-[60] cursor-wait" />}
        {!authReady ? (
          <div className="flex-1" />
        ) : profileLoadError ? (
          <div className="flex-1 flex items-center justify-center p-4 bg-stone-50">
            <div className="max-w-md bg-white p-6 rounded-2xl border border-amber-200 shadow-sm text-center">
              <h2 className="font-bold text-stone-900">Не удалось загрузить профиль</h2>
              <p className="text-sm text-stone-600 mt-2">Сессия сохранена. Проверьте соединение и повторите загрузку, пароль вводить заново не нужно.</p>
              <button type="button" onClick={() => { setAuthReady(false); setProfileRetry((n) => n + 1); }} className="mt-4 px-4 py-2 bg-stone-900 text-white rounded-lg text-sm font-semibold">Повторить</button>
            </div>
          </div>
        ) : !isAuthenticated ? (
          /* LOGIN SCREEN: PURE MINIMALIST WITH DUAL PASSWORD & USERNAME FLOW */
          <div className="flex-1 flex flex-col items-center justify-center p-4 bg-stone-50">
            <div className="w-full max-w-[350px]">
              
              <div
                className="animate-[enter_.3s_ease-out] [--enter-y:8px] [--enter-scale:.98] bg-white rounded-2xl border border-stone-200/50 p-6 md:p-8 shadow-[0_4px_24px_rgba(0,0,0,0.02)]"
                id="login_card"
              >
                <div className="mb-6">
                  <h2 className="text-xl font-bold tracking-tight text-stone-900">Кабинет учета</h2>
                  <p className="text-xs text-stone-400 mt-1">Доступ к договорам заемщиков</p>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  {/* Login input */}
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-1.5" htmlFor="field_username">
                      Логин
                    </label>
                    <input
                      id="field_username"
                      type="text"
                      value={login}
                      onChange={(e) => setLogin(e.target.value)}
                      placeholder="логин"
                      disabled={isLoading}
                      className="w-full px-3.5 py-2.5 bg-stone-50 border border-stone-200/80 rounded-xl text-sm placeholder:text-stone-300 hover:border-stone-300 focus:bg-white focus:border-stone-900 focus:ring-4 focus:ring-stone-100 transition-all outline-none"
                    />
                  </div>

                  {/* Password input */}
                  <div>
                    <label className="block text-[11px] font-semibold text-stone-400 uppercase tracking-wider mb-1.5" htmlFor="field_secure_pass">
                      Пароль
                    </label>
                    <div className="relative">
                      <input
                        id="field_secure_pass"
                        type={showPassword ? 'text' : 'password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••"
                        disabled={isLoading}
                        className="w-full pl-3.5 pr-10 py-2.5 bg-stone-50 border border-stone-200/80 rounded-xl text-sm placeholder:text-stone-300/60 hover:border-stone-300 focus:bg-white focus:border-stone-900 focus:ring-4 focus:ring-stone-100 transition-all outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 flex items-center pr-3 text-stone-300 hover:text-stone-600 transition-colors"
                        id="btn_password_toggle"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {/* Feedback Notifications */}
                  {loginError && (
                    <div className="text-xs p-3 bg-red-50 text-red-800 border border-red-100 rounded-lg" id="login_error_alert">
                      {loginError}
                    </div>
                  )}

                  <button
                    id="btn_signin"
                    type="submit"
                    disabled={isLoading}
                    className="w-full py-3 bg-stone-900 text-stone-50 hover:bg-stone-800 active:bg-stone-950 rounded-xl text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-all"
                  >
                    <span>{isLoading ? 'Загрузка...' : 'Войти'}</span>
                    {!isLoading && <ArrowRight className="w-4 h-4" />}
                  </button>
                </form>

                <div className="relative flex py-4 items-center">
                  <div className="flex-grow border-t border-stone-150"></div>
                  <span className="flex-shrink mx-3 text-stone-400 text-[9px] font-bold uppercase tracking-wider font-mono">быстрый тест</span>
                  <div className="flex-grow border-t border-stone-150"></div>
                </div>

                <div className="space-y-2">
                  <button
                    id="btn_demo_signin"
                    type="button"
                    onClick={handleDemoSignIn}
                    disabled={isLoading}
                    className="w-full py-2.5 bg-amber-500/10 hover:bg-amber-500/20 active:bg-amber-500/30 text-amber-800 border border-amber-300/30 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer transition-all"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
                    <span>Демо-кабинет (qwerty / qwerty)</span>
                  </button>
                  <a
                    href="/help.html"
                    className="w-full py-2.5 text-stone-600 hover:text-stone-900 rounded-xl text-xs font-bold flex items-center justify-center gap-2 transition-all"
                    id="link_help_login"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Как пользоваться MobiCredit</span>
                  </a>
                </div>



              </div>
            </div>
          </div>
        ) : dataLoadError ? (
          <div className="flex-1 flex items-center justify-center p-4">
            <div className="max-w-md bg-white p-6 rounded-2xl border border-amber-200 shadow-sm text-center">
              <h2 className="font-bold text-stone-900">Не удалось загрузить данные</h2>
              <p className="text-sm text-stone-600 mt-2">Проверьте соединение и повторите загрузку. Пока данные не получены, суммы и количество не показываются как нули.</p>
              <button type="button" onClick={() => { setUsersLoaded(false); setClientsLoaded(false); setDataRetry((n) => n + 1); }} className="mt-4 px-4 py-2 bg-stone-900 text-white rounded-lg text-sm font-semibold">Повторить</button>
            </div>
          </div>
        ) : !(usersLoaded && clientsLoaded) ? (
          <div className="flex-1 flex items-center justify-center p-4 text-sm text-stone-500">Загружаем данные с сервера…</div>
        ) : activeTab === 'users' ? (
          /* ADMIN USER ACCOUNTS MANAGEMENT WORKSPACE */
          <div className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 flex flex-col gap-5">
            {/* Header */}
            <div className="bg-white p-5 rounded-2xl border border-stone-200/50 shadow-[0_2px_12px_rgba(0,0,0,0.015)]">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-800 shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <h1 className="text-lg sm:text-xl font-bold text-stone-900 tracking-tight">
                      {currentUser?.role === 'admin' ? 'Панель управления арендаторами (Тенанты)' : canEdit ? 'Сотрудники магазина' : 'Мой пароль'}
                    </h1>
                    <p className="text-xs text-stone-500 leading-relaxed mt-0.5">
                      {currentUser?.role === 'admin'
                        ? 'Создание кабинетов магазинов, администраторов и сотрудников только для просмотра.'
                        : canEdit
                          ? 'Сотрудник видит все договоры магазина. «Только просмотр» ничего не меняет, «Кассир» ещё принимает платежи.'
                          : 'Здесь можно сменить пароль для входа.'}
                    </p>
                  </div>
                </div>
 
                <button
                  onClick={() => {
                    setActiveTab('reestr');
                  }}
                  className="py-2 px-3 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer border border-stone-200/50"
                  id="btn_back_to_reestr"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Вернуться в реестр</span>
                </button>
              </div>
              {/* Until the launch: checks on a real phone that the sign-in comes over to the new address (public/move.html) */}
              {currentUser?.role === 'admin' && (
                <a href="/move.html#admin" id="link_move" className="inline-block mt-4 py-2 text-sm font-bold text-amber-800 underline underline-offset-4">Проверить новый адрес</a>
              )}
            </div>

            {currentUser?.role === 'admin' && legacyUsers.length > 0 && (
              <div className="bg-amber-50/60 border border-amber-200/60 p-4 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs" id="legacy_move_block">
                <div className="space-y-0.5">
                  <p className="font-bold text-stone-800">Старый вход ещё у {legacyUsers.length} логинов: {legacyUsers.map(u => u.login).join(', ')}</p>
                  <p className="text-stone-500">Перенос сохранит их логины, пароли и договоры. После переноса опубликуйте новые правила базы.</p>
                </div>
                <button
                  type="button"
                  onClick={handleMigrateAll}
                  disabled={migrating}
                  className="py-2 px-4 bg-stone-900 hover:bg-stone-800 text-stone-50 rounded-xl text-xs font-bold shrink-0 cursor-pointer disabled:opacity-60"
                  id="btn_migrate_all"
                >
                  {migrating ? 'Переношу...' : 'Перенести все'}
                </button>
              </div>
            )}
 
            {/* Panels Container */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* Form creation account */}
              <div className="lg:col-span-5 bg-white p-5 rounded-2xl border border-stone-200/50 shadow-[0_2px_12px_rgba(0,0,0,0.01)] space-y-4">
                {canEdit && <>
                <div className="pb-3 border-b border-stone-100 flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-stone-555" />
                  <h2 className="text-sm font-bold text-stone-800 uppercase tracking-tight">{currentUser?.role === 'admin' ? 'Новый кабинет арендатора (Тенант)' : 'Новый сотрудник'}</h2>
                </div>
 
                <form onSubmit={handleAddUserAccount} className="space-y-3.5">
                  <div>
                    <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 font-sans">Логин для входа</label>
                    <input
                      type="text"
                      required
                      placeholder="Например, rustam_k"
                      value={newAdminLogin}
                      onChange={(e) => setNewAdminLogin(e.target.value.replace(/\s+/g, ''))}
                      className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-medium"
                      id="input_admin_new_login"
                    />
                    <p className="text-[9px] text-stone-400 mt-0.5">Вводить латинскими буквами без пробелов</p>
                  </div>
 
                  <div>
                    <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 font-sans">Пароль для входа</label>
                    <input
                      type="text"
                      required
                      placeholder="Например, strongPass77"
                      value={newAdminPassword}
                      onChange={(e) => setNewAdminPassword(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-mono"
                      id="input_admin_new_password"
                    />
                  </div>
 
                  {currentUser?.role !== 'admin' && (
                    <div>
                      <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 font-sans">Что может сотрудник</label>
                      <div className="grid grid-cols-2 gap-2">
                        <button type="button" onClick={() => setNewAdminRole('viewer')} id="btn_staff_viewer"
                          className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer ${newAdminRole !== 'cashier' ? 'bg-sky-700 border-sky-700 text-sky-50 shadow-sm' : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-600'}`}>
                          Только просмотр
                        </button>
                        <button type="button" onClick={() => setNewAdminRole('cashier')} id="btn_staff_cashier"
                          className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer ${newAdminRole === 'cashier' ? 'bg-violet-700 border-violet-700 text-violet-50 shadow-sm' : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-600'}`}>
                          Кассир
                        </button>
                      </div>
                      <p className="text-[9px] text-stone-400 mt-1">Кассир видит договоры и принимает платежи, но не оформляет, не меняет и не удаляет договоры.</p>
                    </div>
                  )}

                  {currentUser?.role === 'admin' && <div>
                    <label className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1 font-sans">Тип кабинета в системе</label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => setNewAdminRole('manager')}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                          newAdminRole === 'manager'
                            ? 'bg-stone-900 text-stone-50 border-stone-900 shadow-sm'
                            : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-600'
                        }`}
                        id="btn_role_manager"
                      >
                        Тенант (Магазин)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAdminRole('admin')}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                          newAdminRole === 'admin'
                            ? 'bg-amber-600 border-amber-600 text-amber-50 shadow-sm'
                            : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-600'
                        }`}
                        id="btn_role_admin"
                      >
                        Админ платформ.
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAdminRole('viewer')}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                          newAdminRole === 'viewer'
                            ? 'bg-sky-700 border-sky-700 text-sky-50 shadow-sm'
                            : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-600'
                        }`}
                        id="btn_role_viewer"
                      >
                        Сотрудник (просмотр)
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewAdminRole('cashier')}
                        className={`py-2 px-3 rounded-lg border text-xs font-bold transition-all cursor-pointer ${
                          newAdminRole === 'cashier'
                            ? 'bg-violet-700 border-violet-700 text-violet-50 shadow-sm'
                            : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-600'
                        }`}
                        id="btn_role_cashier"
                      >
                        Кассир
                      </button>
                    </div>
                    {newAdminRole !== 'admin' && (
                      <select
                        value={newStaffTenant}
                        onChange={(e) => setNewStaffTenant(e.target.value)}
                        className="mt-2 w-full px-3 py-2 border border-stone-200 rounded-lg text-xs bg-white focus:outline-none focus:border-stone-900"
                        id="select_staff_shop"
                      >
                        <option value="">{newAdminRole === 'manager' ? 'Новый магазин' : 'Выберите магазин сотрудника'}</option>
                        {shops.map(u => (
                          <option key={u.id} value={tenantOf(u)}>{newAdminRole === 'manager' ? `Новый логин для магазина ${u.login}` : u.login}</option>
                        ))}
                      </select>
                    )}
                    {newAdminRole === 'manager' && newStaffTenant && (
                      <p className="text-[10px] text-amber-800 bg-amber-50 border border-amber-200/60 rounded-lg p-2 mt-1.5">
                        Так магазин, забывший пароль, снова входит со своими договорами. Дайте ему новый логин и пароль, а старый логин удалите в списке справа.
                      </p>
                    )}
                    <p className="text-[9px] text-stone-400 mt-1.5 italic leading-relaxed">
                      * Тенанты (Магазины) ведут полностью независимый, изолированный учет клиентов рассрочки. Они не видят чужие данные. Сотрудник видит договоры своего магазина и ничего не меняет; кассир ещё принимает платежи.
                    </p>
                  </div>}
 
                  {/* Errors & Alerts */}
                  {adminPanelError && (
                    <div className="p-2.5 bg-red-50 text-red-800 border border-red-100 rounded-lg text-xs font-medium" id="alert_admin_error">
                      {adminPanelError}
                    </div>
                  )}
 
                  {adminPanelSuccess && (
                    <div className="p-2.5 bg-emerald-50 text-emerald-850 border border-emerald-110 rounded-lg text-xs font-medium" id="alert_admin_success">
                      {adminPanelSuccess}
                    </div>
                  )}
 
                  <button
                    type="submit"
                    className="w-full py-2.5 bg-stone-900 hover:bg-stone-850 active:bg-stone-950 text-stone-50 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 tracking-tight transition-all cursor-pointer shadow-sm"
                    id="btn_admin_add_user_submit"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>{currentUser?.role === 'admin' ? 'Создать логин' : newAdminRole === 'cashier' ? 'Создать кассира' : 'Создать сотрудника (только просмотр)'}</span>
                  </button>
                </form>
                </>}

                <form onSubmit={handleChangeOwnPassword} className={`space-y-2.5 ${canEdit ? 'pt-4 border-t border-stone-100' : ''}`} id="form_own_password">
                  <h3 className="text-[10px] font-bold text-stone-500 uppercase tracking-wider">Сменить мой пароль ({currentUser?.login})</h3>
                  <input
                    type="password"
                    placeholder="Текущий пароль"
                    value={oldOwnPassword}
                    onChange={(e) => setOldOwnPassword(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900"
                    id="input_old_own_password"
                  />
                  <input
                    type="password"
                    placeholder="Новый пароль"
                    value={newOwnPassword}
                    onChange={(e) => setNewOwnPassword(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs focus:outline-none focus:border-stone-900"
                    id="input_new_own_password"
                  />
                  <button
                    type="submit"
                    className="w-full py-2 bg-stone-100 hover:bg-stone-200 text-stone-800 border border-stone-200 rounded-lg text-xs font-bold cursor-pointer"
                    id="btn_change_own_password"
                  >
                    Сменить пароль
                  </button>
                </form>
              </div>
 
              {/* Accounts List */}
              {canEdit && <div className="lg:col-span-7 bg-white p-5 rounded-2xl border border-stone-200/50 shadow-[0_2px_12px_rgba(0,0,0,0.01)] space-y-4">
                <div className="pb-3 border-b border-stone-100 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-stone-500" />
                    <h2 className="text-sm font-bold text-stone-800 uppercase tracking-tight">Кабинеты и доступы ({users.length})</h2>
                  </div>
                  <span className="text-[10px] font-mono font-bold text-stone-400">База данных: Хранилище</span>
                </div>

                <div className="space-y-2 max-h-[460px] overflow-y-auto pr-1">
                  {users.map((acc) => {
                    const isSelf = currentUser?.id === acc.id;
                    const isSuperadmin = acc.login === 'admin';
                    
                    return (
                      <div
                        key={acc.id}
                        className={`p-3.5 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                          isSelf 
                            ? 'bg-amber-50/40 border-amber-200/60 shadow-[0_1px_2px_rgba(245,158,11,0.02)]' 
                            : 'bg-stone-50/60 border-stone-200/65'
                        }`}
                      >
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <span className="font-bold text-xs text-stone-850 font-mono tracking-tight">{acc.login}</span>
                            {isSuperadmin && (
                              <span className="text-[8px] font-extrabold bg-stone-900 text-stone-100 px-1.5 py-0.5 rounded uppercase tracking-wider">Супер</span>
                            )}
                            {isSelf && (
                              <span className="text-[8px] font-extrabold bg-amber-500 text-white px-1.5 py-0.5 rounded uppercase tracking-wider">Это Вы</span>
                            )}
                            <span className={`text-[8.5px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider ${
                              acc.role === 'admin' ? 'bg-amber-100 text-amber-850 border border-amber-200/50' : acc.role === 'viewer' ? 'bg-sky-100 text-sky-800' : acc.role === 'cashier' ? 'bg-violet-100 text-violet-800' : 'bg-stone-205 text-stone-705'
                            }`}>
                              {ROLE_LABEL[acc.role]}
                            </span>
                            {isLegacy(acc) && (
                              <span className="text-[8px] font-extrabold bg-amber-500/15 text-amber-800 px-1.5 py-0.5 rounded uppercase tracking-wider">Старый вход</span>
                            )}
                          </div>

                          {(isStaffRole(acc.role) || (acc.role === 'manager' && shopLogin(tenantOf(acc)) !== acc.login)) && (
                            <div className="flex items-center gap-1.5 font-mono text-[11px] text-stone-500">
                              <KeyRound className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                              <span>Магазин: {shopLogin(acc.tenantId) || '?'}</span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <div className="hidden sm:block text-right select-none pr-1">
                            <span className="text-[8.5px] font-bold text-stone-400 block uppercase">Создан</span>
                            <span className="text-[10px] font-mono text-stone-500">{acc.createdAt || 'Мгновенно'}</span>
                          </div>

                          {!isSuperadmin && !isSelf && (currentUser?.role === 'admin' || isStaffRole(acc.role)) && (
                            <button
                              onClick={() => handleDeleteUserAccount(acc.id)}
                              className="p-1.5 bg-white hover:bg-red-50 text-stone-400 hover:text-red-650 border border-stone-200 hover:border-red-150 rounded-lg transition-colors cursor-pointer"
                              title="Удалить аккаунт"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>}
            </div>
          </div>
        ) : (
          /* INSIDE INTERACTION SCREEN ("внутрянка") - LIST & DETAILS OF INSTALLMENTS */
          <div className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 flex flex-col gap-4">
            
            {/* Top Dashboard Header Stats - Desktop vs Mobile Title */}
            <div className="bg-white p-5 rounded-2xl border border-stone-200/50 shadow-[0_2px_12px_rgba(0,0,0,0.015)] space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <h1 className="text-lg sm:text-xl font-bold text-stone-900 tracking-tight">Реестр заемщиков</h1>
                  <p className="text-xs text-stone-500 leading-relaxed mt-0.5 max-w-md">
                    Учет выданных девайсов в рассрочку, графиков погашения и остатков в сомах (Кыргызстан).
                  </p>
                </div>

                {/* Action: Open New Client Form drawer */}
                {canEdit && <button
                  onClick={() => setIsAddModalOpen(true)}
                  className="py-2.5 px-4 bg-stone-900 hover:bg-stone-850 active:bg-stone-950 text-stone-50 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 tracking-tight transition-all cursor-pointer shadow-sm shrink-0"
                  id="btn_add_client_trigger"
                >
                  <Plus className="w-4 h-4" />
                  <span>Новый заемщик</span>
                </button>}
              </div>

              {/* Date & Analytics Filter Bar */}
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

              {/* Today: who is late, who pays today and this week, what came in this month */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 pt-1 border-t border-stone-100" id="today_summary">
                <button type="button" onClick={() => showTab('overdue')} className="text-left bg-red-50 hover:bg-red-100/70 p-3 rounded-xl border border-red-100 cursor-pointer transition-colors" id="tile_overdue">
                  <span className="text-[10px] text-red-700 font-bold uppercase tracking-wider block">Просрочка</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-red-800 mt-0.5">{todaySummary.overdue.people} чел.</p>
                  <span className="text-[10px] text-red-700/80 font-semibold">{todaySummary.overdue.sum.toLocaleString()} сом</span>
                </button>
                <button type="button" onClick={() => showTab('today')} className="text-left bg-amber-50 hover:bg-amber-100/70 p-3 rounded-xl border border-amber-100 cursor-pointer transition-colors" id="tile_today">
                  <span className="text-[10px] text-amber-800 font-bold uppercase tracking-wider block">Платят сегодня</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-amber-900 mt-0.5">{todaySummary.today.people} чел.</p>
                  <span className="text-[10px] text-amber-800/80 font-semibold">{todaySummary.today.sum.toLocaleString()} сом</span>
                </button>
                <button type="button" onClick={() => showTab('week')} className="text-left bg-stone-50 hover:bg-stone-100 p-3 rounded-xl border border-stone-200/70 cursor-pointer transition-colors" id="tile_week">
                  <span className="text-[10px] text-stone-500 font-bold uppercase tracking-wider block">За 7 дней платят</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-stone-900 mt-0.5">{todaySummary.week.people} чел.</p>
                  <span className="text-[10px] text-stone-500 font-semibold">{todaySummary.week.sum.toLocaleString()} сом</span>
                </button>
                <div className="bg-emerald-50 p-3 rounded-xl border border-emerald-100 text-left" id="tile_month">
                  <span className="text-[10px] text-emerald-700 font-bold uppercase tracking-wider block">Принято в этом месяце</span>
                  <p className="text-base sm:text-lg font-mono font-bold text-emerald-800 mt-0.5 truncate">{todaySummary.month.toLocaleString()} сом</p>
                  <span className="text-[10px] text-emerald-700/80 font-semibold">по истории платежей</span>
                </div>
              </div>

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

              {/* Margin & Earnings Summary Widgets */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-2 border-t border-dotted border-stone-200">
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
              </div>

              {/* Reports for the legal department: CSV for Excel, same period and shop as on screen */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-dotted border-stone-200 text-xs" id="legal_reports">
                <span className="font-bold text-stone-500 uppercase tracking-wider text-[10px] flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5" />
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

            {/* Multi-tenant selector bar ONLY for platforms admins */}
            {currentUser?.role === 'admin' && (
              <div className="bg-amber-50/40 border border-amber-200/40 p-3.5 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs animate-fadeIn shadow-sm">
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                  <span className="font-bold text-stone-700">Фильтр по кабинету (Мультитендерный режим):</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => {
                      setSelectedTenantFilter('all');
                      setSelectedClient(null);
                    }}
                    className={`px-3 py-1.5 rounded-md border font-sans text-xs font-bold transition-all cursor-pointer ${
                      selectedTenantFilter === 'all'
                        ? 'bg-stone-900 border-stone-900 text-stone-50 shadow-sm'
                        : 'bg-white hover:bg-stone-100 border-stone-200 text-stone-650'
                    }`}
                  >
                    Все кабинеты ({clients.length})
                  </button>
                  {shops.map(u => {
                    const count = clients.filter(c => c.tenantId === tenantOf(u)).length;
                    return (
                      <button
                        key={u.id}
                        onClick={() => {
                          setSelectedTenantFilter(tenantOf(u));
                          setSelectedClient(null);
                        }}
                        className={`px-3 py-1.5 rounded-md border font-sans text-xs font-bold transition-all cursor-pointer ${
                          selectedTenantFilter === tenantOf(u)
                            ? 'bg-amber-600 border-amber-600 text-amber-50 shadow-sm'
                            : 'bg-white hover:bg-stone-105 border-stone-200 text-stone-650'
                        }`}
                      >
                        Магазин: {u.login} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Simple Dynamic Search Filter Bar (Adaptive Layout) */}
            {(!selectedClient || window.innerWidth >= 1024) && (
              <div className="relative animate-fadeIn">
                <span className="absolute inset-y-0 left-0 pl-3.5 flex items-center text-stone-450 pointer-events-none">
                  <Search className="w-4 h-4" />
                </span>
                <input
                  type="text"
                  placeholder="Поиск по фамилии, ИНН, телефону или IMEI..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  className="w-full pl-10 pr-4 py-3 bg-white border border-stone-200 rounded-xl text-sm placeholder:text-stone-400 focus:outline-none focus:border-stone-900 focus:ring-4 focus:ring-stone-100 transition-all font-medium"
                  id="search_clients"
                />
              </div>
            )}

            {/* Split Screen Panel for Desktop, layout adapted dynamically for phones */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              
              {/* Clients Sidebar List. Omit/Hide on mobile if detailed view is open */}
              <div className={`lg:col-span-6 space-y-2.5 scroll-mt-24 ${selectedClient ? 'hidden lg:block' : 'block'}`} id="clients_list">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
                  <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest">
                    Договоры ({filteredClients.length})
                  </span>
                  
                  {/* Status tabs and the order of the list */}
                  <div className="flex flex-col gap-1.5 sm:items-end">
                  <div className="bg-stone-200/80 p-0.5 rounded-lg flex flex-wrap items-center text-[10px] font-bold font-sans self-start sm:self-auto shadow-xxs">
                    <button
                      type="button"
                      onClick={() => { setClientStatusTab('all'); setSelectedClient(null); }}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${clientStatusTab === 'all' ? 'bg-stone-900 text-stone-50 shadow-xxs' : 'text-stone-600 hover:text-stone-900'}`}
                      id="tab_all"
                    >
                      Все ({tenantFilteredClients.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setClientStatusTab('overdue'); setSelectedClient(null); }}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${clientStatusTab === 'overdue' ? 'bg-red-600 text-white shadow-xxs' : 'text-stone-600 hover:text-stone-900'}`}
                      id="tab_overdue"
                    >
                      Просрочка ({todaySummary.overdue.people})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setClientStatusTab('today'); setSelectedClient(null); }}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${clientStatusTab === 'today' ? 'bg-amber-500 text-amber-950 shadow-xxs' : 'text-stone-600 hover:text-stone-900'}`}
                      id="tab_today"
                    >
                      Сегодня ({todaySummary.today.people})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setClientStatusTab('week'); setSelectedClient(null); }}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${clientStatusTab === 'week' ? 'bg-stone-700 text-white shadow-xxs' : 'text-stone-600 hover:text-stone-900'}`}
                      id="tab_week"
                    >
                      7 дней ({todaySummary.week.people})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setClientStatusTab('active'); setSelectedClient(null); }}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${clientStatusTab === 'active' ? 'bg-amber-500 text-amber-950 shadow-xxs' : 'text-stone-600 hover:text-stone-900'}`}
                      id="tab_active"
                    >
                      Активные ({tenantFilteredClients.filter(c => c.totalRemaining > 0).length})
                    </button>
                    <button
                      type="button"
                      onClick={() => { setClientStatusTab('closed'); setSelectedClient(null); }}
                      className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${clientStatusTab === 'closed' ? 'bg-emerald-600 text-emerald-50 shadow-xxs' : 'text-stone-600 hover:text-stone-900'}`}
                      id="tab_closed"
                    >
                      Закрытые ({tenantFilteredClients.filter(c => c.totalRemaining === 0).length})
                    </button>
                  </div>
                  <label className="flex items-center gap-1.5 text-[10px] font-bold text-stone-500 self-start sm:self-auto">
                    <ArrowDownUp className="w-3.5 h-3.5" />
                    <select
                      value={sortMode}
                      onChange={(e) => { const m = e.target.value as SortMode; setSortMode(m); localStorage.setItem('mc-sort', m); }}
                      className="bg-white border border-stone-200 rounded-md px-1.5 py-1 text-[11px] font-bold text-stone-700 cursor-pointer focus:outline-none focus:border-stone-900"
                      id="select_sort"
                    >
                      {(Object.keys(SORT_LABEL) as SortMode[]).map((m) => <option key={m} value={m}>{SORT_LABEL[m]}</option>)}
                    </select>
                  </label>
                  </div>
                </div>

                <div className="space-y-2">
                  {filteredClients.length === 0 ? (
                    <div className="bg-white border border-stone-200 rounded-2xl p-8 text-center text-stone-400 text-xs flex flex-col items-center justify-center gap-2">
                      <Inbox className="w-8 h-8 text-stone-300" />
                      <span>Никого не найдено в этой вкладке</span>
                    </div>
                  ) : (
                    filteredClients.map((client) => {
                      const isSelected = selectedClient?.id === client.id;
                      const st = contractStatus(client, new Date());
                      return (
                        <div
                          key={client.id}
                          onClick={() => {
                            listScrollPos.current = window.scrollY;
                            setSelectedClient(client);
                            setPaymentSuccess(null);
                            setPaymentError(null);
                            setPayAmount('');
                            if (window.innerWidth < 1024) {
                              window.scrollTo({ top: 0, behavior: 'instant' });
                            }
                          }}
                          className={`[content-visibility:auto] [contain-intrinsic-size:auto_200px] p-4 rounded-xl border text-left cursor-pointer transition-all duration-150 relative overflow-hidden flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 ${
                            isSelected 
                              ? 'bg-stone-900 text-stone-50 border-stone-900 shadow-md ring-2 ring-stone-900/10' 
                              : 'bg-white text-stone-950 border-stone-200 hover:border-stone-300 shadow-[0_1px_2px_rgba(0,0,0,0.015)]'
                          }`}
                          id={`client_card_${client.id}`}
                        >
                          <div className="space-y-1.5 flex-1 min-w-0">
                            <div className="flex items-center flex-wrap gap-1.5">
                              <span className="font-bold text-sm truncate">
                                {client.lastName} {client.firstName}
                              </span>
                              {client.totalRemaining === 0 ? (
                                <span className={`text-[9.5px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider ${
                                  isSelected ? 'bg-emerald-950 text-emerald-300 border border-emerald-900/40' : 'bg-emerald-100 text-emerald-800'
                                }`}>
                                  Закрыт
                                </span>
                              ) : st.overdueCount > 0 ? (
                                <span className="text-[9.5px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider bg-red-600 text-white">
                                  Просрочка {st.daysOverdue} дн. · {st.overdueSum.toLocaleString()} сом
                                </span>
                              ) : (
                                <span className={`text-[9.5px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider ${
                                  isSelected ? 'bg-stone-850 text-stone-300 border border-stone-700/60' : 'bg-amber-100 text-amber-800'
                                }`}>
                                  {dueWithin(client, new Date(), 1).count > 0 ? 'Платит сегодня' : 'Активен'}
                                </span>
                              )}
                              {currentUser?.role === 'admin' && (
                                <span className={`text-[9.5px] px-1.5 py-0.5 rounded-md font-bold uppercase tracking-wider ${
                                  isSelected ? 'bg-amber-500/20 text-amber-200 border border-amber-500/30' : 'bg-stone-100 text-stone-600 border border-stone-200/50'
                                }`}>
                                  Кабинет: {shopLogin(client.tenantId) || 'default'}
                                </span>
                              )}
                            </div>
                            
                            <div className="pt-0.5 select-none flex items-center gap-1.5 flex-wrap">
                              <span className={`text-[10px] sm:text-[11px] px-2 py-0.5 rounded-lg border font-sans font-bold tracking-tight inline-flex items-center gap-1.5 ${
                                isSelected 
                                  ? 'bg-amber-400 border-amber-400 text-stone-950 shadow-sm' 
                                  : 'bg-stone-50 text-stone-700 border-stone-200/60'
                              }`}>
                                <Smartphone className="w-3.5 h-3.5 shrink-0 text-stone-500" />
                                <span>Модель: {client.phoneModel}</span>
                              </span>
                            </div>

                            <div className="flex flex-col gap-0.5 text-[11px] font-mono leading-none pt-0.5">
                              <span className={isSelected ? 'text-stone-400' : 'text-stone-500'}>
                                ИНН (Паспорт): {client.inn}
                              </span>
                              <span className={isSelected ? 'text-stone-400' : 'text-stone-500'}>
                                IMEI телефона: {client.imei}
                              </span>
                              {client.phone && (
                                <span className={`flex items-center gap-1 mt-1 font-sans ${isSelected ? 'text-stone-300' : 'text-stone-500'}`}>
                                  <Phone className="w-3.5 h-3.5 text-stone-450 shrink-0" />
                                  <span className="truncate">{client.phone}</span>
                                </span>
                              )}
                            </div>

                            {/* Forever Visible Margin display */}
                            <div className="mt-2.5 flex flex-wrap gap-1.5 items-center">
                              <span className={`text-[10px] font-bold rounded px-1.5 py-0.5 tracking-tight border ${
                                isSelected 
                                  ? 'bg-emerald-950 text-emerald-300 border-emerald-800/60' 
                                  : 'bg-emerald-50 text-emerald-800 border-emerald-100'
                              }`}>
                                Маржа (доход): +{Math.round(client.phonePrice * (client.markupPercent / 100)).toLocaleString()} сом
                              </span>
                              <span className={`text-[9.5px] font-mono ${isSelected ? 'text-stone-400' : 'text-stone-500'}`}>
                                (наценка {client.markupPercent}%)
                              </span>
                            </div>
                          </div>

                          {/* Price metrics */}
                          <div className="sm:text-right flex sm:flex-col justify-between sm:justify-center items-center sm:items-end border-t sm:border-t-0 border-stone-100/10 pt-2.5 sm:pt-0 shrink-0">
                            <span className={`text-[10px] sm:text-[9px] font-semibold uppercase tracking-wider ${isSelected ? 'text-stone-400' : 'text-stone-500'}`}>
                              Остаток к погашению
                            </span>
                            <span className="text-sm sm:text-base font-bold font-mono tracking-tight text-right">
                              {client.totalRemaining.toLocaleString()}&nbsp;сом
                            </span>
                          </div>

                          <div className="absolute right-3 top-1/2 -translate-y-1/2 opacity-0 sm:opacity-100 pointer-events-none pl-2">
                            <ChevronRight className={`w-4 h-4 ${isSelected ? 'text-stone-400' : 'text-stone-300'}`} />
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Client Detail & Installment Schedule Panel. Omit/Hide on mobile if selectedClient is NULL */}
              <div className={`lg:col-span-6 ${!selectedClient ? 'hidden lg:block' : 'block'}`}>
                {selectedClient ? (
                  <div
                    className="animate-[enter_.2s_ease-out] bg-white rounded-2xl border border-stone-200/80 p-4 sm:p-6 space-y-5 shadow-sm"
                    id="client_details_view"
                  >
                    {/* Back to list button on MOBILE layout only */}
                    <div className="block lg:hidden border-b border-stone-100 pb-3">
                      <button
                        onClick={closeClientCard}
                        className="py-1.5 px-3 bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-700 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        id="btn_back_to_list"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Назад к списку клиентов</span>
                      </button>
                    </div>

                    {/* Person Details Header */}
                    <div className="flex justify-between items-start border-b border-stone-100 pb-4">
                      <div className="space-y-1 min-w-0">
                        <span className="text-[10px] font-bold text-stone-400 uppercase tracking-widest block">
                          Детальное досье заемщика
                        </span>
                        <h2 className="text-base sm:text-lg font-bold text-stone-900 leading-tight truncate">
                          {selectedClient.lastName} {selectedClient.firstName}
                        </h2>
                        <div className="text-xs text-stone-500 font-medium space-y-0.5 pt-0.5">
                          <p className="flex items-center gap-1 bg-stone-50 p-1 px-2 rounded-md sm:inline-flex border border-stone-150/40">
                            <strong>Девайс:</strong> {selectedClient.phoneModel}
                          </p>
                          <p className="font-mono text-[11px] text-stone-800">
                            <strong>IMEI телефона:</strong> {selectedClient.imei}
                          </p>
                          {currentUser?.role === 'admin' && (
                            <div className="pt-1.5">
                              <span className="font-mono text-[11px] text-amber-850 font-bold bg-amber-50/70 border border-amber-200/50 rounded-lg px-2.5 py-1.5 inline-block">
                                <strong>Владелец договора:</strong> {shopLogin(selectedClient.tenantId) || 'По умолчанию'}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={() => { if (!printSchedule(selectedClient, shopLogin(selectedClient.tenantId) || '')) alert('Браузер не дал открыть окно печати. Разрешите всплывающие окна для этого сайта.'); }}
                            className="p-1 px-1.5 bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-600 rounded-md text-[10px] font-bold uppercase tracking-wider cursor-pointer inline-flex items-center gap-1"
                            title="Печать графика для подписи"
                            id="btn_print_schedule"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span className="hidden sm:inline">Печать</span>
                          </button>
                          {canEdit && <>
                          <button
                            onClick={() => openEditClientModal(selectedClient)}
                            className="p-1 px-1.5 bg-sky-50 hover:bg-sky-100 border border-sky-100 text-sky-600 rounded-md text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteClient(selectedClient.id)}
                            className="p-1 px-1.5 bg-red-50 hover:bg-red-100 border border-red-100 text-red-600 rounded-md text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                          </>}
                        </div>
                        <button 
                          onClick={closeClientCard}
                          className="p-1 px-1.5 bg-stone-50 hover:bg-stone-100 text-stone-500 rounded-md text-xs font-semibold cursor-pointer hidden lg:block border border-stone-200/50"
                        >
                          Свернуть
                        </button>
                      </div>
                    </div>

                    {/* Hardware purchase summary */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <div className="bg-stone-50 rounded-xl p-2.5 text-left border border-stone-150/50">
                        <span className="text-[9px] text-stone-450 font-semibold block uppercase tracking-wider mb-0.5">Цена</span>
                        <span className="text-xs sm:text-sm font-bold font-mono text-stone-900 leading-none">
                          {selectedClient.phonePrice.toLocaleString()}&nbsp;с.
                        </span>
                      </div>
                      <div className="bg-stone-50 rounded-xl p-2.5 text-left border border-stone-150/50">
                        <span className="text-[9px] text-stone-450 font-semibold block uppercase tracking-wider mb-0.5">Наценка</span>
                        <span className="text-xs sm:text-sm font-bold font-mono text-stone-900 leading-none flex items-center gap-0.5">
                          {selectedClient.markupPercent}% 
                          <Percent className="w-3 h-3 text-stone-400" />
                        </span>
                      </div>
                      <div className="bg-emerald-50 rounded-xl p-2.5 text-left border border-emerald-100">
                        <span className="text-[9px] text-emerald-705 font-bold block uppercase tracking-wider mb-0.5">Маржа</span>
                        <span className="text-xs sm:text-sm font-bold font-mono text-emerald-800 leading-none">
                          +{Math.round(selectedClient.phonePrice * (selectedClient.markupPercent / 100)).toLocaleString()}&nbsp;с.
                        </span>
                      </div>
                      <div className="bg-stone-900 rounded-xl p-2.5 text-left">
                        <span className="text-[9px] text-stone-300 font-semibold block uppercase tracking-wider mb-0.5">Остаток</span>
                        <span className="text-xs sm:text-sm font-bold font-mono text-stone-50 leading-none">
                          {selectedClient.totalRemaining.toLocaleString()}&nbsp;с.
                        </span>
                      </div>
                    </div>

                    {(() => {
                      const st = contractStatus(selectedClient, new Date());
                      if (st.overdueCount > 0) return (
                        <div className="bg-red-50 border border-red-200 text-red-800 rounded-xl p-3 text-xs font-semibold flex items-center gap-2" id="card_overdue">
                          <BellRing className="w-4 h-4 shrink-0" />
                          <span>Просрочка {st.overdueSum.toLocaleString()} сом, {st.daysOverdue} дн. (платёж был до {st.firstOverdue?.toLocaleDateString('ru-RU')})</span>
                        </div>
                      );
                      if (st.next) return (
                        <div className="bg-stone-50 border border-stone-200 text-stone-700 rounded-xl p-3 text-xs font-semibold" id="card_next">
                          Следующий платёж: {st.next.amount.toLocaleString()} сом до {st.next.date}
                        </div>
                      );
                      return null;
                    })()}

                    {/* Identifiers - Single Combined Line */}
                    <div className="bg-stone-50 rounded-xl p-3 border border-stone-200/50 text-xs space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-bold text-stone-400 uppercase tracking-wider">ИНН / Паспорт заемщика</span>
                        <span className="font-mono font-bold text-stone-800">{selectedClient.inn}</span>
                      </div>
                      
                      {selectedClient.phone && (
                        <div className="pt-3 border-t border-stone-200/50 space-y-2">
                          <div className="flex justify-between items-center">
                            <span className="text-[10px] font-bold text-stone-450 uppercase tracking-wider">Контакты телефона заемщика</span>
                            <span className="text-[9px] bg-stone-200/50 text-stone-600 px-1.5 py-0.5 rounded font-mono font-semibold">Связь в 1 клик</span>
                          </div>
                          
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {selectedClient.phone.split(',').map((phoneStr, idx) => {
                              const trimmed = phoneStr.trim();
                              if (!trimmed) return null;
                              const digits = waNumber(trimmed);
                              const hasDigits = digits.length > 0;
                              const reminder = reminderText(selectedClient, new Date());
                              return (
                                <div key={idx} className="bg-white border border-stone-200 rounded-xl p-2.5 space-y-2 flex flex-col justify-between shadow-[0_1px_2px_rgba(0,0,0,0.01)] hover:border-stone-300 transition-all">
                                  <div className="flex items-center gap-1.5">
                                    <Phone className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                                    <span className="font-mono text-xs font-bold text-stone-800">{trimmed}</span>
                                  </div>
                                  <div className="flex gap-1.5">
                                    <a
                                      href={`tel:${trimmed}`}
                                      className="flex-1 py-2 px-2.5 bg-stone-50 hover:bg-stone-100 text-stone-700 hover:text-stone-900 font-bold text-[11px] rounded-lg border border-stone-200 shrink-0 flex items-center justify-center gap-1 active:bg-stone-200 transition-colors"
                                    >
                                      <span>Позвонить</span>
                                    </a>
                                    {hasDigits && (
                                      <a
                                        href={`https://wa.me/${digits}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="flex-1 py-2 px-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 hover:text-emerald-900 font-bold text-[11px] rounded-lg border border-emerald-100 shrink-0 flex items-center justify-center gap-1 transition-all"
                                      >
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                                        <span>WhatsApp</span>
                                      </a>
                                    )}
                                  </div>
                                  {hasDigits && reminder && (
                                    <a
                                      href={`https://wa.me/${digits}?text=${encodeURIComponent(reminder)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="py-2 px-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg flex items-center justify-center gap-1.5 transition-all"
                                      id={`btn_remind_${idx}`}
                                    >
                                      <BellRing className="w-3.5 h-3.5" />
                                      <span>Напомнить о платеже</span>
                                    </a>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Payment deduction action panel */}
                    {selectedClient.totalRemaining > 0 ? (
                      canPay && <div className="bg-[#FAF9FB] border border-stone-200 rounded-2xl p-4 space-y-3.5">
                        <div className="space-y-0.5">
                          <h3 className="text-xs sm:text-sm font-bold text-stone-950">Погашение рассрочки</h3>
                          <p className="text-[11px] text-stone-450">Сумма спишется из остатка долга и пересчитает платежи</p>
                        </div>

                        <form onSubmit={handleMakePayment} className="flex gap-2">
                          <div className="relative flex-1 min-w-0">
                            <input
                              type="number"
                              pattern="[0-9]*"
                              inputMode="numeric"
                              placeholder="Введите сумму, сом"
                              value={payAmount}
                              onChange={(e) => setPayAmount(e.target.value)}
                              className="w-full pl-3 pr-8 py-2 bg-white border border-stone-250 rounded-xl text-xs sm:text-sm placeholder:text-stone-300 hover:border-stone-400 focus:outline-none focus:border-stone-900 transition-all font-semibold font-mono"
                            />
                            <span className="absolute inset-y-0 right-3 flex items-center text-stone-400 text-xs font-semibold">сом</span>
                          </div>
                          
                          <button
                            type="submit"
                            className="py-2 px-4 bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-stone-50 rounded-xl text-xs font-bold shrink-0 cursor-pointer transition-colors"
                            id="btn_apply_payment"
                            disabled={saving}
                          >
                            {saving ? 'Записываем…' : 'Погасить'}
                          </button>
                        </form>

                        {/* Quick shortcuts buttons - Adaptive wrapping */}
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setPayAmount('5000')}
                            className="text-[10px] px-2 py-1 bg-white hover:bg-stone-100 border border-stone-200 text-stone-600 font-semibold rounded-lg transition-colors cursor-pointer"
                          >
                            5 000 сом
                          </button>
                          <button
                            type="button"
                            onClick={() => setPayAmount('15000')}
                            className="text-[10px] px-2 py-1 bg-white hover:bg-stone-100 border border-stone-200 text-stone-600 font-semibold rounded-lg transition-colors cursor-pointer"
                          >
                            15 000 сом
                          </button>
                          <button
                            type="button"
                            onClick={() => setPayAmount(String(selectedClient.totalRemaining))}
                            className="text-[10px] px-2.5 py-1 bg-white hover:bg-stone-100 border border-stone-200 text-stone-800 font-bold rounded-lg transition-colors cursor-pointer"
                          >
                            Весь долг ({selectedClient.totalRemaining.toLocaleString()} с.)
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="bg-emerald-50 text-emerald-950 border border-emerald-100 rounded-2xl p-4 text-center flex flex-col items-center gap-1.5">
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                        <p className="text-xs sm:text-sm font-semibold">Рассрочка за этот телефон полностью закрыта!</p>
                        <p className="text-[10px] text-emerald-700">Остаток составляет 0 сом.</p>
                      </div>
                    )}

                    {/* Status notifications */}
                    {paymentSuccess && (
                      <div className="p-3 bg-stone-950 text-stone-50 border border-stone-800 rounded-xl text-[11px] flex items-start gap-2 animate-fadeIn">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{paymentSuccess}</span>
                      </div>
                    )}

                    {paymentError && (
                      <div className="p-3 bg-rose-50 text-rose-900 border border-rose-100 rounded-xl text-[11px] font-medium animate-fadeIn">
                        {paymentError}
                      </div>
                    )}

                    {/* Payment Schedule List */}
                    <div className="space-y-2">
                      <h3 className="text-[10px] font-bold text-stone-400 uppercase tracking-wider block">
                        График погашения задолженности
                      </h3>

                      <div className="border border-stone-200/60 rounded-xl divide-y divide-stone-150 overflow-hidden bg-white shadow-xs">
                        {selectedClient.payments.map((p, index) => {
                          const isPastPaid = p.status === 'paid' || selectedClient.totalRemaining === 0;
                          const isLate = !isPastPaid && parseDot(p.date) < new Date(new Date().toDateString());
                          return (
                            <div 
                              key={p.id} 
                              className={`p-3 px-3.5 flex justify-between items-center text-xs transition-colors ${
                                isPastPaid ? 'bg-stone-50/70' : 'bg-white'
                              }`}
                            >
                              <div className="space-y-0.5">
                                <span className="text-stone-450 font-semibold mr-1.5">{index + 1} платеж</span>
                                <span className="font-mono text-stone-600">{p.date}</span>
                              </div>

                              <div className="flex items-center gap-3">
                                <span className={`font-mono font-bold ${isPastPaid ? 'line-through text-stone-300' : 'text-stone-800'}`}>
                                  {p.amount.toLocaleString()}&nbsp;с.
                                </span>

                                <span className={`text-[9px] font-bold uppercase px-2 py-0.5 rounded-full ${
                                  isPastPaid 
                                    ? 'bg-stone-100 text-stone-400' 
                                    : isLate ? 'bg-red-600 text-white' : 'bg-stone-900 text-stone-50'
                                }`}>
                                  {isPastPaid ? 'Оплачено' : isLate ? 'Просрочен' : 'Ожидает'}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {(selectedClient.paymentLog?.length ?? 0) > 0 && (() => {
                      const undoable = lastUndoable(selectedClient);
                      const when = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                      return (
                        <div className="space-y-2" id="payment_history">
                          <h3 className="text-[10px] font-bold text-stone-400 uppercase tracking-wider flex items-center gap-1.5">
                            <History className="w-3.5 h-3.5" />
                            История платежей
                          </h3>
                          <div className="border border-stone-200/60 rounded-xl divide-y divide-stone-150 overflow-hidden bg-white">
                            {[...(selectedClient.paymentLog ?? [])].reverse().map((e) => (
                              <div key={e.id} className="p-3 px-3.5 flex justify-between items-center gap-2 text-xs">
                                <div className="min-w-0">
                                  <span className="font-mono text-stone-700 block">{when(e.at)}</span>
                                  <span className="text-[10px] text-stone-450 block">
                                    Принял: {e.by}{e.cancelledAt ? ` · отменил ${e.cancelledBy} ${when(e.cancelledAt)}` : ''}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <span className={`font-mono font-bold ${e.cancelledAt ? 'line-through text-stone-300' : 'text-emerald-700'}`}>
                                    +{e.amount.toLocaleString()}&nbsp;с.
                                  </span>
                                  {e.cancelledAt ? (
                                    <span className="text-[9px] font-bold uppercase px-2 py-0.5 rounded-full bg-stone-100 text-stone-500">Отменён</span>
                                  ) : canPay && undoable?.id === e.id ? (
                                    <button
                                      type="button"
                                      onClick={() => handleUndoPayment(e.id)}
                                      className="text-[10px] font-bold px-2 py-1 rounded-lg border border-stone-200 bg-white hover:bg-red-50 hover:text-red-700 text-stone-600 inline-flex items-center gap-1 cursor-pointer"
                                      id="btn_undo_payment"
                                    >
                                      <Undo2 className="w-3 h-3" />
                                      Отменить
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}

                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-stone-200/80 p-8 text-center text-stone-400 text-xs flex flex-col items-center justify-center gap-3 h-[300px] shadow-xs">
                    <div className="w-10 h-10 rounded-xl bg-stone-50 border border-stone-100 flex items-center justify-center">
                      <CreditCard className="w-4.5 h-4.5 text-stone-450" />
                    </div>
                    <div className="space-y-1 select-none">
                      <p className="font-bold text-stone-850 text-sm">Карточка не активна</p>
                      <p className="max-w-[210px] mx-auto text-[11px] text-stone-400 leading-relaxed">
                        Выберите заемщика из списка слева, чтобы посмотреть его график, ИНН / Паспорт и IMEI телефона.
                      </p>
                    </div>
                  </div>
                )}
              </div>

            </div>

          </div>
        )}
      </main>

      {/* Styled Footer */}
      <footer className="w-full text-center py-5 px-6 border-t border-stone-200/60 bg-white">
        <p className="text-[9px] text-stone-400 font-bold uppercase tracking-widest leading-none">
          Учет мобильных устройств • {new Date().getFullYear()}
        </p>
      </footer>

      {/* NEW CLIENT MODAL DRAWER - ON DEMAND */}
      {editingClient && (
        <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
          <div
            className="animate-[enter_.3s_ease-out] [--enter-scale:.96] bg-white rounded-2xl w-full max-w-md p-5 sm:p-7 space-y-4 shadow-2xl relative max-h-[92vh] overflow-y-auto border border-stone-200"
          >
            <div className="flex justify-between items-start">
              <div>
                <h3 className="text-xl font-bold tracking-tight text-stone-900 leading-none">Изменить договор</h3>
                <p className="text-[11px] text-stone-400 leading-none mt-1">Перестройка графика ({editingClient.firstName} {editingClient.lastName})</p>
              </div>
              <button 
                onClick={() => setEditingClient(null)}
                className="p-1 hover:bg-stone-100 rounded-lg text-stone-400 hover:text-stone-900 cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            <form onSubmit={handleEditClientSubmit} className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1">Сумма покупки (с.)</label>
                  <input
                    type="number"
                    required
                    value={editPhonePrice}
                    onChange={(e) => setEditPhonePrice(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1">Наценка (%)</label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    required
                    value={editMarkupPercent}
                    onChange={(e) => setEditMarkupPercent(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-bold font-mono text-emerald-800 bg-emerald-50"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1">Первый платёж</label>
                  <input
                    type="date"
                    required
                    value={editStartDate}
                    onChange={(e) => setEditStartDate(e.target.value)}
                    className="w-full px-2 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold font-mono"
                  />
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1">Срок (мес)</label>
                  <input
                    type="number"
                    max="60"
                    required
                    value={editDuration}
                    onChange={(e) => setEditDuration(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold font-mono"
                  />
                </div>
              </div>

              <div className="bg-amber-50 rounded-xl p-3 border border-amber-100 flex items-start gap-2">
                <CalendarDays className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-[10px] text-amber-800 leading-tight">
                  <strong className="block mb-0.5 font-bold">Внесённые деньги сохранятся</strong>
                  Оплаченные платежи и история не меняются. Если изменить цену, наценку или срок, остаток долга делится поровну на неоплаченные месяцы. Если изменить дату, сдвинутся только неоплаченные платежи.
                </p>
              </div>

               <div className="pt-2 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-3 bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-stone-50 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                >
                  Пересохранить
                </button>
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="px-4 py-3 bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-600 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Отмена
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* NEW CLIENT MODAL DRAWER - ON DEMAND */}
      {isAddModalOpen && (
        <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs z-50 flex items-center justify-center p-3 sm:p-4">
          <div
            className="animate-[enter_.3s_ease-out] [--enter-scale:.96] bg-white rounded-2xl w-full max-w-md p-5 sm:p-7 space-y-4 shadow-2xl relative max-h-[92vh] overflow-y-auto"
            id="add_client_modal"
          >
            <div className="flex justify-between items-start border-b border-stone-100 pb-3">
              <div>
                <h3 className="text-sm sm:text-base font-bold text-stone-900">Выдать девайс в рассрочку</h3>
                <p className="text-[11px] text-stone-400 leading-none mt-1">Создайте договор для заемщика</p>
              </div>
              <button 
                onClick={() => setIsAddModalOpen(false)}
                className="p-1 hover:bg-stone-100 rounded-lg text-stone-400 hover:text-stone-900 cursor-pointer"
              >
                <X className="w-4.5 h-4.5" />
              </button>
            </div>

            <form onSubmit={handleAddClientSubmit} className="space-y-3">
              
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1">Имя</label>
                  <input
                    type="text"
                    required
                    placeholder="Адилет"
                    value={newFirstName}
                    onChange={(e) => setNewFirstName(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1">Фамилия</label>
                  <input
                    type="text"
                    required
                    placeholder="Маматов"
                    value={newLastName}
                    onChange={(e) => setNewLastName(e.target.value)}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-stone-500 mb-1">ИНН / Паспортные данные заемщика</label>
                <input
                  type="text"
                  required
                  placeholder="14-значный ПИН или номер ID паспорта"
                  value={newInn}
                  onChange={(e) => setNewInn(e.target.value)}
                  className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-mono"
                />
              </div>

              <div>
                <div className="flex justify-between items-center mb-1">
                  <label className="block text-[10px] font-semibold text-stone-500">Номера телефонов заемщика</label>
                  <button
                    type="button"
                    onClick={handleAddPhoneField}
                    className="text-[10px] text-stone-900 hover:text-stone-700 font-bold flex items-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" /> Добавить еще
                  </button>
                </div>
                
                <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-1">
                  {newPhones.map((phoneVal, i) => (
                    <div key={i} className="flex gap-1.5 items-center">
                      <div className="relative flex-1">
                        <input
                          type="text"
                          required={i === 0}
                          placeholder={i === 0 ? "Например, +996 555 123 456" : "Дополнительный телефон"}
                          value={phoneVal}
                          onChange={(e) => handlePhoneChange(i, e.target.value)}
                          className="w-full pl-8 pr-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-mono"
                        />
                        <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400">
                          <Phone className="w-3.5 h-3.5" />
                        </span>
                      </div>
                      
                      {newPhones.length > 1 && (
                        <button
                          type="button"
                          onClick={() => handleRemovePhoneField(i)}
                          className="p-2 bg-stone-50 hover:bg-red-50 text-stone-450 hover:text-red-650 border border-stone-200 hover:border-red-150 rounded-lg transition-colors cursor-pointer shrink-0"
                          title="Удалить номер"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1 font-sans">Модель телефона</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="iPhone 15 Pro Max"
                      value={newPhoneModel}
                      onChange={(e) => setNewPhoneModel(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold text-stone-950"
                    />
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400">
                      <Smartphone className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1 font-sans">IMEI телефона</label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      placeholder="15-значный IMEI девайса"
                      value={newImei}
                      onChange={(e) => setNewImei(e.target.value)}
                      className="w-full pl-8 pr-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-mono"
                    />
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 text-[10.5px] font-extrabold font-mono">
                      #
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] font-semibold text-stone-500 mb-1">Стоимость телефона (сом)</label>
                  <input
                    type="number"
                    required
                    placeholder="85000"
                    value={newPhonePrice}
                    onChange={(e) => {
                      setNewPhonePrice(e.target.value);
                      setIsManualSchedule(false);
                    }}
                    className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold"
                  />
                </div>
                <div>
                  <div className="flex justify-between items-center mb-1">
                    <label className="block text-[10px] font-semibold text-stone-500">Наценка</label>
                    <div className="flex bg-stone-100 rounded text-[9px] p-0.5">
                      <button type="button" onClick={() => { setMarkupType('percent'); setIsManualSchedule(false); }} className={`px-1.5 py-0.5 rounded-sm transition-colors ${markupType === 'percent' ? 'bg-white shadow text-stone-900 font-bold' : 'text-stone-500 hover:text-stone-700'}`}>В %</button>
                      <button type="button" onClick={() => { setMarkupType('fixed'); setIsManualSchedule(false); }} className={`px-1.5 py-0.5 rounded-sm transition-colors ${markupType === 'fixed' ? 'bg-white shadow text-stone-900 font-bold' : 'text-stone-500 hover:text-stone-700'}`}>В сом</button>
                    </div>
                  </div>
                  <div className="flex items-center relative">
                    {markupType === 'percent' ? (
                      <>
                        <input
                          type="number"
                          required
                          min="0"
                          max="1000"
                          placeholder="15"
                          value={newMarkupPercent}
                          onChange={(e) => {
                            setNewMarkupPercent(e.target.value);
                            setIsManualSchedule(false);
                          }}
                          className="w-full px-3 pr-6 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold"
                        />
                        <span className="absolute right-2.5 text-stone-400 text-[10px] font-bold">%</span>
                      </>
                    ) : (
                      <>
                        <input
                          type="number"
                          required
                          min="0"
                          placeholder="15000"
                          value={newMarkupFixed}
                          onChange={(e) => {
                            setNewMarkupFixed(e.target.value);
                            setIsManualSchedule(false);
                          }}
                          className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold"
                        />
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-semibold text-stone-500 mb-1">Срок рассрочки (месяцев)</label>
                <div className="flex items-center gap-2">
                  <div className="relative w-24">
                    <input
                      type="number"
                      required
                      min="1"
                      max="60"
                      placeholder="6"
                      value={newDuration}
                      onChange={(e) => {
                        const val = Math.min(60, Math.max(1, parseInt(e.target.value) || 1));
                        setNewDuration(String(val));
                        setIsManualSchedule(false);
                      }}
                      className="w-full px-3 py-2 border border-stone-200 rounded-lg text-xs hover:border-stone-300 focus:outline-none focus:border-stone-900 font-semibold"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 text-[10px] font-semibold">мес</span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {['1', '2', '3', '4', '5', '6'].map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => { setNewDuration(m); setIsManualSchedule(false); }}
                        className={`text-[10px] px-2 py-1.5 border rounded-lg font-bold tracking-tight transition-all cursor-pointer ${
                          newDuration === m
                            ? 'bg-stone-900 text-stone-50 border-stone-900'
                            : 'bg-stone-50 hover:bg-stone-100 border-stone-200 text-stone-600'
                        }`}
                      >
                        {m} мес
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Dynamic Markup preview feedback */}
              {newPhonePrice && (
                <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200/50 text-[11px] leading-relaxed space-y-0.5 select-none font-medium text-stone-600">
                  <div className="flex justify-between">
                    <span>Базовая стоимость:</span>
                    <span className="font-mono text-stone-900">{parseFloat(newPhonePrice).toLocaleString() || 0} сом</span>
                  </div>
                  <div className="flex justify-between text-emerald-800">
                    <span>Наценка ({markupType === 'percent' ? newMarkupPercent : parseFloat(newMarkupPercent).toFixed(1).replace(/\.0$/, '')}%):</span>
                    <span className="font-mono font-bold">
                      {Math.round(markupType === 'percent' 
                        ? ((parseFloat(newPhonePrice) || 0) * (parseFloat(newMarkupPercent) || 0) / 100) 
                        : (parseFloat(newMarkupFixed) || 0)).toLocaleString()} сом
                    </span>
                  </div>
                  <div className="flex justify-between font-bold text-stone-900 border-t border-stone-200/80 pt-1 mt-1 text-xs">
                    <span>Итого по рассрочке ({newDuration} мес):</span>
                    <span className="font-mono">
                      {Math.round(markupType === 'percent'
                        ? ((parseFloat(newPhonePrice) || 0) * (1 + (parseFloat(newMarkupPercent) || 0) / 100))
                        : ((parseFloat(newPhonePrice) || 0) + (parseFloat(newMarkupFixed) || 0))).toLocaleString()} сом
                    </span>
                  </div>
                  {!isManualSchedule && (
                    <p className="text-[10px] text-stone-400 mt-1.5 italic text-center leading-xs">
                       Автоматически рассчитанный график платежей. Вы можете отредактировать суммы или даты ниже.
                    </p>
                  )}
                </div>
              )}

              {/* Customizable Payment Schedule List */}
              {customPayments.length > 0 && (
                <div className="space-y-1.5 border-t border-stone-100 pt-3">
                  <span className="block text-[10px] font-bold text-stone-500 uppercase tracking-wider mb-1">
                    График платежей (настройте суммы и даты здесь):
                  </span>
                  <div className="space-y-1.5 max-h-[160px] overflow-y-auto pr-1">
                    {customPayments.map((p, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-1.5 bg-stone-50 p-1.5 rounded-lg border border-stone-200/60 shadow-xxs">
                        <span className="text-[9px] font-bold font-mono text-stone-400 w-5 text-center">
                          #{idx + 1}
                        </span>
                        
                        <div className="flex-1">
                          <input
                            type="date"
                            required
                            value={toInputDate(p.date)}
                            onChange={(e) => {
                              const standardDate = fromInputDate(e.target.value);
                              if (standardDate) {
                                handleCustomPaymentDateChange(idx, standardDate);
                              }
                            }}
                            className="w-full px-1.5 py-1 border border-stone-200 rounded-md text-[11px] font-semibold text-stone-850 bg-white focus:outline-none focus:border-stone-900 focus:ring-1 focus:ring-stone-900 font-mono"
                          />
                        </div>

                        <div className="w-24 shrink-0 relative">
                          <input
                            type="number"
                            required
                            value={p.amount}
                            onChange={(e) => handleCustomPaymentAmountChange(idx, e.target.value)}
                            className="w-full pl-2 pr-5 py-1 border border-stone-200 rounded-md text-[11px] font-bold text-stone-850 bg-white focus:outline-none focus:border-stone-900 focus:ring-1 focus:ring-stone-900 font-mono text-right"
                          />
                          <span className="absolute right-1.5 top-1.5 text-[9px] font-bold text-stone-400 select-none">с.</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-2 flex gap-2">
                <button
                  type="submit"
                  className="flex-1 py-3 bg-stone-900 hover:bg-stone-800 active:bg-stone-950 text-stone-50 rounded-xl text-xs font-bold transition-all cursor-pointer shadow-sm"
                >
                  Создать договор
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-3 bg-stone-50 hover:bg-stone-100 border border-stone-200 text-stone-600 rounded-xl text-xs font-semibold cursor-pointer"
                >
                  Отмена
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Fade CSS styles */}
      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(-3px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fadeIn {
          animation: fadeIn 0.15s ease-out forwards;
        }
      `}</style>
    </div>
  );
}
