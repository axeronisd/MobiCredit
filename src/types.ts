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
}

export interface UserAccount {
  id: string; // uid в Firebase Auth (у старых, ещё не перенесённых записей: usr-...)
  login: string;
  role: 'admin' | 'manager' | 'viewer'; // viewer: сотрудник магазина, только просмотр
  tenantId?: string; // кабинет (магазин), к которому относится пользователь; нет только у старых записей
  passwordHash?: string; // только у старых записей (открытый пароль), удаляется при переносе
  createdAt: string;
}

