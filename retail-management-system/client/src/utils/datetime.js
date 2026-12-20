export const APP_TIMEZONE = 'Asia/Kolkata';

/**
 * Safely parse SQLite UTC strings ('YYYY-MM-DD HH:MM:SS') or ISO strings into a Date object.
 */
export const parseUTCDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const str = String(value).trim();
  if (!str) return null;
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(str)) {
    const d = new Date(str);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const normalized = str.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Format timestamp in IST using active UI locale (e.g. "19 Dec 2026, 06:45 PM IST")
 */
export const formatISTDateTime = (value, locale = 'en-IN') => {
  const d = parseUTCDate(value);
  if (!d) return '—';
  return `${new Intl.DateTimeFormat(locale, {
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
 * Format date in IST using active UI locale (e.g. "19 Dec 2026")
 */
export const formatISTDate = (value, locale = 'en-IN') => {
  // Handle plain YYYY-MM-DD calendar strings without shifting day
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d, 6, 0, 0));
    return new Intl.DateTimeFormat(locale, {
      timeZone: APP_TIMEZONE,
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }).format(dt);
  }
  const d = parseUTCDate(value);
  if (!d) return '—';
  return new Intl.DateTimeFormat(locale, {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  }).format(d);
};

/**
 * Format time in IST using active UI locale (e.g. "06:45:12 PM IST")
 */
export const formatISTTime = (value, withSeconds = false, locale = 'en-IN') => {
  const d = parseUTCDate(value);
  if (!d) return '—';
  return `${new Intl.DateTimeFormat(locale, {
    timeZone: APP_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: true
  }).format(d)} IST`;
};

/**
 * Returns today's date in YYYY-MM-DD formatted for Asia/Kolkata (for <input type="date">).
 */
export const getTodayISTInput = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const map = Object.fromEntries(parts.map(p => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
};

/**
 * Format INR currency cleanly using active UI locale (e.g. ₹1,234.50)
 */
export const formatINR = (amount, locale = 'en-IN') => {
  const num = Number(amount || 0);
  return `₹${num.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};
