/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Safely converts any date/timestamp representation (string, number, Firestore Timestamp, Date)
 * into milliseconds since epoch (number).
 */
export function getTimeMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const t = new Date(val).getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  if (val instanceof Date) {
    const t = val.getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if (typeof rec.toMillis === 'function') return Number((rec.toMillis as () => number)()) || 0;
    if (typeof rec.toDate === 'function') return (rec.toDate as () => Date)().getTime() || 0;
    if (typeof rec.seconds === 'number') {
      const nanos = typeof rec.nanoseconds === 'number' ? rec.nanoseconds : 0;
      return rec.seconds * 1000 + Math.floor(nanos / 1000000);
    }
    if (typeof rec._seconds === 'number') {
      const nanos = typeof rec._nanoseconds === 'number' ? rec._nanoseconds : 0;
      return rec._seconds * 1000 + Math.floor(nanos / 1000000);
    }
  }
  return 0;
}

/**
 * Safely formats any date/timestamp into localized string.
 */
export function formatTimestamp(
  val: any,
  locale = 'id-ID',
  options?: Intl.DateTimeFormatOptions,
  fallback = '-'
): string {
  if (!val) return fallback;
  const ms = getTimeMs(val);
  if (!ms) return fallback;
  return new Date(ms).toLocaleString(locale, options);
}

/**
 * Mengembalikan tanggal dalam zona waktu WITA (UTC+8, Asia/Makassar) format YYYY-MM-DD.
 * Jika parameter ref diberikan (Date | number | string), membentuk YYYY-MM-DD dari tanggal lokal tersebut.
 */
export function todayLocalISO(ref: Date | number | string = new Date()): string {
  try {
    const d = ref instanceof Date ? ref : new Date(ref);
    if (isNaN(d.getTime())) return '';
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Makassar',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    });
    return formatter.format(d);
  } catch {
    const d = ref instanceof Date ? ref : new Date(ref);
    if (isNaN(d.getTime())) return '';
    const witaMs = d.getTime() + (8 * 60 + d.getTimezoneOffset()) * 60 * 1000;
    return new Date(witaMs).toISOString().slice(0, 10);
  }
}

/**
 * Menghitung selisih HARI KALENDER lokal (WITA) antara ref (default hari ini) dan dateStr (YYYY-MM-DD).
 * Hasil positif jika ref lebih baru dari dateStr (misalnya umur / waktu yang sudah berlalu).
 * Jika parameter ref diatur ke hari ini, dan dateStr adalah tanggal di masa depan, nilainya negatif.
 */
export function daysBetweenLocal(dateStr: string, ref: Date | string = new Date()): number {
  if (!dateStr || typeof dateStr !== 'string') return 0;
  const cleanDateStr = dateStr.trim().slice(0, 10);
  const refStr = typeof ref === 'string' ? ref.trim().slice(0, 10) : todayLocalISO(ref);
  const [y1, m1, d1] = refStr.split('-').map(Number);
  const [y2, m2, d2] = cleanDateStr.split('-').map(Number);
  if (!y1 || !m1 || !d1 || !y2 || !m2 || !d2) return 0;

  // Bandingkan secara absolut hari kalender di level UTC midnight
  const utcRef = Date.UTC(y1, m1 - 1, d1);
  const utcTarget = Date.UTC(y2, m2 - 1, d2);
  return Math.round((utcRef - utcTarget) / (1000 * 60 * 60 * 24));
}

/**
 * Menghitung sisa hari kalender hingga tanggal target (targetDateStr - ref).
 * Positif jika tanggal target di masa depan, negatif jika sudah kedaluwarsa.
 */
export function daysUntilLocal(targetDateStr: string, ref: Date | string = new Date()): number {
  return -daysBetweenLocal(targetDateStr, ref);
}

/**
 * Comparator urutan entri log berdasarkan:
 * 1) Tanggal transaksi (dateIn / dateOut) MENURUN
 * 2) Waktu input (createdAt) MENURUN
 * 3) ID MENURUN
 */
export function compareLatestFirst<T extends { dateIn?: string; dateOut?: string; createdAt?: any; id: string }>(a: T, b: T): number {
  const dateA = a.dateIn || a.dateOut || '';
  const dateB = b.dateIn || b.dateOut || '';
  if (dateA !== dateB) {
    return dateB.localeCompare(dateA);
  }
  const timeA = getTimeMs(a.createdAt);
  const timeB = getTimeMs(b.createdAt);
  if (timeA !== timeB) {
    return timeB - timeA;
  }
  return (b.id || '').localeCompare(a.id || '');
}

/**
 * Comparator urutan murni berdasarkan waktu input terakhir (createdAt menurun lalu id)
 */
export function compareCreatedAtFirst<T extends { createdAt?: any; id: string }>(a: T, b: T): number {
  const timeA = getTimeMs(a.createdAt);
  const timeB = getTimeMs(b.createdAt);
  if (timeA !== timeB) {
    return timeB - timeA;
  }
  return (b.id || '').localeCompare(a.id || '');
}

/**
 * Menghitung rentang tanggal mingguan (Senin - Minggu) dalam format YYYY-MM-DD.
 * Default menggunakan minggu berjalan berdasarkan tanggal lokal WITA.
 */
export function getWeekRangeLocal(refDateStr: string = todayLocalISO()): { startDate: string; endDate: string } {
  const clean = (refDateStr || todayLocalISO()).trim().slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const day = dt.getUTCDay(); // 0 = Minggu, 1 = Senin, ..., 6 = Sabtu
  const diffToMonday = day === 0 ? -6 : 1 - day;
  const monday = new Date(dt.getTime() + diffToMonday * 86400000);
  const sunday = new Date(monday.getTime() + 6 * 86400000);

  const formatUTC = (date: Date) => {
    const yr = date.getUTCFullYear();
    const mo = String(date.getUTCMonth() + 1).padStart(2, '0');
    const da = String(date.getUTCDate()).padStart(2, '0');
    return `${yr}-${mo}-${da}`;
  };

  return {
    startDate: formatUTC(monday),
    endDate: formatUTC(sunday)
  };
}

/**
 * Menghitung rentang tanggal bulanan (hari pertama s.d. hari terakhir bulan) format YYYY-MM-DD.
 * Default menggunakan bulan berjalan berdasarkan tanggal lokal WITA.
 */
export function getMonthRangeLocal(yearMonthStr: string = todayLocalISO().slice(0, 7)): { startDate: string; endDate: string } {
  const clean = (yearMonthStr || todayLocalISO().slice(0, 7)).trim().slice(0, 7);
  const [y, m] = clean.split('-').map(Number);
  const startDate = `${y}-${String(m).padStart(2, '0')}-01`;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const endDate = `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  return { startDate, endDate };
}

/**
 * Format tanggal lokal YYYY-MM-DD ke teks bahasa Indonesia (contoh: "14 Oktober 2026").
 */
export function formatDateLocalIndonesian(dateStr: string): string {
  if (!dateStr) return '—';
  const clean = dateStr.trim().slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const months = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  return `${d} ${months[m - 1]} ${y}`;
}

/**
 * Mengembalikan nama hari dalam bahasa Indonesia dari tanggal YYYY-MM-DD.
 */
export function getDayNameIndonesian(dateStr: string): string {
  if (!dateStr) return '';
  const clean = dateStr.trim().slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  if (!y || !m || !d) return '';
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  return days[dt.getUTCDay()] || '';
}

/**
 * Menormalkan input jam sampling (mendukung pemisah ":" maupun ".", serta jam 1 digit mis. "8:00" / "08.00")
 * menjadi format standar "HH:mm". Mengembalikan `fallback` jika string kosong atau di luar rentang 00:00–23:59.
 */
export function normalizeSampleTimeHHmm(raw?: string, fallback = ''): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return fallback;
  const colonNormalized = trimmed.replace(/\./g, ':');
  const m = colonNormalized.match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallback;
  const hour = Number(m[1]);
  const minute = Number(m[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute) || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return fallback;
  }
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

