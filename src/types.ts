export interface Payment {
  id: string;
  date: string;
  amount: number;
  status: 'paid' | 'pending';
}

export interface ClientInstallment {
  id: string;
  tenantId?: string; // ID арендатора (менеджера/магазина), которому принадлежит рассрочка
  firstName: string;
  lastName: string;
  inn: string; // ИНН (Паспортные данные)
  phoneModel: string;
  phone?: string; // Номер телефона заемщика
  imei: string; // IMEI телефона
  phonePrice: number;
  markupPercent: number; // e.g. 15 for 15%
  totalRemaining: number;
  payments: Payment[];
  createdAt?: string; // ISO timestamp
  // Строки бумажной расписки; у прежних договоров их нет
  down?: number; // начальный взнос: он уже вычтен из phonePrice
  address?: string;
  job?: string;
  guarantor?: { name: string; phone?: string };
  kin?: { who: string; phone: string }[]; // дополнительные номера
  paymentLog?: PaymentLogEntry[]; // принятые платежи, по порядку; отменённые остаются с отметкой
}

// Один принятый платёж. before хранит состояние до платежа, чтобы отмена вернула всё точно как было.
export interface PaymentLogEntry {
  id: string;
  at: string; // ISO, когда принят
  amount: number;
  by: string; // логин, кто принял
  remainingAfter: number;
  scheduleAfter: string; // отпечаток графика после платежа: отмена возможна, только пока договор не менялся
  before: { totalRemaining: number; payments: Payment[] };
  cancelledAt?: string;
  cancelledBy?: string;
}

export interface UserAccount {
  id: string; // uid в Firebase Auth (у старых, ещё не перенесённых записей: usr-...)
  login: string;
  role: 'admin' | 'manager' | 'viewer' | 'cashier'; // viewer: только просмотр; cashier: ещё и принимает платежи
  tenantId?: string; // кабинет (магазин), к которому относится пользователь; нет только у старых записей
  passwordHash?: string; // только у старых записей (открытый пароль), удаляется при переносе
  createdAt: string;
}

