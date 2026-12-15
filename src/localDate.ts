/** The device's local calendar date as YYYY-MM-DD; toISOString() would give the UTC date instead */
export function localDateString(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A YYYY-MM-DD date as "12月26日" (no zero padding); null when empty, malformed or not a real date */
export function formatDueDate(value?: string): string | null {
  const match = DATE_ONLY.exec(value ?? '');
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  // setFullYear, since new Date(year, ...) reads years 0-99 as 1900-1999.
  const date = new Date(2000, 0, 1);
  date.setFullYear(year, month - 1, day);
  // Out-of-range parts roll over (2月30日 -> 3月2日); such a value is not a real date.
  const real = date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
  return real ? `${month}月${day}日` : null;
}
