export const APP_TIMEZONE = 'Asia/Kolkata';

// SQLite stores CURRENT_TIMESTAMP in UTC ('YYYY-MM-DD HH:MM:SS').
// Offset UTC by +05:30 to convert accurately to Indian Standard Time regardless of host OS timezone.
export const IST_OFFSET_MODIFIER = `'+5 hours', '+30 minutes'`;

export const toISTDateSQL = (column) => `date(${column}, ${IST_OFFSET_MODIFIER})`;
export const toISTMonthSQL = (column) => `strftime('%Y-%m', ${column}, ${IST_OFFSET_MODIFIER})`;
export const toISTDateTimeSQL = (column) => `datetime(${column}, ${IST_OFFSET_MODIFIER})`;
export const NOW_IST_DATE_SQL = `date('now', ${IST_OFFSET_MODIFIER})`;
export const NOW_IST_MONTH_SQL = `strftime('%Y-%m', 'now', ${IST_OFFSET_MODIFIER})`;

/**
 * Parse a SQLite UTC timestamp ('YYYY-MM-DD HH:MM:SS') or ISO string safely into a Date object.
 */
export const parseUTCDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return value;
  const str = String(value).trim();
  if (!str) return null;
  // Already has timezone info (Z or ±HH:MM)
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  // SQLite CURRENT_TIMESTAMP format: 'YYYY-MM-DD HH:MM:SS' -> treat as UTC
  const normalized = str.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Returns YYYY-MM-DD in Asia/Kolkata.
 */
export const getTodayIST = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
};

/**
 * Returns YYYY-MM in Asia/Kolkata.
 */
export const getCurrentMonthIST = (date = new Date()) => {
  return getTodayIST(date).slice(0, 7);
};

/**
 * Returns readable IST date-time string, e.g. "19 Dec 2026, 06:35 PM IST"
 */
export const formatISTDateTime = (value) => {
  const d = parseUTCDate(value);
  if (!d) return '';
  return `${new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).format(d)} IST`;
};

/**
 * Returns readable IST date string, e.g. "19 Dec 2026"
 */
export const formatISTDate = (value) => {
  const d = parseUTCDate(value);
  if (!d) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(d);
};

/**
 * Returns SQLite UTC timestamp string 'YYYY-MM-DD HH:MM:SS' for current time.
 */
export const getNowSQLiteUTC = () => {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
};
