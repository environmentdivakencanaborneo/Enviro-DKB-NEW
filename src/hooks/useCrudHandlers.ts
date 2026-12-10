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
  const handleAddWastewater = async (
    item: Omit<WastewaterData, 'id' | 'status'>,
    photo?: PhotoUploadInput | null
  ) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Data Kualitas Air Limbah');
      return;
    }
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
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Data Kualitas Air Limbah');
      return;
    }
    try {
      await waterQualityService.update(id, item, photo);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Air Limbah');
      throw e;
    }
  };

  const handleDeleteWastewater = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Data Air Limbah');
      return;
    }
    try {
      await waterQualityService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Data Air Limbah');
    }
  };

  const handleAddSurfaceWater = async (item: Omit<SurfaceWaterData, 'id' | 'status'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Data Kualitas Air Permukaan');
      return;
    }
    try {
      await surfaceWaterService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Air Permukaan');
    }
  };

  const handleUpdateSurfaceWater = async (id: string, item: Partial<SurfaceWaterData>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Data Kualitas Air Permukaan');
      return;
    }
    try {
      await surfaceWaterService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Air Permukaan');
    }
  };

  const handleDeleteSurfaceWater = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Data Kualitas Air Permukaan');
      return;
    }
    try {
      await surfaceWaterService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Data Air Permukaan');
    }
  };

  const handleAddRainfall = async (item: Omit<RainfallData, 'id'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Catatan Curah Hujan');
      return;
    }
    try {
      await rainfallService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Curah Hujan');
    }
  };

  const handleUpdateRainfall = async (id: string, item: Partial<RainfallData>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Catatan Curah Hujan');
      return;
    }
    try {
      await rainfallService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Curah Hujan');
    }
  };

  const handleDeleteRainfall = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Catatan Curah Hujan');
      return;
    }
    try {
      await rainfallService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Catatan Curah Hujan');
    }
  };

  const handleAddNurseryStockOut = async (
    item: Omit<NurseryStockOut, 'id' | 'createdAt' | 'createdBy'>
  ) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Transaksi Bibit Keluar');
      return;
    }
    try {
      await nurseryStockOutService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Transaksi Bibit Keluar');
    }
  };

  const handleUpdateNurseryStockOut = async (
    id: string,
    item: Partial<Omit<NurseryStockOut, 'id' | 'createdBy' | 'createdAt'>>
  ) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Transaksi Bibit Keluar');
      return;
    }
    try {
      await nurseryStockOutService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Transaksi Bibit Keluar');
    }
  };

  const handleDeleteNurseryStockOut = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Transaksi Bibit Keluar');
      return;
    }
    try {
      await nurseryStockOutService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Transaksi Bibit Keluar');
    }
  };

  const handleAddNursery = async (item: Omit<NurseryData, 'id'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Inventaris Nursery/Spesies');
      return;
    }
    try {
      await nurseryService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Nursery');
    }
  };

  const handleUpdateNursery = async (id: string, item: Partial<NurseryData>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Inventaris Nursery/Spesies');
      return;
    }
    try {
      await nurseryService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Nursery');
    }
  };

  const handleDeleteNursery = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Catatan Nursery');
      return;
    }
    try {
      await nurseryService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Catatan Nursery');
    }
  };

  const handleAddPlan = async (item: Omit<ReclamationPlan, 'id'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Rencana/Realisasi Reklamasi');
      return;
    }
    try {
      await reclamationService.addPlan(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Rencana Reklamasi');
      throw e;
    }
  };

  const handleUpdatePlan = async (id: string, item: Partial<ReclamationPlan>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Update Rencana/Realisasi Reklamasi');
      return;
    }
    try {
      await reclamationService.updatePlan(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Rencana Reklamasi');
      throw e;
    }
  };

  const handleDeletePlan = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Rencana/Realisasi Reklamasi');
      return;
    }
    try {
      await reclamationService.deletePlan(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Rencana Reklamasi');
      throw e;
    }
  };

  const handleAddGuarantee = async (item: Omit<ReclamationGuarantee, 'id'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Jaminan Reklamasi');
      return;
    }
    try {
      await reclamationService.addGuarantee(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Jaminan Reklamasi');
      throw e;
    }
  };

  const handleUpdateGuarantee = async (id: string, item: Partial<ReclamationGuarantee>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Jaminan Reklamasi');
      return;
    }
    try {
      await reclamationService.updateGuarantee(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Jaminan Reklamasi');
      throw e;
    }
  };

  const handleDeleteGuarantee = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Jaminan Reklamasi');
      return;
    }
    try {
      await reclamationService.deleteGuarantee(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Jaminan Reklamasi');
      throw e;
    }
  };

  const handleAddWasteIn = async (item: Omit<WasteIn, 'id'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Log Masuk Limbah B3');
      return;
    }
    try {
      await wasteB3Service.addIn(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Log Masuk Limbah B3');
      throw e;
    }
  };

  const handleUpdateWasteIn = async (id: string, item: Partial<WasteIn>, reason?: string) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Log Masuk Limbah B3');
      return;
    }
    try {
      await wasteB3Service.updateIn(id, item, reason);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Log Masuk Limbah B3');
      throw e;
    }
  };

  const handleDeleteWasteIn = async (id: string, reason?: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Log Masuk Limbah B3');
      return;
    }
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
    if (!hasWriteAuthority) {
      showAuthorityWarning('Log Keluar Limbah B3');
      return;
    }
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
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Log Keluar Limbah B3');
      return;
    }
    try {
      await wasteB3Service.updateOut(id, item, options);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Log Keluar Limbah B3');
      throw e;
    }
  };

  const handleDeleteWasteOut = async (id: string, reason?: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Log Keluar Limbah B3');
      return;
    }
    try {
      await wasteB3Service.deleteOut(id, reason);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Log Keluar Limbah B3');
      throw e;
    }
  };

  const handleAddDocument = async (item: Omit<EnvironmentalDocument, 'id'>) => {
    if (!isSuperintendent(profile)) {
      showAuthorityWarning('Tambah Dokumen Lingkungan');
      return;
    }
    try {
      await documentService.addDoc(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Dokumen Lingkungan');
    }
  };

  const handleUpdateDocument = async (id: string, item: Partial<EnvironmentalDocument>) => {
    if (!isSuperintendent(profile)) {
      showAuthorityWarning('Ubah Dokumen Lingkungan');
      return;
    }
    try {
      await documentService.updateDoc(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Dokumen Lingkungan');
    }
  };

  const handleDeleteDocument = async (id: string) => {
    if (!isAdmin(profile)) {
      showAuthorityWarning('Hapus Dokumen Lingkungan');
      return;
    }
    try {
      await documentService.deleteDoc(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Dokumen Lingkungan');
    }
  };

  const handleAddEvent = async (item: Omit<ComplianceCalendarEvent, 'id'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Agenda Kepatuhan');
      return;
    }
    try {
      await documentService.addEvent(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Agenda Kepatuhan');
    }
  };

  const handleUpdateEventStatus = async (id: string, data: Partial<ComplianceCalendarEvent>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Agenda Kepatuhan');
      return;
    }
    try {
      await documentService.updateEvent(id, data);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Agenda Kepatuhan');
    }
  };

  const handleDeleteEvent = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Agenda Kepatuhan');
      return;
    }
    try {
      await documentService.deleteEvent(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Agenda Kepatuhan');
    }
  };

  const handleAddCost = async (item: Omit<EnvironmentalCost, 'id'>) => {
    if (!isSuperintendent(profile)) {
      showAuthorityWarning('Tambah Catatan Biaya Lingkungan');
      return;
    }
    try {
      await environmentalCostService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Catatan Biaya');
    }
  };

  const handleUpdateCost = async (id: string, item: Partial<EnvironmentalCost>) => {
    if (!isSuperintendent(profile)) {
      showAuthorityWarning('Ubah Catatan Biaya Lingkungan');
      return;
    }
    try {
      await environmentalCostService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Catatan Biaya Lingkungan');
    }
  };

  const handleDeleteCost = async (id: string) => {
    if (!isAdmin(profile)) {
      showAuthorityWarning('Hapus Catatan Biaya Lingkungan');
      return;
    }
    try {
      await environmentalCostService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Catatan Biaya Lingkungan');
    }
  };

  const handleAddSolidWaste = async (item: Omit<SolidWasteData, 'id'>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Tambah Data Pengolahan Sampah');
      return;
    }
    try {
      await solidWasteService.add(item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Tambah Data Pengolahan Sampah');
    }
  };

  const handleUpdateSolidWaste = async (id: string, item: Partial<SolidWasteData>) => {
    if (!hasWriteAuthority) {
      showAuthorityWarning('Ubah Data Pengolahan Sampah');
      return;
    }
    try {
      await solidWasteService.update(id, item);
    } catch (e: unknown) {
      handleGlobalError(e, 'Ubah Data Pengolahan Sampah');
    }
  };

  const handleDeleteSolidWaste = async (id: string) => {
    if (!canDelete(profile)) {
      showAuthorityWarning('Hapus Data Pengolahan Sampah');
      return;
    }
    try {
      await solidWasteService.delete(id);
    } catch (e: unknown) {
      handleGlobalError(e, 'Hapus Data Pengolahan Sampah');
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
