/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../../utils/firebaseAuth';
import {
  EnvironmentalStandard,
  GhgGwpSetsMaster,
  GuaranteeTypesMaster,
  InternalThresholdsConfig,
  PermissionMatrixMap,
  ProperCriteriaMaster,
  ReclamationCriteriaMaster,
} from '../../types';
import {
  EnvironmentalStandardSchema,
  GhgGwpSetsMasterSchema,
  InternalThresholdsSchema,
  ProperCriteriaMasterSchema,
  ReclamationCriteriaMasterSchema,
} from '../../utils/validation';
import {
  DEFAULT_INTERNAL_THRESHOLDS,
  DEFAULT_PROPER_CRITERIA,
  INITIAL_STANDARDS_SEED,
} from '../../data/regulations';
import { auditService } from '../auditService';
import { getOfflineCache, setOfflineCache } from '../../utils/googleSync';
import {
  asUpdateData,
  getCachedStandardsList,
  handleValidationError,
  setStandardsCache,
  setThresholdsCache,
  stripUndefined,
  trailCreate,
  trailUpdate,
} from './common';

export const DEFAULT_GUARANTEE_TYPES: GuaranteeTypesMaster = {
  id: 'guarantee_types',
  types: ['Bank Guarantee', 'Time Deposit', 'Environmental Bond'],
  notes: 'Daftar jenis instrumen jaminan reklamasi dan pascatambang PT DKB.',
};

export const DEFAULT_RECLAMATION_CRITERIA: ReclamationCriteriaMaster = {
  id: 'reclamation_criteria',
  regulationBasis: 'Isi sesuai lampiran Kepmen ESDM yang berlaku setelah verifikasi',
  criteria: [],
};

export const DEFAULT_GWP_SETS: GhgGwpSetsMaster = {
  id: 'gwp_sets',
  sets: [
    {
      id: 'IPCC_AR5',
      label: 'IPCC AR5 (Verifikasi Sumber Resmi)',
      co2Gwp: null,
      ch4Gwp: null,
      n2oGwp: null,
      referenceSource: 'IPCC Fifth Assessment Report (AR5) — isi nilai setelah verifikasi',
      verificationStatus: 'Perlu verifikasi',
    },
    {
      id: 'IPCC_AR6',
      label: 'IPCC AR6 (Verifikasi Sumber Resmi)',
      co2Gwp: null,
      ch4Gwp: null,
      n2oGwp: null,
      referenceSource: 'IPCC Sixth Assessment Report (AR6) — isi nilai setelah verifikasi',
      verificationStatus: 'Perlu verifikasi',
    },
    {
      id: 'CUSTOM',
      label: 'Kustom / Ketetapan Nasional',
      co2Gwp: null,
      ch4Gwp: null,
      n2oGwp: null,
      referenceSource: 'Diisi sesuai rujukan resmi KLH/BPLH atau SRN PPI setelah verifikasi',
      verificationStatus: 'Perlu verifikasi',
    },
  ],
};

export const standardsService = {
  subscribe: (callback: (data: EnvironmentalStandard[]) => void) => {
    const cached = getOfflineCache<EnvironmentalStandard[]>('standards', []);
    if (cached.length > 0) {
      setStandardsCache(cached, false);
      callback(cached);
    }
    const q = query(collection(db, 'standards'), orderBy('media', 'asc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalStandard);
        setStandardsCache(docs, true);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'standards');
      }
    );
  },

  seedDefaults: async (): Promise<{ inserted: number; skipped: number }> => {
    const snap = await getDocs(collection(db, 'standards'));
    const existingIds = new Set(snap.docs.map((d) => d.id));
    let inserted = 0;
    let skipped = 0;
    const batch = writeBatch(db);

    for (const item of INITIAL_STANDARDS_SEED) {
      if (existingIds.has(item.id)) {
        skipped += 1;
        continue;
      }
      const parseResult = EnvironmentalStandardSchema.safeParse(item);
      if (!parseResult.success) {
        handleValidationError(parseResult.error);
      }
      batch.set(doc(db, 'standards', item.id), stripUndefined({ ...item, ...trailCreate() }));
      inserted += 1;
    }

    if (inserted > 0) {
      auditService.addToBatch(batch, {
        collection: 'standards',
        module: 'standards_master',
        recordId: 'seed-defaults',
        action: 'insert',
        details: `Inisialisasi ${inserted} baku mutu standar (${skipped} sudah ada)`,
      });
      await batch.commit();
    }
    return { inserted, skipped };
  },

  add: async (item: Omit<EnvironmentalStandard, 'id'> & { id?: string }): Promise<EnvironmentalStandard> => {
    const id = item.id?.trim() || `STD-${item.media.toUpperCase().slice(0, 3)}-${crypto.randomUUID().slice(0, 8)}`;
    const newItem: EnvironmentalStandard = { ...item, id };
    const parseResult = EnvironmentalStandardSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'standards', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'standards',
      module: 'standards_master',
      recordId: id,
      action: 'insert',
      details: `Menambah baku mutu ${newItem.media} (${newItem.parameterLabel}) — ${newItem.basisRegulasi}`,
      afterData: newItem,
    });
    await batch.commit();
    setStandardsCache([newItem, ...getCachedStandardsList().filter((s) => s.id !== id)], false);
    return newItem;
  },

  update: async (id: string, item: Partial<EnvironmentalStandard>, revisionReason?: string): Promise<void> => {
    const docRef = doc(db, 'standards', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data baku mutu tidak ditemukan di server.');
    const oldData = snap.data() as EnvironmentalStandard;
    const prevHistory = Array.isArray(oldData.revisionHistory) ? oldData.revisionHistory : [];
    const nextRevisionEntry = {
      revision: prevHistory.length + 1,
      revisedAt: new Date().toISOString(),
      revisedBy: auth.currentUser?.email || 'system',
      reason: revisionReason?.trim() || item.notes?.trim() || 'Pembaruan master baku mutu',
      previousSnapshot: {
        minLimit: oldData.minLimit ?? null,
        maxLimit: oldData.maxLimit ?? null,
        unit: oldData.unit,
        basisRegulasi: oldData.basisRegulasi,
        effectiveFrom: oldData.effectiveFrom ?? null,
        effectiveTo: oldData.effectiveTo ?? null,
        verificationStatus: oldData.verificationStatus,
        effectiveStatus: oldData.effectiveStatus ?? null,
        isActive: oldData.isActive,
      },
    };
    const updatedItem: EnvironmentalStandard = {
      ...oldData,
      ...item,
      id,
      revisionHistory: [...prevHistory, nextRevisionEntry],
    };
    const parseResult = EnvironmentalStandardSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'standards',
      module: 'standards_master',
      recordId: id,
      action: 'update',
      details: `Memperbarui baku mutu ${updatedItem.parameterLabel} (${updatedItem.media}, status: ${updatedItem.verificationStatus})`,
      beforeData: oldData,
      afterData: updatedItem,
      correctionReason: revisionReason || null,
    });
    await batch.commit();
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'standards', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data baku mutu tidak ditemukan di server.');
    const oldData = snap.data() as EnvironmentalStandard;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'standards',
      module: 'standards_master',
      recordId: id,
      action: 'delete',
      details: `Menghapus baku mutu ${oldData.parameterLabel || id} (${oldData.media || '-'})`,
      beforeData: oldData,
    });
    await batch.commit();
  },
};

export const internalThresholdsService = {
  subscribe: (callback: (config: InternalThresholdsConfig) => void) => {
    const cached = getOfflineCache<InternalThresholdsConfig>('env_thresholds', { ...DEFAULT_INTERNAL_THRESHOLDS });
    setThresholdsCache(cached);
    callback(cached);

    return onSnapshot(
      doc(db, 'app_meta', 'env_thresholds'),
      (snap) => {
        const merged: InternalThresholdsConfig = snap.exists()
          ? { ...DEFAULT_INTERNAL_THRESHOLDS, ...(snap.data() as InternalThresholdsConfig), id: 'env_thresholds' }
          : { ...DEFAULT_INTERNAL_THRESHOLDS };
        setThresholdsCache(merged);
        callback(merged);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'app_meta');
      }
    );
  },

  save: async (config: Omit<InternalThresholdsConfig, 'id'>): Promise<InternalThresholdsConfig> => {
    const payload: InternalThresholdsConfig = {
      ...DEFAULT_INTERNAL_THRESHOLDS,
      ...config,
      id: 'env_thresholds',
    };
    const parseResult = InternalThresholdsSchema.safeParse(payload);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'app_meta', 'env_thresholds'), stripUndefined({ ...payload, ...trailUpdate() }), { merge: true });
    auditService.addToBatch(batch, {
      collection: 'app_meta',
      recordId: 'env_thresholds',
      action: 'update',
      details: `Memperbarui ambang internal (warningRatio=${payload.warningRatio}, phMargin=${payload.phMargin}, targetSampah=${payload.solidWasteTargetPct}%)`,
    });
    await batch.commit();

    setThresholdsCache(payload);
    return payload;
  },
};

export const properCriteriaService = {
  subscribe: (callback: (master: ProperCriteriaMaster) => void) => {
    const cached = getOfflineCache<ProperCriteriaMaster>('proper_criteria', { ...DEFAULT_PROPER_CRITERIA });
    callback(cached);

    return onSnapshot(
      doc(db, 'app_meta', 'proper_criteria'),
      (snap) => {
        const merged: ProperCriteriaMaster = snap.exists()
          ? { ...DEFAULT_PROPER_CRITERIA, ...(snap.data() as ProperCriteriaMaster), id: 'proper_criteria' }
          : { ...DEFAULT_PROPER_CRITERIA };
        setOfflineCache('proper_criteria', merged);
        callback(merged);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'app_meta');
      }
    );
  },

  save: async (master: Omit<ProperCriteriaMaster, 'id'>): Promise<ProperCriteriaMaster> => {
    const payload: ProperCriteriaMaster = {
      ...DEFAULT_PROPER_CRITERIA,
      ...master,
      id: 'proper_criteria',
    };
    const parseResult = ProperCriteriaMasterSchema.safeParse(payload);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'app_meta', 'proper_criteria'), stripUndefined({ ...payload, ...trailUpdate() }), { merge: true });
    auditService.addToBatch(batch, {
      collection: 'app_meta',
      recordId: 'proper_criteria',
      action: 'update',
      details: `Memperbarui master kriteria PROPER (${payload.criteria.length} kriteria)`,
    });
    await batch.commit();

    setOfflineCache('proper_criteria', payload);
    return payload;
  },
};

export const guaranteeTypesService = {
  subscribe: (callback: (master: GuaranteeTypesMaster) => void) => {
    const cached = getOfflineCache<GuaranteeTypesMaster>('guarantee_types', { ...DEFAULT_GUARANTEE_TYPES });
    callback(cached);

    return onSnapshot(
      doc(db, 'app_meta', 'guarantee_types'),
      (snap) => {
        const data = snap.exists() ? (snap.data() as Partial<GuaranteeTypesMaster>) : {};
        const merged: GuaranteeTypesMaster = {
          id: 'guarantee_types',
          types:
            Array.isArray(data.types) && data.types.length > 0
              ? Array.from(new Set(data.types.map((t) => String(t).trim()).filter(Boolean)))
              : [...DEFAULT_GUARANTEE_TYPES.types],
          notes: data.notes ?? DEFAULT_GUARANTEE_TYPES.notes,
          updatedAt: data.updatedAt,
          updatedBy: data.updatedBy,
        };
        setOfflineCache('guarantee_types', merged);
        callback(merged);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'app_meta');
      }
    );
  },

  save: async (master: Omit<GuaranteeTypesMaster, 'id'>): Promise<GuaranteeTypesMaster> => {
    const cleanTypes = Array.from(new Set((master.types || []).map((t) => t.trim()).filter(Boolean)));
    if (cleanTypes.length === 0) {
      throw new Error('Minimal satu tipe jaminan harus tersedia.');
    }
    const payload: GuaranteeTypesMaster = {
      id: 'guarantee_types',
      types: cleanTypes,
      notes: master.notes?.trim() || undefined,
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'app_meta', 'guarantee_types'), stripUndefined({ ...payload, ...trailUpdate() }), { merge: true });
    auditService.addToBatch(batch, {
      collection: 'app_meta',
      module: 'reclamation_guarantee',
      recordId: 'guarantee_types',
      action: 'update',
      details: `Memperbarui master tipe jaminan (${cleanTypes.join(', ')})`,
    });
    await batch.commit();
    setOfflineCache('guarantee_types', payload);
    return payload;
  },
};

export const reclamationCriteriaService = {
  subscribe: (callback: (master: ReclamationCriteriaMaster) => void) => {
    const cached = getOfflineCache<ReclamationCriteriaMaster>('reclamation_criteria', {
      ...DEFAULT_RECLAMATION_CRITERIA,
    });
    callback(cached);

    return onSnapshot(
      doc(db, 'app_meta', 'reclamation_criteria'),
      (snap) => {
        const merged: ReclamationCriteriaMaster = snap.exists()
          ? {
              ...DEFAULT_RECLAMATION_CRITERIA,
              ...(snap.data() as ReclamationCriteriaMaster),
              id: 'reclamation_criteria',
            }
          : { ...DEFAULT_RECLAMATION_CRITERIA };
        setOfflineCache('reclamation_criteria', merged);
        callback(merged);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'app_meta');
      }
    );
  },

  save: async (master: Omit<ReclamationCriteriaMaster, 'id'>): Promise<ReclamationCriteriaMaster> => {
    const payload: ReclamationCriteriaMaster = {
      ...DEFAULT_RECLAMATION_CRITERIA,
      ...master,
      id: 'reclamation_criteria',
    };
    const parseResult = ReclamationCriteriaMasterSchema.safeParse(payload);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'app_meta', 'reclamation_criteria'), stripUndefined({ ...payload, ...trailUpdate() }), { merge: true });
    auditService.addToBatch(batch, {
      collection: 'app_meta',
      module: 'reclamation',
      recordId: 'reclamation_criteria',
      action: 'update',
      details: `Memperbarui master kriteria keberhasilan reklamasi (${payload.criteria.length} kriteria)`,
    });
    await batch.commit();

    setOfflineCache('reclamation_criteria', payload);
    return payload;
  },
};

export const gwpSetsService = {
  subscribe: (callback: (master: GhgGwpSetsMaster) => void) => {
    const cached = getOfflineCache<GhgGwpSetsMaster>('gwp_sets', { ...DEFAULT_GWP_SETS });
    callback(cached);

    return onSnapshot(
      doc(db, 'app_meta', 'gwp_sets'),
      (snap) => {
        const merged: GhgGwpSetsMaster = snap.exists()
          ? { ...DEFAULT_GWP_SETS, ...(snap.data() as GhgGwpSetsMaster), id: 'gwp_sets' }
          : { ...DEFAULT_GWP_SETS };
        setOfflineCache('gwp_sets', merged);
        callback(merged);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'app_meta');
      }
    );
  },

  save: async (master: Omit<GhgGwpSetsMaster, 'id'>): Promise<GhgGwpSetsMaster> => {
    const payload: GhgGwpSetsMaster = {
      ...DEFAULT_GWP_SETS,
      ...master,
      id: 'gwp_sets',
    };
    const parseResult = GhgGwpSetsMasterSchema.safeParse(payload);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'app_meta', 'gwp_sets'), stripUndefined({ ...payload, ...trailUpdate() }), { merge: true });
    auditService.addToBatch(batch, {
      collection: 'app_meta',
      module: 'ghg_inventory',
      recordId: 'gwp_sets',
      action: 'update',
      details: `Memperbarui master GWP GRK (${payload.sets.map((s) => `${s.id}:${s.verificationStatus}`).join(', ')})`,
    });
    await batch.commit();

    setOfflineCache('gwp_sets', payload);
    return payload;
  },
};

export const permissionMatrixService = {
  subscribe: (callback: (matrix: PermissionMatrixMap | null) => void) => {
    const cached = getOfflineCache<PermissionMatrixMap | null>('permission_matrix', null);
    if (cached) callback(cached);

    return onSnapshot(
      doc(db, 'app_meta', 'permission_matrix'),
      (snap) => {
        if (!snap.exists()) {
          setOfflineCache('permission_matrix', null);
          callback(null);
          return;
        }
        const data = snap.data() as { matrix?: PermissionMatrixMap };
        const matrix = data?.matrix && typeof data.matrix === 'object' ? data.matrix : null;
        setOfflineCache('permission_matrix', matrix);
        callback(matrix);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'app_meta');
      }
    );
  },

  save: async (matrix: PermissionMatrixMap): Promise<PermissionMatrixMap> => {
    const batch = writeBatch(db);
    batch.set(
      doc(db, 'app_meta', 'permission_matrix'),
      stripUndefined({
        id: 'permission_matrix',
        matrix,
        ...trailUpdate(),
      }),
      { merge: true }
    );
    auditService.addToBatch(batch, {
      collection: 'app_meta',
      module: 'admin_management',
      recordId: 'permission_matrix',
      action: 'update',
      details: 'Memperbarui matriks visibilitas modul app_meta/permission_matrix (mode pembatasan saja)',
    });
    await batch.commit();
    setOfflineCache('permission_matrix', matrix);
    return matrix;
  },

  reset: async (): Promise<void> => {
    const docRef = doc(db, 'app_meta', 'permission_matrix');
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      await deleteDoc(docRef);
    }
    setOfflineCache('permission_matrix', null);
  },
};
