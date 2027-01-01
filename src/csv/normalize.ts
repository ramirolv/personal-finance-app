import { fromCents, isDate } from '../money.js';

/** Compara nombres sin distinguir mayúsculas, acentos ni espacios repetidos. */
export const fold = (value: string) =>
  value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Excel guarda el CSV normal en Windows-1252 y el "CSV UTF-8" en UTF-8. */
export function decode(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder('windows-1252').decode(buffer);
  }
}

/** Acepta AAAA-MM-DD y día/mes/año. Nunca interpreta mes/día: esas fechas se rechazan. */
export function readDate(value: string): { date: string; ambiguous: boolean } | null {
  const iso = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
  const local = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(value);
  if (!iso && !local) return null;
  const [y, m, d] = iso ? iso.slice(1) : [local![3], local![2], local![1]];
  const date = `${y.length === 2 ? '20' + y : y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  if (!isDate(date)) return null;
  return {
    date,
    ambiguous: !!local && Number(d) <= 12 && d.padStart(2, '0') !== m.padStart(2, '0'),
  };
}

/** "Q1,234.50", "1.234,50", "(45.50)" -> "1234.50", "1234.50", "-45.50". Null si no es claro. */
export function readAmount(value: string, excel = false): string | null {
  let text = value.replace(/[\s\u00a0\u202f]/g, '').replace('\u2212', '-');
  let sign = '';
  const wrapped = /^\((.+)\)$/.exec(text);
  if (wrapped) [sign, text] = ['-', wrapped[1]];
  const parts = /^(-?)(?:[a-z]{1,3}\.?[$€£]?|[$€£])?(-?)(\d[\d.,]*)(?:[a-z]{3}|[$€£])?$/i.exec(
    text,
  );
  if (!parts) return null;
  const signs = sign + parts[1] + parts[2];
  if (signs.length > 1) return null;
  const prefix = excel ? '' : signs;
  const digits = parts[3];
  const last = Math.max(digits.lastIndexOf(','), digits.lastIndexOf('.'));
  if (last < 0) return prefix + digits;
  const mark = digits[last];
  const other = mark === ',' ? '.' : ',';
  const grouped = (text: string, separator: string) =>
    new RegExp(`^[1-9]\\d{0,2}(?:\\${separator}\\d{3})+$`).test(text);
  // Con una sola clase de separador y grupos de tres, "1,234" son miles. "1.234" es dudoso.
  if (
    !(excel && mark === '.' && digits.indexOf(mark) === last) &&
    !digits.includes(other) &&
    grouped(digits, mark)
  ) {
    if (mark === '.' && digits.split('.').length === 2) return null;
    return prefix + digits.replaceAll(mark, '');
  }
  const whole = digits.slice(0, last);
  const decimals = digits.slice(last + 1);
  if (!decimals || (!excel && decimals.length > 2)) return null;
  if (!/^\d+$/.test(whole) && !grouped(whole, other)) return null;
  const units = whole.replaceAll(other, '');
  if (!excel) return `${prefix}${units}.${decimals}`;
  if (units.length > 10) return null;
  // Redondea la magnitud en centavos sin convertir la fracción a punto flotante.
  const cents = Number(decimals.slice(0, 2).padEnd(2, '0')) + (decimals[2] >= '5' ? 1 : 0);
  return fromCents(Number(units) * 100 + cents);
}
