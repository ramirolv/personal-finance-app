import { isDate, toCents } from './money.js';

export const TX_TYPES = ['income', 'expense', 'transfer'] as const;
export type TxType = (typeof TX_TYPES)[number];
type Account = { id: string; currency: string };

export interface TxInput {
  type?: unknown;
  date?: unknown;
  accountId?: unknown;
  destinationAccountId?: unknown;
  amount?: unknown;
  destinationAmount?: unknown;
  categoryId?: string;
  category?: unknown;
  description?: unknown;
}

export interface TxData {
  type: TxType;
  date: string;
  accountId: string;
  destinationAccountId: string | null;
  amount: number;
  destinationAmount: number | null;
  category: string;
  description: string;
}

const empty = (v: unknown) => v === undefined || v === null || v === '';

function text(value: unknown, field: string, max: number, errors: string[]): string {
  if (empty(value)) return '';
  if (typeof value !== 'string') {
    errors.push(`${field} debe ser texto`);
    return '';
  }
  const clean = value.trim();
  if (clean.length > max) errors.push(`${field} supera ${max} caracteres`);
  return clean;
}

/** Reglas de negocio compartidas por la API, las importaciones y la copia local. */
export function validateTx(
  input: TxInput,
  accounts: ReadonlyMap<string, Account>,
): { data?: TxData; errors: string[] } {
  const errors: string[] = [];
  const type = input.type as TxType;
  if (!TX_TYPES.includes(type)) errors.push('tipo inválido (income, expense o transfer)');
  if (!isDate(input.date)) errors.push('fecha inválida (formato AAAA-MM-DD)');

  const source = accounts.get(String(input.accountId));
  if (!source) errors.push('la cuenta no existe');

  let amount = toCents(input.amount);
  if (amount === null || amount === 0) {
    errors.push('monto debe ser un número distinto de cero, con máximo 2 decimales');
  } else if (type === 'income') {
    if (amount < 0) errors.push('el monto de un ingreso debe ser positivo');
  } else if (type === 'expense') {
    // Se almacena como negativo (salida). Se acepta positivo por compatibilidad.
    if (amount > 0) amount = -amount;
  } else if (type === 'transfer') {
    // El monto de origen representa una salida: se almacena como negativo.
    if (amount > 0) amount = -amount;
  }

  let destinationAccountId: string | null = null;
  let destinationAmount: number | null = null;
  if (type === 'transfer') {
    const destination = accounts.get(String(input.destinationAccountId));
    if (!destination) errors.push('la cuenta destino no existe');
    else {
      destinationAccountId = destination.id;
      if (source && source.id === destination.id)
        errors.push('origen y destino deben ser distintos');
      const sameCurrency = source?.currency === destination.currency;
      destinationAmount = empty(input.destinationAmount)
        ? sameCurrency
          ? -amount!
          : null
        : toCents(input.destinationAmount);
      if (destinationAmount === null || destinationAmount <= 0) {
        errors.push('monto destino requerido y positivo cuando las monedas difieren');
      } else if (source && sameCurrency && destinationAmount !== -amount!) {
        errors.push(
          'con la misma moneda, monto destino debe igualar al monto (registra la comisión como gasto)',
        );
      }
    }
  } else if (!empty(input.destinationAccountId) || !empty(input.destinationAmount)) {
    errors.push('solo las transferencias llevan cuenta o monto destino');
  }

  const category = type === 'transfer' ? '' : text(input.category, 'categoria', 60, errors);
  const description = text(input.description, 'descripcion', 250, errors);
  if (errors.length) return { errors };
  return {
    errors,
    data: {
      type,
      date: input.date as string,
      accountId: source!.id,
      destinationAccountId,
      amount: amount!,
      destinationAmount,
      category,
      description,
    },
  };
}
