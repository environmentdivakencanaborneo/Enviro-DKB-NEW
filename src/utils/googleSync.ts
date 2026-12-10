/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from './firebaseAuth';

const CURRENT_CACHE_VERSION = 3;
const CACHE_TTL_MS = 12 * 60 * 60 * 1000; // 12 jam kedaluwarsa otomatis

// Key sensitif / PII / kredensial yang dilarang disimpan di localStorage
const BLOCKED_CACHE_KEYS = new Set([
  'users',
  'roles',
  'audit_logs',
  'user_profile',
  'tokens',
  'credentials',
  'password',
]);

// Hanya konfigurasi ringan (< a few KB) yang disimpan di localStorage;
// Data koleksi besar mengandalkan Firestore IndexedDB persistence (S-01) dan Map memori per sesi.
const PERSISTED_CONFIG_KEYS = new Set([
  'sync_config',
  'env_thresholds',
  'proper_criteria',
  'guarantee_types',
  'reclamation_criteria',
  'gwp_sets',
  'permission_matrix',
]);

interface VersionedCachePayload<T> {
  version: number;
  uid: string;
  updatedAt: string;
  expiresAt: number;
  data: T;
}

const memoryCache = new Map<string, VersionedCachePayload<unknown>>();
let legacyCollectionCacheCleaned = false;

function purgeLegacyCollectionCachesFromLocalStorage(): void {
  if (legacyCollectionCacheCleaned) return;
  legacyCollectionCacheCleaned = true;
  try {
    if (typeof localStorage === 'undefined') return;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith('dem_cache_')) continue;
      const isSmallConfig = Array.from(PERSISTED_CONFIG_KEYS).some((cfg) => k.endsWith(`_${cfg}`));
      if (!isSmallConfig) {
        localStorage.removeItem(k);
      }
    }
  } catch {
    // Non-fatal in non-browser contexts
  }
}

export function getActiveUserEmail(): string {
  return auth.currentUser?.email || 'anonymous';
}

export function getActiveUserUid(): string | null {
  return auth.currentUser?.uid || null;
}

export function getScopedKey(key: string): string {
  const uid = auth.currentUser?.uid;
  const safeScope = uid
    ? `uid_${uid.replace(/[^a-zA-Z0-9_-]/g, '_')}`
    : 'unauth_none';
  return `dem_cache_v3_${safeScope}_${key}`;
}

/**
 * Membaca data dari cache dengan isolasi UID dan pemeriksaan TTL.
 * Konfigurasi ringan dibaca dari localStorage, sedangkan koleksi operasional dibaca dari cache memori sesi
 * (karena cache offline persisten koleksi dikelola langsung oleh Firestore persistentLocalCache).
 */
export function getOfflineCache<T>(key: string, fallbackValue: T): T {
  try {
    if (BLOCKED_CACHE_KEYS.has(key)) return fallbackValue;
    const activeUid = getActiveUserUid();
    if (!activeUid) return fallbackValue;

    purgeLegacyCollectionCachesFromLocalStorage();
    const scopedKey = getScopedKey(key);

    if (!PERSISTED_CONFIG_KEYS.has(key)) {
      const mem = memoryCache.get(scopedKey) as Partial<VersionedCachePayload<T>> | undefined;
      if (
        mem &&
        mem.version === CURRENT_CACHE_VERSION &&
        mem.uid === activeUid &&
        typeof mem.expiresAt === 'number' &&
        Date.now() <= mem.expiresAt
      ) {
        return mem.data as T;
      }
      memoryCache.delete(scopedKey);
      return fallbackValue;
    }

    if (typeof localStorage === 'undefined') return fallbackValue;
    const cached = localStorage.getItem(scopedKey);
    if (!cached) return fallbackValue;

    const parsed = JSON.parse(cached) as Partial<VersionedCachePayload<T>>;
    if (
      parsed &&
      typeof parsed === 'object' &&
      parsed.version === CURRENT_CACHE_VERSION &&
      parsed.uid === activeUid &&
      typeof parsed.expiresAt === 'number' &&
      Date.now() <= parsed.expiresAt
    ) {
      return parsed.data as T;
    }

    localStorage.removeItem(scopedKey);
  } catch (err) {
    console.warn(`Gagal membaca cache lokal untuk key: ${key}`, err);
  }
  return fallbackValue;
}

/**
 * Menyimpan cache ter-scope UID dengan masa kedaluwarsa TTL.
 * Koleksi besar tidak lagi ditulis ke localStorage untuk mencegah quota overflow.
 */
export function setOfflineCache<T>(key: string, value: T, ttlMs = CACHE_TTL_MS): void {
  try {
    if (BLOCKED_CACHE_KEYS.has(key)) return;
    const activeUid = getActiveUserUid();
    if (!activeUid) return;

    purgeLegacyCollectionCachesFromLocalStorage();
    const scopedKey = getScopedKey(key);
    const now = Date.now();
    const payload: VersionedCachePayload<T> = {
      version: CURRENT_CACHE_VERSION,
      uid: activeUid,
      updatedAt: new Date(now).toISOString(),
      expiresAt: now + ttlMs,
      data: value,
    };

    if (!PERSISTED_CONFIG_KEYS.has(key)) {
      memoryCache.set(scopedKey, payload as VersionedCachePayload<unknown>);
      return;
    }

    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(scopedKey, JSON.stringify(payload));
    }
  } catch (err) {
    console.warn(`Gagal menulis cache lokal untuk key: ${key}`, err);
  }
}

export function clearOfflineCache(key: string): void {
  try {
    const scopedKey = getScopedKey(key);
    memoryCache.delete(scopedKey);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(scopedKey);
    }
  } catch (err) {
    console.warn(`Gagal menghapus cache lokal untuk key: ${key}`, err);
  }
}

/**
 * Menghapus seluruh cache aplikasi dan token sesi (dipanggil saat logout atau perpindahan akun).
 */
export function clearAllUserCaches(): void {
  try {
    memoryCache.clear();
    if (typeof localStorage !== 'undefined') {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (
          k &&
          (k.startsWith('dem_cache_') ||
            k.includes('coal_monitor') ||
            k.includes('coal_pro'))
        ) {
          localStorage.removeItem(k);
        }
      }
    }
    if (typeof sessionStorage !== 'undefined') {
      for (let i = sessionStorage.length - 1; i >= 0; i--) {
        const sk = sessionStorage.key(i);
        if (sk && (sk.startsWith('gat_') || sk.startsWith('dem_'))) {
          sessionStorage.removeItem(sk);
        }
      }
    }
  } catch (err) {
    console.warn('Gagal membersihkan cache lokal pengguna:', err);
  }
}

export async function syncLocalDataToFirestore(): Promise<void> {
  // Sinkronisasi dijalankan langsung melalui listener Firestore.
}

export function saveSyncConfig(config: any): void {
  setOfflineCache('sync_config', config);
}

export function getSyncConfig(): any {
  return getOfflineCache('sync_config', { enabled: true });
}
