/**
 * Calendar dates (`@db.Date` columns) travel as `YYYY-MM-DD` strings and are
 * held as UTC-midnight Date objects, so no time zone can shift them a day.
 */
export function parseDateOnly(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function formatDateOnly(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatNullableDate(date: Date | null): string | null {
  return date ? formatDateOnly(date) : null;
}

/** Today as a UTC calendar date. "Overdue" means due before this. */
export function todayUtc(now = new Date()): Date {
  return parseDateOnly(formatDateOnly(now));
}
