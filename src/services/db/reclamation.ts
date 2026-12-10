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
  auth,
  db,
  handleFirestoreError,
  OperationType,
} from '../../utils/firebaseAuth';
import {
  GuaranteeObligation,
  NurseryData,
  NurseryStockOut,
  ReclamationAssessment,
  ReclamationGuarantee,
  ReclamationPlan,
} from '../../types';
import {
  GuaranteeObligationSchema,
  NurserySchema,
  NurseryStockOutSchema,
  ReclamationAssessmentSchema,
  ReclamationGuaranteeSchema,
  ReclamationPlanSchema,
} from '../../utils/validation';
import { auditService } from '../auditService';
import { getOfflineCache, setOfflineCache } from '../../utils/googleSync';
import {
  asUpdateData,
  handleValidationError,
  stripUndefined,
  trailCreate,
  trailUpdate,
} from './common';
import { notificationService } from './compliance';

export const nurseryService = {
  subscribe: (callback: (data: NurseryData[]) => void) => {
    const cached = getOfflineCache<NurseryData[]>('nursery', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const q = query(collection(db, 'nursery'), orderBy('dateIn', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as NurseryData);
        setOfflineCache('nursery', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'nursery');
      }
    );
  },

  add: async (item: Omit<NurseryData, 'id'>): Promise<NurseryData> => {
    const id = `NS-${crypto.randomUUID()}`;
    const newItem: NurseryData = { ...item, id };

    const parseResult = NurserySchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'nursery', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'nursery',
      recordId: id,
      action: 'insert',
      details: `Menambah stok nursery ${item.plantType} sebanyak ${item.quantity} bibit`,
    });
    await batch.commit();

    return newItem;
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'nursery', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as NurseryData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'nursery',
      recordId: id,
      action: 'delete',
      details: `Menghapus bibit nursery: ${oldData.plantType || '-'}, batch: ${oldData.batchCode || '-'}, jumlah: ${oldData.quantity ?? 0}`,
    });
    await batch.commit();

    const docs = getOfflineCache<NurseryData[]>('nursery', []);
    const updated = docs.filter((x) => x.id !== id);
    setOfflineCache('nursery', updated);
  },

  update: async (id: string, item: Partial<NurseryData>): Promise<void> => {
    const docRef = doc(db, 'nursery', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan');
    const oldData = snap.data() as NurseryData;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = NurserySchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'nursery',
      recordId: id,
      action: 'update',
      details: `Mengubah data nursery ${updatedItem.plantType}`,
    });
    await batch.commit();

    const docs = getOfflineCache<NurseryData[]>('nursery', []);
    const updatedDocs = docs.map((x) => (x.id === id ? updatedItem : x));
    setOfflineCache('nursery', updatedDocs);
  },
};

export const nurseryStockOutService = {
  subscribe: (callback: (data: NurseryStockOut[]) => void) => {
    const cached = getOfflineCache<NurseryStockOut[]>('nursery_stock_out', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const q = query(collection(db, 'nursery_stock_out'), orderBy('tanggal', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as NurseryStockOut);
        setOfflineCache('nursery_stock_out', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'nursery_stock_out');
      }
    );
  },

  add: async (item: Omit<NurseryStockOut, 'id' | 'createdAt' | 'createdBy'>): Promise<NurseryStockOut> => {
    const id = `NSO-${crypto.randomUUID()}`;
    const user = auth.currentUser;
    const nowIso = new Date().toISOString();
    const newItem: NurseryStockOut = {
      ...item,
      id,
      createdBy: user?.email || 'system',
      createdAt: nowIso,
    };

    const parseResult = NurseryStockOutSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const nurserySnap = await getDoc(doc(db, 'nursery', item.jenisBibitId));
    if (!nurserySnap.exists()) {
      throw new Error('Data batch bibit di inventaris nursery tidak ditemukan.');
    }
    const totalSeedStock = Number(nurserySnap.data().quantity) || 0;
    const outSnap = await getDocs(
      query(collection(db, 'nursery_stock_out'), where('jenisBibitId', '==', item.jenisBibitId))
    );
    const usedStock = outSnap.docs.reduce((sum, d) => sum + (Number(d.data().jumlahKeluar) || 0), 0);
    const availableStock = Math.max(0, totalSeedStock - usedStock);
    if (item.jumlahKeluar > availableStock) {
      throw new Error(
        `Stok bibit tidak mencukupi. Tersedia: ${availableStock} bibit, diminta: ${item.jumlahKeluar} bibit.`
      );
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'nursery_stock_out', id), stripUndefined({ ...newItem, ...trailCreate(), createdAt: nowIso }));
    auditService.addToBatch(batch, {
      collection: 'nursery_stock_out',
      recordId: id,
      action: 'insert',
      details: `Mengeluarkan stok nursery ${item.namaBibit} sebanyak ${item.jumlahKeluar} bibit`,
    });
    await batch.commit();

    return newItem;
  },

  update: async (
    id: string,
    updates: Partial<Omit<NurseryStockOut, 'id' | 'createdBy' | 'createdAt'>>
  ): Promise<void> => {
    const docRef = doc(db, 'nursery_stock_out', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data pengeluaran bibit tidak ditemukan.');
    }
    const current = snap.data() as NurseryStockOut;
    const user = auth.currentUser;
    const merged = {
      ...current,
      ...updates,
      id,
      updatedBy: user?.email || 'system',
      updatedAt: new Date().toISOString(),
    };

    const parseResult = NurseryStockOutSchema.safeParse(merged);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const nurserySnap = await getDoc(doc(db, 'nursery', merged.jenisBibitId));
    if (!nurserySnap.exists()) {
      throw new Error('Data batch bibit di inventaris nursery tidak ditemukan.');
    }
    const totalSeedStock = Number(nurserySnap.data().quantity) || 0;
    const outSnap = await getDocs(
      query(collection(db, 'nursery_stock_out'), where('jenisBibitId', '==', merged.jenisBibitId))
    );
    const usedByOthers = outSnap.docs
      .filter((d) => d.id !== id)
      .reduce((sum, d) => sum + (Number(d.data().jumlahKeluar) || 0), 0);
    const availableStock = Math.max(0, totalSeedStock - usedByOthers);
    if (merged.jumlahKeluar > availableStock) {
      throw new Error(
        `Stok bibit tidak mencukupi. Tersedia: ${availableStock} bibit, diminta: ${merged.jumlahKeluar} bibit.`
      );
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...merged, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'nursery_stock_out',
      recordId: id,
      action: 'update',
      details: `Mengubah data nursery stock out ${merged.namaBibit}`,
    });
    await batch.commit();
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'nursery_stock_out', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as NurseryStockOut;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'nursery_stock_out',
      recordId: id,
      action: 'delete',
      details: `Menghapus penyaluran bibit: ${oldData.namaBibit || '-'} (Jumlah: ${oldData.jumlahKeluar ?? 0}, Lokasi: ${oldData.lokasiPenanaman || '-'}, Tgl: ${oldData.tanggal || '-'})`,
    });
    await batch.commit();
  },
};

export const reclamationService = {
  subscribeAll: (
    onPlans: (data: ReclamationPlan[]) => void,
    onGuarantees: (data: ReclamationGuarantee[]) => void,
    options?: { includeGuarantees?: boolean }
  ) => {
    const includeGuarantees = options?.includeGuarantees ?? false;
    const cachedPlans = getOfflineCache<ReclamationPlan[]>('reclamation_plans', []);
    if (cachedPlans.length > 0) onPlans(cachedPlans);

    const plansQuery = query(
      collection(db, 'reclamation'),
      where('id', '>=', 'RP-'),
      where('id', '<', 'RP.')
    );
    const unsubPlans = onSnapshot(
      plansQuery,
      (snapshot) => {
        const plans = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ReclamationPlan);
        setOfflineCache('reclamation_plans', plans);
        onPlans(plans);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'reclamation');
      }
    );

    let unsubGuarantees: (() => void) | null = null;
    if (includeGuarantees) {
      const cachedGuarantees = getOfflineCache<ReclamationGuarantee[]>('reclamation_guarantees', []);
      if (cachedGuarantees.length > 0) onGuarantees(cachedGuarantees);
      const guaranteesQuery = query(
        collection(db, 'reclamation'),
        where('id', '>=', 'RG-'),
        where('id', '<', 'RG.')
      );
      unsubGuarantees = onSnapshot(
        guaranteesQuery,
        (snapshot) => {
          const guarantees = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ReclamationGuarantee);
          setOfflineCache('reclamation_guarantees', guarantees);
          onGuarantees(guarantees);
        },
        (error) => {
          handleFirestoreError(error, OperationType.GET, 'reclamation');
        }
      );
    } else {
      onGuarantees([]);
    }

    return () => {
      unsubPlans();
      if (unsubGuarantees) unsubGuarantees();
    };
  },

  addPlan: async (item: Omit<ReclamationPlan, 'id'>): Promise<ReclamationPlan> => {
    const id = `RP-${crypto.randomUUID()}`;
    const newItem: ReclamationPlan = { ...item, id };

    const parseResult = ReclamationPlanSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'reclamation', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'reclamation',
      recordId: id,
      action: 'insert',
      details: `Membuat rencana reklamasi baru di area ${item.areaName} tahun target ${item.targetYear}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReclamationPlan[]>('reclamation_plans', []);
    setOfflineCache('reclamation_plans', [newItem, ...docs.filter((x) => x.id !== id)]);
    return newItem;
  },

  updatePlan: async (id: string, item: Partial<ReclamationPlan>): Promise<void> => {
    const docRef = doc(db, 'reclamation', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Rencana reklamasi tidak ditemukan.');
    }
    const current = snap.data() as ReclamationPlan;
    const merged = { ...current, ...item, id };

    const parseResult = ReclamationPlanSchema.safeParse(merged);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...merged, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'reclamation',
      recordId: id,
      action: 'update',
      details: `Memperbarui rencana reklamasi area ${current.areaName} (Status: ${merged.status})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReclamationPlan[]>('reclamation_plans', []);
    setOfflineCache('reclamation_plans', docs.map((x) => (x.id === id ? merged : x)));

    if (merged.status === 'Completed' && current.status !== 'Completed') {
      try {
        await notificationService.add({
          type: 'Info',
          category: 'Guarantee',
          title: 'Blok Reklamasi Selesai',
          message: `Program revegetasi di blok ${merged.areaName} seluas ${merged.realizedSizeHa || merged.sizeHa} Ha telah dipastikan selesai.`,
        });
      } catch {
        // Non-fatal
      }
    }
  },

  deletePlan: async (id: string): Promise<void> => {
    const docRef = doc(db, 'reclamation', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const current = snap.data() as ReclamationPlan;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'reclamation',
      recordId: id,
      action: 'delete',
      details: `Menghapus rencana reklamasi area: ${current.areaName || '-'}, tahun target: ${current.targetYear ?? '-'}, luas: ${current.sizeHa ?? 0} Ha`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReclamationPlan[]>('reclamation_plans', []);
    setOfflineCache('reclamation_plans', docs.filter((x) => x.id !== id));
  },

  addGuarantee: async (item: Omit<ReclamationGuarantee, 'id'>): Promise<ReclamationGuarantee> => {
    const id = `RG-${crypto.randomUUID()}`;
    const newItem: ReclamationGuarantee = { ...item, id };

    const parseResult = ReclamationGuaranteeSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'reclamation', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'reclamation',
      recordId: id,
      action: 'insert',
      details: `Mendaftarkan jaminan rekening reklamasi baru No: ${item.guaranteeNo}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReclamationGuarantee[]>('reclamation_guarantees', []);
    setOfflineCache('reclamation_guarantees', [newItem, ...docs.filter((x) => x.id !== id)]);
    return newItem;
  },

  deleteGuarantee: async (id: string): Promise<void> => {
    const docRef = doc(db, 'reclamation', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const current = snap.data() as ReclamationGuarantee;
    const valFormatted = new Intl.NumberFormat('id-ID', {
      style: 'currency',
      currency: 'IDR',
      maximumFractionDigits: 0,
    }).format(current.value || 0);

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'reclamation',
      recordId: id,
      action: 'delete',
      details: `Menghapus jaminan reklamasi No: ${current.guaranteeNo || '-'}, Tipe: ${current.guaranteeType || '-'}, Nilai: ${valFormatted}, Penerbit: ${current.issuingInstitution || '-'}, Jatuh Tempo: ${current.dueDate || '-'}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReclamationGuarantee[]>('reclamation_guarantees', []);
    setOfflineCache('reclamation_guarantees', docs.filter((x) => x.id !== id));
  },

  updateGuarantee: async (id: string, item: Partial<ReclamationGuarantee>): Promise<void> => {
    const docRef = doc(db, 'reclamation', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Jaminan tidak ditemukan');
    const oldData = snap.data() as ReclamationGuarantee;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = ReclamationGuaranteeSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'reclamation',
      recordId: id,
      action: 'update',
      details: `Mengubah jaminan reklamasi No: ${updatedItem.guaranteeNo}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReclamationGuarantee[]>('reclamation_guarantees', []);
    setOfflineCache('reclamation_guarantees', docs.map((x) => (x.id === id ? updatedItem : x)));
  },
};

export const guaranteeObligationService = {
  subscribe: (callback: (data: GuaranteeObligation[]) => void) => {
    const cached = getOfflineCache<GuaranteeObligation[]>('guarantee_obligations', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'guarantee_obligations'), orderBy('year', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as GuaranteeObligation);
        setOfflineCache('guarantee_obligations', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'guarantee_obligations');
      }
    );
  },

  add: async (item: Omit<GuaranteeObligation, 'id'>): Promise<GuaranteeObligation> => {
    const id = `GO-${crypto.randomUUID()}`;
    const newItem: GuaranteeObligation = { ...item, id };
    const parseResult = GuaranteeObligationSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'guarantee_obligations', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'guarantee_obligations',
      module: 'reclamation_guarantee',
      recordId: id,
      action: 'insert',
      details: `Menambah kewajiban ${item.category} tahun ${item.year} (SK: ${item.decreeNo}, Nominal: ${item.requiredAmount})`,
    });
    await batch.commit();
    return newItem;
  },

  update: async (id: string, item: Partial<GuaranteeObligation>): Promise<void> => {
    const docRef = doc(db, 'guarantee_obligations', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data kewajiban jaminan tidak ditemukan.');
    const updatedItem: GuaranteeObligation = { ...(snap.data() as GuaranteeObligation), ...item, id };
    const parseResult = GuaranteeObligationSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'guarantee_obligations',
      module: 'reclamation_guarantee',
      recordId: id,
      action: 'update',
      details: `Memperbarui kewajiban ${updatedItem.category} tahun ${updatedItem.year}`,
    });
    await batch.commit();
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'guarantee_obligations', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data kewajiban jaminan tidak ditemukan.');
    const oldData = snap.data() as GuaranteeObligation;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'guarantee_obligations',
      module: 'reclamation_guarantee',
      recordId: id,
      action: 'delete',
      details: `Menghapus kewajiban ${oldData.category} tahun ${oldData.year} (SK: ${oldData.decreeNo})`,
    });
    await batch.commit();
  },
};

export const reclamationAssessmentService = {
  subscribe: (callback: (data: ReclamationAssessment[]) => void) => {
    const cached = getOfflineCache<ReclamationAssessment[]>('reclamation_assessments', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'reclamation_assessments'), orderBy('assessmentDate', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ReclamationAssessment);
        setOfflineCache('reclamation_assessments', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'reclamation_assessments');
      }
    );
  },

  add: async (item: Omit<ReclamationAssessment, 'id'>): Promise<ReclamationAssessment> => {
    const id = `RA-${crypto.randomUUID()}`;
    const newItem: ReclamationAssessment = { ...item, id };
    const parseResult = ReclamationAssessmentSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'reclamation_assessments', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'reclamation_assessments',
      module: 'reclamation',
      recordId: id,
      action: 'insert',
      details: `Mencatat penilaian keberhasilan reklamasi blok ${item.blockName} (${item.assessmentDate}, status: ${item.evaluationStatus})`,
    });
    await batch.commit();
    return newItem;
  },

  update: async (id: string, item: Partial<ReclamationAssessment>): Promise<void> => {
    const docRef = doc(db, 'reclamation_assessments', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data penilaian reklamasi tidak ditemukan.');
    const updatedItem: ReclamationAssessment = { ...(snap.data() as ReclamationAssessment), ...item, id };
    const parseResult = ReclamationAssessmentSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'reclamation_assessments',
      module: 'reclamation',
      recordId: id,
      action: 'update',
      details: `Memperbarui penilaian keberhasilan reklamasi blok ${updatedItem.blockName}`,
    });
    await batch.commit();
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'reclamation_assessments', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data penilaian reklamasi tidak ditemukan.');
    const oldData = snap.data() as ReclamationAssessment;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'reclamation_assessments',
      module: 'reclamation',
      recordId: id,
      action: 'delete',
      details: `Menghapus penilaian reklamasi blok ${oldData.blockName || id} (${oldData.assessmentDate})`,
    });
    await batch.commit();
  },
};
