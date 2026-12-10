/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { doc, getDoc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore';
import { auth, db, isAppCheckActive } from '../utils/firebaseAuth';
import {
  DEFAULT_FEATURE_FLAGS,
  normalizeFeatureFlags,
  type FeatureFlags,
} from '../../shared/featureFlags';
import { auditService } from './auditService';

export type { FeatureFlags };
export { DEFAULT_FEATURE_FLAGS };

let cachedFlags: FeatureFlags = { ...DEFAULT_FEATURE_FLAGS };
const listeners = new Set<(flags: FeatureFlags) => void>();

function notifyListeners(next: FeatureFlags) {
  cachedFlags = next;
  listeners.forEach((cb) => {
    try {
      cb(next);
    } catch {
      // ignore subscriber failure
    }
  });
}

export function getCachedFeatureFlags(): FeatureFlags {
  return cachedFlags;
}

export function validateFeatureFlagUpdate(
  next: FeatureFlags,
  appCheckReady: boolean = isAppCheckActive()
): void {
  if ((next.serverEvaluation || next.serverEvidence) && !appCheckReady) {
    throw new Error(
      'Tidak dapat mengaktifkan serverEvaluation atau serverEvidence karena Firebase App Check belum aktif. Konfigurasikan recaptchaSiteKey terlebih dahulu agar Cloud Functions callable tidak menolak permintaan.'
    );
  }
}

export async function saveFeatureFlags(
  patch: Partial<FeatureFlags>,
  opts?: { appCheckReady?: boolean }
): Promise<FeatureFlags> {
  const merged = normalizeFeatureFlags({
    ...cachedFlags,
    ...patch,
  });
  validateFeatureFlagUpdate(merged, opts?.appCheckReady);
  const updatedBy = auth.currentUser?.email || 'Admin';
  await setDoc(
    doc(db, 'app_meta', 'feature_flags'),
    {
      ...merged,
      updatedAt: serverTimestamp(),
      updatedBy,
    },
    { merge: true }
  );
  notifyListeners(merged);
  await auditService
    .createLog({
      collection: 'app_meta',
      module: 'role_management',
      recordId: 'feature_flags',
      action: 'update',
      details: `UPDATE_FEATURE_FLAGS: serverEvaluation=${merged.serverEvaluation}, serverEvidence=${merged.serverEvidence}, roleClaims=${merged.roleClaims}`,
      beforeData: { ...cachedFlags },
      afterData: { ...merged },
    })
    .catch(() => {});
  return merged;
}

export async function refreshFeatureFlags(): Promise<FeatureFlags> {
  try {
    const snap = await getDoc(doc(db, 'app_meta', 'feature_flags'));
    const next = snap.exists() ? normalizeFeatureFlags(snap.data()) : { ...DEFAULT_FEATURE_FLAGS };
    notifyListeners(next);
    return next;
  } catch {
    return cachedFlags;
  }
}

export function subscribeFeatureFlags(callback?: (flags: FeatureFlags) => void): () => void {
  if (callback) {
    listeners.add(callback);
    callback(cachedFlags);
  }
  const unsub = onSnapshot(
    doc(db, 'app_meta', 'feature_flags'),
    (snap) => {
      const next = snap.exists() ? normalizeFeatureFlags(snap.data()) : { ...DEFAULT_FEATURE_FLAGS };
      notifyListeners(next);
    },
    () => {
      // Non-fatal: keep defaults
    }
  );
  return () => {
    unsub();
    if (callback) {
      listeners.delete(callback);
    }
  };
}

export function useFeatureFlags(): FeatureFlags {
  const [flags, setFlags] = useState<FeatureFlags>(cachedFlags);
  useEffect(() => {
    const cb = (next: FeatureFlags) => setFlags(next);
    listeners.add(cb);
    setFlags(cachedFlags);
    return () => {
      listeners.delete(cb);
    };
  }, []);
  return flags;
}
