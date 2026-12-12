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
  setDoc,
  updateDoc,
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
  AlertNotification,
  CapaData,
  CapaHistory,
  ComplianceCalendarEvent,
  ComplianceMatrixData,
  EnvironmentalCost,
  EnvironmentalDocument,
  ExternalSupervisionData,
  IadlRiskData,
  IncidentData,
  PertekSloData,
  ProperRkabData,
  RegulatoryWatchData,
  ReportingCalendarData,
} from '../../types';
import {
  CapaSchema,
  ComplianceCalendarEventSchema,
  ComplianceMatrixSchema,
  EnvironmentalCostSchema,
  EnvironmentalDocumentSchema,
  ExternalSupervisionSchema,
  IadlRiskSchema,
  IncidentSchema,
  PertekSloSchema,
  ProperRkabSchema,
  RegulatoryWatchSchema,
  ReportingCalendarSchema,
} from '../../utils/validation';
import { REGULATORY_WATCH_SEED_15 } from '../../data/regulations';
import { auditService } from '../auditService';
import { getOfflineCache, setOfflineCache } from '../../utils/googleSync';
import { getTimeMs } from '../../utils/dateUtils';
import {
  asUpdateData,
  handleValidationError,
  stripUndefined,
  trailCreate,
  trailUpdate,
} from './common';

export const notificationService = {
  subscribe: (callback: (data: AlertNotification[]) => void) => {
    const userEmail = auth.currentUser?.email;

    if (!userEmail) {
      callback([]);
      return () => {};
    }

    const cached = getOfflineCache<AlertNotification[]>('notifications', []).filter(
      (n) => n.createdBy === userEmail || n.createdBy === 'system'
    );
    if (cached.length > 0) {
      callback(cached);
    }

    const q = query(
      collection(db, 'notifications'),
      where('createdBy', 'in', [userEmail, 'system'])
    );
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs
          .map((d) => ({ ...d.data(), id: d.id }) as AlertNotification)
          .sort((a, b) => getTimeMs(b.timestamp) - getTimeMs(a.timestamp));
        setOfflineCache('notifications', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'notifications');
      }
    );
  },

  add: async (
    alert: Omit<AlertNotification, 'id' | 'timestamp' | 'read' | 'createdBy'> & { createdBy?: string }
  ): Promise<AlertNotification> => {
    const id = `AL-${crypto.randomUUID()}`;
    const newAlert: AlertNotification = {
      ...alert,
      id,
      timestamp: new Date().toISOString(),
      read: false,
      createdBy: alert.createdBy || 'system',
    };

    await setDoc(doc(db, 'notifications', id), newAlert);
    return newAlert;
  },

  markAsRead: async (id: string, userEmail?: string): Promise<void> => {
    if (!userEmail) return;
    const docRef = doc(db, 'notifications', id);
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      const alert = snap.data() as AlertNotification;
      if (alert.createdBy === 'system') {
        const currentReadBy = alert.readBy || [];
        if (!currentReadBy.includes(userEmail) && currentReadBy.length < 100) {
          await updateDoc(docRef, { readBy: Array.from(new Set([...currentReadBy, userEmail])) });
        }
      } else {
        await updateDoc(docRef, { read: true });
      }
    }
  },

  markAllAsRead: async (alerts: AlertNotification[], userEmail?: string): Promise<void> => {
    if (!userEmail) return;
    const unread = alerts.filter((a) => {
      if (a.createdBy === 'system') {
        const currentReadBy = a.readBy || [];
        return !currentReadBy.includes(userEmail) && currentReadBy.length < 100;
      }
      return !a.read;
    });

    await Promise.all(
      unread.map((alert) => {
        const docRef = doc(db, 'notifications', alert.id);
        if (alert.createdBy === 'system') {
          const nextReadBy = Array.from(new Set([...(alert.readBy || []), userEmail]));
          return updateDoc(docRef, { readBy: nextReadBy });
        }
        return updateDoc(docRef, { read: true });
      })
    );
  },

  clearAll: async (alerts: AlertNotification[], userEmail?: string): Promise<void> => {
    if (!userEmail) return;
    await Promise.all(
      alerts.map((alert) => {
        const docRef = doc(db, 'notifications', alert.id);
        if (alert.createdBy === 'system') {
          const currentCleared = alert.clearedBy || [];
          const currentRead = alert.readBy || [];
          const updates: { clearedBy?: string[]; readBy?: string[] } = {};
          if (!currentCleared.includes(userEmail) && currentCleared.length < 100) {
            updates.clearedBy = Array.from(new Set([...currentCleared, userEmail]));
          }
          if (!currentRead.includes(userEmail) && currentRead.length < 100) {
            updates.readBy = Array.from(new Set([...currentRead, userEmail]));
          }
          if (Object.keys(updates).length === 0) return Promise.resolve();
          return updateDoc(docRef, updates);
        }
        if (alert.createdBy === userEmail) {
          return deleteDoc(docRef);
        }
        return Promise.resolve();
      })
    );
  },
};

export const documentService = {
  subscribeAll: (
    onDocs: (data: EnvironmentalDocument[]) => void,
    onEvents: (data: ComplianceCalendarEvent[]) => void
  ) => {
    const cachedDocs = getOfflineCache<EnvironmentalDocument[]>('documents', []);
    const cachedEvents = getOfflineCache<ComplianceCalendarEvent[]>('compliance_events', []);
    if (cachedDocs.length > 0) onDocs(cachedDocs);
    if (cachedEvents.length > 0) onEvents(cachedEvents);

    const q = collection(db, 'documents');
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs
          .filter((d) => d.id.startsWith('DOC-'))
          .map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalDocument);
        const events = snapshot.docs
          .filter((d) => d.id.startsWith('EV-'))
          .map((d) => ({ ...d.data(), id: d.id }) as ComplianceCalendarEvent);
        setOfflineCache('documents', docs);
        setOfflineCache('compliance_events', events);
        onDocs(docs);
        onEvents(events);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'documents');
      }
    );
  },

  addDoc: async (item: Omit<EnvironmentalDocument, 'id'>): Promise<EnvironmentalDocument> => {
    const id = `DOC-${crypto.randomUUID()}`;
    const newItem: EnvironmentalDocument = { ...item, id };

    const parseResult = EnvironmentalDocumentSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'documents', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'documents',
      recordId: id,
      action: 'insert',
      details: `Menambahkan dokumen lingkungan baru: ${item.name}`,
    });
    await batch.commit();

    return newItem;
  },

  deleteDoc: async (id: string): Promise<void> => {
    const docRef = doc(db, 'documents', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as EnvironmentalDocument;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'documents',
      recordId: id,
      action: 'delete',
      details: `Menghapus dokumen lingkungan: ${oldData.name || '-'} (No: ${oldData.docNo || '-'}, Tipe: ${oldData.type || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<EnvironmentalDocument[]>('documents', []);
    setOfflineCache('documents', docs.filter((x) => x.id !== id));
  },

  updateDoc: async (id: string, item: Partial<EnvironmentalDocument>): Promise<void> => {
    const docRef = doc(db, 'documents', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Dokumen tidak ditemukan');
    const oldData = snap.data() as EnvironmentalDocument;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = EnvironmentalDocumentSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'documents',
      recordId: id,
      action: 'update',
      details: `Mengubah dokumen lingkungan: ${updatedItem.name}`,
    });
    await batch.commit();

    const docs = getOfflineCache<EnvironmentalDocument[]>('documents', []);
    setOfflineCache('documents', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  addEvent: async (item: Omit<ComplianceCalendarEvent, 'id'>): Promise<ComplianceCalendarEvent> => {
    const id = `EV-${crypto.randomUUID()}`;
    const newItem: ComplianceCalendarEvent = { ...item, id };

    const parseResult = ComplianceCalendarEventSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'documents', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'documents',
      recordId: id,
      action: 'insert',
      details: `Menambahkan agenda kepatuhan baru: ${item.title}`,
    });
    await batch.commit();

    return newItem;
  },

  updateEvent: async (id: string, updates: Partial<ComplianceCalendarEvent>): Promise<void> => {
    const docRef = doc(db, 'documents', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Agenda kegiatan tidak ditemukan.');
    }
    const current = snap.data() as ComplianceCalendarEvent;
    const merged = { ...current, ...updates, id };

    const parseResult = ComplianceCalendarEventSchema.safeParse(merged);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...merged, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'documents',
      recordId: id,
      action: 'update',
      details: `Mengubah detail agenda "${current.title}"`,
    });
    await batch.commit();
  },

  deleteEvent: async (id: string): Promise<void> => {
    const docRef = doc(db, 'documents', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as ComplianceCalendarEvent;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'documents',
      recordId: id,
      action: 'delete',
      details: `Menghapus kegiatan agenda: ${oldData.title || '-'} (Tanggal: ${oldData.date || '-'}, Status: ${oldData.status || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ComplianceCalendarEvent[]>('compliance_events', []);
    setOfflineCache('compliance_events', docs.filter((x) => x.id !== id));
  },
};

export const environmentalCostService = {
  subscribe: (callback: (data: EnvironmentalCost[]) => void) => {
    const cached = getOfflineCache<EnvironmentalCost[]>('costs', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const q = query(collection(db, 'costs'), orderBy('year', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as EnvironmentalCost);
        setOfflineCache('costs', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'costs');
      }
    );
  },

  add: async (item: Omit<EnvironmentalCost, 'id'>): Promise<EnvironmentalCost> => {
    const id = `CT-${crypto.randomUUID()}`;
    const newItem: EnvironmentalCost = { ...item, id };

    const parseResult = EnvironmentalCostSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'costs', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'costs',
      recordId: id,
      action: 'insert',
      details: `Mencatat rancangan biaya program ${item.category} periode ${item.period} ${item.year}`,
    });
    await batch.commit();

    return newItem;
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'costs', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as EnvironmentalCost;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'costs',
      recordId: id,
      action: 'delete',
      details: `Menghapus alokasi biaya lingkungan ${id} (Kategori: ${oldData.category || '-'}, Periode: ${oldData.period || '-'} ${oldData.year ?? ''}, OPEX: Rp${(oldData.plannedOpex ?? 0).toLocaleString('id-ID')})`,
    });
    await batch.commit();

    const docs = getOfflineCache<EnvironmentalCost[]>('costs', []);
    setOfflineCache('costs', docs.filter((x) => x.id !== id));
  },

  update: async (id: string, item: Partial<EnvironmentalCost>): Promise<void> => {
    const docRef = doc(db, 'costs', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data biaya tidak ditemukan');
    const oldData = snap.data() as EnvironmentalCost;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = EnvironmentalCostSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'costs',
      recordId: id,
      action: 'update',
      details: `Mengubah alokasi biaya program ${updatedItem.category} periode ${updatedItem.period} ${updatedItem.year}`,
    });
    await batch.commit();

    const docs = getOfflineCache<EnvironmentalCost[]>('costs', []);
    setOfflineCache('costs', docs.map((x) => (x.id === id ? updatedItem : x)));
  },
};

export const capaService = {
  subscribe: (callback: (data: CapaData[]) => void) => {
    try {
      const q = query(collection(db, 'capa'), orderBy('createdAt', 'desc'));
      return onSnapshot(
        q,
        (snapshot) => {
          const data = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as CapaData);
          setOfflineCache('capa', data);
          callback(data);
        },
        (error) => {
          console.warn('CAPA subscription failed, using offline cache', error);
          callback(getOfflineCache<CapaData[]>('capa', []));
        }
      );
    } catch {
      callback(getOfflineCache<CapaData[]>('capa', []));
      return () => {};
    }
  },

  add: async (item: Omit<CapaData, 'id' | 'createdAt'>): Promise<string> => {
    const id = Date.now().toString() + Math.random().toString(36).substring(2, 5);
    const newItem: CapaData = {
      ...item,
      id,
      source: (item.source || '').trim().slice(0, 100) as CapaData['source'],
      title: (item.title || '').trim().slice(0, 300),
      status: (item.status || 'Terbuka').trim().slice(0, 50) as CapaData['status'],
      description: (item.description || '').slice(0, 4000),
      rootCause: item.rootCause ? item.rootCause.slice(0, 4000) : item.rootCause,
      correctiveAction: (item.correctiveAction || '').slice(0, 4000),
      preventiveAction: (item.preventiveAction || '').slice(0, 4000),
      verificationNotes: item.verificationNotes ? item.verificationNotes.slice(0, 4000) : item.verificationNotes,
      pic: (item.pic || '').trim().slice(0, 100),
      createdAt: new Date().toISOString(),
    };
    const parseResult = CapaSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'capa', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'capa',
      action: 'insert',
      recordId: id,
      details: `Created new CAPA record: ${newItem.title}`,
    });
    await batch.commit();

    const docs = getOfflineCache<CapaData[]>('capa', []);
    setOfflineCache('capa', [newItem, ...docs]);
    return id;
  },

  update: async (id: string, item: Partial<CapaData>, historyEntry?: CapaHistory): Promise<void> => {
    const docRef = doc(db, 'capa', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan');

    const oldData = snap.data() as CapaData;
    let updatedHistory = oldData.history || [];

    if (historyEntry) {
      updatedHistory = [...updatedHistory, historyEntry];
    }

    const rawMerged: CapaData = {
      ...oldData,
      ...item,
      id,
      history: updatedHistory,
    };
    const merged: CapaData = {
      ...rawMerged,
      source: (rawMerged.source || '').trim().slice(0, 100) as CapaData['source'],
      title: (rawMerged.title || '').trim().slice(0, 300),
      status: (rawMerged.status || 'Terbuka').trim().slice(0, 50) as CapaData['status'],
      description: (rawMerged.description || '').slice(0, 4000),
      rootCause: rawMerged.rootCause ? rawMerged.rootCause.slice(0, 4000) : rawMerged.rootCause,
      correctiveAction: (rawMerged.correctiveAction || '').slice(0, 4000),
      preventiveAction: (rawMerged.preventiveAction || '').slice(0, 4000),
      verificationNotes: rawMerged.verificationNotes ? rawMerged.verificationNotes.slice(0, 4000) : rawMerged.verificationNotes,
      pic: (rawMerged.pic || '').trim().slice(0, 100),
    };
    const parseResult = CapaSchema.safeParse(merged);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...merged, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'capa',
      action: 'update',
      recordId: id,
      details: `Updated CAPA record status/details.`,
    });
    await batch.commit();

    const docs = getOfflineCache<CapaData[]>('capa', []);
    setOfflineCache('capa', docs.map((x) => (x.id === id ? merged : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'capa', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as CapaData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'capa',
      action: 'delete',
      recordId: id,
      details: `Menghapus temuan CAPA: ${oldData.title || '-'} (Severity: ${oldData.severity || '-'}, Status: ${oldData.status || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<CapaData[]>('capa', []);
    setOfflineCache('capa', docs.filter((x) => x.id !== id));
  },
};

export const complianceMatrixService = {
  subscribe: (callback: (data: ComplianceMatrixData[]) => void) => {
    const cached = getOfflineCache<ComplianceMatrixData[]>('compliance_matrix', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const q = query(collection(db, 'compliance_matrix'), orderBy('period', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ComplianceMatrixData);
        setOfflineCache('compliance_matrix', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'compliance_matrix');
      }
    );
  },

  add: async (item: Omit<ComplianceMatrixData, 'id'>): Promise<ComplianceMatrixData> => {
    const id = `RKL-${crypto.randomUUID()}`;
    const newItem: ComplianceMatrixData = { ...item, id };

    const parseResult = ComplianceMatrixSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const docRef = doc(db, 'compliance_matrix', id);
    const batch = writeBatch(db);
    batch.set(docRef, stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'compliance_matrix',
      action: 'insert',
      recordId: id,
      details: `Created new Compliance Matrix record for ${newItem.period} (${newItem.aspect})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ComplianceMatrixData[]>('compliance_matrix', []);
    setOfflineCache('compliance_matrix', [newItem, ...docs]);

    return newItem;
  },

  update: async (id: string, item: Partial<ComplianceMatrixData>): Promise<void> => {
    const docRef = doc(db, 'compliance_matrix', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data matriks tidak ditemukan');

    const oldData = snap.data() as ComplianceMatrixData;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = ComplianceMatrixSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'compliance_matrix',
      action: 'update',
      recordId: id,
      details: `Updated Compliance Matrix record for ${updatedItem.period} (${updatedItem.aspect})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ComplianceMatrixData[]>('compliance_matrix', []);
    setOfflineCache('compliance_matrix', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'compliance_matrix', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as ComplianceMatrixData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'compliance_matrix',
      action: 'delete',
      recordId: id,
      details: `Menghapus matriks kepatuhan RKL/RPL: ${oldData.aspect || '-'} (Periode: ${oldData.period || '-'}, Target: ${oldData.target || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ComplianceMatrixData[]>('compliance_matrix', []);
    setOfflineCache('compliance_matrix', docs.filter((x) => x.id !== id));
  },
};

export const incidentService = {
  subscribe: (callback: (data: IncidentData[]) => void) => {
    const cached = getOfflineCache<IncidentData[]>('incidents', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const q = query(collection(db, 'incidents'), orderBy('date', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as IncidentData);
        setOfflineCache('incidents', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'incidents');
      }
    );
  },

  add: async (item: Omit<IncidentData, 'id'>): Promise<IncidentData> => {
    const id = `INC-${crypto.randomUUID()}`;
    const newItem: IncidentData = { ...item, id };

    const parseResult = IncidentSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const docRef = doc(db, 'incidents', id);
    const batch = writeBatch(db);
    batch.set(docRef, stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'incidents',
      action: 'insert',
      recordId: id,
      details: `Created new Incident record (${newItem.category} at ${newItem.location})`,
    });
    await batch.commit();

    const docs = getOfflineCache<IncidentData[]>('incidents', []);
    setOfflineCache('incidents', [newItem, ...docs]);

    return newItem;
  },

  update: async (id: string, item: Partial<IncidentData>): Promise<void> => {
    const docRef = doc(db, 'incidents', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data insiden tidak ditemukan');

    const oldData = snap.data() as IncidentData;
    const updatedItem = { ...oldData, ...item, id };

    const parseResult = IncidentSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'incidents',
      action: 'update',
      recordId: id,
      details: `Updated Incident record status to ${updatedItem.status}`,
    });
    await batch.commit();

    const docs = getOfflineCache<IncidentData[]>('incidents', []);
    setOfflineCache('incidents', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'incidents', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as IncidentData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'incidents',
      action: 'delete',
      recordId: id,
      details: `Menghapus catatan insiden: ${oldData.category || '-'} di lokasi ${oldData.location || '-'} (Tgl: ${oldData.date || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<IncidentData[]>('incidents', []);
    setOfflineCache('incidents', docs.filter((x) => x.id !== id));
  },
};

export const regulatoryService = {
  subscribe: (callback: (data: RegulatoryWatchData[]) => void) => {
    const cached = getOfflineCache<RegulatoryWatchData[]>('regulatory', []);
    if (cached.length > 0) {
      callback(cached);
    }
    const q = query(collection(db, 'regulatory'), orderBy('issueDate', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as RegulatoryWatchData);
        setOfflineCache('regulatory', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'regulatory');
      }
    );
  },

  add: async (item: Omit<RegulatoryWatchData, 'id'>): Promise<RegulatoryWatchData> => {
    const id = `REG-${crypto.randomUUID()}`;
    const newItem: RegulatoryWatchData = { ...item, id };

    const parseResult = RegulatoryWatchSchema.safeParse(newItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const docRef = doc(db, 'regulatory', id);
    const batch = writeBatch(db);
    batch.set(docRef, stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'regulatory',
      module: 'regulatory_watch',
      action: 'insert',
      recordId: id,
      details: `Menambahkan Regulatory Watch (${newItem.regulationNo}, status: ${newItem.status})`,
      afterData: newItem,
    });
    await batch.commit();

    const docs = getOfflineCache<RegulatoryWatchData[]>('regulatory', []);
    setOfflineCache('regulatory', [newItem, ...docs]);

    return newItem;
  },

  update: async (id: string, item: Partial<RegulatoryWatchData>, reason?: string): Promise<void> => {
    const docRef = doc(db, 'regulatory', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data regulasi tidak ditemukan');

    const oldData = snap.data() as RegulatoryWatchData;
    const metadataHistory = [...(oldData.metadataHistory || [])];
    if (
      (item.status !== undefined && item.status !== oldData.status) ||
      (item.verificationStatus !== undefined && item.verificationStatus !== oldData.verificationStatus) ||
      (item.effectiveDate !== undefined && item.effectiveDate !== oldData.effectiveDate) ||
      (item.revokedBy !== undefined && item.revokedBy !== oldData.revokedBy) ||
      (item.amendedBy !== undefined && item.amendedBy !== oldData.amendedBy)
    ) {
      metadataHistory.push({
        updatedAt: new Date().toISOString(),
        updatedBy: auth.currentUser?.email || 'system',
        reason: reason || `Pembaruan status/metadata regulasi (${oldData.status} → ${item.status || oldData.status})`,
        previousStatus: oldData.status,
      });
    }

    const updatedItem: RegulatoryWatchData = {
      ...oldData,
      ...item,
      id,
      metadataHistory: metadataHistory.length > 0 ? metadataHistory : oldData.metadataHistory,
    };

    const parseResult = RegulatoryWatchSchema.safeParse(updatedItem);
    if (!parseResult.success) {
      handleValidationError(parseResult.error);
    }

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'regulatory',
      module: 'regulatory_watch',
      action: 'update',
      recordId: id,
      details: `Memperbarui Regulatory Watch ${updatedItem.regulationNo} (${updatedItem.status})`,
      beforeData: oldData,
      afterData: updatedItem,
      correctionReason: reason || null,
    });
    await batch.commit();

    const docs = getOfflineCache<RegulatoryWatchData[]>('regulatory', []);
    setOfflineCache('regulatory', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'regulatory', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    }
    const oldData = snap.data() as RegulatoryWatchData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'regulatory',
      module: 'regulatory_watch',
      action: 'delete',
      recordId: id,
      details: `Menghapus regulasi: ${oldData.regulationNo || '-'} (${oldData.about || '-'})`,
      beforeData: oldData,
    });
    await batch.commit();

    const docs = getOfflineCache<RegulatoryWatchData[]>('regulatory', []);
    setOfflineCache('regulatory', docs.filter((x) => x.id !== id));
  },

  seedLatestRegulations: async (): Promise<{ inserted: number; skipped: number }> => {
    const snap = await getDocs(collection(db, 'regulatory'));
    const existingNorms = new Set(
      snap.docs.map((d) =>
        String((d.data() as RegulatoryWatchData).regulationNo || '')
          .trim()
          .toLowerCase()
          .replace(/\s+/g, ' ')
      )
    );

    let inserted = 0;
    let skipped = 0;
    const newlyInserted: RegulatoryWatchData[] = [];
    const batch = writeBatch(db);

    for (const seed of REGULATORY_WATCH_SEED_15) {
      const normNo = seed.regulationNo.trim().toLowerCase().replace(/\s+/g, ' ');
      if (existingNorms.has(normNo)) {
        skipped += 1;
        continue;
      }
      const id = `REG-${crypto.randomUUID()}`;
      const newItem: RegulatoryWatchData = { ...seed, id };
      const parseResult = RegulatoryWatchSchema.safeParse(newItem);
      if (!parseResult.success) {
        handleValidationError(parseResult.error);
      }
      batch.set(doc(db, 'regulatory', id), stripUndefined({ ...newItem, ...trailCreate() }));
      existingNorms.add(normNo);
      newlyInserted.push(newItem);
      inserted += 1;
    }

    if (inserted > 0) {
      auditService.addToBatch(batch, {
        collection: 'regulatory',
        module: 'regulatory_watch',
        recordId: 'seed-2024-2026',
        action: 'insert',
        details: `Memuat ${inserted} regulasi referensi 2024-2026 (${skipped} dilewati karena sudah ada; item 2025-2026 bertanda MENUNGGU VERIFIKASI)`,
      });
      await batch.commit();
      const docs = getOfflineCache<RegulatoryWatchData[]>('regulatory', []);
      setOfflineCache('regulatory', [...newlyInserted, ...docs]);
    }

    return { inserted, skipped };
  },
};

export const iadlRiskService = {
  subscribe: (callback: (data: IadlRiskData[]) => void) => {
    const cached = getOfflineCache<IadlRiskData[]>('iadl_risk', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'iadl_risk'), orderBy('riskScore', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as IadlRiskData);
        setOfflineCache('iadl_risk', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'iadl_risk');
      }
    );
  },

  add: async (item: Omit<IadlRiskData, 'id'>): Promise<IadlRiskData> => {
    const id = `IADL-${crypto.randomUUID()}`;
    const newItem: IadlRiskData = { ...item, id };
    const parseResult = IadlRiskSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'iadl_risk', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'iadl_risk',
      recordId: id,
      action: 'insert',
      details: `Menambah register IADL ${item.code}: ${item.activity} (Skor Risiko: ${item.riskScore} - ${item.riskLevel})`,
    });
    await batch.commit();

    const docs = getOfflineCache<IadlRiskData[]>('iadl_risk', []);
    setOfflineCache('iadl_risk', [newItem, ...docs]);

    return newItem;
  },

  update: async (id: string, item: Partial<IadlRiskData>): Promise<void> => {
    const docRef = doc(db, 'iadl_risk', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data IADL tidak ditemukan.');
    const updatedItem: IadlRiskData = { ...(snap.data() as IadlRiskData), ...item, id };
    const parseResult = IadlRiskSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'iadl_risk',
      recordId: id,
      action: 'update',
      details: `Memperbarui register IADL ${updatedItem.code} (${updatedItem.riskLevel})`,
    });
    await batch.commit();

    const docs = getOfflineCache<IadlRiskData[]>('iadl_risk', []);
    setOfflineCache('iadl_risk', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'iadl_risk', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as IadlRiskData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'iadl_risk',
      recordId: id,
      action: 'delete',
      details: `Menghapus register IADL ${oldData.code || '-'}: ${oldData.activity || '-'}`,
    });
    await batch.commit();

    const docs = getOfflineCache<IadlRiskData[]>('iadl_risk', []);
    setOfflineCache('iadl_risk', docs.filter((x) => x.id !== id));
  },
};

export const properRkabService = {
  subscribe: (callback: (data: ProperRkabData[]) => void) => {
    const cached = getOfflineCache<ProperRkabData[]>('proper_rkab', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'proper_rkab'), orderBy('year', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ProperRkabData);
        setOfflineCache('proper_rkab', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'proper_rkab');
      }
    );
  },

  add: async (item: Omit<ProperRkabData, 'id'>): Promise<ProperRkabData> => {
    const id = `PRK-${crypto.randomUUID()}`;
    const newItem: ProperRkabData = { ...item, id };
    const parseResult = ProperRkabSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'proper_rkab', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'proper_rkab',
      recordId: id,
      action: 'insert',
      details: `Menambah indikator ${item.recordType} ${item.year} (${item.period}): ${item.indicatorName}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ProperRkabData[]>('proper_rkab', []);
    setOfflineCache('proper_rkab', [newItem, ...docs]);

    return newItem;
  },

  update: async (id: string, item: Partial<ProperRkabData>): Promise<void> => {
    const docRef = doc(db, 'proper_rkab', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data PROPER/RKAB tidak ditemukan.');
    const updatedItem: ProperRkabData = { ...(snap.data() as ProperRkabData), ...item, id };
    const parseResult = ProperRkabSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'proper_rkab',
      recordId: id,
      action: 'update',
      details: `Memperbarui indikator ${updatedItem.recordType}: ${updatedItem.indicatorName}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ProperRkabData[]>('proper_rkab', []);
    setOfflineCache('proper_rkab', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'proper_rkab', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as ProperRkabData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'proper_rkab',
      recordId: id,
      action: 'delete',
      details: `Menghapus indikator ${oldData.recordType || '-'}: ${oldData.indicatorName || '-'}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ProperRkabData[]>('proper_rkab', []);
    setOfflineCache('proper_rkab', docs.filter((x) => x.id !== id));
  },
};

export const pertekSloService = {
  subscribe: (callback: (data: PertekSloData[]) => void) => {
    const cached = getOfflineCache<PertekSloData[]>('pertek_slo', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'pertek_slo'), orderBy('issuedDate', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as PertekSloData);
        setOfflineCache('pertek_slo', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'pertek_slo');
      }
    );
  },

  add: async (item: Omit<PertekSloData, 'id'>): Promise<PertekSloData> => {
    const id = `PTK-${crypto.randomUUID()}`;
    const newItem: PertekSloData = { ...item, id };
    const parseResult = PertekSloSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'pertek_slo', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'pertek_slo',
      recordId: id,
      action: 'insert',
      details: `Menambah register ${item.docKind} (${item.category}): ${item.permitNumber} — ${item.title}`,
    });
    await batch.commit();

    const docs = getOfflineCache<PertekSloData[]>('pertek_slo', []);
    setOfflineCache('pertek_slo', [newItem, ...docs]);
    return newItem;
  },

  update: async (id: string, item: Partial<PertekSloData>): Promise<void> => {
    const docRef = doc(db, 'pertek_slo', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data register Pertek/SLO tidak ditemukan.');
    const updatedItem: PertekSloData = { ...(snap.data() as PertekSloData), ...item, id };
    const parseResult = PertekSloSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'pertek_slo',
      recordId: id,
      action: 'update',
      details: `Memperbarui ${updatedItem.docKind} ${updatedItem.permitNumber} (Status: ${updatedItem.status})`,
    });
    await batch.commit();

    const docs = getOfflineCache<PertekSloData[]>('pertek_slo', []);
    setOfflineCache('pertek_slo', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'pertek_slo', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as PertekSloData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'pertek_slo',
      recordId: id,
      action: 'delete',
      details: `Menghapus register ${oldData.docKind || '-'} ${oldData.permitNumber || '-'} (${oldData.title || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<PertekSloData[]>('pertek_slo', []);
    setOfflineCache('pertek_slo', docs.filter((x) => x.id !== id));
  },
};

export const reportingCalendarService = {
  subscribe: (callback: (data: ReportingCalendarData[]) => void) => {
    const cached = getOfflineCache<ReportingCalendarData[]>('reporting_calendar', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'reporting_calendar'), orderBy('dueDate', 'asc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ReportingCalendarData);
        setOfflineCache('reporting_calendar', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'reporting_calendar');
      }
    );
  },

  add: async (item: Omit<ReportingCalendarData, 'id'>): Promise<ReportingCalendarData> => {
    const id = `RPT-${crypto.randomUUID()}`;
    const newItem: ReportingCalendarData = { ...item, id };
    const parseResult = ReportingCalendarSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'reporting_calendar', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'reporting_calendar',
      recordId: id,
      action: 'insert',
      details: `Menambah jadwal pelaporan ${item.reportType} (${item.periodLabel}), tenggat ${item.dueDate}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReportingCalendarData[]>('reporting_calendar', []);
    setOfflineCache('reporting_calendar', [newItem, ...docs]);
    return newItem;
  },

  update: async (id: string, item: Partial<ReportingCalendarData>): Promise<void> => {
    const docRef = doc(db, 'reporting_calendar', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data jadwal pelaporan tidak ditemukan.');
    const updatedItem: ReportingCalendarData = { ...(snap.data() as ReportingCalendarData), ...item, id };
    const parseResult = ReportingCalendarSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'reporting_calendar',
      recordId: id,
      action: 'update',
      details: `Memperbarui pelaporan ${updatedItem.reportType} (${updatedItem.periodLabel}, status: ${updatedItem.status})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReportingCalendarData[]>('reporting_calendar', []);
    setOfflineCache('reporting_calendar', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'reporting_calendar', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as ReportingCalendarData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'reporting_calendar',
      recordId: id,
      action: 'delete',
      details: `Menghapus jadwal pelaporan ${oldData.reportType || '-'} (${oldData.periodLabel || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ReportingCalendarData[]>('reporting_calendar', []);
    setOfflineCache('reporting_calendar', docs.filter((x) => x.id !== id));
  },
};

export const externalSupervisionService = {
  subscribe: (callback: (data: ExternalSupervisionData[]) => void) => {
    const cached = getOfflineCache<ExternalSupervisionData[]>('external_supervisions', []);
    if (cached.length > 0) callback(cached);
    const q = query(collection(db, 'external_supervisions'), orderBy('inspectionDate', 'desc'));
    return onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => ({ ...d.data(), id: d.id }) as ExternalSupervisionData);
        setOfflineCache('external_supervisions', docs);
        callback(docs);
      },
      (error) => {
        handleFirestoreError(error, OperationType.GET, 'external_supervisions');
      }
    );
  },

  add: async (item: Omit<ExternalSupervisionData, 'id'>): Promise<ExternalSupervisionData> => {
    const id = `SUP-${crypto.randomUUID()}`;
    const newItem: ExternalSupervisionData = { ...item, id };
    const parseResult = ExternalSupervisionSchema.safeParse(newItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.set(doc(db, 'external_supervisions', id), stripUndefined({ ...newItem, ...trailCreate() }));
    auditService.addToBatch(batch, {
      collection: 'external_supervisions',
      recordId: id,
      action: 'insert',
      details: `Mencatat pengawasan eksternal ${item.agency} (${item.officialDocNo}), sanksi: ${item.sanctionCategory}`,
    });
    await batch.commit();

    const docs = getOfflineCache<ExternalSupervisionData[]>('external_supervisions', []);
    setOfflineCache('external_supervisions', [newItem, ...docs]);

    if (item.sanctionCategory !== 'Tidak Ada') {
      try {
        await notificationService.add({
          type: 'Critical',
          category: 'Permit',
          title: `Pengawasan Eksternal: ${item.sanctionCategory}`,
          message: `${item.agency} menerbitkan ${item.officialDocNo} dengan kategori sanksi "${item.sanctionCategory}". Tenggat tindak lanjut: ${item.followUpDeadline}.`,
        });
      } catch {
        // Non-fatal
      }
    }

    return newItem;
  },

  update: async (id: string, item: Partial<ExternalSupervisionData>): Promise<void> => {
    const docRef = doc(db, 'external_supervisions', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data pengawasan eksternal tidak ditemukan.');
    const updatedItem: ExternalSupervisionData = { ...(snap.data() as ExternalSupervisionData), ...item, id };
    const parseResult = ExternalSupervisionSchema.safeParse(updatedItem);
    if (!parseResult.success) handleValidationError(parseResult.error);

    const batch = writeBatch(db);
    batch.update(docRef, asUpdateData({ ...updatedItem, ...trailUpdate() }));
    auditService.addToBatch(batch, {
      collection: 'external_supervisions',
      recordId: id,
      action: 'update',
      details: `Memperbarui tindak lanjut pengawasan ${updatedItem.officialDocNo} (Status: ${updatedItem.resolutionStatus})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ExternalSupervisionData[]>('external_supervisions', []);
    setOfflineCache('external_supervisions', docs.map((x) => (x.id === id ? updatedItem : x)));
  },

  delete: async (id: string): Promise<void> => {
    const docRef = doc(db, 'external_supervisions', id);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('Data tidak ditemukan di server. Muat ulang halaman lalu coba lagi.');
    const oldData = snap.data() as ExternalSupervisionData;

    const batch = writeBatch(db);
    batch.delete(docRef);
    auditService.addToBatch(batch, {
      collection: 'external_supervisions',
      recordId: id,
      action: 'delete',
      details: `Menghapus catatan pengawasan ${oldData.agency || '-'} (${oldData.officialDocNo || '-'})`,
    });
    await batch.commit();

    const docs = getOfflineCache<ExternalSupervisionData[]>('external_supervisions', []);
    setOfflineCache('external_supervisions', docs.filter((x) => x.id !== id));
  },
};
