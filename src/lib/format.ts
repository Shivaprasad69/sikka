export const MIN_BET = 0.10;
export const DEFAULT_DEBT_FLOOR = -2000;

const inrNumberFormat = new Intl.NumberFormat('en-IN', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Round currency amounts cleanly to 2 decimal places (paise precision).
 */
export function roundINR(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Format a numeric value as Indian Rupees with 2 decimal places and Indian comma grouping.
 * Examples: ₹0.00, ₹1,25,000.00, ₹1,250.50, -₹200.00
 */
export function formatINR(amount: number): string {
  const clean = roundINR(amount);
  if (Math.abs(clean) < 0.005) {
    return '₹0.00';
  }
  const absFormatted = inrNumberFormat.format(Math.abs(clean));
  return clean < 0 ? `-₹${absFormatted}` : `₹${absFormatted}`;
}

export function getCurrentSeasonKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function getTodayDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
