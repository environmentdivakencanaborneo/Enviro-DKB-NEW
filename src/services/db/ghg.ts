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
  GhgActivityData,
  GhgEmissionFactorData,
} from '../../types';
import {
  GhgActivitySchema,
  GhgEmissionFactorSchema,
} from '../../utils/validation';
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

export const ghgFactorService = {
  subscribe: (callback: (data: GhgEmissionFactorData[]) => void) => {
    const cached = getOfflineCache<GhgEmissionFactorData[]>('ghg_factors', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'ghg_factors'), orderBy('effectiveYear', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as GhgEmissionFactorData);
        setOfflineCache('ghg_factors', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'ghg_factors');
      }
    );
  },

  add: async (item: Omit<GhgEmissionFactorData, 'id'>): Promise<GhgEmissionFactorData> => {
    const id = `GHGF-${crypto.randomUUID()}`;
    const newItem: GhgEmissionFactorData = { ...item, id };
    const parseResult = GhgEmissionFactorSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'ghg_factors', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'ghg_factors',
      module: 'ghg_inventory',
      recordId: id,
      action: 'insert',
      details: `Menambah faktor emisi GRK ${item.factorName} (${item.factorKgCo2ePerUnit} kgCO2e/${item.unit}, Ref: ${item.referenceSource})`,
      afterData: newItem,
    });
    await batch.commit();

    const docs = getOfflineCache<GhgEmissionFactorData[]>('ghg_factors', []);
    setOfflineCache('ghg_factors', [newItem, ...docs]);
    return newItem;
  },

  update: async (id: string, item: Partial<GhgEmissionFactorData>): Promise<void> => {
    const docRef = doc(db, 'ghg_factors', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data faktor emisi GRK tidak ditemukan.');
    const oldData = snap.data() as GhgEmissionFactorData;
    const updatedItem: GhgEmissionFactorData = { ...oldData, ...item, id };
    const parseResult = GhgEmissionFactorSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'ghg_factors',
      module: 'ghg_inventory',
      recordId: id,
      action: 'update',
      details: `Memperbarui faktor emisi GRK ${updatedItem.factorName}`,
      beforeData: oldData,
      afterData: updatedItem,
    });
    await batch.commit();

    const docs = getOfflineCache<GhgEmissionFactorData[]>('ghg_factors', []);
    setOfflineCache('ghg_factors', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'ghg_factors', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as GhgEmissionFactorData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'ghg_factors',
      module: 'ghg_inventory',
      recordId: id,
      action: 'delete',
      details: `Menghapus faktor emisi GRK ${oldData.factorName || '-'}`,
      beforeData: oldData,
    });
    await batch.commit();

    const docs = getOfflineCache<GhgEmissionFactorData[]>('ghg_factors', []);
    setOfflineCache('ghg_factors', docs.filter((x) => x.id !== id));
  },
};

export const ghgActivityService = {
  subscribe: (callback: (data: GhgActivityData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<GhgActivityData[]>('ghg_activities', []);
    if (cached.length > 0) callback(cached);
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'ghg_activities'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as GhgActivityData);
        setOfflineCache('ghg_activities', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'ghg_activities');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<GhgActivityData>('ghg_activities', 'date', beforeDate, limitCount),

  add: async (item: Omit<GhgActivityData, 'id'>): Promise<GhgActivityData> => {
    const id = `GHGA-${crypto.randomUUID()}`;
    const newItem: GhgActivityData = { ...item, id };
    const parseResult = GhgActivitySchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const emissionTxt =
      item.emissionsTco2e !== null && item.emissionsTco2e !== undefined
        ? `${item.emissionsTco2e} tCO2e`
        : 'BELUM TERHITUNG';
    const batch = writeBatch(db);
    batch.set(doc(db, 'ghg_activities', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'ghg_activities',
      module: 'ghg_inventory',
      recordId: id,
      action: 'insert',
      details: `Mencatat aktivitas GRK ${item.activityCategory} (${item.quantity} ${item.unit}, ${emissionTxt})`,
      afterData: newItem,
    });
    await batch.commit();

    const docs = getOfflineCache<GhgActivityData[]>('ghg_activities', []);
    setOfflineCache('ghg_activities', [newItem, ...docs]);
    return newItem;
  },

  update: async (id: string, item: Partial<GhgActivityData>): Promise<void> => {
    const docRef = doc(db, 'ghg_activities', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data aktivitas GRK tidak ditemukan.');
    const oldData = snap.data() as GhgActivityData;
    const updatedItem: GhgActivityData = { ...oldData, ...item, id };
    const parseResult = GhgActivitySchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'ghg_activities',
      module: 'ghg_inventory',
      recordId: id,
      action: 'update',
      details: `Memperbarui aktivitas GRK ${updatedItem.activityCategory} (${updatedItem.monthPeriod})`,
      beforeData: oldData,
      afterData: updatedItem,
      correctionReason: item.correctionReason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<GhgActivityData[]>('ghg_activities', []);
    setOfflineCache('ghg_activities', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'ghg_activities', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as GhgActivityData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'ghg_activities',
      module: 'ghg_inventory',
      recordId: id,
      action: 'delete',
      details: `Menghapus aktivitas GRK ${oldData.activityCategory || '-'} (${oldData.date || '-'})`,
      beforeData: oldData,
    });
    await batch.commit();

    const docs = getOfflineCache<GhgActivityData[]>('ghg_activities', []);
    setOfflineCache('ghg_activities', docs.filter((x) => x.id !== id));
  },
};
