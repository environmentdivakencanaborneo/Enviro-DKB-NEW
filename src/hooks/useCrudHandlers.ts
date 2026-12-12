/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertNotification,
  ComplianceCalendarEvent,
  EnvironmentalCost,
  EnvironmentalDocument,
  NurseryData,
  NurseryStockOut,
  RainfallData,
  ReclamationGuarantee,
  ReclamationPlan,
  SolidWasteData,
  SurfaceWaterData,
  UserProfile,
  WasteIn,
  WasteOut,
  WastewaterData,
} from '../types';
import { canDelete, isAdmin, isSuperintendent } from '../services/permissionService';
import { handleGlobalError } from '../utils/errorHandler';
import {
  documentService,
  environmentalCostService,
  notificationService,
  nurseryService,
  nurseryStockOutService,
  rainfallService,
  reclamationService,
  solidWasteService,
  surfaceWaterService,
  wasteB3Service,
  waterQualityService,
} from '../services/dbService';
import type { PhotoUploadInput } from '../services/db/photos';

interface UseCrudHandlersParams {
  profile: UserProfile | null;
  userEmail?: string | null;
  hasWriteAuthority: boolean;
  alerts: AlertNotification[];
  showAuthorityWarning: (actionDesc: string) => void;
}

export function useCrudHandlers({
  profile,
  userEmail,
  hasWriteAuthority,
  alerts,
  showAuthorityWarning,
}: UseCrudHandlersParams) {
  const denyWithAuthority = (actionDesc: string): never => {
    showAuthorityWarning(actionDesc);
    throw new Error(`Akses terbatas: wewenang tidak mencukupi untuk "${actionDesc}".`);
  };

  const handleAddWastewater = async (
    item: Omit<WastewaterData, 'id' | 'status'>,
    photo?: PhotoUploadInput | null
  ) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Data Kualitas Air Limbah');
    try {
      await waterQualityService.add(item, photo);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Air Limbah');
      throw e;
    }
  };

  const handleUpdateWastewater = async (
    id: string,
    item: Partial<WastewaterData>,
    photo?: PhotoUploadInput | null
  ) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Data Kualitas Air Limbah');
    try {
      await waterQualityService.update(id, item, photo);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Air Limbah');
      throw e;
    }
  };

  const handleDeleteWastewater = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Data Air Limbah');
    try {
      await waterQualityService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Data Air Limbah');
      throw e;
    }
  };

  const handleAddSurfaceWater = async (item: Omit<SurfaceWaterData, 'id' | 'status'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Data Kualitas Air Permukaan');
    try {
      await surfaceWaterService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Air Permukaan');
      throw e;
    }
  };

  const handleUpdateSurfaceWater = async (id: string, item: Partial<SurfaceWaterData>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Data Kualitas Air Permukaan');
    try {
      await surfaceWaterService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Air Permukaan');
      throw e;
    }
  };

  const handleDeleteSurfaceWater = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Data Kualitas Air Permukaan');
    try {
      await surfaceWaterService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Data Air Permukaan');
      throw e;
    }
  };

  const handleAddRainfall = async (item: Omit<RainfallData, 'id'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Catatan Curah Hujan');
    try {
      await rainfallService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Curah Hujan');
      throw e;
    }
  };

  const handleUpdateRainfall = async (id: string, item: Partial<RainfallData>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Catatan Curah Hujan');
    try {
      await rainfallService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Curah Hujan');
      throw e;
    }
  };

  const handleDeleteRainfall = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Catatan Curah Hujan');
    try {
      await rainfallService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Catatan Curah Hujan');
      throw e;
    }
  };

  const handleAddNurseryStockOut = async (
    item: Omit<NurseryStockOut, 'id' | 'createdAt' | 'createdBy'>
  ) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Transaksi Bibit Keluar');
    try {
      await nurseryStockOutService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Transaksi Bibit Keluar');
      throw e;
    }
  };

  const handleUpdateNurseryStockOut = async (
    id: string,
    item: Partial<Omit<NurseryStockOut, 'id' | 'createdBy' | 'createdAt'>>
  ) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Transaksi Bibit Keluar');
    try {
      await nurseryStockOutService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Transaksi Bibit Keluar');
      throw e;
    }
  };

  const handleDeleteNurseryStockOut = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Transaksi Bibit Keluar');
    try {
      await nurseryStockOutService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Transaksi Bibit Keluar');
      throw e;
    }
  };

  const handleAddNursery = async (item: Omit<NurseryData, 'id'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Inventaris Nursery/Spesies');
    try {
      await nurseryService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Nursery');
      throw e;
    }
  };

  const handleUpdateNursery = async (id: string, item: Partial<NurseryData>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Inventaris Nursery/Spesies');
    try {
      await nurseryService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Nursery');
      throw e;
    }
  };

  const handleDeleteNursery = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Catatan Nursery');
    try {
      await nurseryService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Catatan Nursery');
      throw e;
    }
  };

  const handleAddPlan = async (item: Omit<ReclamationPlan, 'id'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Rencana/Realisasi Reklamasi');
    try {
      await reclamationService.addPlan(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Rencana Reklamasi');
      throw e;
    }
  };

  const handleUpdatePlan = async (id: string, item: Partial<ReclamationPlan>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Update Rencana/Realisasi Reklamasi');
    try {
      await reclamationService.updatePlan(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Rencana Reklamasi');
      throw e;
    }
  };

  const handleDeletePlan = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Rencana/Realisasi Reklamasi');
    try {
      await reclamationService.deletePlan(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Rencana Reklamasi');
      throw e;
    }
  };

  const handleAddGuarantee = async (item: Omit<ReclamationGuarantee, 'id'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Jaminan Reklamasi');
    try {
      await reclamationService.addGuarantee(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Jaminan Reklamasi');
      throw e;
    }
  };

  const handleUpdateGuarantee = async (id: string, item: Partial<ReclamationGuarantee>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Jaminan Reklamasi');
    try {
      await reclamationService.updateGuarantee(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Jaminan Reklamasi');
      throw e;
    }
  };

  const handleDeleteGuarantee = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Jaminan Reklamasi');
    try {
      await reclamationService.deleteGuarantee(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Jaminan Reklamasi');
      throw e;
    }
  };

  const handleAddWasteIn = async (item: Omit<WasteIn, 'id'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Log Masuk Limbah B3');
    try {
      await wasteB3Service.addIn(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Log Masuk Limbah B3');
      throw e;
    }
  };

  const handleUpdateWasteIn = async (id: string, item: Partial<WasteIn>, reason?: string) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Log Masuk Limbah B3');
    try {
      await wasteB3Service.updateIn(id, item, reason);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Log Masuk Limbah B3');
      throw e;
    }
  };

  const handleDeleteWasteIn = async (id: string, reason?: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Log Masuk Limbah B3');
    try {
      await wasteB3Service.deleteIn(id, reason);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Log Masuk Limbah B3');
      throw e;
    }
  };

  const handleAddWasteOut = async (
    item: Omit<WasteOut, 'id'>,
    options?: { correctionOverride?: { authorized: boolean; reason?: string } }
  ) => {
    if (!hasWriteAuthority) return denyWithAuthority('Log Keluar Limbah B3');
    try {
      await wasteB3Service.addOut(item, options);
    } catch (e: unknown) {
      handleGlobalError(e, 'Log Keluar Limbah B3');
      throw e;
    }
  };

  const handleUpdateWasteOut = async (
    id: string,
    item: Partial<WasteOut>,
    options?: { correctionOverride?: { authorized: boolean; reason?: string } }
  ) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Log Keluar Limbah B3');
    try {
      await wasteB3Service.updateOut(id, item, options);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Log Keluar Limbah B3');
      throw e;
    }
  };

  const handleDeleteWasteOut = async (id: string, reason?: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Log Keluar Limbah B3');
    try {
      await wasteB3Service.deleteOut(id, reason);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Log Keluar Limbah B3');
      throw e;
    }
  };

  const handleAddDocument = async (item: Omit<EnvironmentalDocument, 'id'>) => {
    if (!isSuperintendent(profile)) return denyWithAuthority('Tambah Dokumen Lingkungan');
    try {
      await documentService.addDoc(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Dokumen Lingkungan');
      throw e;
    }
  };

  const handleUpdateDocument = async (id: string, item: Partial<EnvironmentalDocument>) => {
    if (!isSuperintendent(profile)) return denyWithAuthority('Ubah Dokumen Lingkungan');
    try {
      await documentService.updateDoc(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Dokumen Lingkungan');
      throw e;
    }
  };

  const handleDeleteDocument = async (id: string) => {
    if (!isAdmin(profile)) return denyWithAuthority('Hapus Dokumen Lingkungan');
    try {
      await documentService.deleteDoc(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Dokumen Lingkungan');
      throw e;
    }
  };

  const handleAddEvent = async (item: Omit<ComplianceCalendarEvent, 'id'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Agenda Kepatuhan');
    try {
      await documentService.addEvent(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Agenda Kepatuhan');
      throw e;
    }
  };

  const handleUpdateEventStatus = async (id: string, data: Partial<ComplianceCalendarEvent>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Agenda Kepatuhan');
    try {
      await documentService.updateEvent(id, data);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Agenda Kepatuhan');
      throw e;
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Agenda Kepatuhan');
    try {
      await documentService.deleteEvent(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Agenda Kepatuhan');
      throw e;
    }
  };

  const handleAddCost = async (item: Omit<EnvironmentalCost, 'id'>) => {
    if (!isSuperintendent(profile)) return denyWithAuthority('Tambah Catatan Biaya Lingkungan');
    try {
      await environmentalCostService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Catatan Biaya');
      throw e;
    }
  };

  const handleUpdateCost = async (id: string, item: Partial<EnvironmentalCost>) => {
    if (!isSuperintendent(profile)) return denyWithAuthority('Ubah Catatan Biaya Lingkungan');
    try {
      await environmentalCostService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Catatan Biaya Lingkungan');
      throw e;
    }
  };

  const handleDeleteCost = async (id: string) => {
    if (!isAdmin(profile)) return denyWithAuthority('Hapus Catatan Biaya Lingkungan');
    try {
      await environmentalCostService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Catatan Biaya Lingkungan');
      throw e;
    }
  };

  const handleAddSolidWaste = async (item: Omit<SolidWasteData, 'id'>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Tambah Data Pengolahan Sampah');
    try {
      await solidWasteService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Pengolahan Sampah');
      throw e;
    }
  };

  const handleUpdateSolidWaste = async (id: string, item: Partial<SolidWasteData>) => {
    if (!hasWriteAuthority) return denyWithAuthority('Ubah Data Pengolahan Sampah');
    try {
      await solidWasteService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Pengolahan Sampah');
      throw e;
    }
  };

  const handleDeleteSolidWaste = async (id: string) => {
    if (!canDelete(profile)) return denyWithAuthority('Hapus Data Pengolahan Sampah');
    try {
      await solidWasteService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Data Pengolahan Sampah');
      throw e;
    }
  };

  const handleNotificationMarkRead = async (id: string) => {
    try {
      await notificationService.markAsRead(id, userEmail || undefined);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tandai Notifikasi Dibaca');
    }
  };

  const handleNotificationMarkAllRead = async () => {
    try {
      await notificationService.markAllAsRead(alerts, userEmail || undefined);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tandai Semua Notifikasi Dibaca');
    }
  };

  const handleNotificationClearAll = async () => {
    try {
      await notificationService.clearAll(alerts, userEmail || undefined);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Semua Notifikasi');
    }
  };

  return {
    handleAddWastewater,
    handleUpdateWastewater,
    handleDeleteWastewater,
    handleAddSurfaceWater,
    handleUpdateSurfaceWater,
    handleDeleteSurfaceWater,
    handleAddRainfall,
    handleUpdateRainfall,
    handleDeleteRainfall,
    handleAddNurseryStockOut,
    handleUpdateNurseryStockOut,
    handleDeleteNurseryStockOut,
    handleAddNursery,
    handleUpdateNursery,
    handleDeleteNursery,
    handleAddPlan,
    handleUpdatePlan,
    handleDeletePlan,
    handleAddGuarantee,
    handleUpdateGuarantee,
    handleDeleteGuarantee,
    handleAddWasteIn,
    handleUpdateWasteIn,
    handleDeleteWasteIn,
    handleAddWasteOut,
    handleUpdateWasteOut,
    handleDeleteWasteOut,
    handleAddDocument,
    handleUpdateDocument,
    handleDeleteDocument,
    handleAddEvent,
    handleUpdateEventStatus,
    handleDeleteEvent,
    handleAddCost,
    handleUpdateCost,
    handleDeleteCost,
    handleAddSolidWaste,
    handleUpdateSolidWaste,
    handleDeleteSolidWaste,
    handleNotificationMarkRead,
    handleNotificationMarkAllRead,
    handleNotificationClearAll,
  };
}

export type CrudHandlers = ReturnType<typeof useCrudHandlers>;
