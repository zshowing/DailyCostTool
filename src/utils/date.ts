export const DAY_MS = 24 * 60 * 60 * 1000;

export function parseDateAtMidnight(dateString: string | null | undefined): Date | null {
  if (!dateString) {
    return null;
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateString);
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    Number.isNaN(date.getTime()) ||
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

export function toUtcDayMs(date: Date): number {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function todayString(): string {
  return formatDate(new Date());
}

/**
 * Computes usage days between two YYYY-MM-DD dates using UTC calendar days
 * to avoid DST off-by-one drift.
 * Returns null if dates are invalid or end is before start.
 * Minimum returned value is 1 day to avoid division by zero.
 */
export function daysBetween(startDateString: string, endDateString: string): number | null {
  const start = parseDateAtMidnight(startDateString);
  const end = parseDateAtMidnight(endDateString);
  if (!start || !end) {
    return null;
  }
  const days = Math.round((toUtcDayMs(end) - toUtcDayMs(start)) / DAY_MS);
  if (days < 0) {
    return null;
  }
  return Math.max(1, days);
}

export function diffDays(startDate: Date, endDate: Date): number {
  const diff = Math.round((toUtcDayMs(endDate) - toUtcDayMs(startDate)) / DAY_MS);
  return Math.max(0, diff);
}

export function formatDuration(days: number): string {
  if (!Number.isFinite(days) || days <= 0) {
    return '0 天';
  }
  if (days < 60) {
    return `${days} 天`;
  }
  const years = Math.floor(days / 365);
  const remainingDays = days % 365;
  const months = Math.floor(remainingDays / 30);
  if (years > 0 && months > 0) {
    return `${years} 年 ${months} 个月（${days} 天）`;
  }
  if (years > 0) {
    return `${years} 年（${days} 天）`;
  }
  return `${months} 个月（${days} 天）`;
}

export function formatShortDuration(days: number): string {
  if (!Number.isFinite(days) || days <= 0) {
    return '0 天';
  }
  if (days < 365) {
    return `${days} 天`;
  }
  const years = (days / 365).toFixed(1).replace(/\.0$/, '');
  return `${years} 年 · ${days} 天`;
}

export function buildYearTicks(minDate: Date, maxDate: Date): Array<{ date: Date; label: string }> {
  const ticks: Array<{ date: Date; label: string }> = [];
  const startYear = minDate.getFullYear();
  const endYear = maxDate.getFullYear();
  for (let year = startYear; year <= endYear; year += 1) {
    const date = new Date(`${year}-01-01T00:00:00`);
    if (date >= minDate && date <= maxDate) {
      ticks.push({ date, label: String(year) });
    }
  }
  return ticks;
}

export function buildMonthlyTicks(minDate: Date, maxDate: Date): string[] {
  const ticks: string[] = [];
  const cursor = new Date(minDate.getFullYear(), minDate.getMonth(), 1);
  while (cursor <= maxDate) {
    ticks.push(formatDate(cursor));
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return ticks;
}
