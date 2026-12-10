/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  where,
  type DocumentData,
  type UpdateData,
} from 'firebase/firestore';
import type { ZodError } from 'zod';
import { db, auth } from '../../utils/firebaseAuth';
import {
  EnvironmentalStandard,
  InternalThresholdsConfig,
  StandardMedia,
} from '../../types';
import {
  DEFAULT_INTERNAL_THRESHOLDS,
  resolveActiveStandards,
} from '../../data/regulations';
import { getOfflineCache, setOfflineCache } from '../../utils/googleSync';

export const DEFAULT_HISTORY_MONTHS = 12;

export function get12MonthsCutoffISO(referenceDate: Date = new Date()): string {
  const cutoff = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate()
  );
  cutoff.setFullYear(cutoff.getFullYear() - 1);
  const y = cutoff.getFullYear();
  const m = String(cutoff.getMonth() + 1).padStart(2, '0');
  const d = String(cutoff.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export async function fetchPagedBefore<T>(
  collectionName: string,
  dateField: string,
  beforeDate: string,
  limitCount = 200
): Promise<{ items: T[]; hasMore: boolean }> {
  const q = query(
    collection(db, collectionName),
    where(dateField, '<', beforeDate),
    orderBy(dateField, 'desc'),
    limit(limitCount + 1)
  );
  const snap = await getDocs(q);
  const hasMore = snap.docs.length > limitCount;
  const slice = hasMore ? snap.docs.slice(0, limitCount) : snap.docs;
  const items = slice.map((d) => ({ ...d.data(), id: d.id }) as T);
  return { items, hasMore };
}

let _cachedStandards: EnvironmentalStandard[] = getOfflineCache<EnvironmentalStandard[]>('standards', []);
let _standardsLoadedFromServer = false;
let _cachedThresholds: InternalThresholdsConfig = getOfflineCache<InternalThresholdsConfig>('env_thresholds', {
  ...DEFAULT_INTERNAL_THRESHOLDS,
});

export function getCachedStandardsList(): EnvironmentalStandard[] {
  return _cachedStandards;
}

export function setStandardsCache(docs: EnvironmentalStandard[], fromServer = true): void {
  if (fromServer) _standardsLoadedFromServer = true;
  _cachedStandards = docs;
  setOfflineCache('standards', docs);
}

export function getCachedThresholdsConfig(): InternalThresholdsConfig {
  return _cachedThresholds;
}

export function setThresholdsCache(cfg: InternalThresholdsConfig): void {
  _cachedThresholds = cfg;
  setOfflineCache('env_thresholds', cfg);
}

export async function getEvaluationContext(
  media: StandardMedia,
  opts?: { locationCode?: string; sampleDate?: string; kelasAir?: 'I' | 'II' | 'III' | 'IV' }
) {
  let standards = _cachedStandards;
  if (!_standardsLoadedFromServer || !standards || standards.length === 0) {
    try {
      const snap = await getDocs(collection(db, 'standards'));
      _standardsLoadedFromServer = true;
      standards = snap.docs.map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalStandard);
      _cachedStandards = standards;
      setOfflineCache('standards', standards);
    } catch {
      standards = _cachedStandards || [];
    }
  }

  let thresholds = _cachedThresholds;
  try {
    if (!thresholds || typeof thresholds.warningRatio !== 'number') {
      const thSnap = await getDoc(doc(db, 'app_meta', 'env_thresholds'));
      if (thSnap.exists()) {
        thresholds = { ...DEFAULT_INTERNAL_THRESHOLDS, ...(thSnap.data() as InternalThresholdsConfig) };
        _cachedThresholds = thresholds;
        setOfflineCache('env_thresholds', thresholds);
      }
    }
  } catch {
    // Fallback to default thresholds
  }

  const activeMap = resolveActiveStandards(standards, media, opts);
  const snapshot: Record<string, unknown> = {};
  const idList: string[] = [];
  for (const [k, std] of Object.entries(activeMap)) {
    if (std.id) idList.push(std.id);
    snapshot[k] = {
      id: std.id,
      minLimit: std.minLimit ?? null,
      maxLimit: std.maxLimit ?? null,
      unit: std.unit,
      basisRegulasi: std.basisRegulasi,
      approvalDocNo: std.approvalDocNo ?? null,
      verificationStatus: std.verificationStatus,
      effectiveStatus: std.effectiveStatus ?? null,
      applicable: std.applicable ?? true,
    };
  }
  const standardId = idList.join(',').slice(0, 120) || undefined;
  return {
    standards,
    thresholds,
    standardId,
    standardSnapshot: Object.keys(snapshot).length > 0 ? snapshot : undefined,
  };
}

export function handleValidationError(error: ZodError): never {
  const fieldErrors = error.flatten().fieldErrors;
  const errorMsg = Object.entries(fieldErrors)
    .map(([field, msgs]) => `${field}: ${Array.isArray(msgs) ? msgs.join(', ') : ''}`)
    .join('; ');
  throw new Error(`Validasi gagal - ${errorMsg}`);
}

export const trailCreate = () => ({
  createdBy: auth.currentUser?.email ?? '',
  createdAt: serverTimestamp(),
  updatedBy: auth.currentUser?.email ?? '',
  updatedAt: serverTimestamp(),
});

export const trailUpdate = () => ({
  updatedBy: auth.currentUser?.email ?? '',
  updatedAt: serverTimestamp(),
});

export function stripUndefined<T extends object>(obj: T): Partial<T> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as Partial<T>;
}

export function asUpdateData<T extends object>(obj: T): UpdateData<DocumentData> {
  return stripUndefined(obj) as UpdateData<DocumentData>;
}

export const SERVER_EVAL_OWNED_FIELDS = [
  'status',
  'complianceStatus',
  'evaluationStatus',
  'evaluationReason',
  'standardBasis',
  'standardId',
  'standardSnapshot',
  'serverEvaluatedAt',
  'evaluationHistory',
] as const;

export function stripServerEvalFields<T extends object>(obj: T): Partial<T> {
  const result: Record<string, unknown> = { ...(obj as Record<string, unknown>) };
  for (const key of SERVER_EVAL_OWNED_FIELDS) {
    delete result[key];
  }
  return result as Partial<T>;
}
