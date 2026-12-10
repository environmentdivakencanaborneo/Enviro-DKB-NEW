/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../../utils/firebaseAuth';
import {
  AirEmissionData,
  BiodiversityData,
  TopsoilErosionData,
} from '../../types';
import {
  AirEmissionSchema,
  BiodiversitySchema,
  TopsoilErosionSchema,
} from '../../utils/validation';
import { isProtectedConservationStatus } from '../../data/regulations';
import { auditService } from '../auditService';
import { getOfflineCache, setOfflineCache } from '../../utils/googleSync';
import {
  asUpdateData,
  fetchPagedBefore,
  get12MonthsCutoffISO,
  handleValidationError,
  stripUndefined,
  trailCreate,
  trailUpdate,
} from './common';
import { notificationService } from './compliance';

export const airEmissionService = {
  subscribe: (callback: (data: AirEmissionData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<AirEmissionData[]>('air_emission', []);
    if (cached.length > 0) callback(cached);
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'air_emission'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as AirEmissionData);
        setOfflineCache('air_emission', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'air_emission');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<AirEmissionData>('air_emission', 'date', beforeDate, limitCount),

  add: async (item: Omit<AirEmissionData, 'id'>): Promise<AirEmissionData> => {
    const id = `AIR-${crypto.randomUUID()}`;
    const newItem: AirEmissionData = { ...item, id };
    const parseResult = AirEmissionSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'air_emission', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'air_emission',
      recordId: id,
      action: 'insert',
      details: `Mencatat pemantauan ${item.monitoringCategory} di ${item.location} tanggal ${item.date} (Status: ${item.status})`,
    });
    await batch.commit();

    const docs = getOfflineCache<AirEmissionData[]>('air_emission', []);
    setOfflineCache('air_emission', [newItem, ...docs]);

    if (item.status === 'Exceeded') {
      try {
        await notificationService.add({
          type: 'Critical',
          category: 'Air & Emission',
          title: 'Pelampauan Baku Mutu Udara / Kebisingan',
          message: `Hasil pemantauan ${item.monitoringCategory} di ${item.location} pada ${item.date} melebihi baku mutu (PM10: ${item.pm10 ?? '-'}, Kebisingan: ${item.noiseDb ?? '-'} dBA).`,
        });
      } catch {
        // Non-fatal
      }
    }

    return newItem;
  },

  update: async (id: string, item: Partial<AirEmissionData>): Promise<void> => {
    const docRef = doc(db, 'air_emission', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data udara & emisi tidak ditemukan.');
    const updatedItem: AirEmissionData = { ...(snap.data() as AirEmissionData), ...item, id };
    const parseResult = AirEmissionSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'air_emission',
      recordId: id,
      action: 'update',
      details: `Memperbarui data ${updatedItem.monitoringCategory} di ${updatedItem.location} (${updatedItem.date})`,
    });
    await batch.commit();

    const docs = getOfflineCache<AirEmissionData[]>('air_emission', []);
    setOfflineCache('air_emission', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'air_emission', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as AirEmissionData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'air_emission',
      recordId: id,
      action: 'delete',
      details: `Menghapus data udara/emisi ${oldData.monitoringCategory || '-'} di ${oldData.location || '-'} (${oldData.date || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<AirEmissionData[]>('air_emission', []);
    setOfflineCache('air_emission', docs.filter((x) => x.id !== id));
  },
};

export const topsoilErosionService = {
  subscribe: (callback: (data: TopsoilErosionData[]) => void) => {
    const cached = getOfflineCache<TopsoilErosionData[]>('topsoil_erosion', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'topsoil_erosion'), orderBy('date', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as TopsoilErosionData);
        setOfflineCache('topsoil_erosion', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'topsoil_erosion');
      }
    );
  },

  add: async (item: Omit<TopsoilErosionData, 'id'>): Promise<TopsoilErosionData> => {
    const id = `TOP-${crypto.randomUUID()}`;
    const newItem: TopsoilErosionData = { ...item, id };
    const parseResult = TopsoilErosionSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'topsoil_erosion', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'topsoil_erosion',
      recordId: id,
      action: 'insert',
      details: `Mencatat neraca topsoil & erosi blok ${item.blockLocation} tanggal ${item.date} (Saldo: ${item.cumulativeBalanceM3} m³, Erosi: ${item.erosionSeverity})`,
    });
    await batch.commit();

    const docs = getOfflineCache<TopsoilErosionData[]>('topsoil_erosion', []);
    setOfflineCache('topsoil_erosion', [newItem, ...docs]);

    return newItem;
  },

  update: async (id: string, item: Partial<TopsoilErosionData>): Promise<void> => {
    const docRef = doc(db, 'topsoil_erosion', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data topsoil & erosi tidak ditemukan.');
    const updatedItem: TopsoilErosionData = { ...(snap.data() as TopsoilErosionData), ...item, id };
    const parseResult = TopsoilErosionSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'topsoil_erosion',
      recordId: id,
      action: 'update',
      details: `Memperbarui data topsoil & erosi blok ${updatedItem.blockLocation} (${updatedItem.date})`,
    });
    await batch.commit();

    const docs = getOfflineCache<TopsoilErosionData[]>('topsoil_erosion', []);
    setOfflineCache('topsoil_erosion', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'topsoil_erosion', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as TopsoilErosionData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'topsoil_erosion',
      recordId: id,
      action: 'delete',
      details: `Menghapus catatan topsoil & erosi blok ${oldData.blockLocation || '-'} (${oldData.date || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<TopsoilErosionData[]>('topsoil_erosion', []);
    setOfflineCache('topsoil_erosion', docs.filter((x) => x.id !== id));
  },
};

export const biodiversityService = {
  subscribe: (callback: (data: BiodiversityData[]) => void) => {
    const cached = getOfflineCache<BiodiversityData[]>('biodiversity', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'biodiversity'), orderBy('date', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as BiodiversityData);
        setOfflineCache('biodiversity', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'biodiversity');
      }
    );
  },

  add: async (item: Omit<BiodiversityData, 'id'>): Promise<BiodiversityData> => {
    const id = `BIO-${crypto.randomUUID()}`;
    const newItem: BiodiversityData = { ...item, id };
    const parseResult = BiodiversitySchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'biodiversity', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'biodiversity',
      recordId: id,
      action: 'insert',
      details: `Mencatat observasi ${item.category}: ${item.speciesName} (${item.count} individu) di ${item.zone}`,
    });
    await batch.commit();

    const docs = getOfflineCache<BiodiversityData[]>('biodiversity', []);
    setOfflineCache('biodiversity', [newItem, ...docs]);

    if (
      item.condition === 'Terancam' ||
      (isProtectedConservationStatus(item.conservationStatus) && item.condition !== 'Sehat')
    ) {
      try {
        await notificationService.add({
          type: 'Warning',
          category: 'Biodiversity',
          title: 'Perhatian Satwa / Spesies Dilindungi',
          message: `Terdeteksi ${item.speciesName} (${item.conservationStatus}) dengan kondisi "${item.condition}" di ${item.zone}. Perlu perlindungan koridor/habitat.`,
        });
      } catch {
        // Non-fatal
      }
    }

    return newItem;
  },

  update: async (id: string, item: Partial<BiodiversityData>): Promise<void> => {
    const docRef = doc(db, 'biodiversity', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data keanekaragaman hayati tidak ditemukan.');
    const updatedItem: BiodiversityData = { ...(snap.data() as BiodiversityData), ...item, id };
    const parseResult = BiodiversitySchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'biodiversity',
      recordId: id,
      action: 'update',
      details: `Memperbarui observasi kehati ${updatedItem.speciesName} di ${updatedItem.zone}`,
    });
    await batch.commit();

    const docs = getOfflineCache<BiodiversityData[]>('biodiversity', []);
    setOfflineCache('biodiversity', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'biodiversity', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as BiodiversityData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'biodiversity',
      recordId: id,
      action: 'delete',
      details: `Menghapus catatan kehati ${oldData.speciesName || '-'} (${oldData.zone || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<BiodiversityData[]>('biodiversity', []);
    setOfflineCache('biodiversity', docs.filter((x) => x.id !== id));
  },
};
