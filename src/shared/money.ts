/** Los montos se guardan como enteros en centavos: nunca se usan floats para sumar. */
export const MAX_CENTS = 999_999_999_999;

/** "1234.5" -> 123450. Devuelve null si el texto no es un monto válido. */
export function toCents(input: unknown): number | null {
  if (typeof input !== 'string' && typeof input !== 'number') return null;
  const match = /^(-)?(\d{1,10})(?:\.(\d{1,2}))?$/.exec(String(input).trim());
  if (!match) return null;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  if (cents > MAX_CENTS) return null;
  return match[1] && cents !== 0 ? -cents : cents;
}

export function fromCents(cents: number | string): string {
  const n = Number(cents);
  const abs = Math.abs(n);
  return `${n < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900')
    return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// Los saldos acumulados pueden superar el límite de un movimiento individual.
export function balanceCents(value: string): number {
  if (!/^-?\d+\.\d{2}$/.test(value)) throw Error('Saldo inválido');
  const result = Number(value.replace('.', ''));
  if (!Number.isSafeInteger(result)) throw Error('Saldo fuera de rango');
  return result;
}

export function dayInZone(timeZone?: string) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}
