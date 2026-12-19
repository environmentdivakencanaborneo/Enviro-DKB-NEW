/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import ModalPortal from './ModalPortal';
import {
  DomesticWastewaterData,
  EnvironmentalStandard,
  InternalThresholdsConfig,
} from '../types';
import { domesticWastewaterService } from '../services/dbService';
import { exportToExcel } from '../services/exportService';
import { todayLocalISO } from '../utils/dateUtils';
import { triggerToast } from '../utils/errorHandler';
import { isValidCalendarDate } from '../utils/validation';
import {
  evaluateSampleCompliance,
  formatLocaleNumberStrict,
  formatStandardLimitDisplay,
  getLiveEvaluation,
  parseStrictNumber,
  resolveEffectiveStandardsMap,
} from '../utils/waterQualityEval';
import StatusBadge from './StatusBadge';
import { useFeatureFlags } from '../services/featureFlagService';
import TableSkeleton from './TableSkeleton';
import EmptyState from './EmptyState';
import {
  ShowerHead,
  Plus,
  Search,
  Pencil,
  Trash2,
  FileSpreadsheet,
  AlertTriangle,
  Sliders,
  X,
} from 'lucide-react';

interface DomesticWastewaterViewProps {
  data: DomesticWastewaterData[];
  standards: EnvironmentalStandard[];
  internalThresholds: InternalThresholdsConfig;
  isLoading: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canOpenStandardsMaster?: boolean;
  onOpenStandardsMaster?: () => void;
  onUnauthorizedAction: (action: string) => void;
  hasMoreOlder?: boolean;
  isLoadingOlder?: boolean;
  onLoadOlder?: () => void;
}

export default function DomesticWastewaterView({
  data,
  standards,
  internalThresholds,
  isLoading,
  canEdit,
  canDelete,
  canOpenStandardsMaster = false,
  onOpenStandardsMaster,
  onUnauthorizedAction,
  hasMoreOlder = true,
  isLoadingOlder = false,
  onLoadOlder,
}: DomesticWastewaterViewProps) {
  const featureFlags = useFeatureFlags();
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [showModal, setShowModal] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DomesticWastewaterData | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [date, setDate] = useState(todayLocalISO());
  const [facilityName, setFacilityName] = useState('IPAL Mess Karyawan');
  const [locationCode, setLocationCode] = useState('IPAL-DOM-01');
  const [phStr, setPhStr] = useState('');
  const [bodStr, setBodStr] = useState('');
  const [codStr, setCodStr] = useState('');
  const [tssStr, setTssStr] = useState('');
  const [oilGreaseStr, setOilGreaseStr] = useState('');
  const [ammoniaStr, setAmmoniaStr] = useState('');
  const [totalColiformStr, setTotalColiformStr] = useState('');
  const [debitM3DayStr, setDebitM3DayStr] = useState('');
  const [unitMap, setUnitMap] = useState<Record<string, string>>({
    ph: '-',
    bod: 'mg/L',
    cod: 'mg/L',
    tss: 'mg/L',
    oilGrease: 'mg/L',
    ammonia: 'mg/L',
    totalColiform: 'MPN/100mL',
    debitM3Day: 'm³/hari',
  });
  const [correctionReason, setCorrectionReason] = useState('');
  const [officer, setOfficer] = useState('');
  const [notes, setNotes] = useState('');

  const activeDomesticStandards = useMemo(
    () => resolveEffectiveStandardsMap(standards, 'air_limbah_domestik', { locationCode: locationCode || undefined, sampleDate: date }),
    [standards, locationCode, date]
  );

  const verifiedDomesticStandards = useMemo(() => {
    const map: Record<string, EnvironmentalStandard> = {};
    Object.entries(activeDomesticStandards).forEach(([k, s]) => {
      if (s.applicable !== false && s.verificationStatus === 'Terverifikasi' && s.effectiveStatus !== 'MENUNGGU VERIFIKASI') {
        map[k] = s;
      }
    });
    return map;
  }, [activeDomesticStandards]);

  const unverifiedDomesticCount = useMemo(() => {
    return standards.filter(
      (s) => s.media === 'air_limbah_domestik' && s.isActive && s.verificationStatus !== 'Terverifikasi'
    ).length;
  }, [standards]);

  const phNum = parseStrictNumber(phStr);
  const bodNum = parseStrictNumber(bodStr);
  const codNum = parseStrictNumber(codStr);
  const tssNum = parseStrictNumber(tssStr);
  const oilGreaseNum = parseStrictNumber(oilGreaseStr);
  const ammoniaNum = parseStrictNumber(ammoniaStr);
  const totalColiformNum = parseStrictNumber(totalColiformStr);
  const debitM3DayNum = parseStrictNumber(debitM3DayStr);

  const liveEval = useMemo(
    () =>
      evaluateSampleCompliance(
        'air_limbah_domestik',
        {
          date,
          locationCode,
          ph: phNum,
          bod: bodNum,
          cod: codNum,
          tss: tssNum,
          oilGrease: oilGreaseNum,
          ammonia: ammoniaNum,
          totalColiform: totalColiformNum,
          debitM3Day: debitM3DayNum,
        },
        {
          standards,
          thresholds: internalThresholds,
          locationCode: locationCode.trim() || undefined,
          sampleDate: date,
          unitMap,
        }
      ),
    [standards, internalThresholds, date, locationCode, phNum, bodNum, codNum, tssNum, oilGreaseNum, ammoniaNum, totalColiformNum, debitM3DayNum, unitMap]
  );

  const areAllDomesticNumbersValid =
    phNum !== null && phNum >= 0 && phNum <= 14 &&
    bodNum !== null && bodNum >= 0 &&
    codNum !== null && codNum >= 0 &&
    tssNum !== null && tssNum >= 0 &&
    oilGreaseNum !== null && oilGreaseNum >= 0 &&
    ammoniaNum !== null && ammoniaNum >= 0 &&
    totalColiformNum !== null && totalColiformNum >= 0 &&
    debitM3DayNum !== null && debitM3DayNum >= 0;

  const resetForm = () => {
    setEditingId(null);
    setDate(todayLocalISO());
    setFacilityName('IPAL Mess Karyawan');
    setLocationCode('IPAL-DOM-01');
    setPhStr('');
    setBodStr('');
    setCodStr('');
    setTssStr('');
    setOilGreaseStr('');
    setAmmoniaStr('');
    setTotalColiformStr('');
    setDebitM3DayStr('');
    setUnitMap({
      ph: '-',
      bod: 'mg/L',
      cod: 'mg/L',
      tss: 'mg/L',
      oilGrease: 'mg/L',
      ammonia: 'mg/L',
      totalColiform: 'MPN/100mL',
      debitM3Day: 'm³/hari',
    });
    setCorrectionReason('');
    setOfficer('');
    setNotes('');
    setFormError(null);
  };

  const openCreate = () => {
    if (!canEdit) return onUnauthorizedAction('Tambah Pemantauan Air Limbah Domestik');
    resetForm();
    setFormError(null);
    setShowModal(true);
  };

  const openEdit = (item: DomesticWastewaterData) => {
    if (!canEdit) return onUnauthorizedAction('Edit Pemantauan Air Limbah Domestik');
    setEditingId(item.id);
    setDate(item.date);
    setFacilityName(item.facilityName);
    setLocationCode(item.locationCode || '');
    setPhStr(item.ph !== null && item.ph !== undefined ? String(item.ph) : '');
    setBodStr(item.bod !== null && item.bod !== undefined ? String(item.bod) : '');
    setCodStr(item.cod !== null && item.cod !== undefined ? String(item.cod) : '');
    setTssStr(item.tss !== null && item.tss !== undefined ? String(item.tss) : '');
    setOilGreaseStr(item.oilGrease !== null && item.oilGrease !== undefined ? String(item.oilGrease) : '');
    setAmmoniaStr(item.ammonia !== null && item.ammonia !== undefined ? String(item.ammonia) : '');
    setTotalColiformStr(item.totalColiform !== null && item.totalColiform !== undefined ? String(item.totalColiform) : '');
    setDebitM3DayStr(item.debitM3Day !== null && item.debitM3Day !== undefined ? String(item.debitM3Day) : '');
    setUnitMap(
      item.unitMap || {
        ph: '-',
        bod: 'mg/L',
        cod: 'mg/L',
        tss: 'mg/L',
        oilGrease: 'mg/L',
        ammonia: 'mg/L',
        totalColiform: 'MPN/100mL',
        debitM3Day: 'm³/hari',
      }
    );
    setCorrectionReason(item.correctionReason || '');
    setOfficer(item.officer);
    setNotes(item.notes || '');
    setFormError(null);
    setShowModal(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return onUnauthorizedAction('Simpan Pemantauan Air Limbah Domestik');
    if (isSaving) return;
    setFormError(null);
    if (!isValidCalendarDate(date)) {
      const msg = 'Tanggal sampling tidak valid.';
      setFormError(msg);
      triggerToast(msg, 'warning');
      return;
    }
    if (!facilityName.trim() || !officer.trim()) {
      const msg = 'Nama fasilitas IPAL dan petugas/lab penguji wajib diisi.';
      setFormError(msg);
      triggerToast(msg, 'warning');
      return;
    }
    if (!areAllDomesticNumbersValid) {
      const msg = 'Semua parameter angka IPAL domestik wajib diisi dengan angka valid (pH 0–14, nilai lain ≥ 0).';
      setFormError(msg);
      triggerToast(msg, 'warning');
      return;
    }
    if (editingId && !correctionReason.trim()) {
      const msg = 'Alasan koreksi wajib diisi saat mengubah data IPAL domestik.';
      setFormError(msg);
      triggerToast(msg, 'warning');
      return;
    }

    try {
      setIsSaving(true);
      const idList = Object.values(liveEval.params)
        .map((p) => p.standard?.id)
        .filter((x): x is string => Boolean(x));

      const payload: Omit<DomesticWastewaterData, 'id'> = {
        date,
        facilityName: facilityName.trim(),
        locationCode: locationCode.trim() || undefined,
        ph: phNum!,
        bod: bodNum!,
        cod: codNum!,
        tss: tssNum!,
        oilGrease: oilGreaseNum!,
        ammonia: ammoniaNum!,
        totalColiform: totalColiformNum!,
        debitM3Day: debitM3DayNum!,
        unitMap,
        ...(featureFlags.serverEvaluation
          ? {}
          : {
              complianceStatus: liveEval.domesticStatus,
              evaluationStatus: liveEval.overall,
              evaluationReason: liveEval.evaluationReason,
              standardId: idList.join(',').slice(0, 120) || undefined,
              standardBasis: liveEval.standardsBasis.slice(0, 280),
            }),
        officer: officer.trim(),
        notes: notes.trim() || undefined,
        ...(editingId && correctionReason.trim() ? { correctionReason: correctionReason.trim() } : {}),
      };
      if (editingId) {
        await domesticWastewaterService.update(editingId, payload);
        triggerToast('Data air limbah domestik berhasil diperbarui.', 'success');
      } else {
        await domesticWastewaterService.add(payload);
        triggerToast('Data air limbah domestik berhasil disimpan.', 'success');
      }
      setShowModal(false);
      resetForm();
    } catch (err: any) {
      const msg = err?.message || 'Gagal menyimpan data air limbah domestik.';
      setFormError(msg);
      triggerToast(msg, 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    if (!canDelete) return onUnauthorizedAction('Hapus Pemantauan Air Limbah Domestik');
    if (isSaving) return;
    try {
      setIsSaving(true);
      await domesticWastewaterService.delete(deleteTarget.id);
      triggerToast('Data air limbah domestik dihapus.', 'success');
      setDeleteTarget(null);
    } catch (err: any) {
      triggerToast(err?.message || 'Gagal menghapus data.', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const filteredData = useMemo(() => {
    const q = searchQuery.toLowerCase();
    return data.filter((d) => {
      const matchQuery =
        d.facilityName.toLowerCase().includes(q) ||
        (d.locationCode || '').toLowerCase().includes(q) ||
        d.officer.toLowerCase().includes(q);
      const matchStatus = statusFilter === 'ALL' || d.complianceStatus === statusFilter;
      return matchQuery && matchStatus;
    });
  }, [data, searchQuery, statusFilter]);

  const handleExport = () => {
    exportToExcel(
      filteredData.map((d) => ({
        ID: d.id,
        Tanggal: d.date,
        'Fasilitas IPAL': d.facilityName,
        'Kode Lokasi': d.locationCode || '-',
        pH: d.ph ?? '-',
        'BOD (mg/L)': d.bod ?? '-',
        'COD (mg/L)': d.cod ?? '-',
        'TSS (mg/L)': d.tss ?? '-',
        'Minyak & Lemak (mg/L)': d.oilGrease ?? '-',
        'Amonia (mg/L)': d.ammonia ?? '-',
        'Total Coliform (MPN/100mL)': d.totalColiform ?? '-',
        'Debit (m3/hari)': d.debitM3Day ?? '-',
        Status: d.complianceStatus,
        'Kesimpulan Evaluasi': d.evaluationStatus || d.complianceStatus,
        'Alasan Evaluasi': d.evaluationReason || '-',
        'Dasar Baku Mutu': d.standardBasis || '-',
        Petugas: d.officer,
      })),
      'Air_Limbah_Domestik_IPAL'
    );
  };

  const masterCount = Object.keys(verifiedDomesticStandards).length;

  return (
    <div className="space-y-6 animate-fade-in text-text-hi text-left">
      <div className="glass-panel rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-neon-cyan/10 border border-neon-cyan/30 flex items-center justify-center text-neon-cyan shrink-0">
            <ShowerHead className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-text-hi font-heading">
              Air Limbah Domestik — IPAL Camp, Mess &amp; Kantor (Permen LH/BPLH No. 11 Tahun 2025)
            </h3>
            <p className="text-xs text-text-mid mt-0.5">
              Seluruh ambang baku mutu dievaluasi secara dinamis dari koleksi Master Baku Mutu (
              <code className="font-mono text-neon-cyan">standards</code> media{' '}
              <code className="font-mono text-neon-cyan">air_limbah_domestik</code>).
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canOpenStandardsMaster && onOpenStandardsMaster && (
            <button
              type="button"
              onClick={onOpenStandardsMaster}
              className="px-3.5 py-2 bg-bg-2/80 border border-border-neon hover:border-neon-cyan/50 text-text-hi text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Sliders className="w-4 h-4 text-neon-cyan" />
              Master Baku Mutu
            </button>
          )}
          <button
            type="button"
            onClick={handleExport}
            disabled={filteredData.length === 0}
            className="px-3.5 py-2 bg-bg-2/80 border border-border-neon hover:border-neon-cyan/50 text-text-hi text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-neon-green" />
            Ekspor Excel
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="neon-btn-primary px-4 py-2 text-xs rounded-xl flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Input Lab / Lapangan
          </button>
        </div>
      </div>

      {/* Master Standards Status Banner */}
      {masterCount === 0 ? (
        <div className="bg-neon-amber/10 border border-neon-amber/35 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-text-hi">
            <AlertTriangle className="w-4 h-4 text-neon-amber shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-neon-amber">
                Baku Mutu Air Limbah Domestik Belum Tersedia / Belum Terverifikasi di Master Data
              </p>
              <p className="text-text-mid mt-0.5">
                Aplikasi tidak menanam angka baku mutu statis. Silakan input &amp; verifikasi parameter Permen LH/BPLH No. 11 Tahun 2025 pada menu{' '}
                <strong>Master Baku Mutu &amp; Konfigurasi</strong> ({unverifiedDomesticCount} entri menunggu verifikasi).
              </p>
            </div>
          </div>
          {canOpenStandardsMaster && onOpenStandardsMaster && (
            <button
              type="button"
              onClick={onOpenStandardsMaster}
              className="px-3.5 py-2 bg-neon-amber/20 hover:bg-neon-amber/30 border border-neon-amber/50 text-neon-amber text-xs font-bold rounded-xl shrink-0 cursor-pointer whitespace-nowrap"
            >
              Isi Baku Mutu Sekarang
            </button>
          )}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-text-mid mb-2 font-mono">
            Baku Mutu Aktif &amp; Terverifikasi ({masterCount} Parameter — Koleksi standards)
          </div>
          <div className="flex flex-wrap gap-2">
            {Object.values(verifiedDomesticStandards).map((s) => (
              <div key={s.id} className="px-3 py-1.5 rounded-xl bg-bg-2/80 border border-border-neon text-xs">
                <span className="font-bold text-text-hi">{s.parameterLabel}:</span>{' '}
                <span className="font-mono text-neon-green font-semibold tabular-nums">
                  {formatStandardLimitDisplay(s)} {s.unit}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Data Table */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-border-subtle flex flex-col sm:flex-row gap-3 justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-text-low absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Cari nama IPAL, kode lokasi, petugas..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs"
            />
          </div>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-3 py-2 text-xs">
            <option value="ALL">Semua Status</option>
            <option value="Memenuhi">Memenuhi</option>
            <option value="Warning">Warning</option>
            <option value="Tidak Memenuhi">Tidak Memenuhi</option>
            <option value="Data Tidak Lengkap">Data Tidak Lengkap</option>
            <option value="Belum Dievaluasi">Belum Dievaluasi</option>
            <option value="Tidak Berlaku">Tidak Berlaku</option>
            <option value="Belum Ada Baku Mutu">Belum Ada Baku Mutu</option>
          </select>
        </div>

        <div className="overflow-x-auto max-h-[540px]">
          {isLoading ? (
            <div className="p-5">
              <TableSkeleton rows={5} columns={8} />
            </div>
          ) : filteredData.length === 0 ? (
            <EmptyState
              icon={ShowerHead}
              title="Belum ada data pemantauan IPAL domestik"
              description="Catat hasil uji laboratorium atau lapangan untuk fasilitas IPAL mess, camp, dan perkantoran."
              actionLabel={canEdit ? 'Input Lab / Lapangan' : undefined}
              onAction={canEdit ? openCreate : undefined}
            />
          ) : (
            <table className="neon-table text-left text-xs">
              <thead>
                <tr className="text-[10px] font-mono uppercase tracking-wider">
                  <th className="p-3.5 pl-5">Tanggal &amp; Lokasi IPAL</th>
                  <th className="p-3.5 text-right">pH</th>
                  <th className="p-3.5 text-right">BOD</th>
                  <th className="p-3.5 text-right">COD</th>
                  <th className="p-3.5 text-right">TSS</th>
                  <th className="p-3.5 text-right">Minyak/Lemak</th>
                  <th className="p-3.5 text-right">Amonia</th>
                  <th className="p-3.5 text-right">Coliform</th>
                  <th className="p-3.5 text-center">Status</th>
                  <th className="p-3.5 text-center pr-5">Aksi</th>
                </tr>
              </thead>
              <tbody className="font-mono tabular-nums">
                {filteredData.map((item) => (
                  <tr key={item.id}>
                    <td className="p-3.5 pl-5 font-sans">
                      <div className="font-mono font-bold text-text-hi tabular-nums">{item.date}</div>
                      <div className="font-semibold text-text-hi">{item.facilityName}</div>
                      <div className="text-[10px] text-text-mid">
                        {item.locationCode || '-'} · {item.officer}
                      </div>
                    </td>
                    <td className="p-3.5 text-right text-text-hi">{formatLocaleNumberStrict(item.ph, 1, 2)}</td>
                    <td className="p-3.5 text-right text-text-hi">{formatLocaleNumberStrict(item.bod, 1, 2)}</td>
                    <td className="p-3.5 text-right text-text-hi">{formatLocaleNumberStrict(item.cod, 1, 2)}</td>
                    <td className="p-3.5 text-right text-text-hi">{formatLocaleNumberStrict(item.tss, 0, 1)}</td>
                    <td className="p-3.5 text-right text-text-hi">{formatLocaleNumberStrict(item.oilGrease, 1, 2)}</td>
                    <td className="p-3.5 text-right text-text-hi">{formatLocaleNumberStrict(item.ammonia, 1, 2)}</td>
                    <td className="p-3.5 text-right text-text-hi">{formatLocaleNumberStrict(item.totalColiform, 0, 0)}</td>
                    <td className="p-3.5 text-center font-sans" title={item.evaluationReason || undefined}>
                      <StatusBadge
                        status={item.evaluationStatus || item.complianceStatus || 'Menunggu evaluasi server'}
                        label={item.evaluationStatus || item.complianceStatus || 'Menunggu evaluasi server'}
                      />
                      {item.evaluationReason && (
                        <span className="block text-[10.5px] text-text-low mt-0.5 max-w-[160px] truncate mx-auto">
                          {item.evaluationReason}
                        </span>
                      )}
                      {standards.length > 0 && (() => {
                        const liveEval = getLiveEvaluation('air_limbah_domestik', item, standards, internalThresholds);
                        if (!liveEval.isStale) return null;
                        return (
                          <span
                            className="block text-[10.5px] text-neon-amber font-semibold mt-0.5 max-w-[180px] truncate mx-auto"
                            title={`Evaluasi tersimpan: ${liveEval.storedConclusion} → Evaluasi baku mutu saat ini: ${liveEval.live.overall}`}
                          >
                            Baku mutu diperbarui · Live: {liveEval.live.overall}
                          </span>
                        );
                      })()}
                    </td>
                    <td className="p-3.5 text-center pr-5 font-sans">
                      <div className="flex items-center justify-center gap-1">
                        {canEdit && (
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            className="p-1.5 text-neon-cyan bg-neon-cyan/10 hover:bg-neon-cyan/20 border border-neon-cyan/30 rounded-lg cursor-pointer"
                            title="Edit"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(item)}
                            className="p-1.5 text-neon-red bg-neon-red/10 hover:bg-neon-red/20 border border-neon-red/30 rounded-lg cursor-pointer"
                            title="Hapus"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {onLoadOlder && hasMoreOlder && (
          <div className="px-5 py-3 border-t border-border-subtle bg-bg-1/40 flex flex-wrap items-center justify-between gap-3">
            <span className="text-[11px] text-text-low">
              Tampilan awal memuat 12 bulan terakhir. Muat data historis sebelum periode tersebut jika diperlukan.
            </span>
            <button
              type="button"
              disabled={isLoadingOlder}
              onClick={onLoadOlder}
              className="px-3.5 py-1.5 rounded-xl bg-bg-2 hover:bg-bg-1 border border-border-neon text-xs font-semibold text-neon-cyan cursor-pointer disabled:opacity-50"
            >
              {isLoadingOlder ? 'Memuat...' : 'Muat Data Sebelumnya (> 12 Bulan)'}
            </button>
          </div>
        )}
      </div>

      {showModal && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <div className="glass-panel rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden text-left">
              <div className="px-6 py-4 border-b border-border-subtle flex items-center justify-between bg-bg-2/70">
                <h3 className="text-sm font-bold text-neon-cyan font-heading">
                  {editingId ? 'Edit Data IPAL Domestik' : 'Catat Pemantauan Air Limbah Domestik'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="p-1.5 rounded-lg text-text-mid hover:text-text-hi cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Tanggal Uji *</label>
                    <input type="date" required value={date} onChange={(e) => setDate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Fasilitas IPAL *</label>
                    <input type="text" required value={facilityName} onChange={(e) => setFacilityName(e.target.value)} placeholder="IPAL Mess / Kantor" className="w-full px-3 py-2 text-xs" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Kode Titik (Opsional)</label>
                    <input type="text" value={locationCode} onChange={(e) => setLocationCode(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">pH *</label>
                    <input type="text" inputMode="decimal" required placeholder="cth: 7.1" value={phStr} onChange={(e) => setPhStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">BOD (mg/L) *</label>
                    <input type="text" inputMode="decimal" required placeholder="cth: 12" value={bodStr} onChange={(e) => setBodStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">COD (mg/L) *</label>
                    <input type="text" inputMode="decimal" required placeholder="cth: 35" value={codStr} onChange={(e) => setCodStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">TSS (mg/L) *</label>
                    <input type="text" inputMode="decimal" required placeholder="cth: 15" value={tssStr} onChange={(e) => setTssStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Minyak &amp; Lemak (mg/L) *</label>
                    <input type="text" inputMode="decimal" required placeholder="cth: 1.5" value={oilGreaseStr} onChange={(e) => setOilGreaseStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Amonia (mg/L) *</label>
                    <input type="text" inputMode="decimal" required placeholder="cth: 2.0" value={ammoniaStr} onChange={(e) => setAmmoniaStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Total Coliform (MPN/100mL) *</label>
                    <input type="text" inputMode="numeric" required placeholder="cth: 450" value={totalColiformStr} onChange={(e) => setTotalColiformStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Debit (m³/hari) *</label>
                    <input type="text" inputMode="decimal" required placeholder="cth: 18.5" value={debitM3DayStr} onChange={(e) => setDebitM3DayStr(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Petugas / Lab Penguji *</label>
                    <input type="text" required value={officer} onChange={(e) => setOfficer(e.target.value)} className="w-full px-3 py-2 text-xs" />
                  </div>
                </div>
                {editingId && (
                  <div>
                    <label className="block text-[11px] font-bold text-neon-amber uppercase mb-1">Alasan Koreksi Data *</label>
                    <input
                      type="text"
                      required
                      placeholder="Jelaskan alasan koreksi untuk jejak audit..."
                      value={correctionReason}
                      onChange={(e) => setCorrectionReason(e.target.value)}
                      className="w-full px-3 py-2 text-xs"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-bold text-text-mid uppercase mb-1">Catatan (Opsional)</label>
                  <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 text-xs resize-none" />
                </div>
                <div className="p-3 rounded-xl border bg-bg-2/60 border-border-subtle space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-text-mid font-semibold">Evaluasi Otomatis ({liveEval.standardsBasis}):</span>
                    <StatusBadge size="sm" status={liveEval.overall} label={liveEval.overall} />
                  </div>
                  <p className="text-[11px] text-text-mid">{liveEval.evaluationReason}</p>
                </div>
                {formError && (
                  <div className="p-3 rounded-xl bg-neon-red/10 border border-neon-red/40 text-xs text-neon-red font-medium">
                    {formError}
                  </div>
                )}
                <div className="flex justify-end gap-2 pt-3 border-t border-border-subtle">
                  <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer">
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="neon-btn-primary px-5 py-2 text-xs rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {isSaving ? 'Menyimpan...' : 'Simpan Data'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {deleteTarget && (
        <ModalPortal>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
            <div className="glass-panel rounded-2xl p-6 max-w-md w-full space-y-4">
              <h4 className="text-sm font-bold text-text-hi font-heading">Hapus Catatan IPAL Domestik?</h4>
              <p className="text-xs text-text-mid">
                Data pemantauan <strong>{deleteTarget.facilityName}</strong> tanggal {deleteTarget.date} akan dihapus.
              </p>
              <div className="flex justify-end gap-2">
                <button type="button" disabled={isSaving} onClick={() => setDeleteTarget(null)} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer disabled:opacity-50">
                  Batal
                </button>
                <button type="button" disabled={isSaving} onClick={handleDelete} className="neon-btn-danger px-4 py-2 text-xs rounded-xl cursor-pointer disabled:opacity-50">
                  {isSaving ? 'Menghapus...' : 'Ya, Hapus'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
