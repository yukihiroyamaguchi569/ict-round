/** The device's local calendar date as YYYY-MM-DD; toISOString() would give the UTC date instead */
export function localDateString(date: Date = new Date()): string {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * The device's local calendar date of `date` moved by `days`, as YYYY-MM-DD. The days are counted
 * on the calendar in UTC, so a day the device's zone skipped or a DST change does not shift it.
 */
export function localDateAfterDays(date: Date, days: number): string {
  const moved = new Date(0);
  // setUTCFullYear, since Date.UTC reads years 0-99 as 1900-1999; out-of-range days roll over months and years.
  moved.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate() + days);
  const month = String(moved.getUTCMonth() + 1).padStart(2, '0');
  const day = String(moved.getUTCDate()).padStart(2, '0');
  return `${moved.getUTCFullYear()}-${month}-${day}`;
}

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A YYYY-MM-DD date as "12月26日" (no zero padding); null when empty, malformed or not a real date */
export function formatDueDate(value?: string): string | null {
  const match = DATE_ONLY.exec(value ?? '');
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  // In UTC, so a day the device's zone skipped is still a calendar date; setUTCFullYear,
  // since Date.UTC reads years 0-99 as 1900-1999.
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  // Out-of-range parts roll over (2月30日 -> 3月2日); such a value is not a real date.
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real ? `${month}月${day}日` : null;
}
