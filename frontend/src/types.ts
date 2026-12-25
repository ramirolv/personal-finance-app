export const kinds = {
  bank: 'Banco',
  savings: 'Ahorro',
  cash: 'Efectivo',
  credit: 'Tarjeta de crédito',
  other: 'Otra',
};
export const types = { expense: 'Gasto', income: 'Ingreso', transfer: 'Transferencia' };
export interface Account {
  id: string;
  name: string;
  type: keyof typeof kinds;
  balance: string;
  currency: string;
  initialBalance: string;
  archived: boolean;
}
export interface Category {
  id: string;
  type: 'income' | 'expense';
  name: string;
  icon: string;
  color: string;
  archived: boolean;
}
export interface Tx {
  id: string;
  type: keyof typeof types;
  amount: string;
  date: string;
  accountId: string;
  destinationAccountId: string | null;
  destinationAmount: string | null;
  categoryId: string | null;
  category: string | null;
  description: string | null;
}
export interface Summary {
  currency: string;
  balance: string;
  income: string;
  expense: string;
  net: string;
  trend: { month: string; income: string; expense: string }[];
  categories: { category: string; total: string }[];
}
export const money = (value: string, currency = 'GTQ') =>
  new Intl.NumberFormat('es-GT', { style: 'currency', currency }).format(Number(value));
let zone: string | undefined;
export function setZone(value: string) {
  zone = value;
}
export const today = () =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
