const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
});

/**
 * Returns the canonical YYYY-MM-DD date string in Asia/Kolkata (IST).
 * Never trust a client-supplied device date for daily puzzles.
 */
export function getIstDateString(date = new Date()) {
  return IST_FORMATTER.format(date);
}

/**
 * Returns YYYY-MM-DD for the previous calendar day relative to a YYYY-MM-DD string.
 */
export function getPreviousDateString(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const prev = new Date(utc - 86400000);
  return prev.toISOString().slice(0, 10);
}
