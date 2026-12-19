/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import Modal from './Modal';
import { 
  ResponsiveContainer, 
  PieChart, 
  Pie, 
  Cell, 
  Tooltip as RechartsTooltip 
} from 'recharts';
import {
  WasteIn,
  WasteOut,
  WasteStock,
  WasteLedgerResult,
  WasteStorageRule,
  TpsLocation,
  WasteUnit,
} from '../types';
import {
  Plus,
  Search,
  Trash2,
  ShieldAlert,
  Calendar,
  ClipboardList,
  Truck,
  Gauge,
  Clock,
  AlertCircle,
  Pencil,
  ArrowUpDown,
  Settings2,
  Warehouse,
} from 'lucide-react';
import {
  wasteB3Catalog,
  findCatalogCode,
  WARNING_STORAGE_LEAD_DAYS,
} from '../constants/wasteCatalog';
import {
  buildWasteLedger,
  compute30DayAvgDailyByWasteCode,
  computeTpsUtilizationByUnit,
  getAvailableStockAtDate,
  simulateOutflowValidation,
  round3,
} from '../utils/wasteLedger';
import {
  wasteStorageRuleService,
  tpsLocationService,
} from '../services/dbService';
import {
  todayLocalISO,
  compareLatestFirst,
  compareCreatedAtFirst,
} from '../utils/dateUtils';
import { handleGlobalError, triggerToast } from '../utils/errorHandler';
import StatusBadge from './StatusBadge';
import EmptyState from './EmptyState';
import {
  NEON_CHART,
  NEON_TOOLTIP_CONTENT_STYLE,
  NEON_TOOLTIP_LABEL_STYLE,
  NEON_TOOLTIP_ITEM_STYLE,
} from '../utils/chartTheme';

interface WasteB3ViewProps {
  wasteIn: WasteIn[];
  wasteOut: WasteOut[];
  wasteStocks: WasteStock[];
  ledger?: WasteLedgerResult;
  wasteStorageRules?: WasteStorageRule[];
  tpsLocations?: TpsLocation[];
  canManageMaster?: boolean;
  hasMoreOlder?: boolean;
  isLoadingOlder?: boolean;
  onLoadAllHistory?: () => void;
  onAddIn: (item: any) => Promise<any> | void;
  onUpdateIn?: (id: string, item: any, reason?: string) => Promise<any> | void;
  onDeleteIn: (id: string, reason?: string) => Promise<any> | void;
  onAddOut: (
    item: any,
    options?: { correctionOverride?: { authorized: boolean; reason?: string } }
  ) => Promise<any> | void;
  onUpdateOut?: (
    id: string,
    item: any,
    options?: { correctionOverride?: { authorized: boolean; reason?: string } }
  ) => Promise<any> | void;
  onDeleteOut: (id: string, reason?: string) => Promise<any> | void;
  canEdit?: boolean;
  canDelete?: boolean;
  canOverrideShortfall?: boolean;
  onUnauthorizedAction?: (action: string) => void;
}

export default function WasteB3View({
  wasteIn,
  wasteOut,
  wasteStocks: _wasteStocks,
  ledger,
  wasteStorageRules = [],
  tpsLocations = [],
  canManageMaster,
  hasMoreOlder = true,
  isLoadingOlder = false,
  onLoadAllHistory,
  onAddIn,
  onUpdateIn,
  onDeleteIn,
  onAddOut,
  onUpdateOut,
  onDeleteOut,
  canEdit = true,
  canDelete = false,
  canOverrideShortfall,
  onUnauthorizedAction
}: WasteB3ViewProps) {
  const allowCorrectionOverride = canOverrideShortfall ?? canDelete;
  const allowManageMaster = canManageMaster ?? canDelete;
  const [activeTab, setActiveTab] = useState<'status' | 'intake' | 'outflow' | 'master'>('status');
  const [deleteConfirm, setDeleteConfirm] = useState<{ id: string; type: 'in' | 'out' | 'rule' | 'tps'; message: string } | null>(null);
  const [deleteReason, setDeleteReason] = useState('');

  // Filter tanggal potong historis (asOfDate)
  const [asOfDate, setAsOfDate] = useState<string>('');

  // Sorting & Filtering State
  const [searchQuery, setSearchQuery] = useState('');
  const [inSortMode, setInSortMode] = useState<'latest' | 'created'>('latest');
  const [outSortMode, setOutSortMode] = useState<'latest' | 'created'>('latest');
  const [onlyRemaining, setOnlyRemaining] = useState(false);

  // EDIT STATE
  const [editingInId, setEditingInId] = useState<string | null>(null);
  const [editingOutId, setEditingOutId] = useState<string | null>(null);
  const [inCorrectionReason, setInCorrectionReason] = useState('');

  // FORM INTAKE STATE
  const [showInForm, setShowInForm] = useState(false);
  const [inDate, setInDate] = useState(todayLocalISO());
  const [inGeneratedDate, setInGeneratedDate] = useState(todayLocalISO());
  const [inGeneratedEdited, setInGeneratedEdited] = useState(false);
  const [inType, setInType] = useState('Aki / Baterai Bekas');
  const [inSource, setInSource] = useState('');
  const [inWeight, setInWeight] = useState<number | ''>('');
  const [inUnit, setInUnit] = useState<WasteUnit>('kg');
  const [inChar, setInChar] = useState<'Flammable' | 'Toxic' | 'Corrosive' | 'Reactive' | 'Infectious'>('Toxic');
  const [inCode, setInCode] = useState('A102d');
  const [inLoc, setInLoc] = useState('TPS B3 Utama');
  const [inOfficer, setInOfficer] = useState('');

  // FORM OUTFLOW STATE
  const [showOutForm, setShowOutForm] = useState(false);
  const [outDate, setOutDate] = useState(todayLocalISO());
  const [outType, setOutType] = useState('Aki / Baterai Bekas');
  const [outWeight, setOutWeight] = useState<number | ''>('');
  const [outUnit, setOutUnit] = useState<WasteUnit>('kg');
  const [outDest, setOutDest] = useState('');
  const [outTrans, setOutTrans] = useState('');
  const [outManifest, setOutManifest] = useState('');
  const [outVehicle, setOutVehicle] = useState('');
  const [outDriver, setOutDriver] = useState('');
  const [outRecipient, setOutRecipient] = useState('');
  const [outOverrideAuthorized, setOutOverrideAuthorized] = useState(false);
  const [outCorrectionReason, setOutCorrectionReason] = useState('');

  // MASTER STORAGE RULES & TPS LOCATIONS STATE (D-03)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [ruleCode, setRuleCode] = useState('A102d');
  const [ruleName, setRuleName] = useState('');
  const [ruleCategory, setRuleCategory] = useState<'Kategori 1' | 'Kategori 2'>('Kategori 1');
  const [ruleSourceType, setRuleSourceType] = useState<WasteStorageRule['sourceType']>('Sumber spesifik umum');
  const [ruleGenBand, setRuleGenBand] = useState<WasteStorageRule['generationBand']>('< 50 kg/hari');
  const [ruleMaxDays, setRuleMaxDays] = useState<string>('');
  const [ruleLegalBasis, setRuleLegalBasis] = useState('PP No. 22 Tahun 2021 Lampiran IX');
  const [ruleRintekNo, setRuleRintekNo] = useState('');
  const [ruleEffectiveFrom, setRuleEffectiveFrom] = useState('');
  const [ruleVerification, setRuleVerification] = useState<'Terverifikasi' | 'Perlu verifikasi'>('Perlu verifikasi');
  const [ruleNotes, setRuleNotes] = useState('');
  const [savingRule, setSavingRule] = useState(false);

  const [editingTpsId, setEditingTpsId] = useState<string | null>(null);
  const [tpsName, setTpsName] = useState('');
  const [tpsRintekNo, setTpsRintekNo] = useState('');
  const [tpsCapacityStr, setTpsCapacityStr] = useState('');
  const [tpsUnit, setTpsUnit] = useState<WasteUnit>('kg');
  const [tpsVerification, setTpsVerification] = useState<'Terverifikasi' | 'Perlu verifikasi'>('Perlu verifikasi');
  const [tpsNotes, setTpsNotes] = useState('');
  const [savingTps, setSavingTps] = useState(false);

  // Hitung ledger aktual (FIFO per batch), menghormati tanggal potong historis asOfDate & wasteStorageRules
  const currentLedger = useMemo(() => {
    if (asOfDate.trim() || wasteStorageRules.length > 0) {
      return buildWasteLedger(wasteIn, wasteOut, {
        asOfDate: asOfDate.trim() || undefined,
        wasteStorageRules,
      });
    }
    return ledger || buildWasteLedger(wasteIn, wasteOut, { wasteStorageRules });
  }, [ledger, wasteIn, wasteOut, asOfDate, wasteStorageRules]);

  const inById = currentLedger.inById;
  const outById = currentLedger.outById;

  const avgDaily30dByCode = useMemo(
    () => compute30DayAvgDailyByWasteCode(wasteIn, asOfDate.trim() || undefined),
    [wasteIn, asOfDate]
  );

  const tpsUtilizations = useMemo(
    () => computeTpsUtilizationByUnit(wasteIn, currentLedger, tpsLocations, asOfDate.trim() || undefined),
    [wasteIn, currentLedger, tpsLocations, asOfDate]
  );

  // Saran autocomplete dari riwayat data transaksi pengeluaran sebelumnya
  const destinationSuggestions = useMemo(() => {
    return Array.from(new Set(wasteOut.map(o => o.destination).filter(Boolean)));
  }, [wasteOut]);

  const transporterSuggestions = useMemo(() => {
    return Array.from(new Set(wasteOut.map(o => o.transporter).filter(Boolean)));
  }, [wasteOut]);

  const vehicleSuggestions = useMemo(() => {
    return Array.from(new Set(wasteOut.map(o => o.vehicleNo).filter(Boolean)));
  }, [wasteOut]);

  const driverSuggestions = useMemo(() => {
    return Array.from(new Set(wasteOut.map(o => o.driverName).filter(Boolean)));
  }, [wasteOut]);

  const recipientSuggestions = useMemo(() => {
    return Array.from(new Set(wasteOut.map(o => o.recipient).filter(Boolean)));
  }, [wasteOut]);

  // Hitung stok tersedia secara realtime pada form pengeluaran
  const availableStockForSelectedOut = useMemo(() => {
    return getAvailableStockAtDate(wasteIn, wasteOut, outType, outDate, editingOutId);
  }, [wasteIn, wasteOut, outType, outDate, editingOutId]);

  const simulatedRemainingStock = useMemo(() => {
    const w = typeof outWeight === 'number' ? outWeight : 0;
    return round3(availableStockForSelectedOut - w);
  }, [availableStockForSelectedOut, outWeight]);

  // Reset form Masuk
  const resetInForm = () => {
    const today = todayLocalISO();
    setEditingInId(null);
    setInDate(today);
    setInGeneratedDate(today);
    setInGeneratedEdited(false);
    setInType('Aki / Baterai Bekas');
    setInSource('');
    setInWeight('');
    setInUnit('kg');
    setInChar('Toxic');
    setInCode('A102d');
    setInLoc(tpsLocations[0]?.name || 'TPS B3 Utama');
    setInOfficer('');
    setInCorrectionReason('');
    setShowInForm(false);
  };

  // Reset form Keluar
  const resetOutForm = () => {
    setEditingOutId(null);
    setOutDate(todayLocalISO());
    setOutType('Aki / Baterai Bekas');
    setOutWeight('');
    setOutUnit('kg');
    setOutDest('');
    setOutTrans('');
    setOutManifest('');
    setOutVehicle('');
    setOutDriver('');
    setOutRecipient('');
    setOutOverrideAuthorized(false);
    setOutCorrectionReason('');
    setShowOutForm(false);
  };

  const startEditIn = (item: WasteIn) => {
    if (!canEdit) {
      if (onUnauthorizedAction) onUnauthorizedAction("Ubah Log Masuk Limbah B3");
      return;
    }
    setEditingInId(item.id);
    setInDate(item.dateIn);
    setInGeneratedDate(item.generatedDate || item.dateIn);
    setInGeneratedEdited(Boolean(item.generatedDate));
    setInType(item.wasteType);
    setInSource(item.source);
    setInWeight(item.weightKg);
    setInUnit(item.unit || 'kg');
    setInChar(item.characteristic);
    setInCode(item.code);
    setInLoc(item.tpsLocation);
    setInOfficer(item.officer);
    setInCorrectionReason('');
    setShowInForm(true);
  };

  const startEditOut = (item: WasteOut) => {
    if (!canEdit) {
      if (onUnauthorizedAction) onUnauthorizedAction("Ubah Log Keluar Limbah B3");
      return;
    }
    setEditingOutId(item.id);
    setOutDate(item.dateOut);
    setOutType(item.wasteType);
    setOutWeight(item.weightKg);
    setOutUnit(item.unit || 'kg');
    setOutDest(item.destination);
    setOutTrans(item.transporter);
    setOutManifest(item.manifestNo);
    setOutVehicle(item.vehicleNo);
    setOutDriver(item.driverName);
    setOutRecipient(item.recipient);
    setOutOverrideAuthorized(false);
    setOutCorrectionReason('');
    setShowOutForm(true);
  };

  // Submission handler untuk form Masuk
  const handleInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      if (onUnauthorizedAction) onUnauthorizedAction("Registrasi Stok Masuk Limbah B3");
      return;
    }
    if (!inOfficer.trim() || !inCode.trim()) {
      triggerToast("Lengkapi kolom penanggung jawab & kode limbah Permen LHK No. 6 Tahun 2021.", "warning");
      return;
    }
    const weightNum = Number(inWeight);
    if (!Number.isFinite(weightNum) || weightNum <= 0) {
      triggerToast("Berat volume masuk harus lebih dari 0 Kg.", "warning");
      return;
    }
    if (editingInId && inCorrectionReason.trim().length > 0 && inCorrectionReason.trim().length < 5) {
      triggerToast("Alasan koreksi minimal 5 karakter.", "warning");
      return;
    }

    const payload = {
      dateIn: inDate,
      generatedDate: inGeneratedDate || inDate,
      wasteType: inType,
      source: inSource.trim(),
      weightKg: round3(weightNum),
      unit: inUnit,
      characteristic: inChar,
      code: inCode.trim(),
      tpsLocation: inLoc.trim(),
      officer: inOfficer.trim()
    };

    try {
      if (editingInId) {
        if (onUpdateIn) {
          await onUpdateIn(editingInId, payload, inCorrectionReason.trim() || undefined);
        }
      } else {
        await onAddIn(payload);
      }
      resetInForm();
    } catch {
      // Error sudah ditangani dan dimunculkan oleh errorHandler/toast
    }
  };

  // Submission handler untuk form Keluar dengan simulasi seluruh ledger
  const handleOutSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) {
      if (onUnauthorizedAction) onUnauthorizedAction("Catat Pengiriman Keluar Limbah B3");
      return;
    }

    if (!outDriver.trim() || !outRecipient.trim() || !outManifest.trim()) {
      triggerToast("Lengkapi Nomor Manifest, Nama Driver, dan Petugas TPS.", "warning");
      return;
    }

    const weightNum = Number(outWeight);
    if (!Number.isFinite(weightNum) || weightNum <= 0) {
      triggerToast("Berat volume pengeluaran harus lebih dari 0.", "warning");
      return;
    }

    const candidatePayload: WasteOut = {
      id: editingOutId || `WO-TEMP-${Date.now()}`,
      dateOut: outDate,
      wasteType: outType,
      weightKg: round3(weightNum),
      unit: outUnit,
      destination: outDest.trim(),
      transporter: outTrans.trim(),
      manifestNo: outManifest.trim(),
      vehicleNo: outVehicle.trim(),
      driverName: outDriver.trim(),
      recipient: outRecipient.trim()
    };

    const overrideOpts = outOverrideAuthorized && allowCorrectionOverride
      ? { authorized: true, reason: outCorrectionReason.trim() }
      : outCorrectionReason.trim()
      ? { authorized: false, reason: outCorrectionReason.trim() }
      : undefined;

    // Validasi dengan SIMULASI seluruh ledger
    const validation = simulateOutflowValidation(
      wasteIn,
      wasteOut,
      candidatePayload,
      Boolean(editingOutId),
      overrideOpts
    );

    if (!validation.isValid) {
      triggerToast(validation.errorMessage || "Validasi stok limbah B3 gagal.", "error");
      return;
    }

    try {
      const serviceOptions = outOverrideAuthorized && allowCorrectionOverride
        ? { correctionOverride: { authorized: true, reason: outCorrectionReason.trim() } }
        : outCorrectionReason.trim()
        ? { correctionOverride: { authorized: false, reason: outCorrectionReason.trim() } }
        : undefined;
      if (editingOutId) {
        if (onUpdateOut) {
          await onUpdateOut(editingOutId, candidatePayload, serviceOptions);
        }
      } else {
        await onAddOut(candidatePayload, serviceOptions);
      }
      resetOutForm();
    } catch {
      // Error sudah ditangani dan dimunculkan oleh errorHandler/toast
    }
  };

  // Data Terurut & Terfilter untuk Log Masuk (hanya <= asOfDate bila filter historis aktif)
  const sortedWasteIn = useMemo(() => {
    const asOf = asOfDate.trim();
    let list = asOf ? wasteIn.filter((w) => !w.dateIn || w.dateIn <= asOf) : [...wasteIn];

    // Filter "Hanya yang masih ada sisa"
    if (onlyRemaining) {
      list = list.filter(item => {
        const remaining = inById[item.id]?.weightRemaining ?? item.weightKg;
        return remaining > 0;
      });
    }

    // Filter pencarian
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(item => 
        (item.id || '').toLowerCase().includes(q) ||
        (item.wasteType || '').toLowerCase().includes(q) ||
        (item.code || '').toLowerCase().includes(q) ||
        (item.source || '').toLowerCase().includes(q) ||
        (item.tpsLocation || '').toLowerCase().includes(q) ||
        (item.officer || '').toLowerCase().includes(q)
      );
    }

    // Pengurutan
    if (inSortMode === 'created') {
      return list.sort(compareCreatedAtFirst);
    }
    return list.sort(compareLatestFirst);
  }, [wasteIn, inById, onlyRemaining, searchQuery, inSortMode, asOfDate]);

  // Data Terurut & Terfilter untuk Log Keluar (hanya <= asOfDate bila filter historis aktif)
  const sortedWasteOut = useMemo(() => {
    const asOf = asOfDate.trim();
    let list = asOf ? wasteOut.filter((w) => !w.dateOut || w.dateOut <= asOf) : [...wasteOut];

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter(item => 
        (item.manifestNo || '').toLowerCase().includes(q) ||
        (item.wasteType || '').toLowerCase().includes(q) ||
        (item.destination || '').toLowerCase().includes(q) ||
        (item.transporter || '').toLowerCase().includes(q) ||
        (item.vehicleNo || '').toLowerCase().includes(q) ||
        (item.driverName || '').toLowerCase().includes(q) ||
        (item.recipient || '').toLowerCase().includes(q)
      );
    }

    if (outSortMode === 'created') {
      return list.sort(compareCreatedAtFirst);
    }
    return list.sort(compareLatestFirst);
  }, [wasteOut, searchQuery, outSortMode, asOfDate]);

  // Daftar jenis limbah dengan stok negatif untuk banner peringatan
  const negativeStockTypes = useMemo(() => {
    return currentLedger.stocks.filter(s => s.currentStock < 0);
  }, [currentLedger]);

  const totalInAllTps = useMemo(() => {
    return round3(currentLedger.stocks.reduce((sum, s) => sum + s.totalIn, 0));
  }, [currentLedger]);

  const totalOutAllTps = useMemo(() => {
    return round3(currentLedger.stocks.reduce((sum, s) => sum + s.totalOut, 0));
  }, [currentLedger]);

  const totalRemainingStockKg = useMemo(() => {
    return round3(currentLedger.stocks.reduce((sum, s) => sum + Math.max(0, s.currentStock), 0));
  }, [currentLedger]);

  const totalStockAllTps = totalRemainingStockKg;

  const verifiedTpsCount = useMemo(
    () => tpsUtilizations.filter((t) => t.verificationStatus === 'Terverifikasi' && t.capacity !== null).length,
    [tpsUtilizations]
  );

  const resetRuleForm = () => {
    setEditingRuleId(null);
    setRuleCode('A102d');
    setRuleName('');
    setRuleCategory('Kategori 1');
    setRuleSourceType('Sumber spesifik umum');
    setRuleGenBand('< 50 kg/hari');
    setRuleMaxDays('');
    setRuleLegalBasis('PP No. 22 Tahun 2021 Lampiran IX');
    setRuleRintekNo('');
    setRuleEffectiveFrom('');
    setRuleVerification('Perlu verifikasi');
    setRuleNotes('');
  };

  const resetTpsForm = () => {
    setEditingTpsId(null);
    setTpsName('');
    setTpsRintekNo('');
    setTpsCapacityStr('');
    setTpsUnit('kg');
    setTpsVerification('Perlu verifikasi');
    setTpsNotes('');
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowManageMaster) {
      onUnauthorizedAction?.('Kelola Master Masa Simpan LB3');
      return;
    }
    const maxDaysParsed = ruleMaxDays.trim() === '' ? null : Number(ruleMaxDays);
    if (maxDaysParsed !== null && (!Number.isInteger(maxDaysParsed) || maxDaysParsed <= 0)) {
      triggerToast('Maksimal masa simpan harus berupa bilangan bulat > 0 atau kosong.', 'warning');
      return;
    }
    if (ruleVerification === 'Terverifikasi' && maxDaysParsed === null) {
      triggerToast('Isi angka masa simpan (hari) sebelum menandai Terverifikasi.', 'warning');
      return;
    }
    setSavingRule(true);
    try {
      const payload: Omit<WasteStorageRule, 'id'> = {
        wasteCode: ruleCode.trim(),
        wasteName: ruleName.trim(),
        category: ruleCategory,
        sourceType: ruleSourceType,
        generationBand: ruleGenBand,
        maxStorageDays: maxDaysParsed,
        legalBasis: ruleLegalBasis.trim(),
        rintekNo: ruleRintekNo.trim() || null,
        effectiveFrom: ruleEffectiveFrom.trim() || null,
        verificationStatus: ruleVerification,
        notes: ruleNotes.trim() || null,
      };
      if (editingRuleId) {
        await wasteStorageRuleService.update(editingRuleId, payload);
        triggerToast('Aturan masa simpan LB3 berhasil diperbarui.', 'success');
      } else {
        await wasteStorageRuleService.add(payload);
        triggerToast('Aturan masa simpan LB3 berhasil ditambahkan.', 'success');
      }
      resetRuleForm();
    } catch (err: any) {
      triggerToast('Gagal menyimpan aturan masa simpan: ' + (err?.message || 'Unknown error'), 'error');
    } finally {
      setSavingRule(false);
    }
  };

  const handleSaveTps = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowManageMaster) {
      onUnauthorizedAction?.('Kelola Master TPS LB3');
      return;
    }
    const capParsed = tpsCapacityStr.trim() === '' ? null : Number(tpsCapacityStr);
    if (capParsed !== null && (!Number.isFinite(capParsed) || capParsed <= 0)) {
      triggerToast('Kapasitas TPS harus berupa angka > 0 atau kosong.', 'warning');
      return;
    }
    if (tpsVerification === 'Terverifikasi' && capParsed === null) {
      triggerToast('Isi kapasitas TPS sebelum menandai Terverifikasi.', 'warning');
      return;
    }
    setSavingTps(true);
    try {
      const payload: Omit<TpsLocation, 'id'> = {
        name: tpsName.trim(),
        rintekNo: tpsRintekNo.trim() || null,
        capacity: capParsed,
        unit: tpsUnit,
        verificationStatus: tpsVerification,
        notes: tpsNotes.trim() || null,
      };
      if (editingTpsId) {
        await tpsLocationService.update(editingTpsId, payload);
        triggerToast('Master TPS LB3 berhasil diperbarui.', 'success');
      } else {
        await tpsLocationService.add(payload);
        triggerToast('Master TPS LB3 berhasil ditambahkan.', 'success');
      }
      resetTpsForm();
    } catch (err: any) {
      triggerToast('Gagal menyimpan master TPS: ' + (err?.message || 'Unknown error'), 'error');
    } finally {
      setSavingTps(false);
    }
  };

  return (
    <div id="waste-b3-view-wrapper" className="space-y-6 text-text-hi">
      {/* Banner Peringatan Inkonsistensi / Stok Negatif */}
      {currentLedger.hasInconsistency && (
        <div id="waste-inconsistency-banner" className="bg-neon-red/10 border border-neon-red/40 shadow-glow-red rounded-2xl p-4 flex items-start gap-3.5 text-left">
          <ShieldAlert className="h-5 w-5 text-neon-red flex-shrink-0 mt-0.5" />
          <div className="text-xs text-text-hi space-y-1">
            <h4 className="font-bold text-neon-red">Peringatan Konsistensi Neraca Limbah B3</h4>
            {negativeStockTypes.length > 0 ? (
              <p>
                Data tidak konsisten: stok negatif pada{' '}
                <span className="font-bold font-mono tabular-nums text-neon-red">
                  {negativeStockTypes.map(s => `${s.wasteType} (${s.currentStock.toLocaleString('id-ID')} ${s.unit || 'kg'})`).join(', ')}
                </span>.
              </p>
            ) : (
              <p>
                Terdapat pengeluaran manifest yang melebihi stok tersedia per tanggal pengangkutan atau terjadi sebelum tanggal penerimaan limbah.
              </p>
            )}
            <p className="text-[11px] text-text-mid">
              Sistem FIFO melacak setiap pengeluaran terhadap batch penerimaan secara kronologis. Mohon periksa kembali tanggal atau volume pada log masuk dan manifest keluar terkait.
            </p>
          </div>
        </div>
      )}

      {/* Tab Selectors & Cutoff Tanggal Historis */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-neon pb-1">
        <div className="flex flex-wrap">
          <button
            id="waste-tab-status"
            onClick={() => setActiveTab('status')}
            className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'status' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
            }`}
          >
            <Gauge className="h-4 w-4" />
            Status Stok &amp; Kapasitas TPS
          </button>
          <button
            id="waste-tab-intake"
            onClick={() => setActiveTab('intake')}
            className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'intake' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
            }`}
          >
            <ClipboardList className="h-4 w-4" />
            Log Limbah Masuk (Inflow Log)
          </button>
          <button
            id="waste-tab-outflow"
            onClick={() => setActiveTab('outflow')}
            className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'outflow' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
            }`}
          >
            <Truck className="h-4 w-4" />
            Log Manifest Pengeluaran (Outflow Log)
          </button>
          <button
            id="waste-tab-master"
            onClick={() => setActiveTab('master')}
            className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'master' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
            }`}
          >
            <Settings2 className="h-4 w-4" />
            Master Aturan &amp; TPS
          </button>
        </div>

        <div className="flex items-center gap-2 px-2 pb-1.5">
          <Calendar className="h-3.5 w-3.5 text-neon-cyan" />
          <label className="text-[11px] font-mono text-text-mid whitespace-nowrap">Cut-off Historis:</label>
          <input
            id="waste-as-of-date"
            type="date"
            value={asOfDate}
            onChange={(e) => setAsOfDate(e.target.value)}
            className="px-2.5 py-1 text-xs font-mono"
            title="Hitung saldo historis tepat per tanggal ini (abaikan transaksi setelahnya)"
          />
          {asOfDate && (
            <button
              type="button"
              onClick={() => setAsOfDate('')}
              className="px-2 py-1 text-[10px] font-bold text-neon-cyan border border-neon-cyan/40 rounded-lg hover:bg-neon-cyan/10 cursor-pointer"
            >
              Reset Hari Ini
            </button>
          )}
        </div>
      </div>

      {asOfDate && (
        <div className="p-3 rounded-xl bg-neon-cyan/10 border border-neon-cyan/35 text-xs text-text-hi flex items-center justify-between gap-2">
          <span>
            Mode pemeriksaan historis aktif per tanggal <strong className="font-mono text-neon-cyan">{asOfDate}</strong>. Transaksi masuk/keluar setelah tanggal tersebut dikecualikan dari saldo dan umur simpan.
          </span>
        </div>
      )}

      {/* TAB 1: STATUS NERACA & KAPASITAS */}
      {activeTab === 'status' && (
        <div className="space-y-6">
          {/* Bento Header: Kapasitas per TPS (dari Master tps_locations) */}
          <div className="glass-panel rounded-2xl p-5 text-left space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-border-subtle">
              <div>
                <span className="text-[10px] font-bold text-neon-cyan uppercase tracking-wider font-mono">
                  Master Kapasitas &amp; Rintek TPS LB3
                </span>
                <h3 className="text-base font-bold text-text-hi mt-0.5 font-heading">
                  Neraca Akumulasi Persediaan &amp; Utilisasi TPS PT Diva Kencana Borneo
                </h3>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('master')}
                  className="px-3 py-1.5 rounded-xl bg-bg-2 hover:bg-bg-1 border border-border-neon text-xs font-semibold text-neon-cyan cursor-pointer flex items-center gap-1.5"
                >
                  <Warehouse className="h-3.5 w-3.5" />
                  {allowManageMaster ? 'Kelola Master TPS & Masa Simpan' : 'Lihat Master TPS & Masa Simpan'}
                </button>
              </div>
            </div>

            {/* 4 Metric Cards (tanpa asumsi TPS_CAPACITY_KG statis) */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-bg-2/70 border border-border-subtle rounded-xl p-3 text-left">
                <span className="text-[10px] font-mono uppercase text-text-mid block font-semibold">Total Limbah Masuk</span>
                <span className="text-lg font-bold font-mono tabular-nums text-text-hi mt-0.5 block">
                  {totalInAllTps.toLocaleString('id-ID')}
                </span>
                <span className="text-[10px] text-text-low">Kumulatif log masuk</span>
              </div>
              <div className="bg-bg-2/70 border border-border-subtle rounded-xl p-3 text-left">
                <span className="text-[10px] font-mono uppercase text-text-mid block font-semibold">Total Limbah Keluar</span>
                <span className="text-lg font-bold font-mono tabular-nums text-text-hi mt-0.5 block">
                  {totalOutAllTps.toLocaleString('id-ID')}
                </span>
                <span className="text-[10px] text-text-low">Transporter berizin KLH/BPLH</span>
              </div>
              <div className="bg-neon-cyan/10 border border-neon-cyan/35 rounded-xl p-3 text-left shadow-glow-cyan">
                <span className="text-[10px] font-mono uppercase text-neon-cyan block font-bold">Total Stok Aktif</span>
                <span className="text-2xl font-black font-mono tabular-nums text-neon-cyan mt-0.5 block">
                  {totalRemainingStockKg.toLocaleString('id-ID')}
                </span>
                <span className="text-[10px] text-neon-green font-medium">Terdistribusi ke {tpsUtilizations.length} TPS master</span>
              </div>
              <div className="bg-bg-2/70 border border-border-subtle rounded-xl p-3 text-left">
                <span className="text-[10px] font-mono uppercase text-text-mid block font-semibold">TPS Terverifikasi</span>
                <span className="text-lg font-bold font-mono tabular-nums text-text-hi mt-0.5 block">
                  {verifiedTpsCount} / {tpsUtilizations.length} Lokasi
                </span>
                <span className="text-[10px] text-text-low">Kapasitas sesuai Rintek per satuan</span>
              </div>
            </div>

            {/* Per-TPS Capacity Breakdown (hanya satuan sama, tanpa konversi paksa) */}
            {tpsUtilizations.length === 0 ? (
              <div className="p-3.5 rounded-xl bg-neon-amber/10 border border-neon-amber/35 text-xs text-text-hi flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong className="text-neon-amber">Master Lokasi TPS belum diisi:</strong> Kapasitas &amp; persentase okupansi tidak ditampilkan dari asumsi statis. Silakan lengkapi kapasitas resmi per TPS pada tab <strong>Master Aturan &amp; TPS</strong>.
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {tpsUtilizations.map((u) => {
                  const pct = u.utilizationPct ?? 0;
                  return (
                    <div key={u.tpsId} className="p-3.5 rounded-xl bg-bg-2/60 border border-border-subtle space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-text-hi">{u.tpsName}</p>
                          <p className="text-[10px] font-mono text-text-low">
                            Rintek: {u.rintekNo} · Satuan TPS: <strong className="text-neon-cyan">{u.unit}</strong>
                          </p>
                        </div>
                        <StatusBadge
                          size="sm"
                          status={u.verificationStatus}
                          label={u.verificationStatus}
                        />
                      </div>

                      {u.capacity !== null ? (
                        <>
                          <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                            <span className="text-text-mid">
                              Terpakai: <strong className="text-text-hi">{u.usedAmount.toLocaleString('id-ID')} {u.unit}</strong> / {u.capacity.toLocaleString('id-ID')} {u.unit}
                            </span>
                            <span className={`font-bold ${pct > 85 ? 'text-neon-red' : pct > 65 ? 'text-neon-amber' : 'text-neon-green'}`}>
                              {pct.toFixed(1)}%
                            </span>
                          </div>
                          <div className="h-2 w-full bg-bg-0 rounded-full overflow-hidden border border-border-subtle">
                            <div
                              className={`h-full rounded-full transition-all duration-500 ${
                                pct > 85 ? 'bg-neon-red' : pct > 65 ? 'bg-neon-amber' : 'bg-neon-cyan'
                              }`}
                              style={{ width: `${Math.min(100, pct)}%` }}
                            />
                          </div>
                        </>
                      ) : (
                        <p className="text-[11px] text-neon-amber font-semibold">
                          Terpakai ({u.unit}): {u.usedAmount.toLocaleString('id-ID')} {u.unit} — Kapasitas Rintek belum diisi (null).
                        </p>
                      )}

                      {u.mismatchedUnits.length > 0 && (
                        <p className="text-[10px] text-text-low">
                          Catatan: Terdapat stok satuan lain tidak dikonversi:{' '}
                          {u.mismatchedUnits.map((m) => `${m.amount.toLocaleString('id-ID')} ${m.unit}`).join(', ')}.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            <p className="text-[11px] text-text-mid leading-relaxed pt-1">
              Batas waktu penyimpanan limbah B3 di TPS mengikuti Master Masa Simpan terverifikasi atau fallback katalog (<strong className="text-text-hi">90 / 180 / 365 hari</strong>) sesuai PP No. 22/2021 jo. Permen LHK No. 6/2021. Peringatan dini aktif pada <strong className="text-neon-amber">H-{WARNING_STORAGE_LEAD_DAYS} sebelum batas masing-masing spesi</strong>.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left Column: Donut Chart Distribusi Jenis Limbah */}
            <div className="glass-panel rounded-2xl p-5 flex flex-col justify-between text-left">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-mid font-mono">
                  Distribusi Spesi Limbah B3
                </h4>
                <p className="text-[11px] text-text-mid mt-1">Komposisi stok limbah B3 aktif di dalam TPS</p>
              </div>

              <div className="h-60 w-full relative flex items-center justify-center my-3">
                {(() => {
                  const pieData = currentLedger.stocks
                    .filter(s => s.currentStock > 0)
                    .map(s => ({
                      name: s.wasteType.split(' (')[0],
                      fullName: s.wasteType,
                      value: s.currentStock
                    }));
                  const PIE_COLORS = [
                    NEON_CHART.cyan,
                    NEON_CHART.amber,
                    NEON_CHART.violet,
                    NEON_CHART.green,
                    NEON_CHART.red,
                    '#38bdf8',
                    '#f472b6',
                  ];

                  if (totalStockAllTps === 0 || pieData.length === 0) {
                    return (
                      <p className="text-xs text-text-low font-medium">Tidak ada limbah B3 yang tersimpan di TPS saat ini.</p>
                    );
                  }

                  return (
                    <>
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={pieData}
                            cx="50%"
                            cy="50%"
                            innerRadius={65}
                            outerRadius={85}
                            paddingAngle={3}
                            dataKey="value"
                          >
                            {pieData.map((_, index) => (
                              <Cell 
                                key={`cell-${index}`} 
                                fill={PIE_COLORS[index % PIE_COLORS.length]} 
                                stroke="var(--theme-bg-1)" 
                                strokeWidth={2} 
                              />
                            ))}
                          </Pie>
                          <RechartsTooltip 
                            formatter={(value: any, _: any, props: any) => [
                              `${Number(value).toLocaleString('id-ID')} Kg`, 
                              props.payload.fullName
                            ]}
                            contentStyle={NEON_TOOLTIP_CONTENT_STYLE}
                            labelStyle={NEON_TOOLTIP_LABEL_STYLE}
                            itemStyle={NEON_TOOLTIP_ITEM_STYLE}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      
                      {/* Center Overlay Text */}
                      <div className="absolute flex flex-col items-center justify-center pointer-events-none mt-1">
                        <span className="text-[10.5px] text-text-mid uppercase tracking-widest font-mono font-bold">Total TPS</span>
                        <span className="text-base font-black text-text-hi font-mono tabular-nums mt-0.5">{totalStockAllTps.toLocaleString('id-ID')}</span>
                        <span className="text-[10px] text-neon-cyan font-bold block">Kg</span>
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Dynamic Legend */}
              <div className="space-y-2 pt-3 border-t border-border-subtle max-h-40 overflow-y-auto">
                {(() => {
                  const activeStocks = currentLedger.stocks.filter(stock => stock.currentStock > 0);
                  const PIE_COLORS = [
                    NEON_CHART.cyan,
                    NEON_CHART.amber,
                    NEON_CHART.violet,
                    NEON_CHART.green,
                    NEON_CHART.red,
                    '#38bdf8',
                    '#f472b6',
                  ];

                  if (activeStocks.length === 0) {
                    return (
                      <p className="text-[11px] text-center text-text-low">Neraca Kosong</p>
                    );
                  }

                  return activeStocks.map((stock, index) => {
                    const percentage = totalStockAllTps > 0 
                      ? ((stock.currentStock / totalStockAllTps) * 100).toFixed(1)
                      : '0';
                    return (
                      <div key={index} className="flex items-center justify-between text-[11px]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span 
                            className="w-2.5 h-2.5 rounded-full flex-shrink-0" 
                            style={{ backgroundColor: PIE_COLORS[index % PIE_COLORS.length] }} 
                          />
                          <span className="text-text-mid truncate" title={stock.wasteType}>
                            {stock.wasteType}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-text-hi font-bold ml-2.5 whitespace-nowrap">
                          {stock.currentStock.toLocaleString('id-ID')} Kg <span className="text-text-low font-normal">({percentage}%)</span>
                        </span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {/* Right Column: Grid Card Inventaris per Spesi Limbah */}
            <div className="lg:col-span-2 space-y-4">
              <div className="flex items-center justify-between px-1">
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-mid font-mono">
                  Status Neraca Inventaris per Spesi
                </h4>
                <span className="text-[10px] text-text-mid font-mono tabular-nums">
                  {currentLedger.stocks.length} Jenis Limbah Terdata
                </span>
              </div>
              
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {currentLedger.stocks.length === 0 ? (
                  <div className="col-span-2 glass-panel rounded-2xl">
                    <EmptyState
                      title="Belum ada data transaksi penerimaan limbah B3"
                      description="Catat penerimaan limbah B3 masuk ke TPS melalui tab Log Limbah Masuk."
                    />
                  </div>
                ) : (
                  currentLedger.stocks.map((stock, i) => {
                    const maxDays = stock.maxStorageDays || 90;
                    const daysRemaining = maxDays - stock.daysInTps;
                    const isExpired = stock.currentStock > 0 && daysRemaining < 0;
                    const nearExpired = stock.currentStock > 0 && daysRemaining <= WARNING_STORAGE_LEAD_DAYS;
                    const isNegative = stock.currentStock < 0;

                    return (
                      <div 
                        key={i} 
                        className={`neon-card p-5 text-left flex flex-col justify-between min-h-[210px] ${
                          isNegative || isExpired
                            ? 'border-neon-red/60 bg-neon-red/10 shadow-glow-red'
                            : nearExpired 
                            ? 'border-neon-amber/50 bg-neon-amber/5' 
                            : ''
                        }`}
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2 flex-wrap">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-[10px] bg-neon-amber/10 border border-neon-amber/35 text-neon-amber px-2 py-0.5 rounded font-bold font-mono uppercase">
                                KODE: {stock.code}
                              </span>
                              {stock.verificationStatus === 'PERLU VERIFIKASI' && (
                                <span className="text-[10.5px] bg-neon-amber/15 border border-neon-amber/40 text-neon-amber px-1.5 py-0.5 rounded font-bold font-mono uppercase">
                                  PERLU VERIFIKASI RINTEK
                                </span>
                              )}
                            </div>
                            <span className={`text-[10px] px-2 py-0.5 rounded border flex items-center gap-1.5 font-bold font-mono tabular-nums ${
                              stock.currentStock <= 0
                                ? 'bg-bg-2/70 text-text-low border-border-subtle'
                                : isExpired
                                ? 'bg-neon-red/15 text-neon-red border-neon-red/40 animate-critical-pulse'
                                : nearExpired 
                                ? 'bg-neon-amber/15 text-neon-amber border-neon-amber/40' 
                                : 'bg-bg-2/70 text-text-mid border-border-subtle'
                            }`}>
                              <Clock className="h-3.5 w-3.5" />
                              {stock.daysInTps} / {maxDays} Hari
                            </span>
                          </div>
                          <h4 className="text-sm font-bold text-text-hi mt-2.5 leading-snug font-heading">
                            {stock.wasteType}
                          </h4>
                          <p className="text-[11px] text-text-mid mt-0.5 font-mono">
                            Batch Tertua Masuk: {stock.earliestDateIn || '-'} {stock.currentStock > 0 ? `(Sisa ${daysRemaining} hr)` : ''}
                          </p>
                          <p className="text-[10px] text-neon-cyan/90 font-mono mt-0.5">
                            Rata-rata Timbulan 30 Hari: {(stock.avgDaily30d ?? 0).toLocaleString('id-ID')} kg/hari
                          </p>
                          {stock.storageBasis && (
                            <p className="text-[10px] text-text-low mt-1 leading-snug">
                              {stock.storageBasis}
                            </p>
                          )}
                        </div>

                        {/* Stock Balance Gauges */}
                        <div className="mt-4 pt-3 border-t border-border-subtle">
                          <div className="flex items-baseline justify-between mb-2">
                            <span className="text-xs font-semibold text-text-mid">Sisa Stok di TPS:</span>
                            <span className={`text-xl font-black font-mono tabular-nums ${
                              isNegative ? 'text-neon-red' : 'text-neon-cyan'
                            }`}>
                              {stock.currentStock.toLocaleString('id-ID')} {stock.unit || 'kg'}
                            </span>
                          </div>

                          <div className="flex items-center justify-between text-[11px] text-text-mid font-mono tabular-nums pt-1.5 border-t border-border-subtle uppercase">
                            <span>Masuk: <strong className="text-text-hi">{stock.totalIn.toLocaleString('id-ID')} {stock.unit || 'kg'}</strong></span>
                            <span>Keluar: <strong className="text-text-hi">{stock.totalOut.toLocaleString('id-ID')} {stock.unit || 'kg'}</strong></span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: LOG LIMBAH MASUK (INFLOW) */}
      {activeTab === 'intake' && (
        <div className="space-y-4">
          {/* Summary Metric Banner (Total Masuk, Total Keluar, Sisa Stok dalam Kg) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 glass-panel p-3.5 rounded-2xl text-left font-mono tabular-nums">
            <div className="bg-bg-2/70 rounded-xl p-2.5 border border-border-subtle">
              <span className="text-[10px] uppercase text-text-mid block font-sans font-semibold">Total Limbah Masuk</span>
              <span className="text-base font-bold text-text-hi">{totalInAllTps.toLocaleString('id-ID')} Kg</span>
            </div>
            <div className="bg-bg-2/70 rounded-xl p-2.5 border border-border-subtle">
              <span className="text-[10px] uppercase text-text-mid block font-sans font-semibold">Total Limbah Keluar (Diangkut)</span>
              <span className="text-base font-bold text-text-hi">{totalOutAllTps.toLocaleString('id-ID')} Kg</span>
            </div>
            <div className="bg-neon-cyan/10 rounded-xl p-2.5 border border-neon-cyan/35">
              <span className="text-[10px] uppercase text-neon-cyan block font-sans font-bold">Sisa Stok di TPS Saat Ini</span>
              <span className="text-base font-black text-neon-cyan">{totalRemainingStockKg.toLocaleString('id-ID')} Kg</span>
            </div>
          </div>

          {/* Header Action & Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 glass-panel p-4 rounded-2xl">
            <div className="flex flex-wrap items-center gap-3">
              {/* Search Bar */}
              <div className="relative min-w-[220px]">
                <Search className="h-4 w-4 absolute left-3 top-2.5 text-text-low" />
                <input
                  type="text"
                  placeholder="Cari jenis, kode, sumber, ID..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs"
                />
              </div>

              {/* Sorting Selector */}
              <div className="flex items-center gap-1.5 text-xs">
                <ArrowUpDown className="h-3.5 w-3.5 text-text-low" />
                <select
                  value={inSortMode}
                  onChange={(e) => setInSortMode(e.target.value as any)}
                  className="px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="latest">Urutkan: Tanggal transaksi terbaru (default)</option>
                  <option value="created">Urutkan: Waktu input terakhir</option>
                </select>
              </div>

              {/* Checkbox Hanya yang masih ada sisa */}
              <label className="flex items-center gap-2 text-xs font-semibold text-text-hi cursor-pointer select-none bg-bg-2/70 px-3 py-1.5 rounded-xl border border-border-subtle">
                <input
                  type="checkbox"
                  checked={onlyRemaining}
                  onChange={(e) => setOnlyRemaining(e.target.checked)}
                  className="rounded accent-neon-cyan cursor-pointer"
                />
                Hanya yang masih ada sisa
              </label>
            </div>

            <button
              id="waste-in-add-btn"
              onClick={() => {
                if (!canEdit) {
                  if (onUnauthorizedAction) onUnauthorizedAction("Log Masuk Limbah B3");
                  return;
                }
                resetInForm();
                setShowInForm(true);
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 neon-btn-primary rounded-xl text-xs cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Catat Penerimaan Limbah Masuk
            </button>
          </div>

          {/* Form Modal / Dropdown Entry */}
          {showInForm && (
            <form 
              id="waste-in-form"
              onSubmit={handleInSubmit} 
              className="glass-panel p-5 rounded-2xl border-neon-cyan/40 shadow-glow-cyan text-left animate-fade-in"
            >
              <div className="flex items-center justify-between pb-3 border-b border-border-subtle mb-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-neon-cyan font-heading">
                  {editingInId ? `Edit Catatan Masuk Limbah B3 (${editingInId})` : 'Pencatatan Masuk TPS Limbah B3 Baru'}
                </h3>
                <span className="text-[11px] text-text-low font-mono">Permen LHK No. 6/2021</span>
              </div>

              <datalist id="tps-location-suggestions">
                {tpsLocations.map((t) => (
                  <option key={t.id} value={t.name} />
                ))}
              </datalist>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Tanggal Limbah Dihasilkan</label>
                  <input
                    id="waste-in-generated-date"
                    type="date"
                    value={inGeneratedDate}
                    onChange={(e) => {
                      setInGeneratedDate(e.target.value);
                      setInGeneratedEdited(true);
                    }}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Tanggal Masuk TPS</label>
                  <input
                    id="waste-in-date"
                    type="date"
                    required
                    value={inDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setInDate(nextDate);
                      if (!inGeneratedEdited) setInGeneratedDate(nextDate);
                    }}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Jenis Limbah B3</label>
                  <select
                    id="waste-in-type"
                    value={inType}
                    onChange={(e) => {
                      const nextType = e.target.value;
                      setInType(nextType);
                      const catalogCode = findCatalogCode(nextType);
                      if (catalogCode && catalogCode !== 'N/A') {
                        setInCode(catalogCode);
                      }
                    }}
                    className="w-full px-3 py-2 text-xs"
                  >
                    {inType && !wasteB3Catalog.some((x) => x.name === inType) && (
                      <option value={inType}>{inType}</option>
                    )}
                    {wasteB3Catalog.map((x) => (
                      <option key={x.catalogKey || `${x.code}-${x.name}`} value={x.name}>{x.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Asal Penghasil (Sumber)</label>
                  <input
                    id="waste-in-source"
                    type="text"
                    required
                    placeholder="Contoh: Workshop Alat Berat Pit West"
                    value={inSource}
                    onChange={(e) => setInSource(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-5">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Jumlah / Volume Masuk</label>
                  <input
                    id="waste-in-weight"
                    type="number"
                    min="0.001"
                    step="0.001"
                    required
                    placeholder="Contoh: 150.5"
                    value={inWeight}
                    onChange={(e) => setInWeight(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Satuan</label>
                  <select
                    id="waste-in-unit"
                    value={inUnit}
                    onChange={(e) => setInUnit(e.target.value as WasteUnit)}
                    className="w-full px-3 py-2 text-xs font-mono"
                  >
                    <option value="kg">kg</option>
                    <option value="m3">m3</option>
                    <option value="drum">drum</option>
                    <option value="liter">liter</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Karakteristik Bahaya</label>
                  <select
                    id="waste-in-char"
                    value={inChar}
                    onChange={(e) => setInChar(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Toxic">Toxic (Beracun)</option>
                    <option value="Flammable">Flammable (Mudah Menyala)</option>
                    <option value="Corrosive">Corrosive (Korosif)</option>
                    <option value="Reactive">Reactive (Reaktif)</option>
                    <option value="Infectious">Infectious (Infeksius)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Kode Limbah (Permen LHK 6/2021)</label>
                  <input
                    id="waste-in-code"
                    type="text"
                    required
                    maxLength={50}
                    placeholder="Contoh: A102d"
                    value={inCode}
                    onChange={(e) => setInCode(e.target.value)}
                    className="w-full bg-bg-0 border-neon-amber/40 px-3 py-2 text-xs text-neon-amber font-mono font-bold focus:border-neon-amber"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Lokasi TPS LB3</label>
                  <input
                    id="waste-in-loc"
                    type="text"
                    required
                    list="tps-location-suggestions"
                    placeholder="Contoh: TPS B3 Utama"
                    value={inLoc}
                    onChange={(e) => setInLoc(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Petugas Penerima TPS</label>
                  <input
                    id="waste-in-officer"
                    type="text"
                    required
                    placeholder="Nama petugas lingkungan penerima"
                    value={inOfficer}
                    onChange={(e) => setInOfficer(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
                {editingInId && (
                  <div>
                    <label className="block text-[11px] text-neon-amber font-bold mb-1.5 uppercase">Alasan Koreksi Data (Audit Trail)</label>
                    <input
                      id="waste-in-correction-reason"
                      type="text"
                      placeholder="Contoh: Koreksi selisih timbang manifest"
                      value={inCorrectionReason}
                      onChange={(e) => setInCorrectionReason(e.target.value)}
                      className="w-full px-3 py-2 text-xs"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
                <button
                  id="waste-in-cancel"
                  type="button"
                  onClick={resetInForm}
                  className="px-4 py-2 text-xs font-semibold text-text-mid hover:text-text-hi rounded-xl border border-border-subtle cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="waste-in-submit"
                  type="submit"
                  className="px-5 py-2.5 neon-btn-primary text-xs rounded-xl cursor-pointer"
                >
                  {editingInId ? 'Simpan Perubahan' : 'Registrasi Masuk TPS'}
                </button>
              </div>
            </form>
          )}

          {/* Table Log Penerimaan Limbah B3 Masuk TPS */}
          <div className="glass-panel rounded-2xl overflow-hidden text-left">
            <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-hi font-heading">
                  Log Penerimaan Limbah B3 Masuk TPS (Inbound Audit Trails)
                </h4>
                <p className="text-[11px] text-text-low mt-0.5">
                  Menampilkan pelacakan FIFO batch masuk dengan sisa stok dan umur penyimpanan di TPS
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-text-mid">
                Total Baris: {sortedWasteIn.length}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="neon-table text-left">
                <thead>
                  <tr className="text-[10px] font-mono tracking-wider uppercase">
                    <th className="p-3.5 pl-5">No Transaksi</th>
                    <th className="p-3.5">Tanggal Masuk</th>
                    <th className="p-3.5">Jenis / Spesi Limbah B3</th>
                    <th className="p-3.5">Asal Penghasil (Sumber)</th>
                    <th className="p-3.5 text-center">Fisik Karakter</th>
                    <th className="p-3.5 text-right">Volume (Kg)</th>
                    <th className="p-3.5 text-right">Keluar (Kg)</th>
                    <th className="p-3.5 text-right min-w-[130px]">Sisa Stok (Kg)</th>
                    <th className="p-3.5 text-center">Umur di TPS</th>
                    <th className="p-3.5 text-center">Status</th>
                    <th className="p-3.5">Lokasi Gudang / Rak</th>
                    <th className="p-3.5">Petugas Penerima</th>
                    <th className="p-3.5 text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {sortedWasteIn.length === 0 ? (
                    <tr>
                      <td colSpan={13}>
                        <EmptyState
                          title="Tidak ada log pemasukan limbah B3"
                          description="Data penerimaan limbah B3 ke TPS yang cocok dengan filter belum tersedia."
                        />
                      </td>
                    </tr>
                  ) : (
                    sortedWasteIn.map(item => {
                      const info = inById[item.id] || {
                        weightUsed: 0,
                        weightRemaining: item.weightKg,
                        status: 'Tersedia',
                        daysInTps: 0,
                        daysRemaining: 90,
                        maxStorageDays: 90,
                        verificationStatus: 'Terverifikasi' as const,
                      };

                      const isHabis = info.status === 'Habis';
                      const maxDaysBatch = info.maxStorageDays ?? 90;
                      const remainDaysBatch = info.daysRemaining ?? (maxDaysBatch - info.daysInTps);
                      const isNearLimit =
                        info.weightRemaining > 0 &&
                        remainDaysBatch >= 0 &&
                        remainDaysBatch <= WARNING_STORAGE_LEAD_DAYS;
                      const remainPercent = item.weightKg > 0 
                        ? Math.max(0, Math.min(100, (info.weightRemaining / item.weightKg) * 100))
                        : 0;

                      return (
                        <tr 
                          key={item.id} 
                          className={isHabis ? 'opacity-65 text-text-low' : ''}
                        >
                          <td className="p-3.5 pl-5 font-mono text-text-mid font-bold whitespace-nowrap">
                            {item.id}
                          </td>
                          <td className="p-3.5 font-mono font-semibold text-text-hi whitespace-nowrap">
                            <span>{item.dateIn}</span>
                            {item.generatedDate && item.generatedDate !== item.dateIn && (
                              <span className="block text-[10px] text-text-low">Dihasilkan: {item.generatedDate}</span>
                            )}
                          </td>
                          <td className="p-3.5">
                            <span className="font-bold text-text-hi block">{item.wasteType}</span>
                            <span className="text-[10px] text-neon-amber font-mono font-bold uppercase">
                              KODE: {item.code}
                            </span>
                          </td>
                          <td className="p-3.5 text-text-mid">{item.source}</td>
                          <td className="p-3.5 text-center whitespace-nowrap">
                            <span className="text-[10px] px-2 py-0.5 rounded bg-bg-2/70 border border-border-subtle font-semibold text-text-mid">
                              {item.characteristic}
                            </span>
                          </td>
                          <td className="p-3.5 text-right font-mono tabular-nums font-bold text-text-hi whitespace-nowrap">
                            {item.weightKg.toLocaleString('id-ID')} {item.unit || 'kg'}
                          </td>
                          <td className="p-3.5 text-right font-mono tabular-nums font-bold text-text-mid whitespace-nowrap">
                            {info.weightUsed.toLocaleString('id-ID')} {item.unit || 'kg'}
                          </td>
                          <td className="p-3.5 text-right whitespace-nowrap">
                            <span className="font-mono tabular-nums font-bold text-neon-cyan block text-xs">
                              {info.weightRemaining.toLocaleString('id-ID')} {item.unit || 'kg'}
                            </span>
                            <span className="text-[10px] text-text-low font-mono tabular-nums block">
                              dari {item.weightKg.toLocaleString('id-ID')} {item.unit || 'kg'}
                            </span>
                            {/* Thin progress bar sisa stok */}
                            <div className="h-1.5 w-full bg-bg-0 border border-border-subtle rounded-full overflow-hidden mt-1">
                              <div 
                                className={`h-full rounded-full ${
                                  info.weightRemaining === 0
                                    ? 'bg-text-low'
                                    : remainPercent < 30
                                    ? 'bg-neon-amber'
                                    : 'bg-neon-cyan'
                                }`}
                                style={{ width: `${remainPercent}%` }}
                              />
                            </div>
                          </td>
                          <td className="p-3.5 text-center whitespace-nowrap font-mono tabular-nums">
                            {info.weightRemaining > 0 ? (
                              <div className="inline-flex flex-col items-center gap-0.5">
                                <span className={`px-2 py-0.5 rounded font-bold text-[10px] border ${
                                  remainDaysBatch < 0
                                    ? 'bg-neon-red/15 text-neon-red border-neon-red/40 font-extrabold animate-critical-pulse'
                                    : isNearLimit
                                    ? 'bg-neon-amber/15 text-neon-amber border-neon-amber/40 font-extrabold'
                                    : 'bg-bg-2/70 text-text-mid border-border-subtle'
                                }`}>
                                  {info.daysInTps}/{maxDaysBatch} hr
                                </span>
                                {info.ageOrigin === 'dateInFallback' && (
                                  <span className="text-[10.5px] text-text-low font-sans">
                                    dihitung dari tanggal masuk TPS
                                  </span>
                                )}
                              </div>
                            ) : (
                              <span className="text-text-low">-</span>
                            )}
                          </td>
                          <td className="p-3.5 text-center whitespace-nowrap">
                            {info.status === 'Tersedia' && (
                              <StatusBadge status="Memenuhi" label="Tersedia" />
                            )}
                            {info.status === 'Sebagian Keluar' && (
                              <StatusBadge status="Mendekati" label="Sebagian Keluar" />
                            )}
                            {info.status === 'Habis' && (
                              <StatusBadge status="Perlu Verifikasi" label="Habis" />
                            )}
                          </td>
                          <td className="p-3.5 text-text-mid text-[11px]">{item.tpsLocation}</td>
                          <td className="p-3.5 text-text-hi font-medium">{item.officer}</td>
                          <td className="p-3.5 text-center pr-5 whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                id={`waste-in-edit-${item.id}`}
                                onClick={() => startEditIn(item)}
                                className="p-1.5 bg-neon-cyan/10 text-neon-cyan hover:bg-neon-cyan/20 border border-neon-cyan/25 rounded-lg cursor-pointer transition-colors"
                                title="Edit catatan masuk"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                id={`waste-in-delete-${item.id}`}
                                onClick={() => {
                                  if (!canDelete) {
                                    if (onUnauthorizedAction) onUnauthorizedAction("Hapus Log Masuk Limbah B3");
                                    return;
                                  }
                                  setDeleteConfirm({
                                    id: item.id,
                                    type: 'in',
                                    message: `Hapus catatan masuk batch ${item.id} (${item.wasteType}, ${item.weightKg} Kg)?`
                                  });
                                }}
                                className="p-1.5 bg-neon-red/10 text-neon-red hover:bg-neon-red/20 border border-neon-red/25 rounded-lg cursor-pointer transition-colors"
                                title="Hapus catatan masuk"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {onLoadAllHistory && hasMoreOlder && (
              <div className="px-5 py-3 border-t border-border-subtle bg-bg-1/40 flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-text-low">
                  Tampilan awal memuat transaksi 12 bulan terakhir. Muat seluruh histori TPS untuk audit lengkap lintas tahun.
                </span>
                <button
                  type="button"
                  disabled={isLoadingOlder}
                  onClick={onLoadAllHistory}
                  className="px-3.5 py-1.5 rounded-xl bg-bg-2 hover:bg-bg-1 border border-border-neon text-xs font-semibold text-neon-cyan cursor-pointer disabled:opacity-50"
                >
                  {isLoadingOlder ? 'Memuat...' : 'Muat Seluruh Histori TPS (> 12 Bulan)'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: LOG MANIFEST PENGELUARAN (OUTFLOW) */}
      {activeTab === 'outflow' && (
        <div className="space-y-4">
          {/* Summary Metric Banner (Total Masuk, Total Keluar, Sisa Stok dalam Kg) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 glass-panel p-3.5 rounded-2xl text-left font-mono tabular-nums">
            <div className="bg-bg-2/70 rounded-xl p-2.5 border border-border-subtle">
              <span className="text-[10px] uppercase text-text-mid block font-sans font-semibold">Total Limbah Masuk</span>
              <span className="text-base font-bold text-text-hi">{totalInAllTps.toLocaleString('id-ID')} Kg</span>
            </div>
            <div className="bg-bg-2/70 rounded-xl p-2.5 border border-border-subtle">
              <span className="text-[10px] uppercase text-text-mid block font-sans font-semibold">Total Limbah Keluar (Diangkut)</span>
              <span className="text-base font-bold text-text-hi">{totalOutAllTps.toLocaleString('id-ID')} Kg</span>
            </div>
            <div className="bg-neon-cyan/10 rounded-xl p-2.5 border border-neon-cyan/35">
              <span className="text-[10px] uppercase text-neon-cyan block font-sans font-bold">Sisa Stok di TPS Saat Ini</span>
              <span className="text-base font-black text-neon-cyan">{totalRemainingStockKg.toLocaleString('id-ID')} Kg</span>
            </div>
          </div>

          {/* Header Action & Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 glass-panel p-4 rounded-2xl">
            <div className="flex flex-wrap items-center gap-3">
              {/* Search Bar */}
              <div className="relative min-w-[240px]">
                <Search className="h-4 w-4 absolute left-3 top-2.5 text-text-low" />
                <input
                  type="text"
                  placeholder="Cari manifest, transporter, driver, jenis..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-9 pr-3 py-1.5 text-xs"
                />
              </div>

              {/* Sorting Selector */}
              <div className="flex items-center gap-1.5 text-xs">
                <ArrowUpDown className="h-3.5 w-3.5 text-text-low" />
                <select
                  value={outSortMode}
                  onChange={(e) => setOutSortMode(e.target.value as any)}
                  className="px-2.5 py-1.5 text-xs font-medium"
                >
                  <option value="latest">Urutkan: Tanggal transaksi terbaru (default)</option>
                  <option value="created">Urutkan: Waktu input terakhir</option>
                </select>
              </div>
            </div>

            <button
              id="waste-out-add-btn"
              onClick={() => {
                if (!canEdit) {
                  if (onUnauthorizedAction) onUnauthorizedAction("Log Keluar Limbah B3");
                  return;
                }
                resetOutForm();
                setShowOutForm(true);
              }}
              className="flex items-center justify-center gap-2 px-4 py-2 neon-btn-primary rounded-xl text-xs cursor-pointer whitespace-nowrap"
            >
              <Plus className="h-4 w-4" />
              Catat Pengiriman Keluar (Manifest)
            </button>
          </div>

          {/* Form Modal / Entry Form */}
          {showOutForm && (
            <form 
              id="waste-out-form"
              onSubmit={handleOutSubmit}
              className="glass-panel p-5 rounded-2xl border-neon-cyan/40 shadow-glow-cyan text-left animate-fade-in"
            >
              <div className="flex items-center justify-between pb-3 border-b border-border-subtle mb-4">
                <h3 className="text-sm font-bold uppercase tracking-wider text-neon-cyan font-heading">
                  {editingOutId ? `Edit Manifest Pengiriman Keluar (${editingOutId})` : 'Pencatatan Manifest Pengiriman Keluar TPS B3'}
                </h3>
                <span className="text-[11px] text-text-low font-mono">Transporter Berizin KLH/BPLH</span>
              </div>

              {/* Datalist rekomendasi histori */}
              <datalist id="dest-suggestions">
                {destinationSuggestions.map((item, idx) => (
                  <option key={idx} value={item} />
                ))}
              </datalist>
              <datalist id="trans-suggestions">
                {transporterSuggestions.map((item, idx) => (
                  <option key={idx} value={item} />
                ))}
              </datalist>
              <datalist id="vehicle-suggestions">
                {vehicleSuggestions.map((item, idx) => (
                  <option key={idx} value={item} />
                ))}
              </datalist>
              <datalist id="driver-suggestions">
                {driverSuggestions.map((item, idx) => (
                  <option key={idx} value={item} />
                ))}
              </datalist>
              <datalist id="recipient-suggestions">
                {recipientSuggestions.map((item, idx) => (
                  <option key={idx} value={item} />
                ))}
              </datalist>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Tanggal Pengangkutan</label>
                  <input
                    id="waste-out-date"
                    type="date"
                    required
                    value={outDate}
                    onChange={(e) => setOutDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Jenis Limbah B3</label>
                  <select
                    id="waste-out-type"
                    value={outType}
                    onChange={(e) => setOutType(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  >
                    {outType && !wasteB3Catalog.some((x) => x.name === outType) && (
                      <option value={outType}>{outType}</option>
                    )}
                    {wasteB3Catalog.map((x, ci) => (
                      <option key={ci} value={x.name}>{x.name}</option>
                    ))}
                  </select>

                  {/* Indikator Stok Tersedia Realtime */}
                  <div className="mt-1 text-[11px] font-mono tabular-nums flex items-center justify-between text-text-mid">
                    <span>
                      Stok tersedia per {outDate}:{' '}
                      <strong className="text-neon-cyan">{availableStockForSelectedOut.toLocaleString('id-ID')} Kg</strong>
                    </span>
                    {typeof outWeight === 'number' && outWeight > 0 && (
                      <span className={simulatedRemainingStock < 0 ? 'text-neon-red font-bold' : 'text-neon-cyan font-bold'}>
                        Sisa: {simulatedRemainingStock.toLocaleString('id-ID')} Kg
                      </span>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Volume Pengangkutan (Kg)</label>
                  <input
                    id="waste-out-weight"
                    type="number"
                    min="0.001"
                    step="0.001"
                    required
                    placeholder="Contoh: 120"
                    value={outWeight}
                    onChange={(e) => setOutWeight(e.target.value === '' ? '' : Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums"
                  />
                  {simulatedRemainingStock < 0 && (
                    <span className="text-[10px] text-neon-red font-semibold block mt-1">
                      Peringatan: Berat melebihi stok tersedia per tanggal ini!
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Tujuan Pengolah Akhir (Buyer)</label>
                  <input
                    id="waste-out-dest"
                    type="text"
                    required
                    list="dest-suggestions"
                    placeholder="Contoh: PT Pemanfaat Limbah Raya"
                    value={outDest}
                    onChange={(e) => setOutDest(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Vendor Transporter B3</label>
                  <input
                    id="waste-out-transporter"
                    type="text"
                    required
                    list="trans-suggestions"
                    placeholder="Contoh: PT Trans Mandiri B3"
                    value={outTrans}
                    onChange={(e) => setOutTrans(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Nomor Manifest Resmi KLH/BPLH</label>
                  <input
                    id="waste-out-manifest"
                    type="text"
                    required
                    placeholder="Contoh: MAN-B3-2026-0001"
                    value={outManifest}
                    onChange={(e) => setOutManifest(e.target.value)}
                    className="w-full px-3 py-2 text-xs text-neon-cyan font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Nomor Polisi Armada</label>
                  <input
                    id="waste-out-vehicle"
                    type="text"
                    required
                    list="vehicle-suggestions"
                    placeholder="Contoh: KT 8412 DB"
                    value={outVehicle}
                    onChange={(e) => setOutVehicle(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Nama Driver Armada</label>
                  <input
                    id="waste-out-driver"
                    type="text"
                    required
                    list="driver-suggestions"
                    placeholder="Nama pengemudi truk transporter"
                    value={outDriver}
                    onChange={(e) => setOutDriver(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Petugas Penanggung Pengirim (TPS)</label>
                  <input
                    id="waste-out-recipient"
                    type="text"
                    required
                    list="recipient-suggestions"
                    placeholder="Nama petugas / supervisor TPS"
                    value={outRecipient}
                    onChange={(e) => setOutRecipient(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              {(simulatedRemainingStock < 0 || editingOutId) && (
                <div className="mb-4 p-3.5 rounded-xl bg-neon-amber/10 border border-neon-amber/35 space-y-2.5">
                  {simulatedRemainingStock < 0 && (
                    <label className="flex items-start gap-2 text-xs text-text-hi cursor-pointer">
                      <input
                        id="waste-out-override-checkbox"
                        type="checkbox"
                        disabled={!allowCorrectionOverride}
                        checked={outOverrideAuthorized && allowCorrectionOverride}
                        onChange={(e) => setOutOverrideAuthorized(e.target.checked)}
                        className="mt-0.5 rounded accent-neon-amber cursor-pointer"
                      />
                      <span>
                        <strong className="text-neon-amber">Otorisasi Koreksi Stok Negatif</strong>{' '}
                        {allowCorrectionOverride
                          ? '(Superintendent/Admin: izinkan pengiriman dengan catatan selisih stok pada audit log)'
                          : '(Hanya Environment Superintendent atau Admin yang dapat mengotorisasi koreksi selisih stok)'}
                      </span>
                    </label>
                  )}
                  <div>
                    <label className="block text-[11px] text-neon-amber font-bold mb-1 uppercase">
                      Alasan Koreksi / Penyesuaian {outOverrideAuthorized ? '* (Min. 5 karakter)' : '(Opsional)'}
                    </label>
                    <input
                      id="waste-out-correction-reason"
                      type="text"
                      required={outOverrideAuthorized && allowCorrectionOverride}
                      placeholder="Contoh: Selisih hasil penimbangan ulang transporter & stock opname TPS"
                      value={outCorrectionReason}
                      onChange={(e) => setOutCorrectionReason(e.target.value)}
                      className="w-full px-3 py-2 text-xs"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-border-subtle">
                <button
                  id="waste-out-cancel"
                  type="button"
                  onClick={resetOutForm}
                  className="px-4 py-2 text-xs font-semibold text-text-mid hover:text-text-hi rounded-xl border border-border-subtle cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="waste-out-submit"
                  type="submit"
                  className="px-5 py-2.5 neon-btn-primary text-xs rounded-xl cursor-pointer"
                >
                  {editingOutId ? 'Update Manifest Keluar' : 'Simpan Manifest Keluar'}
                </button>
              </div>
            </form>
          )}

          {/* Table Log Manifest Pengeluaran */}
          <div className="glass-panel rounded-2xl overflow-hidden text-left">
            <div className="px-5 py-4 border-b border-border-subtle flex items-center justify-between">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-text-hi font-heading">
                  Log Manifest Pengeluaran Limbah B3 Keluar TPS (Outbound Manifest Logs)
                </h4>
                <p className="text-[11px] text-text-low mt-0.5">
                  Rincian manifest pengangkutan resmi dengan alokasi batch penerimaan (FIFO)
                </p>
              </div>
              <span className="text-[11px] font-mono tabular-nums text-text-mid">
                Total Baris: {sortedWasteOut.length}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="neon-table text-left">
                <thead>
                  <tr className="text-[10px] font-mono tracking-wider uppercase">
                    <th className="p-3.5 pl-5">Nomor Manifest</th>
                    <th className="p-3.5">Tanggal Keluar</th>
                    <th className="p-3.5">Jenis / Spesi Limbah B3</th>
                    <th className="p-3.5 text-right">Volume (Kg)</th>
                    <th className="p-3.5 min-w-[200px]">Diambil dari Batch (FIFO)</th>
                    <th className="p-3.5">Tujuan Pengolah Akhir</th>
                    <th className="p-3.5">Vendor Transporter B3</th>
                    <th className="p-3.5">Driver / No Polisi</th>
                    <th className="p-3.5">Petugas TPS / Penerima</th>
                    <th className="p-3.5 text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {sortedWasteOut.length === 0 ? (
                    <tr>
                      <td colSpan={10}>
                        <EmptyState
                          title="Tidak ada log pengeluaran manifest limbah B3"
                          description="Belum ada manifest pengangkutan limbah B3 yang tercatat atau sesuai pencarian."
                        />
                      </td>
                    </tr>
                  ) : (
                    sortedWasteOut.map(item => {
                      const outInfo = outById[item.id] || { allocations: [], shortfallKg: 0 };
                      const hasShortfall = outInfo.shortfallKg > 0;

                      return (
                        <tr 
                          key={item.id} 
                          className={hasShortfall ? 'bg-neon-red/10' : ''}
                        >
                          <td className="p-3.5 pl-5 font-mono text-neon-cyan font-extrabold whitespace-nowrap">
                            {item.manifestNo}
                          </td>
                          <td className="p-3.5 font-mono font-semibold text-text-hi whitespace-nowrap">
                            {item.dateOut}
                          </td>
                          <td className="p-3.5 font-bold text-text-hi whitespace-nowrap">
                            {item.wasteType}
                          </td>
                          <td className="p-3.5 text-right font-bold text-text-hi font-mono tabular-nums text-sm whitespace-nowrap">
                            {item.weightKg.toLocaleString('id-ID')} Kg
                          </td>
                          <td className="p-3.5">
                            {outInfo.allocations && outInfo.allocations.length > 0 ? (
                              <div className="space-y-1">
                                {outInfo.allocations.map((alloc, aidx) => (
                                  <div 
                                    key={aidx} 
                                    className="text-[11px] font-mono tabular-nums text-text-mid bg-bg-2/70 border border-border-subtle px-2 py-0.5 rounded flex items-center justify-between gap-2"
                                  >
                                    <span className="font-bold text-neon-cyan">{alloc.inId}</span>
                                    <span className="text-text-low text-[10px]">({alloc.dateIn})</span>
                                    <span className="font-bold text-text-hi">{alloc.kg.toLocaleString('id-ID')} Kg</span>
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-text-low text-[11px]">-</span>
                            )}

                            {hasShortfall && (
                              <div className="mt-1.5">
                                <span className="inline-flex items-center gap-1 text-[10px] bg-neon-red/15 text-neon-red border border-neon-red/40 px-2 py-0.5 rounded font-bold font-mono tabular-nums">
                                  <AlertCircle className="h-3 w-3" />
                                  Melebihi stok (+{outInfo.shortfallKg.toLocaleString('id-ID')} Kg)
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="p-3.5 text-text-mid text-[11px]">{item.destination}</td>
                          <td className="p-3.5 font-semibold text-text-hi whitespace-nowrap">{item.transporter}</td>
                          <td className="p-3.5">
                            <span className="text-text-hi block font-medium">{item.driverName}</span>
                            <span className="text-[10px] text-text-mid font-mono font-bold uppercase">{item.vehicleNo}</span>
                          </td>
                          <td className="p-3.5 text-text-mid font-semibold">{item.recipient}</td>
                          <td className="p-3.5 text-center pr-5 whitespace-nowrap">
                            <div className="flex items-center justify-center gap-1.5">
                              <button
                                id={`waste-out-edit-${item.id}`}
                                onClick={() => startEditOut(item)}
                                className="p-1.5 bg-neon-cyan/10 text-neon-cyan hover:bg-neon-cyan/20 border border-neon-cyan/25 rounded-lg cursor-pointer transition-colors"
                                title="Edit catatan manifest"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                id={`waste-out-delete-${item.id}`}
                                onClick={() => {
                                  if (!canDelete) {
                                    if (onUnauthorizedAction) onUnauthorizedAction("Hapus Log Keluar Limbah B3");
                                    return;
                                  }
                                  setDeleteConfirm({
                                    id: item.id,
                                    type: 'out',
                                    message: `Hapus record manifest pengeluaran ${item.manifestNo} (${item.wasteType}, ${item.weightKg} Kg)?`
                                  });
                                }}
                                className="p-1.5 bg-neon-red/10 text-neon-red hover:bg-neon-red/20 border border-neon-red/25 rounded-lg cursor-pointer transition-colors"
                                title="Hapus catatan manifest"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            {onLoadAllHistory && hasMoreOlder && (
              <div className="px-5 py-3 border-t border-border-subtle bg-bg-1/40 flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-text-low">
                  Tampilan awal memuat manifest 12 bulan terakhir. Muat seluruh histori TPS untuk audit lengkap lintas tahun.
                </span>
                <button
                  type="button"
                  disabled={isLoadingOlder}
                  onClick={onLoadAllHistory}
                  className="px-3.5 py-1.5 rounded-xl bg-bg-2 hover:bg-bg-1 border border-border-neon text-xs font-semibold text-neon-cyan cursor-pointer disabled:opacity-50"
                >
                  {isLoadingOlder ? 'Memuat...' : 'Muat Seluruh Histori TPS (> 12 Bulan)'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: MASTER ATURAN MASA SIMPAN & LOKASI TPS (D-03) */}
      {activeTab === 'master' && (
        <div className="space-y-6 text-left">
          {/* Rata-rata Timbulan 30 Hari Terakhir per Kode Limbah */}
          <div className="glass-panel rounded-2xl p-5 space-y-3">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-neon-cyan font-heading">
                Informasi Pendukung Penentuan Band Timbulan (30 Hari Terakhir)
              </h4>
              <p className="text-[11px] text-text-mid mt-0.5">
                Dihitung otomatis dari log masuk bersatuan <strong>kg</strong> dalam 30 hari terakhir sebagai acuan Superintendent memilih band timbulan (&gt;= 50 kg/hari atau &lt; 50 kg/hari). Penentuan band tetap dilakukan manual oleh Superintendent.
              </p>
            </div>
            {Object.keys(avgDaily30dByCode).length === 0 ? (
              <p className="text-xs text-text-low">Belum ada timbulan bersatuan kg pada 30 hari terakhir.</p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {Object.values(avgDaily30dByCode).map((stat) => (
                  <div key={stat.code} className="px-3 py-2 rounded-xl bg-bg-2/70 border border-border-subtle text-xs font-mono">
                    <span className="font-bold text-neon-amber">{stat.code}</span>:{' '}
                    <span className="text-text-hi font-bold">{stat.avgDailyKg.toLocaleString('id-ID')} kg/hari</span>{' '}
                    <span className="text-text-low text-[10px]">({stat.total30dKg.toLocaleString('id-ID')} kg / {stat.batchCount} batch)</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Master Aturan Masa Simpan LB3 (waste_storage_rules) */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h4 className="text-sm font-bold text-text-hi font-heading">
                  Master Aturan Masa Simpan Limbah B3 (waste_storage_rules)
                </h4>
                <p className="text-[11px] text-text-mid">
                  Kode yang belum memiliki aturan terverifikasi di master ini tetap memakai katalog lama dengan label PERLU VERIFIKASI.
                </p>
              </div>
              {editingRuleId && (
                <button type="button" onClick={resetRuleForm} className="text-xs text-neon-cyan hover:underline cursor-pointer">
                  + Tambah Aturan Baru
                </button>
              )}
            </div>

            {allowManageMaster && (
              <form onSubmit={handleSaveRule} className="p-4 rounded-xl bg-bg-2/50 border border-border-subtle space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Kode Limbah *</label>
                    <input type="text" required value={ruleCode} onChange={(e) => setRuleCode(e.target.value)} className="w-full px-3 py-1.5 text-xs font-mono" placeholder="Contoh: B105d" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Nama Limbah *</label>
                    <input type="text" required value={ruleName} onChange={(e) => setRuleName(e.target.value)} className="w-full px-3 py-1.5 text-xs" placeholder="Minyak Pelumas Bekas" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Kategori</label>
                    <select value={ruleCategory} onChange={(e) => setRuleCategory(e.target.value as any)} className="w-full px-3 py-1.5 text-xs">
                      <option value="Kategori 1">Kategori 1</option>
                      <option value="Kategori 2">Kategori 2</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Jenis Sumber</label>
                    <select value={ruleSourceType} onChange={(e) => setRuleSourceType(e.target.value as any)} className="w-full px-3 py-1.5 text-xs">
                      <option value="Sumber tidak spesifik">Sumber tidak spesifik</option>
                      <option value="Sumber spesifik umum">Sumber spesifik umum</option>
                      <option value="Sumber spesifik khusus">Sumber spesifik khusus</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Band Timbulan (Manual)</label>
                    <select value={ruleGenBand} onChange={(e) => setRuleGenBand(e.target.value as any)} className="w-full px-3 py-1.5 text-xs">
                      <option value=">= 50 kg/hari">&gt;= 50 kg/hari</option>
                      <option value="< 50 kg/hari">&lt; 50 kg/hari</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Masa Simpan Maks (Hari)</label>
                    <input type="number" min="1" max="730" value={ruleMaxDays} onChange={(e) => setRuleMaxDays(e.target.value)} className="w-full px-3 py-1.5 text-xs font-mono" placeholder="Kosongkan jika belum diverifikasi" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Nomor Rintek TPS</label>
                    <input type="text" value={ruleRintekNo} onChange={(e) => setRuleRintekNo(e.target.value)} className="w-full px-3 py-1.5 text-xs" placeholder="Nomor Rincian Teknis" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Status Verifikasi</label>
                    <select value={ruleVerification} onChange={(e) => setRuleVerification(e.target.value as any)} className="w-full px-3 py-1.5 text-xs">
                      <option value="Perlu verifikasi">Perlu verifikasi</option>
                      <option value="Terverifikasi">Terverifikasi</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Dasar Hukum *</label>
                    <input type="text" required value={ruleLegalBasis} onChange={(e) => setRuleLegalBasis(e.target.value)} className="w-full px-3 py-1.5 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Berlaku Mulai</label>
                    <input type="date" value={ruleEffectiveFrom} onChange={(e) => setRuleEffectiveFrom(e.target.value)} className="w-full px-3 py-1.5 text-xs font-mono" />
                  </div>
                  <div className="flex items-end justify-end gap-2">
                    {editingRuleId && (
                      <button type="button" onClick={resetRuleForm} className="px-3 py-1.5 rounded-xl border border-border-subtle text-xs text-text-mid cursor-pointer">
                        Batal
                      </button>
                    )}
                    <button type="submit" disabled={savingRule} className="neon-btn-primary px-4 py-1.5 rounded-xl text-xs cursor-pointer disabled:opacity-50">
                      {savingRule ? 'Menyimpan...' : editingRuleId ? 'Update Aturan' : 'Simpan Aturan'}
                    </button>
                  </div>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="neon-table text-left text-xs">
                <thead>
                  <tr className="text-[10px] font-mono uppercase">
                    <th className="p-3">Kode</th>
                    <th className="p-3">Nama Limbah</th>
                    <th className="p-3">Kategori / Sumber</th>
                    <th className="p-3">Band Timbulan</th>
                    <th className="p-3 text-right">Masa Simpan</th>
                    <th className="p-3">Rintek &amp; Dasar Hukum</th>
                    <th className="p-3 text-center">Status</th>
                    {allowManageMaster && <th className="p-3 text-center">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {wasteStorageRules.length === 0 ? (
                    <tr>
                      <td colSpan={allowManageMaster ? 8 : 7} className="p-6 text-center text-text-low">
                        Belum ada aturan masa simpan di master. Sistem memakai katalog fallback dengan label PERLU VERIFIKASI.
                      </td>
                    </tr>
                  ) : (
                    wasteStorageRules.map((r) => (
                      <tr key={r.id}>
                        <td className="p-3 font-mono font-bold text-neon-amber">{r.wasteCode}</td>
                        <td className="p-3 font-semibold text-text-hi">{r.wasteName}</td>
                        <td className="p-3 text-text-mid">{r.category} · {r.sourceType}</td>
                        <td className="p-3 font-mono text-text-hi">{r.generationBand}</td>
                        <td className="p-3 text-right font-mono font-bold text-neon-cyan">
                          {r.maxStorageDays !== null ? `${r.maxStorageDays} hari` : 'Belum diisi'}
                        </td>
                        <td className="p-3 text-[11px] text-text-mid">
                          {r.legalBasis} {r.rintekNo ? `(${r.rintekNo})` : ''}
                        </td>
                        <td className="p-3 text-center">
                          <StatusBadge size="sm" status={r.verificationStatus} label={r.verificationStatus} />
                        </td>
                        {allowManageMaster && (
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingRuleId(r.id);
                                  setRuleCode(r.wasteCode);
                                  setRuleName(r.wasteName);
                                  setRuleCategory(r.category);
                                  setRuleSourceType(r.sourceType);
                                  setRuleGenBand(r.generationBand);
                                  setRuleMaxDays(r.maxStorageDays !== null ? String(r.maxStorageDays) : '');
                                  setRuleLegalBasis(r.legalBasis);
                                  setRuleRintekNo(r.rintekNo || '');
                                  setRuleEffectiveFrom(r.effectiveFrom || '');
                                  setRuleVerification(r.verificationStatus);
                                  setRuleNotes(r.notes || '');
                                }}
                                className="p-1.5 text-neon-cyan bg-neon-cyan/10 rounded-lg cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!allowManageMaster) {
                                    onUnauthorizedAction?.('Hapus Aturan Masa Simpan LB3');
                                    return;
                                  }
                                  setDeleteConfirm({
                                    id: r.id,
                                    type: 'rule',
                                    message: `Apakah Anda yakin ingin menghapus aturan masa simpan "${r.wasteCode} — ${r.wasteName}"?`,
                                  });
                                }}
                                className="p-1.5 text-neon-red bg-neon-red/10 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Master Lokasi & Kapasitas TPS (tps_locations) */}
          <div className="glass-panel rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-border-subtle pb-3">
              <div>
                <h4 className="text-sm font-bold text-text-hi font-heading">
                  Master Lokasi &amp; Kapasitas TPS LB3 (tps_locations)
                </h4>
                <p className="text-[11px] text-text-mid">
                  Kapasitas TPS dapat dibiarkan kosong (null) hingga nomor Rintek dan nilai izin terverifikasi. Utilisasi dihitung per TPS hanya pada satuan yang sama.
                </p>
              </div>
              {editingTpsId && (
                <button type="button" onClick={resetTpsForm} className="text-xs text-neon-cyan hover:underline cursor-pointer">
                  + Tambah TPS Baru
                </button>
              )}
            </div>

            {allowManageMaster && (
              <form onSubmit={handleSaveTps} className="p-4 rounded-xl bg-bg-2/50 border border-border-subtle space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Nama TPS *</label>
                    <input type="text" required value={tpsName} onChange={(e) => setTpsName(e.target.value)} className="w-full px-3 py-1.5 text-xs" placeholder="TPS B3 Utama" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Nomor Rintek</label>
                    <input type="text" value={tpsRintekNo} onChange={(e) => setTpsRintekNo(e.target.value)} className="w-full px-3 py-1.5 text-xs" placeholder="Rintek-..." />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Kapasitas (Opsional)</label>
                    <input type="number" min="0.001" step="0.001" value={tpsCapacityStr} onChange={(e) => setTpsCapacityStr(e.target.value)} className="w-full px-3 py-1.5 text-xs font-mono" placeholder="Kosongkan jika belum ada" />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Satuan</label>
                    <select value={tpsUnit} onChange={(e) => setTpsUnit(e.target.value as WasteUnit)} className="w-full px-3 py-1.5 text-xs font-mono">
                      <option value="kg">kg</option>
                      <option value="m3">m3</option>
                      <option value="drum">drum</option>
                      <option value="liter">liter</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold uppercase text-text-mid mb-1">Verifikasi</label>
                    <select value={tpsVerification} onChange={(e) => setTpsVerification(e.target.value as any)} className="w-full px-3 py-1.5 text-xs">
                      <option value="Perlu verifikasi">Perlu verifikasi</option>
                      <option value="Terverifikasi">Terverifikasi</option>
                    </select>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  {editingTpsId && (
                    <button type="button" onClick={resetTpsForm} className="px-3 py-1.5 rounded-xl border border-border-subtle text-xs text-text-mid cursor-pointer">
                      Batal
                    </button>
                  )}
                  <button type="submit" disabled={savingTps} className="neon-btn-primary px-4 py-1.5 rounded-xl text-xs cursor-pointer disabled:opacity-50">
                    {savingTps ? 'Menyimpan...' : editingTpsId ? 'Update TPS' : 'Simpan TPS'}
                  </button>
                </div>
              </form>
            )}

            <div className="overflow-x-auto">
              <table className="neon-table text-left text-xs">
                <thead>
                  <tr className="text-[10px] font-mono uppercase">
                    <th className="p-3">Nama TPS</th>
                    <th className="p-3">Nomor Rintek</th>
                    <th className="p-3 text-right">Kapasitas</th>
                    <th className="p-3 text-center">Satuan</th>
                    <th className="p-3 text-center">Status</th>
                    {allowManageMaster && <th className="p-3 text-center">Aksi</th>}
                  </tr>
                </thead>
                <tbody>
                  {tpsLocations.length === 0 ? (
                    <tr>
                      <td colSpan={allowManageMaster ? 6 : 5} className="p-6 text-center text-text-low">
                        Belum ada data lokasi TPS di master `tps_locations`.
                      </td>
                    </tr>
                  ) : (
                    tpsLocations.map((t) => (
                      <tr key={t.id}>
                        <td className="p-3 font-bold text-text-hi">{t.name}</td>
                        <td className="p-3 font-mono text-text-mid">{t.rintekNo || '-'}</td>
                        <td className="p-3 text-right font-mono font-bold text-neon-cyan">
                          {t.capacity !== null ? t.capacity.toLocaleString('id-ID') : 'Belum diisi'}
                        </td>
                        <td className="p-3 text-center font-mono">{t.unit}</td>
                        <td className="p-3 text-center">
                          <StatusBadge size="sm" status={t.verificationStatus} label={t.verificationStatus} />
                        </td>
                        {allowManageMaster && (
                          <td className="p-3 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTpsId(t.id);
                                  setTpsName(t.name);
                                  setTpsRintekNo(t.rintekNo || '');
                                  setTpsCapacityStr(t.capacity !== null ? String(t.capacity) : '');
                                  setTpsUnit(t.unit);
                                  setTpsVerification(t.verificationStatus);
                                  setTpsNotes(t.notes || '');
                                }}
                                className="p-1.5 text-neon-cyan bg-neon-cyan/10 rounded-lg cursor-pointer"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (!allowManageMaster) {
                                    onUnauthorizedAction?.('Hapus Master TPS LB3');
                                    return;
                                  }
                                  setDeleteConfirm({
                                    id: t.id,
                                    type: 'tps',
                                    message: `Apakah Anda yakin ingin menghapus master lokasi TPS "${t.name}"?`,
                                  });
                                }}
                                className="p-1.5 text-neon-red bg-neon-red/10 rounded-lg cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal Dialog Konfirmasi Hapus */}
      <Modal
        isOpen={Boolean(deleteConfirm)}
        onClose={() => { setDeleteConfirm(null); setDeleteReason(''); }}
        id="delete-confirm-modal-b3"
        titleId="wasteb3-delete-title"
        maxWidthClass="max-w-sm"
        panelClassName="border-neon-red/40 shadow-glow-red rounded-3xl p-6 text-left"
      >
        {deleteConfirm && (
          <>
            <h3 id="wasteb3-delete-title" className="text-sm font-bold text-text-hi flex items-center gap-2 font-heading">
              <span className="p-1.5 rounded-lg bg-neon-red/15 text-neon-red border border-neon-red/30">
                <Trash2 size={16} />
              </span>
              Konfirmasi Hapus
            </h3>
            <p className="text-xs text-text-mid mt-3 leading-relaxed">
              {deleteConfirm.message}
            </p>
            {(deleteConfirm.type === 'in' || deleteConfirm.type === 'out') && (
              <div className="mt-3">
                <label className="block text-[10.5px] font-bold uppercase text-text-mid mb-1">
                  Alasan Penghapusan (Audit Trail)
                </label>
                <input
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="Contoh: Duplikasi pencatatan / koreksi manifest"
                  className="w-full px-3 py-1.5 text-xs"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <button
                type="button"
                onClick={() => { setDeleteConfirm(null); setDeleteReason(''); }}
                className="px-3.5 py-2 rounded-xl text-xs bg-bg-2 hover:bg-bg-0 border border-border-subtle text-text-mid hover:text-text-hi font-bold transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={async () => {
                  const { id, type } = deleteConfirm;
                  const reason = deleteReason.trim() || undefined;
                  setDeleteConfirm(null);
                  setDeleteReason('');
                  try {
                    if (type === 'in') {
                      await onDeleteIn(id, reason);
                    } else if (type === 'out') {
                      await onDeleteOut(id, reason);
                    } else if (type === 'rule') {
                      await wasteStorageRuleService.delete(id);
                      triggerToast('Aturan masa simpan dihapus.', 'info');
                    } else if (type === 'tps') {
                      await tpsLocationService.delete(id);
                      triggerToast('Master TPS dihapus.', 'info');
                    }
                  } catch (err) {
                    if (type === 'rule') handleGlobalError(err, 'Hapus Aturan Masa Simpan LB3');
                    else if (type === 'tps') handleGlobalError(err, 'Hapus Master TPS LB3');
                  }
                }}
                className="px-3.5 py-2 rounded-xl text-xs neon-btn-danger font-bold transition-colors cursor-pointer"
              >
                Hapus
              </button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

