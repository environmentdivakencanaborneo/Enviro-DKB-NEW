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
import {
  db,
  handleFirestoreError,
  OperationType,
} from '../../utils/firebaseAuth';
import {
  SolidWasteData,
  TpsLocation,
  WasteIn,
  WasteOut,
  WasteStorageRule,
} from '../../types';
import {
  SolidWasteSchema,
  TpsLocationSchema,
  WasteInSchema,
  WasteOutSchema,
  WasteStorageRuleSchema,
} from '../../utils/validation';
import { DEFAULT_INTERNAL_THRESHOLDS } from '../../data/regulations';
import { auditService } from '../auditService';
import { getOfflineCache, setOfflineCache } from '../../utils/googleSync';
import { compareLatestFirst } from '../../utils/dateUtils';
import { buildWasteLedger, simulateOutflowValidation } from '../../utils/wasteLedger';
import {
  asUpdateData,
  fetchPagedBefore,
  get12MonthsCutoffISO,
  getCachedThresholdsConfig,
  handleValidationError,
  stripUndefined,
  trailCreate,
  trailUpdate,
} from './common';
import { notificationService } from './compliance';

export const wasteB3Service = {
  subscribeAll: (
    onWasteIn: (data: WasteIn[]) => void,
    onWasteOut: (data: WasteOut[]) => void,
    options?: { loadAll?: boolean; cutoffDate?: string }
  ) => {
    const cachedIn = getOfflineCache<WasteIn[]>('waste_in', []);
    const cachedOut = getOfflineCache<WasteOut[]>('waste_out', []);
    if (cachedIn.length > 0) onWasteIn([...cachedIn].sort(compareLatestFirst));
    if (cachedOut.length > 0) onWasteOut([...cachedOut].sort(compareLatestFirst));

    if (options?.loadAll) {
      const qAll = collection(db, 'waste_b3');
      return onSnapshot(
        qAll,
        (snapshot) => {
          const listIn = snapshot.docs
            .filter((d) => d.id.startsWith('WI-'))
            .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn)
            .sort(compareLatestFirst);
          const listOut = snapshot.docs
            .filter((d) => d.id.startsWith('WO-'))
            .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut)
            .sort(compareLatestFirst);
          setOfflineCache('waste_in', listIn);
          setOfflineCache('waste_out', listOut);
          onWasteIn(listIn);
          onWasteOut(listOut);
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, 'waste_b3');
        }
      );
    }

    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const qIn = query(
      collection(db, 'waste_b3'),
      where('dateIn', '>=', cutoff),
      orderBy('dateIn', 'desc')
    );
    const qOut = query(
      collection(db, 'waste_b3'),
      where('dateOut', '>=', cutoff),
      orderBy('dateOut', 'desc')
    );

    const unsubIn = onSnapshot(
      qIn,
      (snapshot) => {
        const listIn = snapshot.docs
          .filter((d) => d.id.startsWith('WI-'))
          .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn)
          .sort(compareLatestFirst);
        setOfflineCache('waste_in', listIn);
        onWasteIn(listIn);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'waste_b3');
      }
    );

    const unsubOut = onSnapshot(
      qOut,
      (snapshot) => {
        const listOut = snapshot.docs
          .filter((d) => d.id.startsWith('WO-'))
          .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut)
          .sort(compareLatestFirst);
        setOfflineCache('waste_out', listOut);
        onWasteOut(listOut);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'waste_b3');
      }
    );

    return () => {
      unsubIn();
      unsubOut();
    };
  },

  fetchAllHistory: async (): Promise<{ wasteIn: WasteIn[]; wasteOut: WasteOut[] }> => {
    const snap = await getDocs(collection(db, 'waste_b3'));
    const wasteIn = snap.docs
      .filter((d) => d.id.startsWith('WI-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn)
      .sort(compareLatestFirst);
    const wasteOut = snap.docs
      .filter((d) => d.id.startsWith('WO-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut)
      .sort(compareLatestFirst);
    return { wasteIn, wasteOut };
  },

  addIn: async (item: Omit<WasteIn, 'id'>): Promise<WasteIn> => {
    const id = `WI-${crypto.randomUUID()}`;
    const newItem: WasteIn = {
      ...item,
      generatedDate: item.generatedDate || item.dateIn,
      unit: item.unit || 'kg',
      id,
    };

    const parseResult = WasteInSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'waste_b3', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'waste_b3',
      module: 'waste_b3',
      recordId: id,
      action: 'insert',
      details: `Mencatat masuk limbah B3 ${item.wasteType} sebesar ${item.weightKg.toLocaleString('id-ID')} ${newItem.unit || 'kg'}`,
      afterData: newItem,
    });
    await batch.commit();

    const docs = getOfflineCache<WasteIn[]>('waste_in', []);
    const updated = [newItem, ...docs.filter((x) => x.id !== id)].sort(compareLatestFirst);
    setOfflineCache('waste_in', updated);

    return newItem;
  },

  deleteIn: async (id: string, reason?: string): Promise<void> => {
    const docRef = doc(db, 'waste_b3', id);
    const targetSnap = await getDoc(docRef);
    if (!targetSnap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const targetIn = ({ ...targetSnap.data({ serverTimestamps: 'estimate' }), id: targetSnap.id }) as WasteIn;

    const snap = await getDocs(collection(db, 'waste_b3'));
    const currentIn = snap.docs
      .filter((d) => d.id.startsWith('WI-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn);
    const currentOut = snap.docs
      .filter((d) => d.id.startsWith('WO-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut);

    const candidateIn = currentIn.filter((x) => x.id !== id);
    const simLedger = buildWasteLedger(candidateIn, currentOut);

    const hasShortfall = currentOut.some((o) => (simLedger.outById[o.id]?.shortfallKg || 0) > 0);
    if (hasShortfall) {
      const currentLedger = buildWasteLedger(currentIn, currentOut);
      const affected = currentOut.filter((o) =>
        currentLedger.outById[o.id]?.allocations.some((a) => a.inId === id)
      );
      const manifestList = affected.map((m) => m.manifestNo || m.id).join(', ');
      throw new Error(`Tidak dapat menghapus: limbah pada batch ${id} sudah dikeluarkan lewat manifest ${manifestList || 'pengeluaran B3'}.`);
    }

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'waste_b3',
      module: 'waste_b3',
      recordId: id,
      action: 'delete',
      details: `Menghapus catatan masuk limbah B3 ${id} (Jenis: ${targetIn.wasteType || '-'}, TPS: ${targetIn.tpsLocation || '-'}, Berat: ${targetIn.weightKg ?? 0} ${targetIn.unit || 'kg'}, Tgl: ${targetIn.dateIn || '-'})`,
      beforeData: targetIn,
      correctionReason: reason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<WasteIn[]>('waste_in', []);
    const updated = docs.filter((x) => x.id !== id);
    setOfflineCache('waste_in', updated);
  },

  updateIn: async (id: string, item: Partial<WasteIn>, reason?: string): Promise<void> => {
    const snapAll = await getDocs(collection(db, 'waste_b3'));
    const currentIn = snapAll.docs
      .filter((d) => d.id.startsWith('WI-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn);
    const currentOut = snapAll.docs
      .filter((d) => d.id.startsWith('WO-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut);

    const oldData = currentIn.find((x) => x.id === id);
    if (!oldData) throw new Error('Manifest masuk tidak ditemukan');
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = WasteInSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const candidateIn = currentIn.map((x) => (x.id === id ? updatedItem : x));
    const simLedger = buildWasteLedger(candidateIn, currentOut);
    const starved = currentOut.find((o) => (simLedger.outById[o.id]?.shortfallKg || 0) > 0);
    if (starved) {
      const shortfallKg = simLedger.outById[starved.id]?.shortfallKg || 0;
      throw new Error(`Tidak dapat memperbarui batch masuk ${id}: perubahan menyebabkan kekurangan stok pada manifest ${starved.manifestNo || starved.id} sebesar ${shortfallKg.toLocaleString('id-ID')} Kg.`);
    }

    const docRef = doc(db, 'waste_b3', id);
    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'waste_b3',
      module: 'waste_b3',
      recordId: id,
      action: 'update',
      details: `Mengubah manifest masuk limbah B3 ${updatedItem.wasteType} (${updatedItem.weightKg.toLocaleString('id-ID')} ${updatedItem.unit || 'kg'})`,
      beforeData: oldData,
      afterData: updatedItem,
      correctionReason: reason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<WasteIn[]>('waste_in', []);
    const updatedDocs = docs.map((x) => (x.id === id ? updatedItem : x)).sort(compareLatestFirst);
    setOfflineCache('waste_in', updatedDocs);
  },

  addOut: async (
    item: Omit<WasteOut, 'id'>,
    options?: { correctionOverride?: { authorized: boolean; reason?: string } }
  ): Promise<WasteOut> => {
    const id = `WO-${crypto.randomUUID()}`;
    const newItem: WasteOut = {
      ...item,
      unit: item.unit || 'kg',
      id,
    };

    const parseResult = WasteOutSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const snapAll = await getDocs(collection(db, 'waste_b3'));
    const currentIn = snapAll.docs
      .filter((d) => d.id.startsWith('WI-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn);
    const currentOut = snapAll.docs
      .filter((d) => d.id.startsWith('WO-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut);

    const sim = simulateOutflowValidation(
      currentIn,
      currentOut,
      newItem,
      false,
      options?.correctionOverride
    );
    if (!sim.isValid) {
      throw new Error(sim.errorMessage || 'Validasi stok limbah B3 gagal.');
    }

    const candidateOut = [...currentOut, newItem];
    const ledger = buildWasteLedger(currentIn, candidateOut);
    const outInfo = ledger.outById[id];
    const remainingStock = ledger.stocks.find((s) => s.wasteType === item.wasteType)?.currentStock ?? 0;
    const allocationsSummary =
      (outInfo?.allocations || [])
        .map((a) => `${a.inId} (${a.kg.toLocaleString('id-ID')} Kg)`)
        .join(', ') || 'Tanpa alokasi';

    const batch = writeBatch(db);
    batch.set(doc(db, 'waste_b3', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'waste_b3',
      module: 'waste_b3',
      recordId: id,
      action: 'insert',
      details: `Mencatat keluar transpor limbah B3 No Manifest: ${item.manifestNo} (${item.weightKg.toLocaleString('id-ID')} ${newItem.unit || 'kg'}, Jenis: ${item.wasteType}). Alokasi batch: ${allocationsSummary}. Sisa stok: ${remainingStock.toLocaleString('id-ID')} Kg.`,
      afterData: newItem,
      correctionReason: options?.correctionOverride?.authorized ? options.correctionOverride.reason || null : null,
    });
    await batch.commit();

    const docs = getOfflineCache<WasteOut[]>('waste_out', []);
    const updated = [newItem, ...docs.filter((x) => x.id !== id)].sort(compareLatestFirst);
    setOfflineCache('waste_out', updated);

    return newItem;
  },

  deleteOut: async (id: string, reason?: string): Promise<void> => {
    const docRef = doc(db, 'waste_b3', id);
    const targetSnap = await getDoc(docRef);
    if (!targetSnap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = ({ ...targetSnap.data({ serverTimestamps: 'estimate' }), id: targetSnap.id }) as WasteOut;

    const snapAll = await getDocs(collection(db, 'waste_b3'));
    const currentIn = snapAll.docs
      .filter((d) => d.id.startsWith('WI-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn);
    const currentOut = snapAll.docs
      .filter((d) => d.id.startsWith('WO-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut);

    const candidateOut = currentOut.filter((x) => x.id !== id);
    const simLedger = buildWasteLedger(currentIn, candidateOut);
    const remainingStock = oldData
      ? simLedger.stocks.find((s) => s.wasteType === oldData.wasteType)?.currentStock ?? 0
      : 0;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'waste_b3',
      module: 'waste_b3',
      recordId: id,
      action: 'delete',
      details: `Menghapus manifest keluar limbah B3 ${id} (No Manifest: ${oldData.manifestNo || '-'}, Jenis: ${oldData.wasteType || '-'}, Berat: ${oldData.weightKg ?? 0} ${oldData.unit || 'kg'}, Transporter: ${oldData.transporter || '-'}). Sisa stok sesudahnya: ${remainingStock.toLocaleString('id-ID')} Kg.`,
      beforeData: oldData,
      correctionReason: reason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<WasteOut[]>('waste_out', []);
    const updated = docs.filter((x) => x.id !== id);
    setOfflineCache('waste_out', updated);
  },

  updateOut: async (
    id: string,
    item: Partial<WasteOut>,
    options?: { correctionOverride?: { authorized: boolean; reason?: string } }
  ): Promise<void> => {
    const snapAll = await getDocs(collection(db, 'waste_b3'));
    const currentIn = snapAll.docs
      .filter((d) => d.id.startsWith('WI-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteIn);
    const currentOut = snapAll.docs
      .filter((d) => d.id.startsWith('WO-'))
      .map((d) => ({ ...d.data({ serverTimestamps: 'estimate' }), id: d.id }) as WasteOut);

    const oldData = currentOut.find((x) => x.id === id);
    if (!oldData) throw new Error('Manifest keluar tidak ditemukan');
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = WasteOutSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const sim = simulateOutflowValidation(
      currentIn,
      currentOut,
      updatedItem,
      true,
      options?.correctionOverride
    );
    if (!sim.isValid) {
      throw new Error(sim.errorMessage || 'Validasi perubahan manifest keluar gagal.');
    }

    const candidateOut = currentOut.map((x) => (x.id === id ? updatedItem : x));
    const ledger = buildWasteLedger(currentIn, candidateOut);
    const outInfo = ledger.outById[id];
    const remainingStock = ledger.stocks.find((s) => s.wasteType === updatedItem.wasteType)?.currentStock ?? 0;
    const allocationsSummary =
      (outInfo?.allocations || [])
        .map((a) => `${a.inId} (${a.kg.toLocaleString('id-ID')} Kg)`)
        .join(', ') || 'Tanpa alokasi';

    const docRef = doc(db, 'waste_b3', id);
    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'waste_b3',
      module: 'waste_b3',
      recordId: id,
      action: 'update',
      details: `Mengubah manifest keluar limbah B3 No Manifest: ${updatedItem.manifestNo} (${updatedItem.weightKg.toLocaleString('id-ID')} ${updatedItem.unit || 'kg'}). Alokasi batch: ${allocationsSummary}. Sisa stok: ${remainingStock.toLocaleString('id-ID')} Kg.`,
      beforeData: oldData,
      afterData: updatedItem,
      correctionReason: options?.correctionOverride?.reason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<WasteOut[]>('waste_out', []);
    const updatedDocs = docs.map((x) => (x.id === id ? updatedItem : x)).sort(compareLatestFirst);
    setOfflineCache('waste_out', updatedDocs);
  },
};

export const solidWasteService = {
  subscribe: (callback: (data: SolidWasteData[]) => void, options?: { cutoffDate?: string }) => {
    const cached = getOfflineCache<SolidWasteData[]>('solid_waste', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const cutoff = options?.cutoffDate ?? get12MonthsCutoffISO();
    const q = query(
      collection(db, 'solid_waste'),
      where('date', '>=', cutoff),
      orderBy('date', 'desc')
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as SolidWasteData);
        setOfflineCache('solid_waste', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'solid_waste');
      }
    );
  },

  fetchOlder: (beforeDate: string, limitCount = 200) =>
    fetchPagedBefore<SolidWasteData>('solid_waste', 'date', beforeDate, limitCount),

  add: async (item: Omit<SolidWasteData, 'id'>): Promise<SolidWasteData> => {
    const id = `SLW-${crypto.randomUUID()}`;
    const newItem: SolidWasteData = { ...item, id };

    const parseResult = SolidWasteSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'solid_waste', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'solid_waste',
      recordId: id,
      action: 'insert',
      details: `Menambah data pengolahan sampah tanggal ${item.date} dari sumber ${item.source}`,
    });
    await batch.commit();

    const targetPct = getCachedThresholdsConfig()?.solidWasteTargetPct ?? DEFAULT_INTERNAL_THRESHOLDS.solidWasteTargetPct;
    const totalGen = item.organicKg + item.inorganicKg + item.residueKg;
    const totalProcessed = item.compostedKg + item.recycledKg;
    const recoveryPct = totalGen > 0 ? (totalProcessed / totalGen) * 100 : 0;

    if (recoveryPct < targetPct && totalGen > 10) {
      try {
        await notificationService.add({
          type: 'Warning',
          category: 'Solid Waste',
          title: 'Rasio Pemrosesan Sampah Di Bawah Target Internal',
          message: `Rasio pemrosesan sampah untuk sumber ${item.source} sebesar ${recoveryPct.toFixed(1)}% di bawah target internal perusahaan (${targetPct}% — mengacu arah Jakstranas; perlu penetapan manajemen). Optimalkan komposter & pemilahan anorganik!`,
        });
      } catch {
        // Non-fatal
      }
    }

    return newItem;
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'solid_waste', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as SolidWasteData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'solid_waste',
      recordId: id,
      action: 'delete',
      details: `Menghapus data pengolahan sampah tanggal ${oldData.date || '-'} dari sumber ${oldData.source || '-'} (Total timbulan: ${(oldData.organicKg || 0) + (oldData.inorganicKg || 0) + (oldData.residueKg || 0)} kg)`,
    });
    await batch.commit();

    const docs = getOfflineCache<SolidWasteData[]>('solid_waste', []);
    const updated = docs.filter((x) => x.id !== id);
    setOfflineCache('solid_waste', updated);
  },

  update: async (id: string, item: Partial<SolidWasteData>): Promise<void> => {
    const docRef = doc(db, 'solid_waste', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data sampah tidak ditemukan');
    const oldData = snap.data() as SolidWasteData;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = SolidWasteSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'solid_waste',
      recordId: id,
      action: 'update',
      details: `Mengubah data pengolahan sampah tanggal ${updatedItem.date} dari sumber ${updatedItem.source}`,
    });
    await batch.commit();

    const docs = getOfflineCache<SolidWasteData[]>('solid_waste', []);
    const updatedDocs = docs.map((x) => (x.id === id ? updatedItem : x));
    setOfflineCache('solid_waste', updatedDocs);
  },
};

export const wasteStorageRuleService = {
  subscribe: (callback: (data: WasteStorageRule[]) => void) => {
    const cached = getOfflineCache<WasteStorageRule[]>('waste_storage_rules', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'waste_storage_rules'), orderBy('wasteCode', 'asc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as WasteStorageRule);
        setOfflineCache('waste_storage_rules', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'waste_storage_rules');
      }
    );
  },

  add: async (item: Omit<WasteStorageRule, 'id'>): Promise<WasteStorageRule> => {
    const id = `WSR-${crypto.randomUUID()}`;
    const newItem: WasteStorageRule = { ...item, id };
    const parseResult = WasteStorageRuleSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'waste_storage_rules', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'waste_storage_rules',
      module: 'waste_b3',
      recordId: id,
      action: 'insert',
      details: `Menambah master masa simpan LB3 ${item.wasteCode} (${item.wasteName}, ${item.generationBand}: ${item.maxStorageDays ?? 'Belum diisi'} hari)`,
    });
    await batch.commit();
    return newItem;
  },

  update: async (id: string, item: Partial<WasteStorageRule>): Promise<void> => {
    const docRef = doc(db, 'waste_storage_rules', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Aturan masa simpan tidak ditemukan.');
    const oldData = snap.data() as WasteStorageRule;
    const updatedItem: WasteStorageRule = { ...oldData, ...item, id };
    const parseResult = WasteStorageRuleSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'waste_storage_rules',
      module: 'waste_b3',
      recordId: id,
      action: 'update',
      details: `Memperbarui master masa simpan LB3 ${updatedItem.wasteCode} (${updatedItem.verificationStatus})`,
    });
    await batch.commit();
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'waste_storage_rules', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Aturan masa simpan tidak ditemukan.');
    const oldData = snap.data() as WasteStorageRule;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'waste_storage_rules',
      module: 'waste_b3',
      recordId: id,
      action: 'delete',
      details: `Menghapus master masa simpan LB3 ${oldData.wasteCode || id}`,
    });
    await batch.commit();
  },
};

export const tpsLocationService = {
  subscribe: (callback: (data: TpsLocation[]) => void) => {
    const cached = getOfflineCache<TpsLocation[]>('tps_locations', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'tps_locations'), orderBy('name', 'asc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as TpsLocation);
        setOfflineCache('tps_locations', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'tps_locations');
      }
    );
  },

  add: async (item: Omit<TpsLocation, 'id'>): Promise<TpsLocation> => {
    const id = `TPS-${crypto.randomUUID()}`;
    const newItem: TpsLocation = { ...item, id };
    const parseResult = TpsLocationSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'tps_locations', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'tps_locations',
      module: 'waste_b3',
      recordId: id,
      action: 'insert',
      details: `Menambah master TPS LB3 ${item.name} (Kapasitas: ${item.capacity ?? 'Belum diverifikasi'} ${item.unit})`,
    });
    await batch.commit();
    return newItem;
  },

  update: async (id: string, item: Partial<TpsLocation>): Promise<void> => {
    const docRef = doc(db, 'tps_locations', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Master TPS tidak ditemukan.');
    const updatedItem: TpsLocation = { ...(snap.data() as TpsLocation), ...item, id };
    const parseResult = TpsLocationSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'tps_locations',
      module: 'waste_b3',
      recordId: id,
      action: 'update',
      details: `Memperbarui master TPS LB3 ${updatedItem.name} (${updatedItem.verificationStatus})`,
    });
    await batch.commit();
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'tps_locations', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Master TPS tidak ditemukan.');
    const oldData = snap.data() as TpsLocation;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'tps_locations',
      module: 'waste_b3',
      recordId: id,
      action: 'delete',
      details: `Menghapus master TPS LB3 ${oldData.name || id}`,
    });
    await batch.commit();
  },
};
