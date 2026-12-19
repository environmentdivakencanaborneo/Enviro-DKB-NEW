/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { logger } from './logger';

/**
 * Interface untuk struktur data notifikasi sistem (Toast)
 */
export interface ToastPayload {
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}

export interface AuthRoleDiagnostics {
  uid: string | null;
  email: string | null;
  emailVerified: boolean;
  rawRolesLevel: string | null;
  rawUsersRole: string | null;
  effectiveRole: string;
}

export interface ErrorHandlerContext {
  module?: string;
  email?: string | null;
  effectiveRole?: string | null;
}

let currentAuthRoleDiagnostics: AuthRoleDiagnostics = {
  uid: null,
  email: null,
  emailVerified: false,
  rawRolesLevel: null,
  rawUsersRole: null,
  effectiveRole: 'Viewer',
};

export function setAuthRoleDiagnostics(diag: AuthRoleDiagnostics): void {
  currentAuthRoleDiagnostics = { ...diag };
}

export function clearAuthRoleDiagnostics(): void {
  currentAuthRoleDiagnostics = {
    uid: null,
    email: null,
    emailVerified: false,
    rawRolesLevel: null,
    rawUsersRole: null,
    effectiveRole: 'Viewer',
  };
}

export function getAuthRoleDiagnostics(): AuthRoleDiagnostics {
  return { ...currentAuthRoleDiagnostics };
}

/**
 * Memicu event kustom untuk menampilkan toast notification secara global di aplikasi
 */
export function triggerToast(message: string, type: 'success' | 'error' | 'warning' | 'info' = 'error') {
  if (typeof window === 'undefined') return;
  const event = new CustomEvent('coal_monitor_toast', {
    detail: { message, type }
  });
  window.dispatchEvent(event);
}

/**
 * Helper global untuk memetakan error teknis (Firebase, Firestore, Zod-Validasi, Jaringan)
 * ke pesan ramah pengguna (user-friendly) yang dapat ditindaklanjuti dalam Bahasa Indonesia.
 */
export function handleGlobalError(
  error: unknown,
  contextDesc?: string,
  extra?: ErrorHandlerContext
): string {
  const errMsg = error instanceof Error ? error.message : String(error ?? '');
  const errCode = (error && typeof error === 'object' && 'code' in error)
    ? String((error as { code?: unknown }).code ?? '')
    : '';

  const isPermissionDenied =
    errCode === 'permission-denied' ||
    errCode === 'permission_denied' ||
    errMsg.includes('Missing or insufficient permissions') ||
    errMsg.includes('permission-denied') ||
    errMsg.includes('permission_denied') ||
    errMsg.includes('insufficient permissions');

  const diag = getAuthRoleDiagnostics();
  const moduleName = extra?.module || contextDesc || 'Operasi Data';
  const accountEmail = extra?.email || diag.email || '(tidak diketahui)';
  const clientRole = extra?.effectiveRole || diag.effectiveRole || 'Viewer';

  if (isPermissionDenied) {
    logger.error('[Permission Denied Diagnostics]', {
      module: moduleName,
      uid: diag.uid,
      email: accountEmail,
      emailVerified: diag.emailVerified,
      rawRolesLevel: diag.rawRolesLevel,
      rawUsersRole: diag.rawUsersRole,
      clientEffectiveRole: clientRole,
      code: errCode || 'permission-denied',
    });
  } else {
    logger.error(`[Global Error Handler] Modul: ${moduleName}`, errMsg);
  }

  let userFriendlyMsg = 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.';

  if (isPermissionDenied) {
    userFriendlyMsg =
      `Akses ditolak pada modul ${moduleName}. Akun: ${accountEmail} ` +
      `(peran efektif klien: ${clientRole}). ` +
      `Minta Admin memeriksa roles/{email}.level.`;
  } else if (error instanceof Error) {
    const msg = error.message;

    // 2. Masalah Jaringan / Offline Mode
    if (
      msg.includes('offline') ||
      msg.includes('unavailable') ||
      msg.includes('network-request-failed') ||
      msg.includes('Failed to fetch')
    ) {
      userFriendlyMsg = 'Data gagal disimpan/diambil. Periksa koneksi internet Anda.';
    }
    // 3. Batas Quota Firebase Exceeded
    else if (
      msg.includes('quota') ||
      msg.includes('Quota exceeded') ||
      msg.includes('RESOURCE_EXHAUSTED')
    ) {
      userFriendlyMsg = 'Batas kuota baca/tulis harian database terlampaui. Hubungi administrator proyek.';
    }
    // 4. Validasi Zod Gagal
    else if (msg.includes('Validasi gagal')) {
      userFriendlyMsg = msg;
    }
    // 5. Pengecekan Error Firebase Auth spesifik
    else if (msg.includes('auth/popup-closed-by-user')) {
      userFriendlyMsg = 'Masuk dibatalkan. Pop-up autentikasi ditutup sebelum selesai.';
    } else if (msg.includes('auth/cannot-show-popup-request')) {
      userFriendlyMsg = 'Gagal menampilkan jendela login Google. Mohon periksa pemblokir pop-up browser Anda.';
    }
    // 6. Fallback dengan konteks operasi
    else if (contextDesc) {
      userFriendlyMsg = `${contextDesc} gagal diproses. ${msg}`;
    } else {
      userFriendlyMsg = msg;
    }
  } else if (typeof error === 'string') {
    userFriendlyMsg = error;
  }

  // Picu notifikasi visual kepada user
  triggerToast(userFriendlyMsg, 'error');

  return userFriendlyMsg;
}

