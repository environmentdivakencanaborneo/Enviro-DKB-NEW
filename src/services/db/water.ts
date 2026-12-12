/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  auth,
  db,
  functions,
  handleFirestoreError,
  OperationType,
} from '../../utils/firebaseAuth';
import {
  AmdTreatmentData,
  DomesticWastewaterData,
  EvaluationHistoryEntry,
  RainfallData,
  SurfaceWaterData,
  WastewaterData,
  WastewaterPhoto,
} from '../../types';
import {
  AmdTreatmentSchema,
  DomesticWastewaterSchema,
  RainfallSchema,
  SurfaceWaterSchema,
  WastewaterSchema,
} from '../../utils/validation';
import { auditService } from '../auditService';
import { getCachedFeatureFlags } from '../featureFlagService';
import { evaluateSampleCompliance, ReEvaluationPreviewItem } from '../../utils/waterQualityEval';
import { getOfflineCache, setOfflineCache } from '../../utils/googleSync';
import {
  asUpdateData,
  fetchPagedBefore,
  get12MonthsCutoffISO,
  getEvaluationContext,
  handleValidationError,
  stripServerEvalFields,
  stripUndefined,
  trailCreate,
  trailUpdate,
} from './common';
import {
  deleteSamplingPhotoAssets,
  PhotoUploadInput,
  uploadSamplingPhotoToStorage,
  waterQualityPhotoService,
} from './photos';
import { notificationService } from './compliance';

export const waterQualityService = {
  subscribe: (callback: (data: WastewaterData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<WastewaterData[]>('wastewater', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'wastewater'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as WastewaterData);
        setOfflineCache('wastewater', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'wastewater');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<WastewaterData>('wastewater', 'date', beforeDate, limitCount),

  getPhoto: waterQualityPhotoService.getPhoto,

  add: async (
    item: Omit<WastewaterData, 'id' | 'status'>,
    photo?: PhotoUploadInput | null
  ): Promise<WastewaterData> => {
    const normalizeSampleTime = (raw?: string): string => {
      const t = (raw || '08:00').trim();
      const m = t.match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return t;
      return `${m[1].padStart(2, '0')}:${m[2]}`;
    };
    const normalizedTime = normalizeSampleTime(item.sampleTime);

    if ((item.monitoringType || 'Harian') === 'Harian' && item.locationCode) {
      const dupQuery = query(
        collection(db, 'wastewater'),
        where('date', '==', item.date)
      );
      const dupSnap = await getDocs(dupQuery);
      const hasDup = dupSnap.docs.some((d) => {
        const data = d.data() as Partial<WastewaterData>;
        return (
          (data.monitoringType ?? 'Harian') === 'Harian' &&
          data.locationCode === item.locationCode &&
          normalizeSampleTime(data.sampleTime) === normalizedTime
        );
      });
      if (hasDup) {
        throw new Error(
          `Data harian titik ${item.locationCode} tanggal ${item.date} jam ${normalizedTime} sudah ada. Ubah jam sampling atau edit data yang ada.`
        );
      }
    }

    const evalCtx = await getEvaluationContext('air_limbah', {
      locationCode: item.locationCode,
      sampleDate: item.date,
    });
    const evalRes = evaluateSampleCompliance('air_limbah', item as Record<string, unknown>, {
      standards: evalCtx.standards,
      thresholds: evalCtx.thresholds,
      locationCode: item.locationCode,
      sampleDate: item.date,
      unitMap: item.unitMap,
    });
    const status = evalRes.legacyStatus;
    const id = `WW-${crypto.randomUUID()}`;
    const hasPhotoInput = Boolean(photo && (photo.blob || photo.dataUrl || photo.downloadUrl));

    let uploadedPhotoDoc: WastewaterPhoto | null = null;
    if (hasPhotoInput && photo) {
      uploadedPhotoDoc = await uploadSamplingPhotoToStorage(
        id,
        {
          ...photo,
          takenAt: photo.takenAt || `${item.date} ${normalizedTime}`,
        },
        item.officer
      );
    }

    const hasPhoto = Boolean(uploadedPhotoDoc);
    const serverEvalActive = getCachedFeatureFlags().serverEvaluation;
    const sanitizedBase = {
      ...item,
      location: (item.location || '').trim().slice(0, 150),
      officer: (item.officer || '').trim().slice(0, 100),
      wastewaterSource: item.wastewaterSource ? item.wastewaterSource.trim().slice(0, 150) : undefined,
      sampleTime: item.sampleTime ? normalizedTime : undefined,
    };
    const newItem: WastewaterData = serverEvalActive
      ? {
          ...sanitizedBase,
          id,
          hasPhoto,
        }
      : {
          ...sanitizedBase,
          id,
          status,
          evaluationStatus: evalRes.overall,
          evaluationReason: evalRes.evaluationReason ? evalRes.evaluationReason.slice(0, 1000) : undefined,
          standardBasis: evalRes.standardsBasis ? evalRes.standardsBasis.slice(0, 400) : undefined,
          hasPhoto,
          standardId: evalCtx.standardId ? evalCtx.standardId.slice(0, 128) : undefined,
          standardSnapshot: evalCtx.standardSnapshot,
        };

    const parseResult = WastewaterSchema.safeParse(newItem);
    if (!parseResult.success) {
      if (uploadedPhotoDoc) {
        await deleteSamplingPhotoAssets(id);
      }
      handleValidationError(parseResult.error);
    }

    const writePayload = serverEvalActive
      ? stripUndefined(stripServerEvalFields({ ...newItem, ...trailCreate() }))
      : stripUndefined({ ...newItem, ...trailCreate() });

    const batch = writeBatch(db);
    batch.set(doc(db, 'wastewater', id), writePayload);

    if (uploadedPhotoDoc) {
      batch.set(doc(db, 'wastewater_photos', id), uploadedPhotoDoc);
    }

    auditService.addToBatch(batch, {
      collection: 'wastewater',
      module: 'monitoring',
      recordId: id,
      action: 'insert',
      details: serverEvalActive
        ? `Menambah data kualitas air limbah di lokasi ${item.location} (${item.locationCode || 'N/A'}) — Menunggu evaluasi server${hasPhoto ? ' + Foto Evidence' : ''}`
        : `Menambah data kualitas air limbah di lokasi ${item.location} (${item.locationCode || 'N/A'}) dengan kesimpulan ${evalRes.overall}${hasPhoto ? ' + Foto Evidence' : ''}`,
      afterData: newItem,
    });

    try {
      await batch.commit();
    } catch (err) {
      if (uploadedPhotoDoc) {
        await deleteSamplingPhotoAssets(id);
      }
      throw err;
    }

    try {
      if (status === 'Exceeded') {
        await notificationService.add({
          type: 'Critical',
          category: 'Wastewater',
          title: 'Baku Mutu Terlampaui!',
          message: `Pengujian di ${item.location} melampaui batas regulasi (${evalRes.failedParams.join(', ')}): pH: ${item.ph ?? '-'}, TSS: ${item.tss ?? '-'} mg/L. Segera lakukan tindakan pengendalian.`,
        });
      } else if (status === 'Warning') {
        await notificationService.add({
          type: 'Warning',
          category: 'Wastewater',
          title: 'Mendekati Baku Mutu',
          message: `Pengujian di ${item.location} mendekati parameter kritis (${evalRes.warningParams.join(', ')}): pH: ${item.ph ?? '-'}, TSS: ${item.tss ?? '-'} mg/L.`,
        });
      }
    } catch {
      // non-fatal alert
    }

    return newItem;
  },

  delete: async (id: string, reason?: string): Promise<void> => {
    const docRef = doc(db, 'wastewater', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as WastewaterData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'wastewater',
      module: 'monitoring',
      recordId: id,
      action: 'delete',
      details: `Menghapus kualitas air limbah di lokasi ${oldData.location || '-'}, tgl: ${oldData.date || '-'}, pH: ${oldData.ph ?? '-'}, TSS: ${oldData.tss ?? '-'}`,
      beforeData: oldData,
      correctionReason: reason || null,
    });
    await batch.commit();

    await deleteSamplingPhotoAssets(id);

    const docs = getOfflineCache<WastewaterData[]>('wastewater', []);
    const updated = docs.filter((x) => x.id !== id);
    setOfflineCache('wastewater', updated);
  },

  update: async (
    id: string,
    item: Partial<WastewaterData>,
    photo?: PhotoUploadInput | null
  ): Promise<void> => {
    const docRef = doc(db, 'wastewater', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan');
    const oldData = snap.data() as WastewaterData;

    const normalizeSampleTime = (raw?: string): string => {
      const t = (raw || '08:00').trim();
      const m = t.match(/^(\d{1,2}):(\d{2})$/);
      if (!m) return t;
      return `${m[1].padStart(2, '0')}:${m[2]}`;
    };

    const targetDate = item.date ?? oldData.date;
    const targetLocCode = item.locationCode ?? oldData.locationCode;
    const targetType = item.monitoringType ?? oldData.monitoringType ?? 'Harian';
    const targetTime = normalizeSampleTime(item.sampleTime ?? oldData.sampleTime);

    if (targetType === 'Harian' && targetLocCode) {
      const dupQuery = query(
        collection(db, 'wastewater'),
        where('date', '==', targetDate)
      );
      const dupSnap = await getDocs(dupQuery);
      const otherDups = dupSnap.docs.filter((d) => {
        if (d.id === id) return false;
        const data = d.data() as Partial<WastewaterData>;
        return (
          (data.monitoringType ?? 'Harian') === 'Harian' &&
          data.locationCode === targetLocCode &&
          normalizeSampleTime(data.sampleTime) === targetTime
        );
      });
      if (otherDups.length > 0) {
        throw new Error(
          `Data harian titik ${targetLocCode} tanggal ${targetDate} jam ${targetTime} sudah ada. Ubah jam sampling atau edit data yang ada.`
        );
      }
    }

    const batch = writeBatch(db);
    let hasPhoto = oldData.hasPhoto ?? false;
    let shouldDeletePhoto = false;
    if (photo !== undefined) {
      if (photo === null) {
        shouldDeletePhoto = true;
        hasPhoto = false;
      } else if (photo.blob || photo.dataUrl || photo.downloadUrl) {
        const photoDoc = await uploadSamplingPhotoToStorage(
          id,
          {
            ...photo,
            takenAt: photo.takenAt || `${targetDate} ${targetTime}`,
          },
          item.officer || oldData.officer
        );
        batch.set(doc(db, 'wastewater_photos', id), photoDoc);
        hasPhoto = true;
      }
    }

    const mergedRaw = { ...oldData, ...item, id, hasPhoto };
    const merged = {
      ...mergedRaw,
      location: (mergedRaw.location || '').trim().slice(0, 150),
      officer: (mergedRaw.officer || '').trim().slice(0, 100),
      wastewaterSource: mergedRaw.wastewaterSource ? mergedRaw.wastewaterSource.trim().slice(0, 150) : undefined,
      sampleTime: mergedRaw.sampleTime ? targetTime : undefined,
    };
    const evalCtx = await getEvaluationContext('air_limbah', {
      locationCode: merged.locationCode,
      sampleDate: merged.date,
    });
    const evalRes = evaluateSampleCompliance('air_limbah', merged as Record<string, unknown>, {
      standards: evalCtx.standards,
      thresholds: evalCtx.thresholds,
      locationCode: merged.locationCode,
      sampleDate: merged.date,
      unitMap: merged.unitMap,
    });
    const serverEvalActive = getCachedFeatureFlags().serverEvaluation;
    const updatedItem: WastewaterData = serverEvalActive
      ? { ...merged }
      : {
          ...merged,
          status: evalRes.legacyStatus,
          evaluationStatus: evalRes.overall,
          evaluationReason: evalRes.evaluationReason ? evalRes.evaluationReason.slice(0, 1000) : undefined,
          standardBasis: evalRes.standardsBasis ? evalRes.standardsBasis.slice(0, 400) : undefined,
          standardId: evalCtx.standardId ? evalCtx.standardId.slice(0, 128) : undefined,
          standardSnapshot: evalCtx.standardSnapshot,
        };

    const parseResult = WastewaterSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    batch.update(docRef, asUpdateData(
      serverEvalActive
        ? stripServerEvalFields({ ...updatedItem, ...trailUpdate() })
        : { ...updatedItem, ...trailUpdate() }
    ));
    auditService.addToBatch(batch, {
      collection: 'wastewater',
      module: 'monitoring',
      recordId: id,
      action: 'update',
      details: serverEvalActive
        ? `Mengubah data kualitas air limbah di lokasi ${updatedItem.location} (Evaluasi ulang server)`
        : `Mengubah data kualitas air limbah di lokasi ${updatedItem.location} (${evalRes.overall})`,
      beforeData: oldData,
      afterData: serverEvalActive ? stripServerEvalFields(updatedItem) : updatedItem,
      correctionReason: item.correctionReason || null,
    });
    await batch.commit();

    if (shouldDeletePhoto) {
      await deleteSamplingPhotoAssets(id);
    }

    const docs = getOfflineCache<WastewaterData[]>('wastewater', []);
    const updatedDocs = docs.map((x) => (x.id === id ? updatedItem : x));
    setOfflineCache('wastewater', updatedDocs);
  },
};

export const surfaceWaterService = {
  subscribe: (callback: (data: SurfaceWaterData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<SurfaceWaterData[]>('surfacewater', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'surfacewater'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as SurfaceWaterData);
        setOfflineCache('surfacewater', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'surfacewater');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<SurfaceWaterData>('surfacewater', 'date', beforeDate, limitCount),

  add: async (item: Omit<SurfaceWaterData, 'id' | 'status'>): Promise<SurfaceWaterData> => {
    const kelasAir = item.kelasAir ?? 'II';
    const evalCtx = await getEvaluationContext('air_permukaan', {
      sampleDate: item.date,
      kelasAir,
    });
    const evalRes = evaluateSampleCompliance('air_permukaan', { ...item, kelasAir }, {
      standards: evalCtx.standards,
      thresholds: evalCtx.thresholds,
      sampleDate: item.date,
      kelasAir,
      unitMap: item.unitMap,
    });
    const status = evalRes.legacyStatus;
    const id = `SW-${crypto.randomUUID()}`;

    const sanitizedBase = {
      ...item,
      location: (item.location || '').trim().slice(0, 150),
      officer: (item.officer || '').trim().slice(0, 100),
      correctionReason: item.correctionReason ? item.correctionReason.trim().slice(0, 500) : undefined,
    };
    const serverEvalActive = getCachedFeatureFlags().serverEvaluation;
    const newItem: SurfaceWaterData = serverEvalActive
      ? { ...sanitizedBase, id, kelasAir }
      : {
          ...sanitizedBase,
          id,
          kelasAir,
          status,
          evaluationStatus: evalRes.overall,
          evaluationReason: evalRes.evaluationReason ? evalRes.evaluationReason.slice(0, 1000) : undefined,
          standardBasis: evalRes.standardsBasis ? evalRes.standardsBasis.slice(0, 400) : undefined,
          standardId: evalCtx.standardId ? evalCtx.standardId.slice(0, 128) : undefined,
          standardSnapshot: evalCtx.standardSnapshot,
        };

    const parseResult = SurfaceWaterSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const writePayload = serverEvalActive
      ? stripUndefined(stripServerEvalFields({ ...newItem, ...trailCreate() }))
      : stripUndefined({ ...newItem, ...trailCreate() });

    const batch = writeBatch(db);
    batch.set(doc(db, 'surfacewater', id), writePayload);
    auditService.addToBatch(batch, {
      collection: 'surfacewater',
      module: 'monitoring',
      recordId: id,
      action: 'insert',
      details: serverEvalActive
        ? `Menambah data kualitas air permukaan di lokasi ${item.location} (Kelas ${kelasAir}) — Menunggu evaluasi server`
        : `Menambah data kualitas air permukaan di lokasi ${item.location} (Kelas ${kelasAir}) dengan kesimpulan ${evalRes.overall}`,
      afterData: newItem,
    });
    await batch.commit();

    try {
      if (status === 'Exceeded') {
        await notificationService.add({
          type: 'Critical',
          category: 'SurfaceWater',
          title: 'Baku Mutu Air Permukaan Terlampaui!',
          message: `Pengujian di ${item.location} melampaui batas regulasi PP No. 22 Tahun 2021 Lampiran VI Kelas ${kelasAir} (${evalRes.failedParams.join(', ')}).`,
        });
      } else if (status === 'Warning') {
        await notificationService.add({
          type: 'Warning',
          category: 'SurfaceWater',
          title: 'Air Permukaan Mendekati Baku Mutu',
          message: `Pengujian di ${item.location} mendekati parameter kritis Kelas ${kelasAir} (${evalRes.warningParams.join(', ')}).`,
        });
      }
    } catch {
      // non-fatal alert
    }

    return newItem;
  },

  delete: async (id: string, reason?: string): Promise<void> => {
    const docRef = doc(db, 'surfacewater', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as SurfaceWaterData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'surfacewater',
      module: 'monitoring',
      recordId: id,
      action: 'delete',
      details: `Menghapus kualitas air permukaan di lokasi ${oldData.location || '-'}, tgl: ${oldData.date || '-'}, status: ${oldData.status || '-'}`,
      beforeData: oldData,
      correctionReason: reason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<SurfaceWaterData[]>('surfacewater', []);
    const updated = docs.filter((x) => x.id !== id);
    setOfflineCache('surfacewater', updated);
  },

  update: async (id: string, item: Partial<SurfaceWaterData>): Promise<void> => {
    const docRef = doc(db, 'surfacewater', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan');
    const oldData = snap.data() as SurfaceWaterData;
    const merged = { ...oldData, ...item, id };
    const kelasAir = merged.kelasAir ?? 'II';
    const evalCtx = await getEvaluationContext('air_permukaan', {
      sampleDate: merged.date,
      kelasAir,
    });
    const evalRes = evaluateSampleCompliance('air_permukaan', { ...merged, kelasAir }, {
      standards: evalCtx.standards,
      thresholds: evalCtx.thresholds,
      sampleDate: merged.date,
      kelasAir,
      unitMap: merged.unitMap,
    });
    const sanitizedMerged: SurfaceWaterData = {
      ...merged,
      location: (merged.location || '').trim().slice(0, 150),
      officer: (merged.officer || '').trim().slice(0, 100),
      correctionReason: merged.correctionReason ? merged.correctionReason.trim().slice(0, 500) : undefined,
    };
    const serverEvalActive = getCachedFeatureFlags().serverEvaluation;
    const updatedItem: SurfaceWaterData = serverEvalActive
      ? { ...sanitizedMerged, kelasAir }
      : {
          ...sanitizedMerged,
          kelasAir,
          status: evalRes.legacyStatus,
          evaluationStatus: evalRes.overall,
          evaluationReason: evalRes.evaluationReason ? evalRes.evaluationReason.slice(0, 1000) : undefined,
          standardBasis: evalRes.standardsBasis ? evalRes.standardsBasis.slice(0, 400) : undefined,
          standardId: evalCtx.standardId ? evalCtx.standardId.slice(0, 128) : undefined,
          standardSnapshot: evalCtx.standardSnapshot,
        };

    const parseResult = SurfaceWaterSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const updatePayload = asUpdateData(
      serverEvalActive
        ? stripServerEvalFields({ ...updatedItem, ...trailUpdate() })
        : { ...updatedItem, ...trailUpdate() }
    );

    const batch = writeBatch(db);
    batch.update(docRef, updatePayload);
    auditService.addToBatch(batch, {
      collection: 'surfacewater',
      module: 'monitoring',
      recordId: id,
      action: 'update',
      details: serverEvalActive
        ? `Mengubah data kualitas air permukaan di lokasi ${updatedItem.location} (Evaluasi ulang server)`
        : `Mengubah data kualitas air permukaan di lokasi ${updatedItem.location} (${evalRes.overall})`,
      beforeData: oldData,
      afterData: serverEvalActive ? stripServerEvalFields(updatedItem) : updatedItem,
      correctionReason: item.correctionReason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<SurfaceWaterData[]>('surfacewater', []);
    const updatedDocs = docs.map((x) => (x.id === id ? updatedItem : x));
    setOfflineCache('surfacewater', updatedDocs);
  },
};

export const rainfallService = {
  subscribe: (callback: (data: RainfallData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<RainfallData[]>('rainfall', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'rainfall'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as RainfallData);
        setOfflineCache('rainfall', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'rainfall');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<RainfallData>('rainfall', 'date', beforeDate, limitCount),

  add: async (item: Omit<RainfallData, 'id'>): Promise<RainfallData> => {
    const id = `RF-${crypto.randomUUID()}`;
    const newItem: RainfallData = { ...item, id };

    const parseResult = RainfallSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'rainfall', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'rainfall',
      recordId: id,
      action: 'insert',
      details: `Menambah catatan curah hujan di stasiun ${item.station} sebesar ${item.rainfall} mm`,
    });
    await batch.commit();

    if (item.rainfall >= 50) {
      try {
        await notificationService.add({
          type: 'Warning',
          category: 'Wastewater',
          title: 'Curah Hujan Tinggi!',
          message: `Curah hujan tinggi terdeteksi di stasiun ${item.station} sebesar ${item.rainfall} mm. Naikkan pengawasan tanggul & pompa sump.`,
        });
      } catch {
        // non-fatal alert
      }
    }

    return newItem;
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'rainfall', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as RainfallData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'rainfall',
      recordId: id,
      action: 'delete',
      details: `Menghapus curah hujan stasiun ${oldData.station || '-'}, tgl: ${oldData.date || '-'}, curah: ${oldData.rainfall ?? 0} mm`,
    });
    await batch.commit();

    const docs = getOfflineCache<RainfallData[]>('rainfall', []);
    const updated = docs.filter((x) => x.id !== id);
    setOfflineCache('rainfall', updated);
  },

  update: async (id: string, item: Partial<RainfallData>): Promise<void> => {
    const docRef = doc(db, 'rainfall', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan');
    const oldData = snap.data() as RainfallData;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = RainfallSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'rainfall',
      recordId: id,
      action: 'update',
      details: `Mengubah data curah hujan di stasiun ${updatedItem.station}`,
    });
    await batch.commit();

    const docs = getOfflineCache<RainfallData[]>('rainfall', []);
    const updatedDocs = docs.map((x) => (x.id === id ? updatedItem : x));
    setOfflineCache('rainfall', updatedDocs);
  },
};

export const amdTreatmentService = {
  subscribe: (callback: (data: AmdTreatmentData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<AmdTreatmentData[]>('amd_treatment', []);
    if (cached.length > 0) callback(cached);
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'amd_treatment'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as AmdTreatmentData);
        setOfflineCache('amd_treatment', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'amd_treatment');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<AmdTreatmentData>('amd_treatment', 'date', beforeDate, limitCount),

  add: async (item: Omit<AmdTreatmentData, 'id'>): Promise<AmdTreatmentData> => {
    const id = `AMD-${crypto.randomUUID()}`;
    const newItem: AmdTreatmentData = { ...item, id };
    const parseResult = AmdTreatmentSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'amd_treatment', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'amd_treatment',
      recordId: id,
      action: 'insert',
      details: `Mencatat treatment AAT tanggal ${item.date} di ${item.location} (pH In: ${item.inflowPh}, pH Out: ${item.outflowPh}, Kapur: ${item.limeKg} kg)`,
    });
    await batch.commit();

    const docs = getOfflineCache<AmdTreatmentData[]>('amd_treatment', []);
    setOfflineCache('amd_treatment', [newItem, ...docs]);

    if (item.complianceStatus === 'Tidak Memenuhi') {
      try {
        await notificationService.add({
          type: 'Warning',
          category: 'AMD Treatment',
          title: 'Outlet AAT Di Luar Baku Mutu',
          message: `pH outflow AAT di ${item.location} (${item.treatmentZone}) tercatat ${item.outflowPh} (di luar rentang 6.0-9.0). Segera evaluasi dosis pengapuran.`,
        });
      } catch {
        // Non-fatal
      }
    }

    return newItem;
  },

  update: async (id: string, item: Partial<AmdTreatmentData>): Promise<void> => {
    const docRef = doc(db, 'amd_treatment', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data treatment AAT tidak ditemukan.');
    const updatedItem: AmdTreatmentData = { ...(snap.data() as AmdTreatmentData), ...item, id };
    const parseResult = AmdTreatmentSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'amd_treatment',
      recordId: id,
      action: 'update',
      details: `Memperbarui data treatment AAT tanggal ${updatedItem.date} di ${updatedItem.location}`,
    });
    await batch.commit();

    const docs = getOfflineCache<AmdTreatmentData[]>('amd_treatment', []);
    setOfflineCache('amd_treatment', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'amd_treatment', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as AmdTreatmentData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'amd_treatment',
      recordId: id,
      action: 'delete',
      details: `Menghapus data treatment AAT tanggal ${oldData.date || '-'} di ${oldData.location || '-'}`,
    });
    await batch.commit();

    const docs = getOfflineCache<AmdTreatmentData[]>('amd_treatment', []);
    setOfflineCache('amd_treatment', docs.filter((x) => x.id !== id));
  },
};

export const domesticWastewaterService = {
  subscribe: (callback: (data: DomesticWastewaterData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<DomesticWastewaterData[]>('domestic_wastewater', []);
    if (cached.length > 0) callback(cached);
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'domestic_wastewater'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as DomesticWastewaterData);
        setOfflineCache('domestic_wastewater', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'domestic_wastewater');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<DomesticWastewaterData>('domestic_wastewater', 'date', beforeDate, limitCount),

  add: async (item: Omit<DomesticWastewaterData, 'id'>): Promise<DomesticWastewaterData> => {
    const id = `DWW-${crypto.randomUUID()}`;
    const evalCtx = await getEvaluationContext('air_limbah_domestik', {
      locationCode: item.facilityName,
      sampleDate: item.date,
    });
    const evalRes = evaluateSampleCompliance('air_limbah_domestik', item as Record<string, unknown>, {
      standards: evalCtx.standards,
      thresholds: evalCtx.thresholds,
      locationCode: item.facilityName,
      sampleDate: item.date,
      unitMap: item.unitMap,
    });
    const sanitizedBase = {
      ...item,
      facilityName: (item.facilityName || '').trim().slice(0, 150),
      locationCode: item.locationCode ? item.locationCode.trim().slice(0, 50) : item.locationCode,
      officer: (item.officer || '').trim().slice(0, 100),
      correctionReason: item.correctionReason ? item.correctionReason.trim().slice(0, 500) : item.correctionReason,
      notes: item.notes ? item.notes.slice(0, 1000) : item.notes,
    };
    const serverEvalActive = getCachedFeatureFlags().serverEvaluation;
    const newItem: DomesticWastewaterData = serverEvalActive
      ? ({ ...stripServerEvalFields(sanitizedBase), id } as DomesticWastewaterData)
      : {
          ...sanitizedBase,
          id,
          complianceStatus: evalRes.domesticStatus,
          evaluationStatus: evalRes.overall,
          evaluationReason: evalRes.evaluationReason ? evalRes.evaluationReason.slice(0, 1000) : undefined,
          standardBasis: evalRes.standardsBasis ? evalRes.standardsBasis.slice(0, 350) : undefined,
          standardId: evalCtx.standardId ? evalCtx.standardId.slice(0, 128) : undefined,
          standardSnapshot: evalCtx.standardSnapshot,
        };
    const parseResult = DomesticWastewaterSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const writePayload = serverEvalActive
      ? stripUndefined(stripServerEvalFields({ ...newItem, ...trailCreate() }))
      : stripUndefined({ ...newItem, ...trailCreate() });

    const batch = writeBatch(db);
    batch.set(doc(db, 'domestic_wastewater', id), writePayload);
    auditService.addToBatch(batch, {
      collection: 'domestic_wastewater',
      module: 'domestic_wastewater',
      recordId: id,
      action: 'insert',
      details: serverEvalActive
        ? `Mencatat air limbah domestik ${item.facilityName} tgl ${item.date} — Menunggu evaluasi server`
        : `Mencatat air limbah domestik ${item.facilityName} tgl ${item.date} (Kesimpulan: ${evalRes.overall})`,
      afterData: newItem,
    });
    await batch.commit();

    const docs = getOfflineCache<DomesticWastewaterData[]>('domestic_wastewater', []);
    setOfflineCache('domestic_wastewater', [newItem, ...docs]);

    if (evalRes.domesticStatus === 'Tidak Memenuhi') {
      try {
        await notificationService.add({
          type: 'Critical',
          category: 'Wastewater',
          title: 'Pelampauan Baku Mutu IPAL Domestik',
          message: `Hasil IPAL Domestik ${item.facilityName} tanggal ${item.date} tidak memenuhi baku mutu master (${evalRes.failedParams.join(', ')}).`,
        });
      } catch {
        // Non-fatal
      }
    }

    return newItem;
  },

  update: async (id: string, item: Partial<DomesticWastewaterData>): Promise<void> => {
    const docRef = doc(db, 'domestic_wastewater', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data air limbah domestik tidak ditemukan.');
    const oldData = snap.data() as DomesticWastewaterData;
    const merged = { ...oldData, ...item, id };
    const evalCtx = await getEvaluationContext('air_limbah_domestik', {
      locationCode: merged.facilityName,
      sampleDate: merged.date,
    });
    const evalRes = evaluateSampleCompliance('air_limbah_domestik', merged as Record<string, unknown>, {
      standards: evalCtx.standards,
      thresholds: evalCtx.thresholds,
      locationCode: merged.facilityName,
      sampleDate: merged.date,
      unitMap: merged.unitMap,
    });
    const sanitizedMerged: DomesticWastewaterData = {
      ...merged,
      facilityName: (merged.facilityName || '').trim().slice(0, 150),
      locationCode: merged.locationCode ? merged.locationCode.trim().slice(0, 50) : merged.locationCode,
      officer: (merged.officer || '').trim().slice(0, 100),
      correctionReason: merged.correctionReason ? merged.correctionReason.trim().slice(0, 500) : merged.correctionReason,
      notes: merged.notes ? merged.notes.slice(0, 1000) : merged.notes,
    };
    const serverEvalActive = getCachedFeatureFlags().serverEvaluation;
    const updatedItem: DomesticWastewaterData = serverEvalActive
      ? ({ ...stripServerEvalFields(sanitizedMerged), id } as DomesticWastewaterData)
      : {
          ...sanitizedMerged,
          complianceStatus: evalRes.domesticStatus,
          evaluationStatus: evalRes.overall,
          evaluationReason: evalRes.evaluationReason ? evalRes.evaluationReason.slice(0, 1000) : undefined,
          standardBasis: evalRes.standardsBasis ? evalRes.standardsBasis.slice(0, 350) : undefined,
          standardId: evalCtx.standardId ? evalCtx.standardId.slice(0, 128) : undefined,
          standardSnapshot: evalCtx.standardSnapshot,
        };
    const parseResult = DomesticWastewaterSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const updatePayload = asUpdateData(
      serverEvalActive
        ? stripServerEvalFields({ ...updatedItem, ...trailUpdate() })
        : { ...updatedItem, ...trailUpdate() }
    );

    const batch = writeBatch(db);
    batch.update(docRef, updatePayload);
    auditService.addToBatch(batch, {
      collection: 'domestic_wastewater',
      module: 'domestic_wastewater',
      recordId: id,
      action: 'update',
      details: serverEvalActive
        ? `Memperbarui data IPAL domestik ${updatedItem.facilityName} (${updatedItem.date}) — Evaluasi ulang server`
        : `Memperbarui data IPAL domestik ${updatedItem.facilityName} (${updatedItem.date}) — ${evalRes.overall}`,
      beforeData: oldData,
      afterData: updatedItem,
      correctionReason: item.correctionReason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<DomesticWastewaterData[]>('domestic_wastewater', []);
    setOfflineCache('domestic_wastewater', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'domestic_wastewater', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as DomesticWastewaterData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'domestic_wastewater',
      module: 'domestic_wastewater',
      recordId: id,
      action: 'delete',
      details: `Menghapus catatan IPAL domestik ${oldData.facilityName || '-'} (${oldData.date || '-'})`,
      beforeData: oldData,
    });
    await batch.commit();

    const docs = getOfflineCache<DomesticWastewaterData[]>('domestic_wastewater', []);
    setOfflineCache('domestic_wastewater', docs.filter((x) => x.id !== id));
  },
};

const WATER_MEDIA_COLLECTION_MAP: Record<'air_limbah' | 'air_permukaan' | 'air_limbah_domestik', string> = {
  air_limbah: 'wastewater',
  air_permukaan: 'surfacewater',
  air_limbah_domestik: 'domestic_wastewater',
};

export const waterReEvaluationService = {
  applyBatch: async (params: {
    media: 'air_limbah' | 'air_permukaan' | 'air_limbah_domestik';
    items: ReEvaluationPreviewItem[];
    reason: string;
    fromDate?: string;
    toDate?: string;
    locationFilter?: string;
    onlyChanged?: boolean;
  }): Promise<{ updatedCount: number; batchCount: number }> => {
    const trimmedReason = params.reason.trim().slice(0, 500);
    if (trimmedReason.length < 20) {
      throw new Error('Alasan evaluasi ulang wajib minimal 20 karakter untuk audit trail.');
    }

    const colName = WATER_MEDIA_COLLECTION_MAP[params.media];

    if (getCachedFeatureFlags().serverEvaluation) {
      const callable = httpsCallable<
        {
          collectionName: string;
          fromDate?: string;
          toDate?: string;
          locationFilter?: string;
          correctionReason: string;
          onlyChanged?: boolean;
        },
        { collectionName: string; totalScanned: number; updatedCount: number }
      >(functions, 'reevaluateRange');

      const res = await callable({
        collectionName: colName,
        fromDate: params.fromDate || undefined,
        toDate: params.toDate || undefined,
        locationFilter: params.locationFilter || undefined,
        correctionReason: trimmedReason.slice(0, 400),
        onlyChanged: params.onlyChanged ?? true,
      });
      return {
        updatedCount: res.data?.updatedCount ?? 0,
        batchCount: 1,
      };
    }

    const targetItems = params.items;
    if (targetItems.length === 0) {
      return { updatedCount: 0, batchCount: 0 };
    }

    const actorEmail = auth.currentUser?.email || 'system';
    const nowIso = new Date().toISOString();
    const CHUNK_SIZE = 350;
    let updatedCount = 0;
    let batchCount = 0;
    const updatedMap = new Map<string, Record<string, unknown>>();

    for (let i = 0; i < targetItems.length; i += CHUNK_SIZE) {
      const chunk = targetItems.slice(i, i + CHUNK_SIZE);
      const snaps = await Promise.all(chunk.map((item) => getDoc(doc(db, colName, item.id))));
      const batch = writeBatch(db);
      let opsInChunk = 0;

      for (let idx = 0; idx < chunk.length; idx += 1) {
        const item = chunk[idx];
        const snap = snaps[idx];
        if (!snap.exists()) continue;

        const oldData = snap.data() as Record<string, unknown>;
        const prevHistory: EvaluationHistoryEntry[] = Array.isArray(oldData.evaluationHistory)
          ? (oldData.evaluationHistory as EvaluationHistoryEntry[])
          : [];
        const historyEntry: EvaluationHistoryEntry = {
          evaluatedAt: nowIso,
          evaluatedBy: actorEmail,
          previousStatus: item.oldStatus,
          newStatus: item.newStatus,
          reason: trimmedReason,
          standardBasis: item.standardsBasis.slice(0, 350),
        };
        const nextHistory = [...prevHistory, historyEntry];

        const rawPayload = {
          ...(params.media === 'air_limbah_domestik'
            ? { complianceStatus: item.newDomesticStatus }
            : { status: item.newLegacyStatus }),
          evaluationStatus: item.newStatus,
          evaluationReason: item.evaluationReason.slice(0, 1000),
          standardId: item.standardId ? item.standardId.slice(0, 128) : undefined,
          standardBasis: item.standardsBasis.slice(0, 350),
          standardSnapshot: item.standardSnapshot,
          correctionReason: trimmedReason,
          evaluationHistory: nextHistory,
          ...trailUpdate(),
        };

        batch.update(doc(db, colName, item.id), asUpdateData(rawPayload));
        updatedMap.set(item.id, { ...oldData, ...stripUndefined(rawPayload) });
        opsInChunk += 1;
      }

      if (opsInChunk > 0) {
        auditService.addToBatch(batch, {
          collection: colName,
          module: 'water_re_evaluation',
          recordId: `reeval-${params.media}-${nowIso.slice(0, 10)}-b${batchCount + 1}`,
          action: 'update',
          details: `Evaluasi ulang batch ${opsInChunk} sampel ${colName} (Batch ${batchCount + 1})`,
          correctionReason: trimmedReason,
        });
        await batch.commit();
        updatedCount += opsInChunk;
        batchCount += 1;
      }
    }

    if (updatedCount > 0) {
      const cached = getOfflineCache<Array<Record<string, unknown> & { id: string }>>(colName, []);
      if (cached.length > 0) {
        setOfflineCache(
          colName,
          cached.map((rec) => (updatedMap.has(rec.id) ? { ...rec, ...updatedMap.get(rec.id) } : rec))
        );
      }
    }

    return { updatedCount, batchCount };
  },
};
