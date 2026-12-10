/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { doc, setDoc, serverTimestamp, WriteBatch } from 'firebase/firestore';
import { db, auth } from '../utils/firebaseAuth';
import { logger } from '../utils/logger';
import { triggerToast } from '../utils/errorHandler';
import type { AuditActionType, AuditWriteResult } from '../types';

export interface AuditLogParam {
  collection: string;
  recordId: string;
  action: AuditActionType;
  details: string;
  module?: string;
  beforeData?: object | null;
  afterData?: object | null;
  correctionReason?: string | null;
  actorRole?: string;
  actorName?: string;
}

function sanitizeSnapshot(data?: object | null): Record<string, unknown> | null {
  if (!data || typeof data !== 'object') return null;
  try {
    const clean: Record<string, unknown> = {};
    const entries = Object.entries(data).slice(0, 35);
    for (const [k, v] of entries) {
      if (v === undefined) continue;
      if (typeof v === 'string') {
        clean[k] = v.length > 200 ? `${v.slice(0, 197)}...` : v;
      } else if (typeof v === 'number' || typeof v === 'boolean' || v === null) {
        clean[k] = v;
      } else if (
        typeof v === 'object' &&
        'toDate' in v &&
        typeof (v as { toDate?: unknown }).toDate === 'function'
      ) {
        clean[k] = (v as { toDate: () => Date }).toDate().toISOString();
      } else if (Array.isArray(v)) {
        clean[k] = v.slice(0, 10);
      } else {
        clean[k] = String(v).slice(0, 120);
      }
    }
    return clean;
  } catch {
    return null;
  }
}

let cachedActorRole: string | null = null;
let cachedActorName: string | null = null;

export function setAuditActorContext(role: string | null, name?: string | null): void {
  cachedActorRole = role && role.trim() ? role.trim().slice(0, 60) : null;
  cachedActorName = name && name.trim() ? name.trim().slice(0, 120) : null;
}

export function buildAuditLogPayload(params: AuditLogParam): { logId: string; logData: Record<string, unknown> } | null {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.email) return null;

  const userEmail = currentUser.email;
  const uid = currentUser.uid;
  const logId = `LOG-${crypto.randomUUID()}`;
  const resolvedActorRole =
    typeof params.actorRole === 'string' && params.actorRole.trim()
      ? params.actorRole.trim().slice(0, 60)
      : cachedActorRole;
  const resolvedActorName = (
    params.actorName ||
    cachedActorName ||
    currentUser.displayName ||
    userEmail
  ).slice(0, 120);

  const logData: Record<string, unknown> = {
    id: logId,
    uid,
    timestamp: serverTimestamp(),
    user: userEmail,
    actorName: resolvedActorName,
    actorRole: resolvedActorRole ?? null,
    module: (params.module || params.collection).slice(0, 64),
    collection: params.collection.slice(0, 64),
    recordId: params.recordId.slice(0, 128),
    action: params.action,
    details: params.details.slice(0, 995),
    beforeData: sanitizeSnapshot(params.beforeData),
    afterData: sanitizeSnapshot(params.afterData),
    correctionReason: params.correctionReason ? params.correctionReason.slice(0, 400) : null,
    status: 'SUCCESS',
    source: 'client',
  };

  return { logId, logData };
}

export const auditService = {
  /**
   * Menambahkan penulisan log audit ke WriteBatch yang sama dengan transaksi domain
   * sehingga data & audit trail commit secara atomik.
   */
  addToBatch: (batch: WriteBatch, params: AuditLogParam): string | null => {
    const built = buildAuditLogPayload(params);
    if (!built) {
      logger.warn('Penulisan log audit batch dibatalkan: Tidak ada sesi pengguna aktif.');
      return null;
    }
    batch.set(doc(db, 'audit_logs', built.logId), built.logData);
    return built.logId;
  },

  /**
   * Menulis log audit ke koleksi /audit_logs dengan serverTimestamp().
   * Mengembalikan hasil eksplisit (success/error) agar pemanggil dapat membedakan
   * kegagalan transaksi data dari kegagalan pencatatan jejak audit.
   */
  createLog: async (params: AuditLogParam): Promise<AuditWriteResult> => {
    try {
      const built = buildAuditLogPayload(params);
      if (!built) {
        const msg = 'Penulisan log audit dibatalkan: Tidak ada sesi pengguna aktif.';
        logger.warn(msg);
        return { success: false, error: msg };
      }

      await setDoc(doc(db, 'audit_logs', built.logId), built.logData);
      return { success: true, logId: built.logId };
    } catch (error: unknown) {
      const errMsg = error instanceof Error ? error.message : 'Gagal menulis log audit ke Firestore.';
      logger.error('Gagal menulis log audit:', error);
      triggerToast(`Transaksi data tersimpan, namun PENCATATAN AUDIT GAGAL: ${errMsg}`, 'warning');
      return { success: false, error: errMsg };
    }
  },
};
