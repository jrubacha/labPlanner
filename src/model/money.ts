import type { Cents } from './types';

const fmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const fmt0 = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** Format integer cents as USD, e.g. 123456 -> "$1,234.56". */
export function money(c: Cents): string {
  return fmt.format((c || 0) / 100);
}

/** Whole-dollar format for charts and compact displays. */
export function moneyShort(c: Cents): string {
  return fmt0.format(Math.round((c || 0) / 100));
}

/** Signed money, e.g. "+$12.00" / "−$3.00". */
export function moneyDelta(c: Cents): string {
  if (c === 0) return money(0);
  return (c > 0 ? '+' : '−') + money(Math.abs(c));
}

/** Parse user text like "$1,234.5" or "1234" to integer cents. Returns null if invalid. */
export function parseMoney(text: string): Cents | null {
  const t = text.replace(/[$,\s]/g, '');
  if (t === '') return 0;
  if (!/^-?\d*(\.\d*)?$/.test(t) || t === '.' || t === '-') return null;
  const n = Number(t);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 100);
}

/** Cents to a plain editable string, e.g. 123450 -> "1234.50". */
export function centsToInput(c: Cents): string {
  return ((c || 0) / 100).toFixed(2);
}
