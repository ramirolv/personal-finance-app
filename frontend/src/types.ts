export const kinds = {
  bank: 'Banco',
  savings: 'Ahorro',
  cash: 'Efectivo',
  credit: 'Tarjeta de crédito',
  other: 'Otra',
};
export const types = { expense: 'Gasto', income: 'Ingreso', transfer: 'Transferencia' };
export interface Account {
  logoUrl?: string;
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
  createdAt?: string;
}
export interface Entry {
  id: string;
  kind: keyof typeof types | 'adjustment';
  date: string;
  amount: string;
  previous: string;
  balance: string;
  counterpartId: string | null;
  categoryId: string | null;
  category: string;
  description: string;
}
export interface Statement {
  initialBalance: string;
  items: Entry[];
  nextCursor: string | null;
}
export interface ImportItem {
  row: number;
  date: string;
  type: keyof typeof types;
  account: string;
  currency: string;
  destination: string | null;
  amount: string;
  category: string;
  description: string;
  repeated: 'history' | 'file' | null;
}
export interface ImportRecord {
  id: string;
  filename: string;
  total: number;
  remaining: number;
  edited: number;
  adjusted: boolean;
  createdAt: string;
}
export interface ImportPreview {
  imported: number;
  dayFirst: boolean;
  errorCount: number;
  errors: { row: number; errors: string[] }[];
  newCategories: { type: string; name: string }[];
  items: ImportItem[];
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
/** Clase para distinguir en rojo lo que está por debajo de cero. */
export const tone = (value: string) => (Number(value) < 0 ? 'negative' : undefined);
/** En una tarjeta el saldo negativo es deuda: se dice con palabras en lugar de un signo. */
export function balanceText(value: string, account?: { type: string; currency: string }) {
  if (account?.type !== 'credit') return money(value, account?.currency);
  const n = Number(value);
  if (!n) return 'Sin deuda';
  return (n < 0 ? 'Debes ' : 'A favor ') + money(String(Math.abs(n)), account.currency);
}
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
