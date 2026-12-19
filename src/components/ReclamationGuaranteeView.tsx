/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import ModalPortal from './ModalPortal';
import StatusBadge from './StatusBadge';
import TableSkeleton from './TableSkeleton';
import EmptyState from './EmptyState';
import {
  GuaranteeObligation,
  GuaranteeTypesMaster,
  ReclamationGuarantee,
} from '../types';
import { exportToExcel } from '../services/exportService';
import { calculateGuaranteeMetrics } from '../utils/guaranteeMetrics';
import { daysUntilLocal, todayLocalISO } from '../utils/dateUtils';
import { isValidCalendarDate } from '../utils/validation';
import { handleGlobalError, triggerToast } from '../utils/errorHandler';
import {
  DEFAULT_GUARANTEE_TYPES,
  guaranteeObligationService,
  guaranteeTypesService,
} from '../services/dbService';
import {
  Landmark,
  Plus,
  Search,
  Pencil,
  Trash2,
  FileSpreadsheet,
  ShieldAlert,
  Calendar,
  ArrowUpDown,
  Settings2,
  Scale,
} from 'lucide-react';

interface ReclamationGuaranteeViewProps {
  guarantees: ReclamationGuarantee[];
  guaranteeTypes?: GuaranteeTypesMaster;
  guaranteeObligations?: GuaranteeObligation[];
  isLoading?: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canManageMaster?: boolean;
  onAddGuarantee: (item: any) => Promise<void> | void;
  onUpdateGuarantee?: (id: string, item: any) => Promise<void> | void;
  onDeleteGuarantee: (id: string) => Promise<void> | void;
  onUnauthorizedAction: (msg: string) => void;
}

const GUARANTEE_WARNING_DAYS = 90;

function getGuaranteeYear(g: ReclamationGuarantee): number | null {
  if (typeof g.periodYear === 'number' && !isNaN(g.periodYear) && g.periodYear >= 2000 && g.periodYear <= 2100) {
    return g.periodYear;
  }
  if (g.issuedDate && typeof g.issuedDate === 'string') {
    const y = Number(g.issuedDate.slice(0, 4));
    if (!isNaN(y) && y >= 2000 && y <= 2100) return y;
  }
  return null;
}

export default function ReclamationGuaranteeView({
  guarantees,
  guaranteeTypes,
  guaranteeObligations = [],
  isLoading = false,
  canEdit,
  canDelete,
  canManageMaster,
  onAddGuarantee,
  onUpdateGuarantee,
  onDeleteGuarantee,
  onUnauthorizedAction,
}: ReclamationGuaranteeViewProps) {
  const allowMasterEdit = canManageMaster ?? canEdit;
  const [activeSubTab, setActiveSubTab] = useState<'placements' | 'obligations'>('placements');

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ReclamationGuarantee | null>(null);

  const [gNo, setGNo] = useState('');
  const [gPeriodYear, setGPeriodYear] = useState<number | ''>(new Date().getFullYear());
  const [gType, setGType] = useState<string>('Time Deposit');
  const [gBankType, setGBankType] = useState<'Bank Pemerintah' | 'Lainnya'>('Bank Pemerintah');
  const [gCategory, setGCategory] = useState<'Jaminan Reklamasi' | 'Jaminan Pascatambang'>('Jaminan Reklamasi');
  const [gValue, setGValue] = useState<number>(500000000);
  const [gInst, setGInst] = useState('PT Bank Mandiri (Persero) Tbk');
  const [gIssue, setGIssue] = useState(todayLocalISO());
  const [gDue, setGDue] = useState(todayLocalISO(Date.now() + 365 * 24 * 60 * 60 * 1000));
  const [gStatus, setGStatus] = useState<'Active' | 'Renewal Needed' | 'Claimed' | 'Released'>('Active');

  // Optional pencairan / release tracking (D-04)
  const [gReleaseRequestedAt, setGReleaseRequestedAt] = useState('');
  const [gReleaseApprovedAmount, setGReleaseApprovedAmount] = useState<string>('');
  const [gReleaseApprovedAt, setGReleaseApprovedAt] = useState('');
  const [gReleaseDocNo, setGReleaseDocNo] = useState('');

  // Master instrumen jaminan (D-04)
  const [showTypeMaster, setShowTypeMaster] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [isSavingTypes, setIsSavingTypes] = useState(false);

  // Kewajiban tahunan vs realisasi (D-04)
  const [showObligationForm, setShowObligationForm] = useState(false);
  const [editingObligationId, setEditingObligationId] = useState<string | null>(null);
  const [obYear, setObYear] = useState<number>(new Date().getFullYear());
  const [obCategory, setObCategory] = useState<'Jaminan Reklamasi' | 'Jaminan Pascatambang'>('Jaminan Reklamasi');
  const [obRequiredAmount, setObRequiredAmount] = useState<string>('');
  const [obDecreeNo, setObDecreeNo] = useState('');
  const [obDecreeDate, setObDecreeDate] = useState('');
  const [obVerificationStatus, setObVerificationStatus] = useState<'Terverifikasi' | 'Perlu verifikasi'>('Perlu verifikasi');
  const [obNotes, setObNotes] = useState('');
  const [isSavingObligation, setIsSavingObligation] = useState(false);
  const [obligationFormError, setObligationFormError] = useState<string | null>(null);
  const [deleteObligationTarget, setDeleteObligationTarget] = useState<GuaranteeObligation | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [yearFilter, setYearFilter] = useState<'all' | number>('all');
  const [sortBy, setSortBy] = useState<'year-desc' | 'year-asc' | 'due-asc' | 'value-desc'>('year-desc');

  const metrics = useMemo(() => calculateGuaranteeMetrics(guarantees), [guarantees]);

  const availableTypes = useMemo(() => {
    const base = guaranteeTypes?.types?.length
      ? guaranteeTypes.types
      : DEFAULT_GUARANTEE_TYPES.types;
    const set = new Set<string>(base);
    if (gType && gType.trim()) set.add(gType.trim());
    return Array.from(set);
  }, [guaranteeTypes, gType]);

  const formatIDR = (num: number) =>
    new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(num);

  const resetForm = () => {
    setEditingId(null);
    setGNo('');
    setGPeriodYear(new Date().getFullYear());
    setGType('Time Deposit');
    setGBankType('Bank Pemerintah');
    setGCategory('Jaminan Reklamasi');
    setGValue(500000000);
    setGInst('PT Bank Mandiri (Persero) Tbk');
    setGIssue(todayLocalISO());
    setGDue(todayLocalISO(Date.now() + 365 * 24 * 60 * 60 * 1000));
    setGStatus('Active');
    setGReleaseRequestedAt('');
    setGReleaseApprovedAmount('');
    setGReleaseApprovedAt('');
    setGReleaseDocNo('');
    setFormError(null);
  };

  const resetObligationForm = () => {
    setEditingObligationId(null);
    setObYear(new Date().getFullYear());
    setObCategory('Jaminan Reklamasi');
    setObRequiredAmount('');
    setObDecreeNo('');
    setObDecreeDate('');
    setObVerificationStatus('Perlu verifikasi');
    setObNotes('');
    setObligationFormError(null);
  };

  const startEdit = (item: ReclamationGuarantee) => {
    if (!canEdit) return onUnauthorizedAction('Ubah Jaminan Reklamasi');
    setFormError(null);
    setEditingId(item.id);
    setGNo(item.guaranteeNo);
    setGPeriodYear(item.periodYear ?? (Number(item.issuedDate?.slice(0, 4)) || new Date().getFullYear()));
    setGType(item.guaranteeType);
    setGBankType(item.bankType || 'Bank Pemerintah');
    setGCategory(item.guaranteeCategory || 'Jaminan Reklamasi');
    setGValue(item.value);
    setGInst(item.issuingInstitution);
    setGIssue(item.issuedDate);
    setGDue(item.dueDate);
    setGStatus(item.status);
    setGReleaseRequestedAt(item.releaseRequestedAt || '');
    setGReleaseApprovedAmount(
      item.releaseApprovedAmount !== undefined && item.releaseApprovedAmount !== null
        ? String(item.releaseApprovedAmount)
        : ''
    );
    setGReleaseApprovedAt(item.releaseApprovedAt || '');
    setGReleaseDocNo(item.releaseDocNo || '');
    setShowForm(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return onUnauthorizedAction('Simpan Jaminan Reklamasi');
    if (isSaving) return;
    setFormError(null);
    const failGuarantee = (msg: string) => {
      setFormError(msg);
      triggerToast(msg, 'error');
    };

    const trimmedNo = gNo.trim();
    if (trimmedNo.length < 2) {
      failGuarantee('Nomor jaminan wajib diisi minimal 2 karakter.');
      return;
    }
    const isDup = guarantees.some(
      (g) => g.id !== editingId && g.guaranteeNo.trim().toLowerCase() === trimmedNo.toLowerCase()
    );
    if (isDup) {
      failGuarantee('Nomor jaminan sudah terdaftar.');
      return;
    }
    if (gInst.trim().length < 2) {
      failGuarantee('Lembaga penerbit wajib diisi minimal 2 karakter.');
      return;
    }
    const valNum = Number(gValue);
    if (!Number.isFinite(valNum) || valNum <= 0) {
      failGuarantee('Nilai jaminan harus berupa angka > 0.');
      return;
    }
    if (!isValidCalendarDate(gIssue)) {
      failGuarantee('Tanggal penerbitan tidak valid.');
      return;
    }
    if (!isValidCalendarDate(gDue)) {
      failGuarantee('Tanggal jatuh tempo tidak valid.');
      return;
    }
    if (gDue <= gIssue) {
      failGuarantee('Tanggal jatuh tempo harus setelah tanggal penerbitan.');
      return;
    }
    if (gReleaseRequestedAt.trim() && !isValidCalendarDate(gReleaseRequestedAt.trim())) {
      failGuarantee('Tanggal pengajuan pencairan tidak valid.');
      return;
    }
    if (gReleaseApprovedAt.trim() && !isValidCalendarDate(gReleaseApprovedAt.trim())) {
      failGuarantee('Tanggal persetujuan pencairan tidak valid.');
      return;
    }
    const yearNum = Number(gPeriodYear);
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
      failGuarantee('Tahun jaminan harus bilangan bulat antara 2000 hingga 2100.');
      return;
    }
    const parsedReleaseAmount =
      gReleaseApprovedAmount.trim() === '' ? null : Number(gReleaseApprovedAmount);
    if (parsedReleaseAmount !== null && (!Number.isFinite(parsedReleaseAmount) || parsedReleaseAmount < 0)) {
      failGuarantee('Nominal pencairan disetujui harus berupa angka >= 0.');
      return;
    }

    try {
      setIsSaving(true);
      const payload: Omit<ReclamationGuarantee, 'id'> = {
        guaranteeNo: trimmedNo,
        periodYear: yearNum,
        guaranteeType: gType.trim() || 'Time Deposit',
        bankType: gBankType,
        guaranteeCategory: gCategory,
        value: valNum,
        issuingInstitution: gInst.trim(),
        issuedDate: gIssue,
        dueDate: gDue,
        status: gStatus,
        releaseRequestedAt: gReleaseRequestedAt.trim() || null,
        releaseApprovedAmount: parsedReleaseAmount,
        releaseApprovedAt: gReleaseApprovedAt.trim() || null,
        releaseDocNo: gReleaseDocNo.trim() || null,
      };
      if (editingId && onUpdateGuarantee) {
        await onUpdateGuarantee(editingId, payload);
        triggerToast('Data jaminan berhasil diperbarui.', 'success');
      } else {
        await onAddGuarantee(payload);
        triggerToast('Data jaminan berhasil didaftarkan.', 'success');
      }
      resetForm();
      setShowForm(false);
    } catch (err: any) {
      setFormError(err?.message || 'Gagal menyimpan data jaminan.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddTypeMaster = async () => {
    if (!allowMasterEdit) return onUnauthorizedAction('Kelola Master Tipe Jaminan');
    if (isSavingTypes) return;
    const trimmed = newTypeName.trim();
    if (!trimmed) {
      triggerToast('Nama tipe instrumen tidak boleh kosong.', 'error');
      return;
    }
    const current = guaranteeTypes?.types?.length ? guaranteeTypes.types : DEFAULT_GUARANTEE_TYPES.types;
    if (current.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      triggerToast('Tipe instrumen sudah ada di daftar master.', 'info');
      return;
    }
    try {
      setIsSavingTypes(true);
      await guaranteeTypesService.save({
        types: [...current, trimmed],
        notes: guaranteeTypes?.notes,
      });
      setNewTypeName('');
      triggerToast(`Instrumen "${trimmed}" ditambahkan ke master.`, 'success');
    } catch (err) {
      handleGlobalError(err, 'Tambah Master Instrumen Jaminan');
    } finally {
      setIsSavingTypes(false);
    }
  };

  const handleRemoveTypeMaster = async (typeName: string) => {
    if (!allowMasterEdit) return onUnauthorizedAction('Kelola Master Tipe Jaminan');
    if (isSavingTypes) return;
    const current = guaranteeTypes?.types?.length ? guaranteeTypes.types : DEFAULT_GUARANTEE_TYPES.types;
    if (current.length <= 1) {
      triggerToast('Minimal satu tipe instrumen harus dipertahankan.', 'error');
      return;
    }
    try {
      setIsSavingTypes(true);
      await guaranteeTypesService.save({
        types: current.filter((t) => t !== typeName),
        notes: guaranteeTypes?.notes,
      });
      triggerToast(`Instrumen "${typeName}" dihapus dari master.`, 'success');
    } catch (err) {
      handleGlobalError(err, 'Hapus Master Instrumen Jaminan');
    } finally {
      setIsSavingTypes(false);
    }
  };

  const handleSaveObligation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowMasterEdit) return onUnauthorizedAction('Kelola Kewajiban Jaminan Tahunan');
    if (isSavingObligation) return;
    setObligationFormError(null);
    const failOb = (msg: string) => {
      setObligationFormError(msg);
      triggerToast(msg, 'error');
    };

    const obY = Number(obYear);
    if (!Number.isInteger(obY) || obY < 2000 || obY > 2100) {
      failOb('Tahun kewajiban harus bilangan bulat antara 2000 hingga 2100.');
      return;
    }
    const amt = Number(obRequiredAmount);
    if (obRequiredAmount.trim() === '' || !Number.isFinite(amt) || amt < 0) {
      failOb('Nominal kewajiban SK wajib berupa angka >= 0.');
      return;
    }
    if (obDecreeNo.trim().length < 2) {
      failOb('Nomor SK penetapan kewajiban wajib diisi minimal 2 karakter.');
      return;
    }
    if (obDecreeDate.trim() && !isValidCalendarDate(obDecreeDate.trim())) {
      failOb('Tanggal SK penetapan tidak valid.');
      return;
    }
    try {
      setIsSavingObligation(true);
      const payload: Omit<GuaranteeObligation, 'id'> = {
        year: obY,
        category: obCategory,
        requiredAmount: amt,
        decreeNo: obDecreeNo.trim(),
        decreeDate: obDecreeDate.trim() || null,
        verificationStatus: obVerificationStatus,
        notes: obNotes.trim() || null,
      };
      if (editingObligationId) {
        await guaranteeObligationService.update(editingObligationId, payload);
        triggerToast('Kewajiban jaminan tahunan diperbarui.', 'success');
      } else {
        await guaranteeObligationService.add(payload);
        triggerToast('Kewajiban jaminan tahunan ditambahkan.', 'success');
      }
      resetObligationForm();
      setShowObligationForm(false);
    } catch (err: any) {
      setObligationFormError(err?.message || 'Gagal menyimpan kewajiban jaminan tahunan.');
      handleGlobalError(err, 'Simpan Kewajiban Jaminan Tahunan');
    } finally {
      setIsSavingObligation(false);
    }
  };

  const obligationVarianceRows = useMemo(() => {
    return guaranteeObligations.map((ob) => {
      const matchingPlacements = guarantees.filter((g) => {
        const y = getGuaranteeYear(g);
        const cat = g.guaranteeCategory || 'Jaminan Reklamasi';
        const isPlaced = g.status === 'Active' || g.status === 'Renewal Needed';
        return isPlaced && y === ob.year && cat === ob.category;
      });
      const realizedAmount = matchingPlacements.reduce((sum, g) => sum + (Number(g.value) || 0), 0);
      const releasedAmount = guarantees
        .filter((g) => {
          const y = getGuaranteeYear(g);
          const cat = g.guaranteeCategory || 'Jaminan Reklamasi';
          return g.status === 'Released' && y === ob.year && cat === ob.category;
        })
        .reduce((sum, g) => sum + (Number(g.releaseApprovedAmount ?? g.value) || 0), 0);
      const variance = realizedAmount - ob.requiredAmount;
      return {
        obligation: ob,
        matchingCount: matchingPlacements.length,
        realizedAmount,
        releasedAmount,
        variance,
        isCompliant: variance >= 0,
      };
    });
  }, [guaranteeObligations, guarantees]);

  const uniqueYears = useMemo(() => {
    const s = new Set<number>();
    guarantees.forEach((g) => {
      const y = getGuaranteeYear(g);
      if (y !== null) s.add(y);
    });
    return Array.from(s).sort((a, b) => b - a);
  }, [guarantees]);

  const sortedAndFiltered = useMemo(() => {
    let list = [...guarantees];
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (g) =>
          (g.guaranteeNo && g.guaranteeNo.toLowerCase().includes(q)) ||
          (g.issuingInstitution && g.issuingInstitution.toLowerCase().includes(q))
      );
    }
    if (yearFilter !== 'all') {
      list = list.filter((g) => getGuaranteeYear(g) === Number(yearFilter));
    }
    list.sort((a, b) => {
      const yA = getGuaranteeYear(a);
      const yB = getGuaranteeYear(b);
      if (sortBy === 'year-desc' || sortBy === 'year-asc') {
        if (yA === null && yB === null) return 0;
        if (yA === null) return 1;
        if (yB === null) return -1;
        if (yA !== yB) return sortBy === 'year-desc' ? yB - yA : yA - yB;
        return (b.issuedDate || '').localeCompare(a.issuedDate || '');
      }
      if (sortBy === 'due-asc') {
        return (a.dueDate || '').localeCompare(b.dueDate || '');
      }
      return (b.value || 0) - (a.value || 0);
    });
    return list;
  }, [guarantees, searchQuery, yearFilter, sortBy]);

  const yearStats = useMemo(() => {
    const map = new Map<number | null, { count: number; totalValue: number }>();
    sortedAndFiltered.forEach((g) => {
      const y = getGuaranteeYear(g);
      const st = map.get(y) || { count: 0, totalValue: 0 };
      st.count += 1;
      st.totalValue += g.value || 0;
      map.set(y, st);
    });
    return map;
  }, [sortedAndFiltered]);

  const filteredTotalValue = useMemo(
    () => sortedAndFiltered.reduce((sum, g) => sum + (g.value || 0), 0),
    [sortedAndFiltered]
  );

  const handleExport = () => {
    exportToExcel(
      sortedAndFiltered.map((g) => ({
        ID: g.id,
        'Nomor Jaminan': g.guaranteeNo,
        Tahun: getGuaranteeYear(g) ?? '-',
        Kategori: g.guaranteeCategory || 'Jaminan Reklamasi',
        'Instrumen Jaminan': g.guaranteeType,
        'Nilai (IDR)': g.value,
        'Bank Penerbit': g.issuingInstitution,
        'Jenis Bank': g.bankType || '-',
        'Tanggal Terbit': g.issuedDate,
        'Jatuh Tempo': g.dueDate,
        Status: g.status,
        'No BA Pencairan': g.releaseDocNo || '-',
        'Nominal Pencairan Disetujui': g.releaseApprovedAmount ?? '-',
      })),
      'Jaminan_Reklamasi_Pascatambang'
    );
  };

  return (
    <div className="space-y-6 animate-fade-in text-text-hi">
      {/* Header Banner */}
      <div className="glass-panel rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-neon-green/10 border border-neon-green/30 flex items-center justify-center text-neon-green shrink-0">
            <Landmark className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-text-hi font-heading">
              Jaminan Reklamasi (Jamrek) &amp; Jaminan Pascatambang (JamPT)
            </h3>
            <p className="text-xs text-text-mid mt-0.5">
              Menggunakan koleksi <code className="font-mono font-bold text-neon-cyan">reclamation</code> (<code className="font-mono text-neon-cyan">RG-</code>) serta pemantauan kewajiban SK ESDM (<code className="font-mono text-neon-cyan">guarantee_obligations</code>).
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {allowMasterEdit && (
            <button
              type="button"
              onClick={() => setShowTypeMaster(!showTypeMaster)}
              className="px-3.5 py-2 bg-bg-1 border border-border-neon hover:border-neon-cyan/40 text-text-hi text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Settings2 className="w-4 h-4 text-neon-cyan" />
              Master Tipe Jaminan
            </button>
          )}
          <button
            type="button"
            onClick={handleExport}
            disabled={sortedAndFiltered.length === 0}
            className="px-3.5 py-2 bg-bg-1 border border-border-neon hover:border-neon-cyan/40 hover:bg-bg-2 text-text-hi text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap transition-colors"
          >
            <FileSpreadsheet className="w-4 h-4 text-neon-green" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={() => {
              if (!canEdit) return onUnauthorizedAction('Registrasi Jaminan Reklamasi');
              resetForm();
              setActiveSubTab('placements');
              setShowForm(!showForm);
            }}
            className="px-4 py-2 neon-btn-primary text-xs rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {showForm ? 'Tutup Form' : 'Registrasi Jaminan'}
          </button>
        </div>
      </div>

      {/* Master Tipe Jaminan Panel (Superintendent+) */}
      {showTypeMaster && allowMasterEdit && (
        <div className="glass-panel rounded-2xl p-4 space-y-3 border border-neon-cyan/30">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-neon-cyan font-heading">
              Master Jenis Instrumen Jaminan (app_meta/guarantee_types)
            </h4>
            <button
              type="button"
              onClick={() => setShowTypeMaster(false)}
              className="text-xs text-text-mid hover:text-text-hi cursor-pointer"
            >
              Tutup
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {availableTypes.map((typeName) => (
              <span
                key={typeName}
                className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-bg-2 border border-border-neon text-xs"
              >
                <span>{typeName}</span>
                <button
                  type="button"
                  disabled={isSavingTypes}
                  onClick={() => handleRemoveTypeMaster(typeName)}
                  className="text-text-low hover:text-neon-red cursor-pointer"
                  title="Hapus tipe instrumen"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex gap-2 max-w-md">
            <input
              type="text"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="Tambah tipe baru (mis. Deposito BRI Pemerintah)..."
              className="flex-1 px-3 py-1.5 text-xs"
            />
            <button
              type="button"
              disabled={isSavingTypes}
              onClick={handleAddTypeMaster}
              className="px-3.5 py-1.5 neon-btn-primary text-xs rounded-xl cursor-pointer"
            >
              {isSavingTypes ? 'Menyimpan...' : 'Tambah'}
            </button>
          </div>
        </div>
      )}

      {/* Compliance Notice */}
      <div className="bg-neon-red/10 border border-neon-red/30 p-4 rounded-2xl flex items-start gap-3 text-left">
        <ShieldAlert className="h-5 w-5 text-neon-red shrink-0 mt-0.5" />
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-neon-red font-heading">
            Ketentuan Kepmen ESDM No. 344.K/MB.01/MEM.B/2025 (Berlaku 23 Oktober 2025)
          </h4>
          <p className="text-xs text-text-mid mt-0.5 leading-relaxed">
            Penempatan Jaminan Reklamasi &amp; Pascatambang baru wajib berbentuk <strong className="text-text-hi">Deposito Berjangka (Time Deposit) pada Bank Pemerintah</strong>. Dokumen bentuk lama tetap dipantau dan perlu disesuaikan saat perpanjangan.
          </p>
        </div>
      </div>

      {/* KPI Strip with Jamrek/JamPT Split + Overdue Separation */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="neon-card p-4">
          <span className="text-[11px] font-bold text-text-mid uppercase tracking-wider">Nilai Jaminan Aktif</span>
          <p className="text-base font-bold text-neon-green mt-1 font-mono tabular-nums">
            {formatIDR(metrics.totalActiveValue)}
          </p>
          <div className="text-[10px] text-text-low mt-1 space-y-0.5 font-mono">
            <div>Jamrek: {formatIDR(metrics.reclamationTotal)}</div>
            <div>JamPT: {formatIDR(metrics.postMiningTotal)}</div>
          </div>
        </div>
        <div className="neon-card p-4">
          <span className="text-[11px] font-bold text-text-mid uppercase tracking-wider">Dokumen Active</span>
          <p className="text-2xl font-bold text-text-hi mt-1 font-mono tabular-nums">{metrics.activeCount}</p>
        </div>
        <div className="neon-card p-4">
          <span className="text-[11px] font-bold text-text-mid uppercase tracking-wider">Perlu Renewal</span>
          <p className={`text-2xl font-bold mt-1 font-mono tabular-nums ${metrics.renewalCount > 0 ? 'text-neon-amber' : 'text-text-hi'}`}>
            {metrics.renewalCount}
          </p>
        </div>
        <div className="neon-card p-4">
          <span className="text-[11px] font-bold text-text-mid uppercase tracking-wider">Jatuh Tempo ≤ 90 Hari</span>
          <p className={`text-2xl font-bold mt-1 font-mono tabular-nums ${metrics.expiringCount > 0 ? 'text-neon-amber' : 'text-text-hi'}`}>
            {metrics.expiringCount}
          </p>
        </div>
        <div className="neon-card p-4">
          <span className="text-[11px] font-bold text-text-mid uppercase tracking-wider">Lewat Jatuh Tempo</span>
          <p className={`text-2xl font-bold mt-1 font-mono tabular-nums ${metrics.overdueCount > 0 ? 'text-neon-red' : 'text-text-hi'}`}>
            {metrics.overdueCount}
          </p>
          <span className="text-[10px] text-text-low">Status Active &lt; 0 hari</span>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap border-b border-border-subtle gap-2">
        <button
          type="button"
          onClick={() => setActiveSubTab('placements')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'placements'
              ? 'border-neon-cyan text-neon-cyan'
              : 'border-transparent text-text-mid hover:text-text-hi'
          }`}
        >
          <Landmark className="w-4 h-4" />
          Daftar Penempatan Jaminan ({guarantees.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab('obligations')}
          className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer flex items-center gap-2 ${
            activeSubTab === 'obligations'
              ? 'border-neon-cyan text-neon-cyan'
              : 'border-transparent text-text-mid hover:text-text-hi'
          }`}
        >
          <Scale className="w-4 h-4" />
          Kewajiban SK vs Realisasi ({guaranteeObligations.length})
        </button>
      </div>

      {activeSubTab === 'placements' && (
        <>
          {/* Form Panel */}
          {showForm && (
            <form onSubmit={handleSubmit} className="glass-panel p-5 rounded-2xl text-left space-y-4">
              <h4 className="text-xs font-bold uppercase tracking-wider text-neon-cyan border-b border-border-neon pb-2 font-heading">
                {editingId ? 'Edit Penempatan Jaminan Reklamasi / Pascatambang' : 'Registrasi Penempatan Jaminan Baru'}
              </h4>
              {formError && (
                <div className="p-3 rounded-xl bg-neon-red/10 border border-neon-red/35 text-xs text-neon-red">
                  {formError}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Nomor Surat Jaminan / Bilyet *</label>
                  <input type="text" required value={gNo} onChange={(e) => setGNo(e.target.value)} placeholder="JAMREK-2026-PTDKB-XXX" className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Kategori Jaminan *</label>
                  <select value={gCategory} onChange={(e) => setGCategory(e.target.value as any)} className="w-full px-3 py-2 text-xs">
                    <option value="Jaminan Reklamasi">Jaminan Reklamasi (Jamrek)</option>
                    <option value="Jaminan Pascatambang">Jaminan Pascatambang (JamPT)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Instrumen Finansial *</label>
                  <select value={gType} onChange={(e) => setGType(e.target.value)} className="w-full px-3 py-2 text-xs">
                    {availableTypes.map((t) => (
                      <option key={t} value={t}>
                        {t === 'Time Deposit' ? 'Time Deposit / Deposito Berjangka (Kepmen 344.K/2025)' : t}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Jenis Bank *</label>
                  <select value={gBankType} onChange={(e) => setGBankType(e.target.value as any)} className="w-full px-3 py-2 text-xs">
                    <option value="Bank Pemerintah">Bank Pemerintah (Mandiri / BRI / BNI / BTN)</option>
                    <option value="Lainnya">Lainnya (Perlu verifikasi Kepmen 344.K/2025)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Lembaga Penerbit *</label>
                  <input type="text" required value={gInst} onChange={(e) => setGInst(e.target.value)} className="w-full px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Nilai Jaminan (IDR) *</label>
                  <input type="number" min={1} required value={gValue} onChange={(e) => setGValue(Number(e.target.value))} className="w-full px-3 py-2 text-xs font-mono font-bold text-neon-green" />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Tahun Pelaksanaan *</label>
                  <input type="number" min={2000} max={2100} required value={gPeriodYear} onChange={(e) => setGPeriodYear(e.target.value === '' ? '' : Number(e.target.value))} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Tanggal Terbit *</label>
                  <input type="date" required value={gIssue} onChange={(e) => setGIssue(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Tanggal Jatuh Tempo *</label>
                  <input type="date" required value={gDue} onChange={(e) => setGDue(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Status Dokumen *</label>
                  <select value={gStatus} onChange={(e) => setGStatus(e.target.value as any)} className="w-full px-3 py-2 text-xs">
                    <option value="Active">Active &amp; Valid</option>
                    <option value="Renewal Needed">Renewal Needed</option>
                    <option value="Claimed">Claimed</option>
                    <option value="Released">Released (Pencairan)</option>
                  </select>
                </div>
              </div>

              {/* Pencairan / Release Fields (D-04) */}
              {(gStatus === 'Released' || gReleaseDocNo || gReleaseRequestedAt || gReleaseApprovedAt || gReleaseApprovedAmount) && (
                <div className="p-4 rounded-xl bg-bg-2/60 border border-border-neon space-y-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-neon-cyan">
                    Pelacakan Pencairan / Pelepasan Jaminan (Opsional)
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[10px] text-text-mid font-bold mb-1 uppercase">Tgl Pengajuan Pencairan</label>
                      <input type="date" value={gReleaseRequestedAt} onChange={(e) => setGReleaseRequestedAt(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-mid font-bold mb-1 uppercase">Tgl Persetujuan Pencairan</label>
                      <input type="date" value={gReleaseApprovedAt} onChange={(e) => setGReleaseApprovedAt(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-mid font-bold mb-1 uppercase">Nominal Pencairan Disetujui (IDR)</label>
                      <input type="number" min={0} placeholder="Kosongkan jika belum ada" value={gReleaseApprovedAmount} onChange={(e) => setGReleaseApprovedAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-mid font-bold mb-1 uppercase">No. SK / BA Pencairan</label>
                      <input type="text" placeholder="BA-PELEPASAN-..." value={gReleaseDocNo} onChange={(e) => setGReleaseDocNo(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                    </div>
                  </div>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-3 border-t border-border-subtle">
                <button type="button" disabled={isSaving} onClick={() => { setShowForm(false); resetForm(); }} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer disabled:opacity-50">Batal</button>
                <button type="submit" disabled={isSaving} className="px-5 py-2 neon-btn-primary text-xs rounded-xl cursor-pointer disabled:opacity-50">
                  {isSaving ? 'Menyimpan...' : editingId ? 'Update Jaminan' : 'Daftarkan Jaminan'}
                </button>
              </div>
            </form>
          )}

          {/* Table */}
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 bg-bg-2/60 border-b border-border-neon">
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={yearFilter}
                  onChange={(e) => setYearFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                  className="px-3 py-1.5 text-xs"
                >
                  <option value="all">Semua Tahun</option>
                  {uniqueYears.map((y) => <option key={y} value={y}>{y}</option>)}
                </select>
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as any)}
                  className="px-3 py-1.5 text-xs"
                >
                  <option value="year-desc">Tahun Terbaru → Terlama</option>
                  <option value="year-asc">Tahun Terlama → Terbaru</option>
                  <option value="due-asc">Jatuh Tempo Terdekat</option>
                  <option value="value-desc">Nilai Terbesar</option>
                </select>
              </div>
              <div className="relative w-full md:w-64">
                <Search className="w-3.5 h-3.5 text-text-low absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Cari nomor jaminan / bank..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="neon-table text-left text-xs">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wider">
                    <th className="p-3.5 pl-5">Nomor Jaminan</th>
                    <th
                      className="p-3.5 cursor-pointer hover:text-neon-cyan transition-colors"
                      onClick={() => setSortBy((prev) => (prev === 'year-desc' ? 'year-asc' : 'year-desc'))}
                    >
                      <div className="flex items-center gap-1">Tahun <ArrowUpDown className="w-3 h-3" /></div>
                    </th>
                    <th className="p-3.5">Instrumen &amp; Kategori</th>
                    <th className="p-3.5 text-right">Nilai (IDR)</th>
                    <th className="p-3.5">Bank Penerbit</th>
                    <th className="p-3.5 text-center">Terbit / Jatuh Tempo</th>
                    <th className="p-3.5 text-center">Status</th>
                    <th className="p-3.5 text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {isLoading ? (
                    <tr>
                      <td colSpan={8} className="p-5">
                        <TableSkeleton columns={8} rows={5} />
                      </td>
                    </tr>
                  ) : sortedAndFiltered.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="p-4">
                        <EmptyState
                          icon={Landmark}
                          title="Belum ada data jaminan reklamasi atau pascatambang"
                          description="Daftarkan bilyet deposito berjangka Bank Pemerintah atau ubah filter pencarian di atas."
                        />
                      </td>
                    </tr>
                  ) : (
                    (() => {
                      const showDividers = yearFilter === 'all' && (sortBy === 'year-desc' || sortBy === 'year-asc');
                      let lastYear: number | null | undefined = undefined;
                      return sortedAndFiltered.map((item) => {
                        const itemYear = getGuaranteeYear(item);
                        const shouldShowDivider = showDividers && itemYear !== lastYear;
                        if (showDividers) lastYear = itemYear;
                        const diffDays = daysUntilLocal(item.dueDate);
                        const isOverdue = item.status === 'Active' && diffDays < 0;
                        const isWarning = item.status === 'Renewal Needed' || (item.status === 'Active' && diffDays <= GUARANTEE_WARNING_DAYS);
                        const stat = yearStats.get(itemYear);
                        const badgeStatus =
                          isOverdue
                            ? 'Tidak Memenuhi'
                            : isWarning && item.status === 'Active'
                            ? 'Renewal Needed'
                            : item.status === 'Renewal Needed'
                            ? 'Mendekati'
                            : item.status === 'Active'
                            ? 'Active'
                            : 'Dipantau';
                        return (
                          <React.Fragment key={item.id}>
                            {shouldShowDivider && stat && (
                              <tr className="bg-bg-2/90 border-y border-border-neon">
                                <td colSpan={8} className="py-2 px-5 font-bold text-xs text-text-hi">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="flex items-center gap-2">
                                      <Calendar className="w-3.5 h-3.5 text-neon-cyan" />
                                      Tahun Pelaksanaan {itemYear ?? 'Tidak Ditentukan'} ({stat.count} dokumen)
                                    </span>
                                    <span className="font-mono tabular-nums text-neon-green font-bold">Subtotal: {formatIDR(stat.totalValue)}</span>
                                  </div>
                                </td>
                              </tr>
                            )}
                            <tr>
                              <td className="p-3.5 pl-5 font-mono font-bold text-text-hi">
                                <div>{item.guaranteeNo}</div>
                                {item.releaseDocNo && (
                                  <div className="text-[10px] text-neon-cyan font-normal">
                                    Pencairan: {item.releaseDocNo}
                                  </div>
                                )}
                              </td>
                              <td className="p-3.5 font-mono font-bold text-text-hi tabular-nums">{itemYear ?? '-'}</td>
                              <td className="p-3.5">
                                <div className="flex flex-col items-start gap-1">
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-neon-green/10 text-neon-green border border-neon-green/30 font-bold">
                                    {item.guaranteeCategory || 'Jaminan Reklamasi'}
                                  </span>
                                  <span className="text-[11px] font-medium text-text-mid">
                                    {item.guaranteeType === 'Time Deposit' ? 'Deposito Berjangka (Time Deposit)' : item.guaranteeType}
                                  </span>
                                </div>
                              </td>
                              <td className="p-3.5 text-right font-mono font-bold text-neon-green tabular-nums" data-numeric="true">
                                <div>{formatIDR(item.value)}</div>
                                {item.releaseApprovedAmount !== undefined && item.releaseApprovedAmount !== null && (
                                  <div className="text-[10px] text-neon-cyan font-normal">
                                    Dicairkan: {formatIDR(item.releaseApprovedAmount)}
                                  </div>
                                )}
                              </td>
                              <td className="p-3.5">
                                <div className="font-semibold text-text-hi">{item.issuingInstitution}</div>
                                {item.bankType && <div className="text-[10px] text-text-low">{item.bankType}</div>}
                              </td>
                              <td className="p-3.5 text-center font-mono tabular-nums">
                                <div className={`font-bold ${isWarning ? 'text-neon-red' : 'text-text-hi'}`}>{item.dueDate}</div>
                                <div className="text-[10px] text-text-low">Terbit: {item.issuedDate}</div>
                                {isOverdue && <div className="text-[10.5px] text-neon-red font-bold">Lewat Tempo</div>}
                              </td>
                              <td className="p-3.5 text-center">
                                <StatusBadge status={badgeStatus} label={isOverdue ? 'Lewat Tempo' : item.status} />
                              </td>
                              <td className="p-3.5 text-center pr-5">
                                <div className="flex items-center justify-center gap-1">
                                  {canEdit && (
                                    <button type="button" onClick={() => startEdit(item)} className="p-1.5 text-neon-cyan hover:bg-neon-cyan/10 rounded-lg cursor-pointer transition-colors" title="Edit">
                                      <Pencil className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                  {canDelete && (
                                    <button type="button" onClick={() => setDeleteTarget(item)} className="p-1.5 text-neon-red hover:bg-neon-red/10 rounded-lg cursor-pointer transition-colors" title="Hapus">
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          </React.Fragment>
                        );
                      });
                    })()
                  )}
                </tbody>
              </table>
            </div>

            <div className="p-4 bg-bg-2/60 border-t border-border-neon text-xs text-text-mid flex justify-between">
              <span>Menampilkan <strong className="text-text-hi">{sortedAndFiltered.length}</strong> dari <strong className="text-text-hi">{guarantees.length}</strong> dokumen</span>
              <span>Total Nilai Filter: <strong className="font-mono tabular-nums text-neon-green">{formatIDR(filteredTotalValue)}</strong></span>
            </div>
          </div>
        </>
      )}

      {/* Sub-tab Kewajiban Tahunan vs Realisasi Penempatan */}
      {activeSubTab === 'obligations' && (
        <div className="space-y-4">
          <div className="glass-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-hi font-heading">
                Rekonsiliasi Kewajiban SK ESDM vs Realisasi Penempatan
              </h4>
              <p className="text-[11px] text-text-mid mt-0.5">
                Nilai kewajiban diisi manual sesuai SK persetujuan Rencana Reklamasi / Pascatambang dari ESDM atau Dinas terkait.
              </p>
            </div>
            {allowMasterEdit && (
              <button
                type="button"
                onClick={() => {
                  resetObligationForm();
                  setShowObligationForm(!showObligationForm);
                }}
                className="px-4 py-2 neon-btn-primary text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                {showObligationForm ? 'Tutup Form SK' : 'Tambah Kewajiban SK'}
              </button>
            )}
          </div>

          {showObligationForm && allowMasterEdit && (
            <form onSubmit={handleSaveObligation} className="glass-panel rounded-2xl p-5 space-y-4 text-left">
              <h4 className="text-xs font-bold uppercase tracking-wider text-neon-cyan border-b border-border-neon pb-2">
                {editingObligationId ? 'Edit Kewajiban SK' : 'Catat Kewajiban Penempatan Jaminan (SK Resmi)'}
              </h4>
              {obligationFormError && (
                <div className="p-3 rounded-xl bg-neon-red/10 border border-neon-red/35 text-xs text-neon-red">
                  {obligationFormError}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Tahun Kewajiban *</label>
                  <input type="number" min={2000} max={2100} required value={obYear} onChange={(e) => setObYear(Number(e.target.value))} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Kategori *</label>
                  <select value={obCategory} onChange={(e) => setObCategory(e.target.value as any)} className="w-full px-3 py-2 text-xs">
                    <option value="Jaminan Reklamasi">Jaminan Reklamasi (Jamrek)</option>
                    <option value="Jaminan Pascatambang">Jaminan Pascatambang (JamPT)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Nominal Kewajiban SK (IDR) *</label>
                  <input type="number" min={0} required placeholder="Contoh: 1500000000" value={obRequiredAmount} onChange={(e) => setObRequiredAmount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono font-bold text-neon-amber" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Nomor SK Penetapan *</label>
                  <input type="text" required placeholder="No. SK Persetujuan RR/RPT" value={obDecreeNo} onChange={(e) => setObDecreeNo(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Tanggal SK</label>
                  <input type="date" value={obDecreeDate} onChange={(e) => setObDecreeDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Status Verifikasi</label>
                  <select value={obVerificationStatus} onChange={(e) => setObVerificationStatus(e.target.value as any)} className="w-full px-3 py-2 text-xs">
                    <option value="Perlu verifikasi">Perlu verifikasi</option>
                    <option value="Terverifikasi">Terverifikasi</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Catatan</label>
                <input type="text" value={obNotes} onChange={(e) => setObNotes(e.target.value)} placeholder="Catatan referensi periode / blok..." className="w-full px-3 py-2 text-xs" />
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-border-subtle">
                <button type="button" disabled={isSavingObligation} onClick={() => { setShowObligationForm(false); resetObligationForm(); }} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer disabled:opacity-50">Batal</button>
                <button type="submit" disabled={isSavingObligation} className="px-5 py-2 neon-btn-primary text-xs rounded-xl cursor-pointer disabled:opacity-50">
                  {isSavingObligation ? 'Menyimpan...' : editingObligationId ? 'Update Kewajiban' : 'Simpan Kewajiban'}
                </button>
              </div>
            </form>
          )}

          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="neon-table text-left text-xs">
                <thead>
                  <tr className="text-[10px] font-mono uppercase tracking-wider">
                    <th className="p-3.5 pl-5">Tahun</th>
                    <th className="p-3.5">Kategori &amp; SK Penetapan</th>
                    <th className="p-3.5 text-right">Kewajiban SK (IDR)</th>
                    <th className="p-3.5 text-right">Realisasi Penempatan</th>
                    <th className="p-3.5 text-right">Selisih (Variance)</th>
                    <th className="p-3.5 text-center">Status</th>
                    <th className="p-3.5 text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {obligationVarianceRows.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="p-4">
                        <EmptyState
                          icon={Scale}
                          title="Belum ada catatan kewajiban SK ESDM"
                          description="Belum ada nilai kewajiban jaminan yang diinput. Tambahkan SK resmi untuk menghitung selisih terhadap penempatan bilyet."
                        />
                      </td>
                    </tr>
                  ) : (
                    obligationVarianceRows.map(({ obligation, matchingCount, realizedAmount, variance, isCompliant }) => (
                      <tr key={obligation.id}>
                        <td className="p-3.5 pl-5 font-mono font-bold text-text-hi">{obligation.year}</td>
                        <td className="p-3.5">
                          <div className="font-bold text-text-hi">{obligation.category}</div>
                          <div className="text-[11px] font-mono text-text-mid">SK: {obligation.decreeNo}{obligation.decreeDate ? ` (${obligation.decreeDate})` : ''}</div>
                          <span className={`inline-block mt-1 text-[10.5px] px-1.5 py-0.5 rounded border font-bold ${
                            obligation.verificationStatus === 'Terverifikasi'
                              ? 'bg-neon-green/10 text-neon-green border-neon-green/30'
                              : 'bg-neon-amber/10 text-neon-amber border-neon-amber/30'
                          }`}>
                            {obligation.verificationStatus}
                          </span>
                        </td>
                        <td className="p-3.5 text-right font-mono font-bold text-text-hi tabular-nums">
                          {formatIDR(obligation.requiredAmount)}
                        </td>
                        <td className="p-3.5 text-right font-mono font-bold text-neon-green tabular-nums">
                          <div>{formatIDR(realizedAmount)}</div>
                          <div className="text-[10px] text-text-low font-normal">{matchingCount} bilyet aktif/renewal</div>
                        </td>
                        <td className={`p-3.5 text-right font-mono font-bold tabular-nums ${isCompliant ? 'text-neon-green' : 'text-neon-red'}`}>
                          {variance >= 0 ? `+${formatIDR(variance)}` : formatIDR(variance)}
                        </td>
                        <td className="p-3.5 text-center">
                          <StatusBadge
                            status={isCompliant ? 'Memenuhi' : 'Tidak Memenuhi'}
                            label={isCompliant ? 'Terpenuhi' : 'Kurang Setor'}
                          />
                        </td>
                        <td className="p-3.5 text-center pr-5">
                          <div className="flex items-center justify-center gap-1">
                            {allowMasterEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  setObligationFormError(null);
                                  setEditingObligationId(obligation.id);
                                  setObYear(obligation.year);
                                  setObCategory(obligation.category);
                                  setObRequiredAmount(String(obligation.requiredAmount));
                                  setObDecreeNo(obligation.decreeNo);
                                  setObDecreeDate(obligation.decreeDate || '');
                                  setObVerificationStatus(obligation.verificationStatus);
                                  setObNotes(obligation.notes || '');
                                  setShowObligationForm(true);
                                }}
                                className="p-1.5 text-neon-cyan hover:bg-neon-cyan/10 rounded-lg cursor-pointer"
                                title="Edit Kewajiban"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteObligationTarget(obligation)}
                                className="p-1.5 text-neon-red hover:bg-neon-red/10 rounded-lg cursor-pointer"
                                title="Hapus Kewajiban"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg-0/75 backdrop-blur-md">
            <div className="glass-panel rounded-2xl p-6 max-w-md w-full space-y-4">
              <h4 className="text-sm font-bold text-text-hi font-heading">Hapus Jaminan {deleteTarget.guaranteeNo}?</h4>
              <p className="text-xs text-text-mid">Dokumen jaminan senilai <strong className="text-text-hi font-mono">{formatIDR(deleteTarget.value)}</strong> akan dihapus.</p>
              <div className="flex justify-end gap-2">
                <button type="button" disabled={isSaving} onClick={() => setDeleteTarget(null)} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer disabled:opacity-50">Batal</button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={async () => {
                    if (!canDelete || isSaving) return;
                    try {
                      setIsSaving(true);
                      await onDeleteGuarantee(deleteTarget.id);
                      setDeleteTarget(null);
                    } catch {
                      setDeleteTarget(null);
                    } finally {
                      setIsSaving(false);
                    }
                  }}
                  className="px-4 py-2 neon-btn-danger text-xs rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {deleteObligationTarget && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-bg-0/75 backdrop-blur-md">
            <div className="glass-panel rounded-2xl p-6 max-w-md w-full space-y-4">
              <h4 className="text-sm font-bold text-text-hi font-heading">Hapus Kewajiban SK {deleteObligationTarget.decreeNo}?</h4>
              <p className="text-xs text-text-mid">Kewajiban {deleteObligationTarget.category} tahun {deleteObligationTarget.year} akan dihapus.</p>
              <div className="flex justify-end gap-2">
                <button type="button" disabled={isSavingObligation} onClick={() => setDeleteObligationTarget(null)} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer disabled:opacity-50">Batal</button>
                <button
                  type="button"
                  disabled={isSavingObligation}
                  onClick={async () => {
                    if (!canDelete || isSavingObligation) return;
                    try {
                      setIsSavingObligation(true);
                      await guaranteeObligationService.delete(deleteObligationTarget.id);
                      setDeleteObligationTarget(null);
                      triggerToast('Kewajiban jaminan dihapus.', 'success');
                    } catch (err) {
                      handleGlobalError(err, 'Hapus Kewajiban Jaminan');
                      setDeleteObligationTarget(null);
                    } finally {
                      setIsSavingObligation(false);
                    }
                  }}
                  className="px-4 py-2 neon-btn-danger text-xs rounded-xl cursor-pointer disabled:opacity-50"
                >
                  {isSavingObligation ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
