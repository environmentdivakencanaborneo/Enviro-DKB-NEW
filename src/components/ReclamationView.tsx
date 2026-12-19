/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from 'react';
import ModalPortal from './ModalPortal';
import NurseryStockOutForm from './NurseryStockOutForm';
import {
  NurseryData,
  NurseryStockOut,
  ReclamationAssessment,
  ReclamationAssessmentScore,
  ReclamationCriteriaMaster,
  ReclamationCriterionItem,
  ReclamationGuarantee,
  ReclamationPlan,
} from '../types';
import { exportToExcel } from '../services/exportService';
import { todayLocalISO, daysUntilLocal } from '../utils/dateUtils';
import { calculateGuaranteeMetrics } from '../utils/guaranteeMetrics';
import { calculateReclamationMetrics } from '../utils/reclamationAssessment';
import {
  DEFAULT_RECLAMATION_CRITERIA,
  reclamationAssessmentService,
  reclamationCriteriaService,
} from '../services/dbService';
import { handleGlobalError, triggerToast } from '../utils/errorHandler';
import { Landmark, ClipboardCheck, Settings2 } from 'lucide-react';
import { 
  Plus, 
  Search, 
  Trash2, 
  Trees, 
  Sprout, 
  FileCheck2, 
  ShieldAlert, 
  Calendar, 
  MapPin, 
  AlertCircle,
  ArrowRight,
  Activity,
  Pencil,
  ArrowUpDown
} from 'lucide-react';
import StatusBadge from './StatusBadge';
import EmptyState from './EmptyState';

export const GUARANTEE_WARNING_DAYS = 90;

export function getGuaranteeYear(g: ReclamationGuarantee): number | null {
  if (typeof g.periodYear === 'number' && !isNaN(g.periodYear) && g.periodYear >= 2000 && g.periodYear <= 2100) {
    return g.periodYear;
  }
  if (g.issuedDate && typeof g.issuedDate === 'string') {
    const y = Number(g.issuedDate.slice(0, 4));
    if (!isNaN(y) && y >= 2000 && y <= 2100) {
      return y;
    }
  }
  return null;
}

interface ReclamationViewProps {
  canEdit?: boolean;
  canEditGuarantee?: boolean;
  canViewGuarantees?: boolean;
  canDelete?: boolean;
  onUnauthorizedAction?: (msg: string) => void;
  nursery: NurseryData[];
  nurseryStockOut: NurseryStockOut[];
  onAddNurseryStockOut: (item: any) => void;
  onUpdateNurseryStockOut?: (id: string, item: any) => void;
  onDeleteNurseryStockOut: (id: string) => void;
  plans: ReclamationPlan[];
  guarantees: ReclamationGuarantee[];
  onAddNursery: (item: any) => void;
  onUpdateNursery?: (id: string, item: any) => void;
  onDeleteNursery: (id: string) => void;
  onAddPlan: (item: any) => void;
  onUpdatePlan: (id: string, item: any) => void;
  onDeletePlan: (id: string) => void;
  onAddGuarantee: (item: any) => void;
  onUpdateGuarantee?: (id: string, item: any) => void;
  onDeleteGuarantee: (id: string) => void;
  onOpenGuaranteesModule?: () => void;
  reclamationCriteria?: ReclamationCriteriaMaster;
  reclamationAssessments?: ReclamationAssessment[];
  canManageMaster?: boolean;
}

export default function ReclamationView({
  canEdit = false,
  canEditGuarantee,
  canViewGuarantees = true,
  canDelete = false,
  canManageMaster,
  onUnauthorizedAction = () => {},

  nursery,
  nurseryStockOut,
  onAddNurseryStockOut,
  onUpdateNurseryStockOut,
  onDeleteNurseryStockOut,
  plans,
  guarantees,
  reclamationCriteria,
  reclamationAssessments = [],
  onAddNursery,
  onUpdateNursery,
  onDeleteNursery,
  onAddPlan,
  onUpdatePlan,
  onDeletePlan,
  onAddGuarantee,
  onUpdateGuarantee,
  onDeleteGuarantee,
  onOpenGuaranteesModule
}: ReclamationViewProps) {
  const allowViewGuarantees = canViewGuarantees;
  const allowEditGuarantee = canEditGuarantee ?? canEdit;
  const allowMasterEdit = canManageMaster ?? allowEditGuarantee;
  const [activeTab, setActiveTab] = useState<'nursery' | 'plans' | 'assessments' | 'guarantees'>('nursery');
  const [deleteConfirm, setDeleteConfirm] = useState<{
    id: string;
    type: 'nursery' | 'nurseryStockOut' | 'plan' | 'reset-plan' | 'guarantee';
    message: string;
  } | null>(null);

  // EDIT STATE
  const [editingNurseryId, setEditingNurseryId] = useState<string | null>(null);
  const [editingGuaranteeId, setEditingGuaranteeId] = useState<string | null>(null);
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);

  // NURSERY STATE
  const [showNurseryForm, setShowNurseryForm] = useState(false);
  const [showNurseryOutForm, setShowNurseryOutForm] = useState(false);
  const [editingNurseryOutId, setEditingNurseryOutId] = useState<string | null>(null);
  const [initialNurseryOutData, setInitialNurseryOutData] = useState<NurseryStockOut | null>(null);
  const [nurseryHistoryId, setNurseryHistoryId] = useState<string | null>(null);
  const [nurseryOutFilter, setNurseryOutFilter] = useState<'all' | 'in' | 'out'>('all');

  const [nurserySearch, setNurserySearch] = useState('');
  // Forms
  const [nPlantType, setNPlantType] = useState('Sengon Laut (Falcataria moluccana)');
  const [nCustomPlantType, setNCustomPlantType] = useState('');
  const [nQuantity, setNQuantity] = useState(5000);
  const [nSource, setNSource] = useState('Pembibitan Lokal Mandiri');
  const [nAge, setNAge] = useState(12);
  const [nHeight, setNHeight] = useState(40);
  const [nStatus, setNStatus] = useState<any>('Healthy');
  const [nLoc, setNLoc] = useState('Nursery Blok A Barat');
  const [nDate, setNDate] = useState(todayLocalISO());
  const [nurseryFormError, setNurseryFormError] = useState<string | null>(null);
  const [isNurserySubmitting, setIsNurserySubmitting] = useState(false);

  const resetNurseryForm = () => {
    setEditingNurseryId(null);
    setNurseryFormError(null);
    setNPlantType('Sengon Laut (Falcataria moluccana)');
    setNCustomPlantType('');
    setNQuantity(5000);
    setNSource('Pembibitan Lokal Mandiri');
    setNAge(12);
    setNHeight(40);
    setNStatus('Healthy');
    setNLoc('Nursery Blok A Barat');
    setNDate(todayLocalISO());
  };

  // PLANS STATE
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [planFormError, setPlanFormError] = useState<string | null>(null);
  const [isPlanSubmitting, setIsPlanSubmitting] = useState(false);
  const [planSearch, setPlanSearch] = useState('');
  // Forms tab switcher
  const [planFormTab, setPlanFormTab] = useState<'rencana' | 'realisasi'>('rencana');
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');

  // Forms Rencana
  const [pArea, setPArea] = useState('');
  const [pSize, setPSize] = useState(10.0);
  const [pYear, setPYear] = useState(2026);
  const [pPlants, setPPlants] = useState('Sengon & Acacia mangium');
  const [pMethod, setPMethod] = useState('Hydroseeding & Pot Campuran');
  const [pCost, setPCost] = useState(250000000);
  const [pStatus, setPStatus] = useState<'Draft' | 'Approved' | 'In Progress' | 'Completed'>('Draft');
  const [pPic, setPPic] = useState('Bambang Trimurti');

  // Forms Realisasi
  const [rSize, setRSize] = useState<string>('');
  const [rYear, setRYear] = useState<string>('');
  const [rPlants, setRPlants] = useState('');
  const [rMethod, setRMethod] = useState('');
  const [rCost, setRCost] = useState<string>('');

  // Calculations for comparing plans vs actual realizations
  const totalPlannedSize = plans.reduce((sum, p) => sum + (p.sizeHa || 0), 0);
  const totalRealizedSize = plans.reduce((sum, p) => sum + (p.realizedSizeHa || 0), 0);
  const totalPlannedCost = plans.reduce((sum, p) => sum + (p.estimatedCost || 0), 0);
  const totalRealizedCost = plans.reduce((sum, p) => sum + (p.realizedCost || 0), 0);
  const sizeProgressPercent = totalPlannedSize > 0 ? (totalRealizedSize / totalPlannedSize) * 100 : 0;

  // DELETE CONFIRMATION STATE
  const [isProcessing, setIsProcessing] = useState(false);

  // PENILAIAN KEBERHASILAN REKLAMASI STATE (D-05)
  const effectiveCriteriaMaster = reclamationCriteria ?? DEFAULT_RECLAMATION_CRITERIA;
  const [showCriteriaEditor, setShowCriteriaEditor] = useState(false);
  const [critBasis, setCritBasis] = useState(effectiveCriteriaMaster.regulationBasis);
  const [critItems, setCritItems] = useState<ReclamationCriterionItem[]>(effectiveCriteriaMaster.criteria || []);
  const [isSavingCriteria, setIsSavingCriteria] = useState(false);

  const [showAssessmentForm, setShowAssessmentForm] = useState(false);
  const [editingAssessmentId, setEditingAssessmentId] = useState<string | null>(null);
  const [aPlanId, setAPlanId] = useState('');
  const [aBlockName, setABlockName] = useState('');
  const [aDate, setADate] = useState(todayLocalISO());
  const [aAssessor, setAAssessor] = useState('');
  const [aAreaHa, setAAreaHa] = useState<string>('');
  const [aPlantedCount, setAPlantedCount] = useState<string>('');
  const [aAliveCount, setAAliveCount] = useState<string>('');
  const [aCriteriaScores, setACriteriaScores] = useState<ReclamationAssessmentScore[]>([]);
  const [aStatus, setAStatus] = useState<'Draft' | 'Final'>('Draft');
  const [aEvidenceUrl, setAEvidenceUrl] = useState('');
  const [aNotes, setANotes] = useState('');
  const [assessmentFormError, setAssessmentFormError] = useState<string | null>(null);
  const [criteriaFormError, setCriteriaFormError] = useState<string | null>(null);
  const [isSavingAssessment, setIsSavingAssessment] = useState(false);
  const [deleteAssessmentTarget, setDeleteAssessmentTarget] = useState<ReclamationAssessment | null>(null);

  const buildInitialScoresFromMaster = (existing?: ReclamationAssessmentScore[]): ReclamationAssessmentScore[] => {
    const existingMap = new Map((existing || []).map((s) => [s.criterionId, s]));
    return (effectiveCriteriaMaster.criteria || []).map((c) => {
      const prev = existingMap.get(c.id);
      return {
        criterionId: c.id,
        label: `${c.category} — ${c.indicator}`,
        scorePct: prev ? prev.scorePct : null,
        weightPct: c.weightPct ?? null,
        notes: prev?.notes,
      };
    });
  };

  const resetAssessmentForm = () => {
    setEditingAssessmentId(null);
    setAPlanId('');
    setABlockName('');
    setADate(todayLocalISO());
    setAAssessor('');
    setAAreaHa('');
    setAPlantedCount('');
    setAAliveCount('');
    setACriteriaScores(buildInitialScoresFromMaster());
    setAStatus('Draft');
    setAEvidenceUrl('');
    setANotes('');
  };

  const liveAssessmentMetrics = useMemo(() => {
    return calculateReclamationMetrics({
      areaHa: Number(aAreaHa) || 0,
      plantedCount: Number(aPlantedCount) || 0,
      aliveCount: Number(aAliveCount) || 0,
      criteriaScores: aCriteriaScores,
    });
  }, [aAreaHa, aPlantedCount, aAliveCount, aCriteriaScores]);

  // GUARANTEES STATE
  const [showGuaranteeForm, setShowGuaranteeForm] = useState(false);
  const [guaranteeFormError, setGuaranteeFormError] = useState<string | null>(null);
  const [isSubmittingGuarantee, setIsSubmittingGuarantee] = useState(false);
  // Forms
  const [gNo, setGNo] = useState('');
  const [gPeriodYear, setGPeriodYear] = useState<number | ''>(new Date().getFullYear());
  const [gType, setGType] = useState<string>('Time Deposit');
  const [gBankType, setGBankType] = useState<'Bank Pemerintah' | 'Lainnya'>('Bank Pemerintah');
  const [gCategory, setGCategory] = useState<'Jaminan Reklamasi' | 'Jaminan Pascatambang'>('Jaminan Reklamasi');
  const [gValue, setGValue] = useState(500000000);
  const [gInst, setGInst] = useState('PT Bank Mandiri (Persero) Tbk');
  const [gIssue, setGIssue] = useState(todayLocalISO());
  const [gDue, setGDue] = useState(todayLocalISO(Date.now() + 365 * 24 * 60 * 60 * 1000));
  const [gStatus, setGStatus] = useState<'Active' | 'Renewal Needed' | 'Claimed' | 'Released'>('Active');

  // Guarantees Filter & Sort State
  const [guaranteeSearch, setGuaranteeSearch] = useState('');
  const [selectedYearFilter, setSelectedYearFilter] = useState<'all' | number>('all');
  const [guaranteeSort, setGuaranteeSort] = useState<'year-desc' | 'year-asc' | 'due-asc' | 'value-desc'>('year-desc');

  const resetGuaranteeForm = () => {
    setEditingGuaranteeId(null);
    setGuaranteeFormError(null);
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
  };

  const startEditNursery = (item: NurseryData) => {
    if (!canEdit) return onUnauthorizedAction("Ubah Data Nursery/Bibit");
    setNurseryFormError(null);
    setEditingNurseryId(item.id);
    const presets = [
      'Sengon Laut (Falcataria moluccana)',
      'Acacia mangium',
      'Trembesi (Samanea saman)',
      'Mahoni (Swietenia mahagoni)',
      'Johar (Senna siamea)',
    ];
    if (presets.includes(item.plantType)) {
      setNPlantType(item.plantType);
      setNCustomPlantType('');
    } else {
      setNPlantType('Lainnya');
      setNCustomPlantType(item.plantType);
    }
    setNQuantity(item.quantity);
    setNSource(item.source);
    setNAge(item.ageWeeks);
    setNHeight(item.heightCm);
    setNStatus(item.status);
    setNLoc(item.location);
    setNDate(item.dateIn);
    setShowNurseryForm(true);
  };

  const startEditGuarantee = (item: ReclamationGuarantee) => {
    if (!allowEditGuarantee) return onUnauthorizedAction("Ubah Jaminan Reklamasi");
    setGuaranteeFormError(null);
    setEditingGuaranteeId(item.id);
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
    setShowGuaranteeForm(true);
  };

  const startEditPlan = (item: ReclamationPlan) => {
    if (!canEdit) return onUnauthorizedAction("Ubah Rencana Reklamasi");
    setPlanFormError(null);
    setEditingPlanId(item.id);
    setPArea(item.areaName);
    setPSize(item.sizeHa);
    setPYear(item.targetYear);
    setPPlants(item.plantType);
    setPMethod(item.method);
    setPCost(item.estimatedCost);
    setPStatus(item.status);
    setPPic(item.pic);
    
    setPlanFormTab('rencana');
    setShowPlanForm(true);
  };

  // Submit Nursery
  const handleNurserySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return onUnauthorizedAction("Simpan Data Nursery/Bibit");
    if (isNurserySubmitting) return;
    setNurseryFormError(null);

    const failNursery = (msg: string) => {
      setNurseryFormError(msg);
      triggerToast(msg, 'warning');
    };

    const finalPlantType = nPlantType === 'Lainnya' ? nCustomPlantType.trim() : nPlantType.trim();
    if (finalPlantType.length < 2) {
      failNursery("Jenis bibit tanaman wajib diisi minimal 2 karakter.");
      return;
    }
    const qtyNum = Number(nQuantity);
    if (!Number.isInteger(qtyNum) || qtyNum < 0) {
      failNursery("Jumlah bibit harus berupa bilangan bulat non-negatif.");
      return;
    }
    if (!nSource.trim() || nSource.trim().length < 2) {
      failNursery("Sumber / penyedia bibit minimal 2 karakter.");
      return;
    }
    const ageNum = Number(nAge);
    if (!Number.isFinite(ageNum) || ageNum < 0) {
      failNursery("Umur semai tidak boleh negatif.");
      return;
    }
    const heightNum = Number(nHeight);
    if (!Number.isFinite(heightNum) || heightNum < 0) {
      failNursery("Rata-rata tinggi bibit tidak boleh negatif.");
      return;
    }
    if (!nLoc.trim() || nLoc.trim().length < 2) {
      failNursery("Lokasi bedeng nursery minimal 2 karakter.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nDate)) {
      failNursery("Format tanggal masuk harus YYYY-MM-DD.");
      return;
    }

    const payload = {
      plantType: finalPlantType,
      quantity: qtyNum,
      source: nSource.trim(),
      ageWeeks: ageNum,
      heightCm: heightNum,
      status: nStatus,
      location: nLoc.trim(),
      dateIn: nDate
    };

    try {
      setIsNurserySubmitting(true);
      if (editingNurseryId) {
        if (onUpdateNursery) {
          await onUpdateNursery(editingNurseryId, payload);
        }
      } else {
        await onAddNursery(payload);
      }

      resetNurseryForm();
      setShowNurseryForm(false);
      triggerToast('Data berhasil disimpan.', 'success');
    } catch (err) {
      setNurseryFormError(err instanceof Error ? err.message : 'Gagal menyimpan data bibit nursery.');
    } finally {
      setIsNurserySubmitting(false);
    }
  };

  // Handle plan selection to sync form fields for Realisasi
  const handleSelectPlan = (id: string) => {
    setSelectedPlanId(id);
    const selected = plans.find(p => p.id === id);
    if (selected) {
      setRSize(selected.realizedSizeHa !== undefined ? selected.realizedSizeHa.toString() : selected.sizeHa.toString());
      setRYear(selected.realizedYear !== undefined ? selected.realizedYear.toString() : selected.targetYear.toString());
      setRPlants(selected.realizedPlantType || selected.plantType);
      setRMethod(selected.realizedMethod || selected.method);
      setRCost(selected.realizedCost !== undefined ? selected.realizedCost.toString() : selected.estimatedCost.toString());
    } else {
      setRSize('');
      setRYear('');
      setRPlants('');
      setRMethod('');
      setRCost('');
    }
  };

  // Submit Plan (Rencana / Realisasi)
  const handlePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return onUnauthorizedAction("Simpan Rencana/Realisasi Reklamasi");
    if (isPlanSubmitting) return;
    setPlanFormError(null);
    const failPlan = (msg: string) => {
      setPlanFormError(msg);
      triggerToast(msg, 'warning');
    };
    if (planFormTab === 'rencana') {
      if (!pArea || pArea.trim().length < 2) {
        failPlan("Nama area wajib diisi (minimal 2 karakter).");
        return;
      }
      if (!pPlants || pPlants.trim().length < 2) {
        failPlan("Jenis tanaman wajib diisi (minimal 2 karakter).");
        return;
      }
      if (!pMethod || pMethod.trim().length < 2) {
        failPlan("Metode rencana kerja wajib diisi (minimal 2 karakter).");
        return;
      }
      if (!pPic || pPic.trim().length < 2) {
        failPlan("Nama PIC penanggung jawab wajib diisi (minimal 2 karakter).");
        return;
      }
      const sizeNum = Number(pSize);
      const yearNum = Number(pYear);
      const costNum = Number(pCost);
      if (!Number.isFinite(sizeNum) || sizeNum < 0) {
        failPlan("Luas target rencana harus berupa angka >= 0.");
        return;
      }
      if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
        failPlan("Tahun target harus bilangan bulat antara 2000 dan 2100.");
        return;
      }
      if (!Number.isFinite(costNum) || costNum < 0) {
        failPlan("Estimasi biaya harus berupa angka >= 0.");
        return;
      }

      const payload = {
        areaName: pArea.trim(),
        sizeHa: sizeNum,
        targetYear: yearNum,
        plantType: pPlants.trim(),
        method: pMethod.trim(),
        estimatedCost: costNum,
        status: pStatus,
        pic: pPic.trim()
      };

      try {
        setIsPlanSubmitting(true);
        if (editingPlanId) {
          await onUpdatePlan(editingPlanId, payload);
          setEditingPlanId(null);
        } else {
          await onAddPlan(payload);
        }
        setPArea('');
        setPlanFormError(null);
        setShowPlanForm(false);
        triggerToast('Data rencana reklamasi berhasil disimpan.', 'success');
      } catch (err) {
        setPlanFormError(err instanceof Error ? err.message : 'Gagal menyimpan data rencana reklamasi.');
      } finally {
        setIsPlanSubmitting(false);
      }
    } else {
      if (!selectedPlanId) {
        failPlan("Silakan pilih rencana reklamasi yang akan direalisasikan.");
        return;
      }
      const rSizeNum = Number(rSize);
      const rYearNum = Number(rYear);
      const rCostNum = Number(rCost);
      if (rSize.trim() === '' || !Number.isFinite(rSizeNum) || rSizeNum < 0) {
        failPlan("Luas realisasi lapangan wajib diisi dan tidak boleh negatif.");
        return;
      }
      if (rYear.trim() === '' || !Number.isInteger(rYearNum) || rYearNum < 2000 || rYearNum > 2100) {
        failPlan("Tahun realisasi harus bilangan bulat antara 2000 dan 2100.");
        return;
      }
      if (!rPlants.trim() || rPlants.trim().length < 2) {
        failPlan("Vegetasi lapangan aktual minimal 2 karakter.");
        return;
      }
      if (!rMethod.trim() || rMethod.trim().length < 2) {
        failPlan("Metode lapangan aktual minimal 2 karakter.");
        return;
      }
      if (rCost.trim() === '' || !Number.isFinite(rCostNum) || rCostNum < 0) {
        failPlan("Biaya realisasi aktual wajib diisi dan tidak boleh negatif.");
        return;
      }
      try {
        setIsPlanSubmitting(true);
        await onUpdatePlan(selectedPlanId, {
          realizedSizeHa: rSizeNum,
          realizedYear: rYearNum,
          realizedPlantType: rPlants.trim(),
          realizedMethod: rMethod.trim(),
          realizedCost: rCostNum,
          status: 'Completed' // Auto-complete the program upon recording full realization
        });
        setSelectedPlanId('');
        setRSize('');
        setRYear('');
        setRPlants('');
        setRMethod('');
        setRCost('');
        setPlanFormError(null);
        setShowPlanForm(false);
        triggerToast('Realisasi kerja reklamasi berhasil disimpan.', 'success');
      } catch (err) {
        setPlanFormError(err instanceof Error ? err.message : 'Gagal menyimpan realisasi reklamasi.');
      } finally {
        setIsPlanSubmitting(false);
      }
    }
  };

  // Submit Guarantee
  const handleGuaranteeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowEditGuarantee) return onUnauthorizedAction("Simpan Jaminan Reklamasi (Khusus Environment Superintendent ke atas)");
    if (isSubmittingGuarantee) return;
    setGuaranteeFormError(null);

    const failGuarantee = (msg: string) => {
      setGuaranteeFormError(msg);
      triggerToast(msg, 'error');
    };

    const trimmedNo = gNo.trim();
    if (!trimmedNo) {
      failGuarantee('Nomor jaminan wajib diisi.');
      return;
    }

    const isDuplicateNo = guarantees.some(g =>
      g.id !== editingGuaranteeId &&
      g.guaranteeNo.trim().toLowerCase() === trimmedNo.toLowerCase()
    );
    if (isDuplicateNo) {
      failGuarantee('Nomor jaminan sudah terdaftar. Harap gunakan nomor yang berbeda.');
      return;
    }

    if (typeof gValue !== 'number' || !Number.isFinite(gValue) || gValue <= 0) {
      failGuarantee('Nilai jaminan finansial harus lebih besar dari 0.');
      return;
    }

    const trimmedInst = gInst.trim();
    if (trimmedInst.length < 2) {
      failGuarantee('Lembaga keuangan penerbit minimal 2 karakter.');
      return;
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(gIssue) || !/^\d{4}-\d{2}-\d{2}$/.test(gDue)) {
      failGuarantee('Format tanggal penerbitan dan jatuh tempo harus YYYY-MM-DD.');
      return;
    }

    if (gDue <= gIssue) {
      failGuarantee('Tanggal jatuh tempo harus setelah tanggal penerbitan.');
      return;
    }

    const yearNum = Number(gPeriodYear);
    if (!Number.isInteger(yearNum) || yearNum < 2000 || yearNum > 2100) {
      failGuarantee('Tahun jaminan harus bilangan bulat antara 2000 dan 2100.');
      return;
    }

    try {
      setIsSubmittingGuarantee(true);
      const payload: Omit<ReclamationGuarantee, 'id'> = {
        guaranteeNo: trimmedNo,
        periodYear: yearNum,
        guaranteeType: editingGuaranteeId ? gType : 'Time Deposit',
        bankType: gBankType,
        guaranteeCategory: gCategory,
        value: Number(gValue),
        issuingInstitution: trimmedInst,
        issuedDate: gIssue,
        dueDate: gDue,
        status: gStatus
      };

      if (editingGuaranteeId) {
        if (onUpdateGuarantee) {
          await onUpdateGuarantee(editingGuaranteeId, payload);
        }
      } else {
        await onAddGuarantee(payload);
      }

      window.dispatchEvent(new CustomEvent('coal_monitor_toast', {
        detail: {
          message: editingGuaranteeId ? 'Data jaminan berhasil diperbarui.' : 'Data jaminan berhasil didaftarkan.',
          type: 'success'
        }
      }));

      resetGuaranteeForm();
      setShowGuaranteeForm(false);
    } catch (err) {
      setGuaranteeFormError(err instanceof Error ? err.message : 'Gagal menyimpan data jaminan reklamasi.');
    } finally {
      setIsSubmittingGuarantee(false);
    }
  };

  const uniqueGuaranteeYears = useMemo(() => {
    const yearSet = new Set<number>();
    guarantees.forEach(g => {
      const y = getGuaranteeYear(g);
      if (y !== null) yearSet.add(y);
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [guarantees]);

  const sortedAndFilteredGuarantees = useMemo(() => {
    let list = [...guarantees];

    // Filter Pencarian
    if (guaranteeSearch.trim()) {
      const q = guaranteeSearch.trim().toLowerCase();
      list = list.filter(g =>
        (g.guaranteeNo && g.guaranteeNo.toLowerCase().includes(q)) ||
        (g.issuingInstitution && g.issuingInstitution.toLowerCase().includes(q))
      );
    }

    // Filter Tahun
    if (selectedYearFilter !== 'all') {
      list = list.filter(g => getGuaranteeYear(g) === Number(selectedYearFilter));
    }

    // Urutkan
    list.sort((a, b) => {
      const yA = getGuaranteeYear(a);
      const yB = getGuaranteeYear(b);

      if (guaranteeSort === 'year-desc' || guaranteeSort === 'year-asc') {
        if (yA === null && yB === null) return 0;
        if (yA === null) return 1;
        if (yB === null) return -1;

        if (yA !== yB) {
          return guaranteeSort === 'year-desc' ? yB - yA : yA - yB;
        }
        // Urutan sekunder: issuedDate menurun, lalu guaranteeNo A–Z
        const dateA = a.issuedDate || '';
        const dateB = b.issuedDate || '';
        if (dateA !== dateB) {
          return dateB.localeCompare(dateA);
        }
        return (a.guaranteeNo || '').localeCompare(b.guaranteeNo || '');
      }

      if (guaranteeSort === 'due-asc') {
        const dueA = a.dueDate ? new Date(a.dueDate).getTime() : Infinity;
        const dueB = b.dueDate ? new Date(b.dueDate).getTime() : Infinity;
        if (dueA !== dueB) return dueA - dueB;
        return (a.guaranteeNo || '').localeCompare(b.guaranteeNo || '');
      }

      if (guaranteeSort === 'value-desc') {
        const vA = a.value || 0;
        const vB = b.value || 0;
        if (vA !== vB) return vB - vA;
        return (a.guaranteeNo || '').localeCompare(b.guaranteeNo || '');
      }

      return 0;
    });

    return list;
  }, [guarantees, guaranteeSearch, selectedYearFilter, guaranteeSort]);

  const yearGroupStats = useMemo(() => {
    const map = new Map<number | null, { count: number; totalValue: number }>();
    sortedAndFilteredGuarantees.forEach(g => {
      const y = getGuaranteeYear(g);
      const stat = map.get(y) || { count: 0, totalValue: 0 };
      stat.count += 1;
      stat.totalValue += (g.value || 0);
      map.set(y, stat);
    });
    return map;
  }, [sortedAndFilteredGuarantees]);

  const filteredTotalValue = useMemo(() => {
    return sortedAndFilteredGuarantees.reduce((sum, g) => sum + (g.value || 0), 0);
  }, [sortedAndFilteredGuarantees]);

  // Format IDR helper
  const formatIDR = (num: number) => {
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', minimumFractionDigits: 0 }).format(num);
  };

  // Filters
  const filteredNursery = nursery.filter(item => {
    const matchesSearch = item.plantType.toLowerCase().includes(nurserySearch.toLowerCase()) || 
                          item.location.toLowerCase().includes(nurserySearch.toLowerCase());
    
    if (!matchesSearch) return false;
    
    const qtyOut = nurseryStockOut?.filter(out => out.jenisBibitId === item.id).reduce((sum, out) => sum + out.jumlahKeluar, 0) || 0;
    
    if (nurseryOutFilter === 'out') {
      return qtyOut > 0;
    } else if (nurseryOutFilter === 'in') {
      return qtyOut === 0;
    }
    return true;
  });

  const filteredPlans = plans.filter(item => {
    return item.areaName.toLowerCase().includes(planSearch.toLowerCase()) || 
           item.pic.toLowerCase().includes(planSearch.toLowerCase());
  });

    const handleExportNursery = () => {
    // Generate unified ledger
    const rows: any[] = [];
    nursery.forEach(item => {
      rows.push({
        'Tanggal': item.dateIn,
        'Jenis Bibit': item.plantType,
        'Species': item.plantType,
        'Masuk': item.quantity,
        'Keluar': 0,
        'Sisa Stok': 0,
        'Jenis Transaksi': 'Penerimaan',
        'Lokasi Penanaman': item.location || '-',
        'PIC': item.source
      });
    });
    nurseryStockOut?.forEach(out => {
      const parent = nursery.find(n => n.id === out.jenisBibitId);
      rows.push({
        'Tanggal': out.tanggal,
        'Jenis Bibit': out.namaBibit,
        'Species': out.species || parent?.plantType || out.namaBibit,
        'Masuk': 0,
        'Keluar': out.jumlahKeluar,
        'Sisa Stok': 0, 
        'Jenis Transaksi': out.jenisTransaksi || 'Keluar',
        'Lokasi Penanaman': out.lokasiPenanaman || '-',
        'PIC': out.penanggungJawab || '-'
      });
    });
    
    // Sort by date
    rows.sort((a, b) => new Date(a.Tanggal).getTime() - new Date(b.Tanggal).getTime());
    
    // Calculate running stock per species
    const stockMap: Record<string, number> = {};
    rows.forEach(r => {
      if (!stockMap[r.Species]) stockMap[r.Species] = 0;
      stockMap[r.Species] += r.Masuk - r.Keluar;
      r['Sisa Stok'] = stockMap[r.Species];
    });

    exportToExcel(rows, 'Nursery_Stock_Ledger');
  };

  return (
    <div id="reclamation-view-wrapper" className="space-y-6 text-text-mid">
      {/* Ringkasan Jaminan Reklamasi & Tautan ke Modul Terdedikasi (khusus Superintendent+/Auditor) */}
      {allowViewGuarantees && (() => {
        const gMetrics = calculateGuaranteeMetrics(guarantees);
        return (
          <div className="glass-panel border-neon-green/30 bg-neon-green/5 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-neon-green/15 border border-neon-green/30 flex items-center justify-center text-neon-green shrink-0">
                <Landmark className="w-4 h-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-text-hi font-display">
                  Ringkasan Jaminan Reklamasi &amp; Pascatambang ({gMetrics.totalActiveAndRenewalCount} dokumen aktif/renewal · {formatIDR(gMetrics.totalActiveValue)})
                </div>
                <div className="text-[11px] text-text-mid mt-0.5">
                  {gMetrics.expiringCount > 0
                    ? `${gMetrics.expiringCount} dokumen akan jatuh tempo dalam ≤ 90 hari. Kelola penuh pada modul Jaminan Reklamasi & Pascatambang.`
                    : 'Pengelolaan rinci Deposito Berjangka Bank Pemerintah & pemantauan jatuh tempo berada pada modul Jaminan Reklamasi & Pascatambang.'}
                </div>
              </div>
            </div>
            {onOpenGuaranteesModule && (
              <button
                type="button"
                onClick={onOpenGuaranteesModule}
                className="neon-btn-primary px-4 py-2 text-xs rounded-xl flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                Buka Modul Jaminan <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        );
      })()}

      {/* Upper tabs selectors */}
      <div className="flex flex-wrap border-b border-border-subtle">
        <button
          id="reclamation-tab-nursery"
          onClick={() => setActiveTab('nursery')}
          className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'nursery' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
          }`}
        >
          <Trees className="h-4 w-4" />
          Management Nursery (Persemaian)
        </button>
        <button
          id="reclamation-tab-plans"
          onClick={() => setActiveTab('plans')}
          className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'plans' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
          }`}
        >
          <Sprout className="h-4 w-4" />
          Rencana & Progres Reklamasi
        </button>
        <button
          id="reclamation-tab-assessments"
          onClick={() => setActiveTab('assessments')}
          className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === 'assessments' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
          }`}
        >
          <ClipboardCheck className="h-4 w-4" />
          Penilaian Keberhasilan
        </button>
        {allowViewGuarantees && (
          <button
            id="reclamation-tab-guarantees"
            onClick={() => {
              if (onOpenGuaranteesModule) {
                onOpenGuaranteesModule();
              } else {
                setActiveTab('guarantees');
              }
            }}
            className={`px-5 py-3 text-sm font-semibold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'guarantees' ? 'border-neon-cyan text-neon-cyan font-bold' : 'border-transparent text-text-mid hover:text-text-hi'
            }`}
          >
            <FileCheck2 className="h-4 w-4" />
            Jaminan Reklamasi &amp; Pascatambang
          </button>
        )}
      </div>

      {activeTab === 'nursery' && (
        <div id="reclamation-nursery-panel" className="space-y-6">
          {/* Nursery stats boxes */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
            <div className="neon-card p-4 flex flex-col justify-between">
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Total Bibit Masuk</span>
              <p className="text-2xl font-bold text-neon-green mt-2 font-mono tabular-nums">
                {nursery.reduce((sum, x) => sum + x.quantity, 0).toLocaleString('id-ID')}
              </p>
            </div>
            <div className="neon-card p-4 flex flex-col justify-between">
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Total Bibit Keluar</span>
              <p className="text-2xl font-bold text-neon-red mt-2 font-mono tabular-nums">
                {(nurseryStockOut?.reduce((sum, x) => sum + x.jumlahKeluar, 0) || 0).toLocaleString('id-ID')}
              </p>
            </div>
            <div className="neon-card p-4 flex flex-col justify-between relative overflow-hidden">
              <div className="absolute -right-2 -top-2 opacity-10 text-neon-cyan">
                <Trees className="w-20 h-20" />
              </div>
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Total Stok Tersedia</span>
              <p className="text-3xl font-bold text-text-hi mt-2 font-mono tabular-nums relative z-10">
                {(nursery.reduce((sum, x) => sum + x.quantity, 0) - (nurseryStockOut?.reduce((sum, x) => sum + x.jumlahKeluar, 0) || 0)).toLocaleString('id-ID')}
              </p>
            </div>
            <div className="neon-card p-4 flex flex-col justify-between">
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Availability</span>
              <p className="text-2xl font-bold text-neon-cyan mt-2 font-mono tabular-nums">
                {nursery.reduce((sum, x) => sum + x.quantity, 0) > 0 ? Math.round(((nursery.reduce((sum, x) => sum + x.quantity, 0) - (nurseryStockOut?.reduce((sum, x) => sum + x.jumlahKeluar, 0) || 0)) / nursery.reduce((sum, x) => sum + x.quantity, 0)) * 100) : 0}%
              </p>
            </div>
            <div className="neon-card p-4 flex flex-col justify-between">
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Ditanam Bulan Ini</span>
              <p className="text-xl font-bold text-neon-green mt-2 font-mono tabular-nums">
                {(() => {
                  const currentMonth = todayLocalISO().slice(0, 7);
                  return nurseryStockOut?.filter(x => x.tanggal.startsWith(currentMonth) && x.jenisTransaksi === 'Penanaman').reduce((sum, x) => sum + x.jumlahKeluar, 0) || 0;
                })().toLocaleString('id-ID')}
              </p>
            </div>
            <div className="neon-card p-4 flex flex-col justify-between">
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Bibit Rusak</span>
              <p className="text-xl font-bold text-neon-red mt-2 font-mono tabular-nums">
                {(() => {
                  return nurseryStockOut?.filter(x => x.jenisTransaksi === 'Rusak').reduce((sum, x) => sum + x.jumlahKeluar, 0) || 0;
                })().toLocaleString('id-ID')}
              </p>
            </div>
            <div className="neon-card p-4 flex flex-col justify-between">
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Species</span>
              <p className="text-xl font-bold text-text-hi mt-2 font-mono tabular-nums">
                {Array.from(new Set(nursery.map(x => x.plantType))).length}
              </p>
            </div>
            <div className="neon-card p-4 flex flex-col justify-between">
              <span className="text-[10px] text-text-low uppercase tracking-widest font-bold font-mono">Butuh Perawatan</span>
              <p className="text-xl font-bold text-neon-amber mt-2 font-mono tabular-nums">
                {nursery.filter(x => ['Need Care', 'Perlu Perawatan'].includes(x.status)).length}
              </p>
            </div>
          </div>
          
          {/* Table Toolbar controls */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex flex-wrap gap-2">
              <button onClick={() => setNurseryOutFilter('all')} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${nurseryOutFilter === 'all' ? 'bg-neon-cyan/20 text-neon-cyan border border-neon-cyan/40' : 'bg-bg-2 border border-border-subtle text-text-mid hover:text-text-hi'}`}>Semua</button>
              <button onClick={() => setNurseryOutFilter('in')} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${nurseryOutFilter === 'in' ? 'bg-neon-green/20 text-neon-green border border-neon-green/40' : 'bg-bg-2 border border-border-subtle text-text-mid hover:text-text-hi'}`}>Belum Keluar</button>
              <button onClick={() => setNurseryOutFilter('out')} className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${nurseryOutFilter === 'out' ? 'bg-neon-red/20 text-neon-red border border-neon-red/40' : 'bg-bg-2 border border-border-subtle text-text-mid hover:text-text-hi'}`}>Pernah Keluar</button>
            </div>
            <div className="relative min-w-[260px] w-full md:w-auto">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-text-low pointer-events-none" />
              <input
                id="nursery-search-input"
                type="text"
                placeholder="Cari jenis bibit / nama kapling nursery..."
                value={nurserySearch}
                onChange={(e) => setNurserySearch(e.target.value)}
                className="pl-9 pr-4 py-2 text-xs w-full"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                id="nursery-add-btn"
                onClick={() => {
                  if (!canEdit) return onUnauthorizedAction("Tambah Data Nursery/Bibit");
                  resetNurseryForm();
                  setShowNurseryForm(true);
                  setShowNurseryOutForm(false);
                }}
                className="neon-btn-primary flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                Registrasi Jenis Bibit Baru
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!canEdit) return onUnauthorizedAction("Catat Pengeluaran Bibit Nursery");
                  setEditingNurseryOutId(null);
                  setInitialNurseryOutData(null);
                  setShowNurseryOutForm(true);
                  setShowNurseryForm(false);
                }}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-neon-green/15 hover:bg-neon-green/25 border border-neon-green/35 text-neon-green font-bold rounded-xl text-xs cursor-pointer transition-colors"
              >
                <ArrowRight className="h-4 w-4" />
                Bibit Keluar
              </button>
              <button
                type="button"
                onClick={handleExportNursery}
                className="flex items-center justify-center gap-2 px-4 py-2.5 bg-bg-2 hover:bg-bg-1 border border-border-subtle text-text-hi font-bold rounded-xl text-xs cursor-pointer transition-colors"
              >
                <FileCheck2 className="h-4 w-4 text-neon-cyan" />
                Export Excel
              </button>
            </div>
          </div>

          
          {showNurseryOutForm && (
            <ModalPortal>
              <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
                <div className="absolute inset-0 bg-bg-0/75 backdrop-blur-md" onClick={() => { setShowNurseryOutForm(false); setEditingNurseryOutId(null); setInitialNurseryOutData(null); }}></div>
                <div className="glass-panel rounded-3xl p-6 max-w-4xl w-full shadow-2xl text-text-mid text-left max-h-[95vh] overflow-y-auto z-10 relative">
                  <div className="flex justify-between items-center mb-4 border-b border-border-subtle pb-4">
                    <h3 className="text-base font-bold text-text-hi flex items-center gap-2 font-display">
                      <ArrowRight size={18} className="text-neon-green" />
                      {editingNurseryOutId ? 'Edit Transaksi Bibit Keluar' : 'Transaksi Bibit Keluar'}
                    </h3>
                    <button onClick={() => { setShowNurseryOutForm(false); setEditingNurseryOutId(null); setInitialNurseryOutData(null); }} className="text-text-mid hover:text-text-hi p-1.5 bg-bg-2 rounded-full cursor-pointer">
                      <Plus size={18} className="rotate-45" />
                    </button>
                  </div>
                  <NurseryStockOutForm 
                    nursery={nursery} 
                    nurseryStockOut={nurseryStockOut}
                    plans={plans}
                    initialData={initialNurseryOutData}
                    onClose={() => { setShowNurseryOutForm(false); setEditingNurseryOutId(null); setInitialNurseryOutData(null); }} 
                    onSubmit={async (payload) => {
                      if (editingNurseryOutId) {
                        if (onUpdateNurseryStockOut) await onUpdateNurseryStockOut(editingNurseryOutId, payload);
                      } else {
                        await onAddNurseryStockOut(payload);
                      }
                      setShowNurseryOutForm(false);
                      setEditingNurseryOutId(null);
                      setInitialNurseryOutData(null);
                      triggerToast('Data berhasil disimpan.', 'success');
                    }}
                  />
                </div>
              </div>
            </ModalPortal>
          )}
          {showNurseryForm && (
            <ModalPortal>
              <div className="fixed inset-0 bg-bg-0/75 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
                <div className="glass-panel rounded-3xl p-6 max-w-4xl w-full shadow-2xl text-text-mid text-left max-h-[95vh] overflow-y-auto">
                  <div className="flex justify-between items-center mb-4 border-b border-border-subtle pb-4">
                    <h3 className="text-base font-bold text-text-hi flex items-center gap-2 font-display">
                      <Plus size={18} className="text-neon-cyan" />
                      {editingNurseryId ? 'Edit Data Penerimaan & Inventarisasi Bibit Nursery' : 'Registrasi Bibit Masuk'}
                    </h3>
                    <button onClick={() => { setShowNurseryForm(false); resetNurseryForm(); }} className="text-text-mid hover:text-text-hi p-1.5 bg-bg-2 rounded-full cursor-pointer">
                      <Plus size={18} className="rotate-45" />
                    </button>
                  </div>
            <form 
              id="nursery-form-element"
              onSubmit={handleNurserySubmit}
              className="text-left"
            >
              {nurseryFormError && (
                <div className="mb-4 p-3 rounded-xl bg-neon-red/15 border border-neon-red/35 text-xs text-neon-red font-medium">
                  {nurseryFormError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Spesies / Jenis Tanaman</label>
                  <select
                    id="nursery-field-type"
                    value={nPlantType}
                    onChange={(e) => setNPlantType(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Sengon Laut (Falcataria moluccana)">Sengon Laut (Falcataria moluccana)</option>
                    <option value="Acacia mangium">Acacia mangium</option>
                    <option value="Trembesi (Samanea saman)">Trembesi (Samanea saman)</option>
                    <option value="Mahoni (Swietenia mahagoni)">Mahoni (Swietenia mahagoni)</option>
                    <option value="Johar (Senna siamea)">Johar (Senna siamea)</option>
                    <option value="Lainnya">Lainnya (Input Manual)</option>
                  </select>
                  {nPlantType === 'Lainnya' && (
                    <input
                      id="nursery-field-type-custom"
                      type="text"
                      placeholder="Masukkan nama spesies tanaman..."
                      required
                      value={nCustomPlantType}
                      onChange={(e) => setNCustomPlantType(e.target.value)}
                      className="mt-2 w-full px-3 py-2 text-xs animate-fade-in"
                    />
                  )}
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Jumlah Bibit (Batang)</label>
                  <input
                    id="nursery-field-qty"
                    type="number"
                    required
                    value={nQuantity}
                    onChange={(e) => setNQuantity(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Sumber / Penyedia Bibit</label>
                  <input
                    id="nursery-field-source"
                    type="text"
                    required
                    value={nSource}
                    onChange={(e) => setNSource(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-5">
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Umur Semat (Minggu)</label>
                  <input
                    id="nursery-field-age"
                    type="number"
                    required
                    value={nAge}
                    onChange={(e) => setNAge(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Rata-Rata Tinggi (cm)</label>
                  <input
                    id="nursery-field-height"
                    type="number"
                    required
                    value={nHeight}
                    onChange={(e) => setNHeight(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Kondisi Fisik Semai</label>
                  <select
                    id="nursery-field-status"
                    value={nStatus}
                    onChange={(e) => setNStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Healthy">Healthy (Sehat & Hijau)</option>
                    <option value="Need Care">Need Care (Kekurangan Unsur Hara/Hama)</option>
                    <option value="Critical">Critical (Kering / Layu)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-mid font-bold mb-1.5 uppercase">Plot / Lokasi Bedeng</label>
                  <input
                    id="nursery-field-loc"
                    type="text"
                    required
                    value={nLoc}
                    onChange={(e) => setNLoc(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3.5 pt-3 border-t border-border-subtle">
                <button
                  id="nursery-form-cancel"
                  type="button"
                  onClick={() => {
                    setShowNurseryForm(false);
                    resetNurseryForm();
                  }}
                  className="px-4 py-2 text-xs font-semibold text-text-mid hover:text-text-hi cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="nursery-form-submit"
                  type="submit"
                  disabled={isNurserySubmitting}
                  className="neon-btn-primary px-5 py-2.5 text-xs rounded-xl cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isNurserySubmitting ? 'Menyimpan...' : editingNurseryId ? 'Update Records' : 'Simpan Records'}
                </button>
              </div>
            </form>
                </div>
              </div>
            </ModalPortal>
          )}

          {/* Nursery table list */}
          <div className="glass-panel rounded-2xl overflow-hidden text-left">
            <div className="px-5 py-4 border-b border-border-subtle">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-hi font-display">Database Inventaris Benih Persemaian (Nursery Stock List)</h4>
            </div>
            <div className="overflow-x-auto">
              <table className="neon-table">
                <thead>
                  <tr>
                    <th className="pl-5">ID / Tgl Input</th>
                    <th>Spesies / Botani</th>
                    <th>Asal Penyedia</th>
                    <th className="text-center">Tinggi / Umur</th>
                    <th className="text-center">Bedeng Plot</th>
                    <th className="text-center">Bibit Masuk</th>
                    <th className="text-center">Bibit Keluar</th>
                    <th className="text-center">Stok Tersedia</th>
                    <th className="text-center">Availability</th>
                    <th className="text-center">Kondisi</th>
                    <th className="text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredNursery.length === 0 ? (
                    <tr>
                      <td colSpan={11}>
                        <EmptyState
                          icon={Trees}
                          title="Tidak Ada Bibit Nursery Terdaftar"
                          description="Gunakan tombol Registrasi Jenis Bibit Baru di atas untuk menambah inventaris persemaian."
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredNursery.map(item => (
                      <tr key={item.id}>
                        <td className="pl-5 font-mono">
                          <span className="text-text-low text-[10.5px] block">{item.id}</span>
                          <span className="font-semibold text-text-mid">{item.dateIn}</span>
                        </td>
                        <td>
                          <span className="font-bold text-text-hi block">{item.plantType}</span>
                        </td>
                        <td className="text-text-mid">{item.source}</td>
                        <td className="text-center font-semibold text-text-mid font-mono tabular-nums">
                          <span className="block text-text-hi">{item.heightCm} cm</span>
                          <span className={`text-[10px] font-mono px-2 py-0.5 rounded-full inline-block mt-0.5 border ${
                            (item.ageWeeks / 4) <= 3 ? 'bg-neon-green/10 text-neon-green border-neon-green/25' :
                            (item.ageWeeks / 4) <= 6 ? 'bg-neon-amber/10 text-neon-amber border-neon-amber/25' :
                            'bg-neon-red/10 text-neon-red border-neon-red/25'
                          }`}>{item.ageWeeks} minggu ({(item.ageWeeks / 4).toFixed(1)} bln)</span>
                        </td>
                        <td className="text-center">
                          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[10px] border bg-bg-2 border-border-subtle font-semibold text-text-hi">
                            <MapPin className="h-3 w-3 text-neon-green" />
                            {item.location}
                          </span>
                        </td>
                        <td className="text-center font-bold text-neon-cyan font-mono text-sm tabular-nums" data-numeric="true">
                          {item.quantity.toLocaleString('id-ID')}
                        </td>
                        <td className="text-center font-bold text-neon-red font-mono text-sm tabular-nums" data-numeric="true">
                          {(() => {
                            const qtyOut = nurseryStockOut?.filter(out => out.jenisBibitId === item.id).reduce((sum, out) => sum + out.jumlahKeluar, 0) || 0;
                            return qtyOut > 0 ? qtyOut.toLocaleString('id-ID') : '-';
                          })()}
                        </td>
                        <td className="text-center font-bold text-neon-green font-mono text-sm tabular-nums" data-numeric="true">
                          {(() => {
                            const qtyOut = nurseryStockOut?.filter(out => out.jenisBibitId === item.id).reduce((sum, out) => sum + out.jumlahKeluar, 0) || 0;
                            return (item.quantity - qtyOut).toLocaleString('id-ID');
                          })()}
                        </td>
                        <td className="text-center w-32">
                          {(() => {
                            const qtyOut = nurseryStockOut?.filter(out => out.jenisBibitId === item.id).reduce((sum, out) => sum + out.jumlahKeluar, 0) || 0;
                            const stokTersedia = item.quantity - qtyOut;
                            const avail = item.quantity > 0 ? (stokTersedia / item.quantity) * 100 : 0;
                            
                            let color = 'bg-neon-green';
                            if (avail < 30) color = 'bg-neon-red';
                            else if (avail <= 70) color = 'bg-neon-amber';
                            
                            return (
                              <div className="flex flex-col gap-1 items-center">
                                <div className="w-full bg-bg-0 border border-border-subtle rounded-full h-1.5 overflow-hidden">
                                  <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0, Math.min(100, avail))}%` }}></div>
                                </div>
                                <span className={`text-[10px] font-mono font-bold tabular-nums ${avail < 20 ? 'text-neon-red' : 'text-text-mid'}`}>
                                  {avail.toFixed(0)}%
                                </span>
                                {avail < 20 && <span className="bg-neon-red/15 text-neon-red border border-neon-red/30 text-[10.5px] font-bold px-1.5 py-0.5 rounded-sm whitespace-nowrap">STOK KRITIS</span>}
                                {item.minimumStock !== undefined && stokTersedia < item.minimumStock && <span className="bg-neon-amber/15 text-neon-amber border border-neon-amber/30 text-[10.5px] font-bold px-1.5 py-0.5 rounded-sm whitespace-nowrap"><AlertCircle className="h-2 w-2 inline mr-0.5" />BELOW MIN</span>}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="text-center">
                          <StatusBadge
                            status={['Healthy', 'Sehat'].includes(item.status) ? 'Memenuhi' : ['Need Care', 'Perlu Perawatan'].includes(item.status) ? 'Mendekati' : 'Tidak Memenuhi'}
                            label={['Healthy', 'Sehat'].includes(item.status) ? 'Sehat' : ['Need Care', 'Perlu Perawatan'].includes(item.status) ? 'Perlu Perawatan' : 'Rusak'}
                          />
                        </td>
                        <td className="text-center pr-5">
                          <div className="flex items-center justify-center gap-1.5">
                            <button
                              id={`nursery-edit-btn-${item.id}`}
                              onClick={() => {
                                if (!canEdit) return onUnauthorizedAction("Ubah Data Nursery/Bibit");
                                startEditNursery(item);
                              }}
                              className="p-1.5 bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/25 hover:bg-neon-cyan/20 rounded-lg cursor-pointer transition-colors"
                              title="Edit bibit"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              id={`nursery-delete-btn-${item.id}`}
                              onClick={() => {
                                if (!canDelete) return onUnauthorizedAction("Hapus Data Nursery");
                                setDeleteConfirm({
                                  id: item.id,
                                  type: 'nursery',
                                  message: `Hapus data bibit ${item.id}?`
                                });
                              }}
                              className="p-1.5 bg-neon-red/10 text-neon-red border border-neon-red/25 hover:bg-neon-red/20 rounded-lg cursor-pointer transition-colors"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Riwayat Transaksi */}
          <div className="glass-panel rounded-2xl overflow-hidden text-left mt-6">
            <div className="px-5 py-4 border-b border-border-subtle">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-hi font-display">Riwayat Transaksi (Stock Ledger)</h4>
            </div>
            <div className="overflow-x-auto max-h-[400px] overflow-y-auto">
              <table className="neon-table min-w-[1000px]">
                <thead>
                  <tr>
                    <th className="pl-5">Tanggal</th>
                    <th>No. Transaksi</th>
                    <th>Jenis Transaksi</th>
                    <th>Bibit / Spesies</th>
                    <th className="text-center">Masuk</th>
                    <th className="text-center">Keluar</th>
                    <th className="text-center">Sisa Stok</th>
                    <th>Keterangan / Kapling</th>
                    <th>PIC</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const rows: any[] = [];
                    nursery.forEach(item => {
                      rows.push({
                        id: item.id,
                        tanggal: item.dateIn,
                        jenisTransaksi: 'Penerimaan',
                        bibit: item.plantType,
                        species: item.plantType,
                        masuk: item.quantity,
                        keluar: 0,
                        keterangan: item.source,
                        pic: item.source
                      });
                    });
                    nurseryStockOut?.forEach(out => {
                      const parent = nursery.find(n => n.id === out.jenisBibitId);
                      rows.push({
                        id: out.id,
                        tanggal: out.tanggal,
                        jenisTransaksi: out.jenisTransaksi || 'Keluar',
                        bibit: out.namaBibit,
                        species: out.species || parent?.plantType || out.namaBibit,
                        masuk: 0,
                        keluar: out.jumlahKeluar,
                        keterangan: out.tujuan ? `${out.tujuan} - Kapling: ${plans.find(p => p.id === out.kapling)?.areaName || out.kapling || '-'}` : '-',
                        pic: out.penanggungJawab || '-'
                      });
                    });
                    
                    rows.sort((a, b) => new Date(a.tanggal).getTime() - new Date(b.tanggal).getTime());
                    
                    const stockMap: Record<string, number> = {};
                    rows.forEach(r => {
                      if (!stockMap[r.species]) stockMap[r.species] = 0;
                      stockMap[r.species] += r.masuk - r.keluar;
                      r.stok = stockMap[r.species];
                    });
                    
                    rows.sort((a, b) => new Date(b.tanggal).getTime() - new Date(a.tanggal).getTime());
                    
                    if (rows.length === 0) {
                      return (
                        <tr>
                          <td colSpan={10}>
                            <EmptyState
                              icon={Sprout}
                              title="Belum Ada Riwayat Transaksi"
                              description="Transaksi penerimaan dan pengeluaran bibit akan tampil di sini."
                            />
                          </td>
                        </tr>
                      );
                    }
                    
                    return rows.map((r, idx) => (
                      <tr key={idx}>
                        <td className="pl-5 font-mono text-text-mid">{r.tanggal}</td>
                        <td className="font-mono text-[10px] text-text-low">{r.id.substring(0,8)}</td>
                        <td>
                          <StatusBadge
                            status={r.jenisTransaksi === 'Penerimaan' ? 'Memenuhi' : 'Mendekati'}
                            label={r.jenisTransaksi}
                          />
                        </td>
                        <td>
                          <span className="font-bold text-text-hi block">{r.bibit}</span>
                        </td>
                        <td className="text-center font-bold text-neon-green font-mono text-sm tabular-nums" data-numeric="true">{r.masuk > 0 ? r.masuk.toLocaleString('id-ID') : '-'}</td>
                        <td className="text-center font-bold text-neon-red font-mono text-sm tabular-nums" data-numeric="true">{r.keluar > 0 ? r.keluar.toLocaleString('id-ID') : '-'}</td>
                        <td className="text-center font-bold text-neon-cyan font-mono text-sm tabular-nums" data-numeric="true">{r.stok.toLocaleString('id-ID')}</td>
                        <td className="text-[10px] text-text-mid">{r.keterangan}</td>
                        <td className="text-text-hi font-semibold">{r.pic}</td>
                        <td>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={() => {
                                if (!canEdit) return onUnauthorizedAction("Ubah Data Nursery/Bibit");
                                if (r.jenisTransaksi === 'Penerimaan') {
                                  const originalItem = nursery.find(n => n.id === r.id);
                                  if (originalItem) {
                                    startEditNursery(originalItem);
                                  }
                                } else {
                                  const originalOut = nurseryStockOut?.find(o => o.id === r.id);
                                  if (originalOut) {
                                    setInitialNurseryOutData(originalOut);
                                    setEditingNurseryOutId(originalOut.id);
                                    setShowNurseryOutForm(true);
                                  }
                                }
                              }}
                              className="p-1.5 bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/25 hover:bg-neon-cyan/20 rounded-lg cursor-pointer transition-colors"
                              title="Edit Data"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            <button
                              onClick={() => {
                                if (!canDelete) return onUnauthorizedAction("Hapus Data Nursery/Bibit");
                                if (r.jenisTransaksi === 'Penerimaan') {
                                  setDeleteConfirm({
                                    id: r.id,
                                    type: 'nursery',
                                    message: `Apakah Anda yakin ingin menghapus data ini? Perubahan ini akan mempengaruhi perhitungan stok nursery.`
                                  });
                                } else {
                                  setDeleteConfirm({
                                    id: r.id,
                                    type: 'nurseryStockOut',
                                    message: `Apakah Anda yakin ingin menghapus data ini? Perubahan ini akan mempengaruhi perhitungan stok nursery.`
                                  });
                                }
                              }}
                              className="p-1.5 bg-neon-red/10 text-neon-red border border-neon-red/25 hover:bg-neon-red/20 rounded-lg cursor-pointer transition-colors"
                              title="Hapus Data"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ));
                  })()}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'plans' && (
        <div id="reclamation-plans-panel" className="space-y-6">
          {/* Executive Comparison Dashboard */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-2 animate-fade-in">
            <div className="neon-card p-4.5 rounded-2xl text-left">
              <span className="text-[10px] text-text-low font-bold uppercase tracking-wider block mb-1">Total Luas Rencana</span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-text-hi">{totalPlannedSize.toFixed(1)}</span>
                <span className="text-xs text-text-mid font-semibold uppercase">Hektar</span>
              </div>
              <p className="text-[10px] text-text-low mt-1">Sektor target RKL-RPL aktif</p>
            </div>
            
            <div className="neon-card p-4.5 rounded-2xl text-left">
              <span className="text-[10px] text-neon-cyan font-bold uppercase tracking-wider block mb-1">Total Luas Realisasi</span>
              <div className="flex items-baseline gap-2">
                <span className="text-2xl font-black font-mono tabular-nums text-neon-cyan">{totalRealizedSize.toFixed(1)}</span>
                <span className="text-xs text-text-mid font-semibold uppercase">Hektar</span>
              </div>
              <div className="w-full bg-bg-1 border border-border-subtle h-1.5 rounded-full mt-2.5 overflow-hidden">
                <div className="bg-neon-cyan h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, sizeProgressPercent)}%` }}></div>
              </div>
              <p className="text-[10.5px] text-text-low mt-1.5">Progress Fisik: <span className="text-neon-cyan font-mono tabular-nums font-bold">{sizeProgressPercent.toFixed(1)}%</span></p>
            </div>

            <div className="neon-card p-4.5 rounded-2xl text-left">
              <span className="text-[10px] text-text-low font-bold uppercase tracking-wider block mb-1">Total Anggaran Rencana</span>
              <div className="flex items-baseline gap-1">
                <span className="text-lg font-black font-mono tabular-nums text-neon-amber">{formatIDR(totalPlannedCost)}</span>
              </div>
              <p className="text-[10px] text-text-low mt-1.5">Alokasi pagu disetujui ESDM</p>
            </div>

            <div className="neon-card p-4.5 rounded-2xl text-left">
              <span className="text-[10px] text-text-low font-bold uppercase tracking-wider block mb-1">Realisasi Biaya Aktual</span>
              <div className="flex items-baseline gap-1">
                <span className="text-lg font-black text-neon-green font-mono tabular-nums">{formatIDR(totalRealizedCost)}</span>
              </div>
              <p className="text-[10px] text-text-low mt-2">
                {totalPlannedCost - totalRealizedCost >= 0 ? (
                  <span className="text-neon-green text-[10px] bg-neon-green/10 border border-neon-green/25 px-2 py-0.5 rounded font-mono tabular-nums font-semibold">Efisiensi: {formatIDR(totalPlannedCost - totalRealizedCost)}</span>
                ) : (
                  <span className="text-neon-red text-[10px] bg-neon-red/10 border border-neon-red/25 px-2 py-0.5 rounded font-mono tabular-nums font-semibold">Over Budget: {formatIDR(Math.abs(totalPlannedCost - totalRealizedCost))}</span>
                )}
              </p>
            </div>
          </div>

          {/* Action header and Filters */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="relative min-w-[320px] w-full md:w-auto">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-text-low" />
              <input
                id="plans-search-input"
                type="text"
                placeholder="Cari nama area / PIC penanggung jawab..."
                value={planSearch}
                onChange={(e) => setPlanSearch(e.target.value)}
                className="pl-9 pr-4 py-2 text-xs w-full font-sans"
              />
            </div>

            <div className="flex items-center gap-2.5 self-start md:self-auto w-full md:w-auto">
              <button
                id="plans-add-btn-rencana"
                onClick={() => {
                  if (!canEdit) return onUnauthorizedAction("Buat Rencana Reklamasi");
                  setPlanFormError(null);
                  setPlanFormTab('rencana');
                  setEditingPlanId(null);
                  setPArea('');
                  setPSize(10.0);
                  setPYear(new Date().getFullYear());
                  setPPlants('Sengon & Acacia mangium');
                  setPMethod('Hydroseeding & Pot Campuran');
                  setPCost(250000000);
                  setPStatus('Draft');
                  setPPic('Bambang Trimurti');
                  setShowPlanForm(true);
                }}
                className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4 py-2.5 bg-bg-2 border border-border-subtle text-text-mid hover:text-text-hi hover:border-border-neon font-bold rounded-xl text-xs cursor-pointer transition-all"
              >
                <Plus className="h-4 w-4 text-neon-cyan" />
                Buat Rencana Baru
              </button>
              
              <button
                id="plans-add-btn-realisasi"
                onClick={() => {
                  if (!canEdit) return onUnauthorizedAction("Catat Realisasi Reklamasi");
                  setPlanFormError(null);
                  setPlanFormTab('realisasi');
                  setEditingPlanId(null);
                  setSelectedPlanId('');
                  setRSize('');
                  setRYear('');
                  setRPlants('');
                  setRMethod('');
                  setRCost('');
                  setShowPlanForm(true);
                }}
                className="flex-1 md:flex-none flex items-center justify-center gap-2 px-4.5 py-2.5 neon-btn-primary text-xs cursor-pointer"
              >
                <Activity className="h-4 w-4" />
                Catat Realisasi Kerja
              </button>
            </div>
          </div>

          {/* Form write plan */}
          {showPlanForm && (
            <form 
              id="plan-form-element"
              onSubmit={handlePlanSubmit}
              className="glass-panel p-5 rounded-2xl text-left animate-slide-up"
            >
              {/* Form Tab Switches */}
              <div className="flex items-center justify-between mb-5 border-b border-border-subtle pb-2.5 gap-3 flex-wrap">
                <h3 className="text-xs font-bold uppercase tracking-wider text-neon-cyan flex items-center gap-2">
                  <span>{planFormTab === 'rencana' ? (editingPlanId ? 'Edit Program Rencana Kerja Reklamasi' : 'Pendaftaran Program Rencana Kerja Reklamasi Baru') : 'Pencatatan Realisasi Program Kerja Reklamasi'}</span>
                </h3>
                <div className="flex gap-1.5 p-1 bg-bg-1 rounded-lg border border-border-subtle shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPlanFormTab('rencana');
                    }}
                    className={`px-3 py-1 rounded text-[10px] font-bold uppercase transition-all cursor-pointer ${
                      planFormTab === 'rencana' ? 'bg-neon-cyan text-bg-0 font-black' : 'text-text-low hover:text-text-hi'
                    }`}
                  >
                    1. Input Target Rencana
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlanFormTab('realisasi');
                    }}
                    className={`px-3 py-1 rounded text-[10px] font-bold uppercase transition-all cursor-pointer ${
                      planFormTab === 'realisasi' ? 'bg-neon-cyan text-bg-0 font-black' : 'text-text-low hover:text-text-hi'
                    }`}
                  >
                    2. Input Realisasi Lapangan
                  </button>
                </div>
              </div>

              {planFormTab === 'rencana' ? (
                /* SECTION INPUT TARGET RENCANA */
                <div className="space-y-4 animate-fade-in font-sans">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Nama Blok Kerja / Area Penambangan</label>
                      <input
                        id="plan-field-area"
                        type="text"
                        required
                        placeholder="Contoh: Disposal Area Utara Sektor G (LWG-01)"
                        value={pArea}
                        onChange={(e) => setPArea(e.target.value)}
                        className="w-full px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Luas Target Rencana (Ha)</label>
                      <input
                        id="plan-field-size"
                        type="number"
                        step="0.01"
                        required
                        value={pSize}
                        onChange={(e) => setPSize(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Target Fisik (Tahun)</label>
                      <input
                        id="plan-field-year"
                        type="number"
                        required
                        value={pYear}
                        onChange={(e) => setPYear(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Komposisi Vegetasi Rencana</label>
                      <input
                        id="plan-field-plants"
                        type="text"
                        required
                        placeholder="Contoh: Trembesi & Sengon"
                        value={pPlants}
                        onChange={(e) => setPPlants(e.target.value)}
                        className="w-full px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Metode Rencana Kerja Kerja</label>
                      <input
                        id="plan-field-method"
                        type="text"
                        required
                        placeholder="Contoh: Pot Tanam Langsung"
                        value={pMethod}
                        onChange={(e) => setPMethod(e.target.value)}
                        className="w-full px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Estimasi Anggaran Target (IDR)</label>
                      <input
                        id="plan-field-cost"
                        type="number"
                        required
                        value={pCost}
                        onChange={(e) => setPCost(Number(e.target.value))}
                        className="w-full px-3 py-2 text-xs text-neon-cyan font-semibold font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">PIC Penanggung Jawab</label>
                      <input
                        id="plan-field-pic"
                        type="text"
                        required
                        value={pPic}
                        onChange={(e) => setPPic(e.target.value)}
                        className="w-full px-3 py-2 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Status Kelayakan Awal</label>
                    <div className="flex flex-wrap gap-2">
                      {['Draft', 'Approved', 'In Progress', 'Completed'].map(state => (
                        <button
                          id={`plan-status-btn-${state}`}
                          key={state}
                          type="button"
                          onClick={() => setPStatus(state as any)}
                          className={`px-4 py-1.5 rounded-lg border text-[11px] font-bold transition-all cursor-pointer ${
                            pStatus === state 
                              ? 'bg-neon-cyan/15 border-neon-cyan text-neon-cyan' 
                              : 'bg-bg-2 border-border-subtle text-text-low hover:text-text-hi'
                          }`}
                        >
                          {state === 'Draft' ? 'Konsep / Draft' :
                           state === 'Approved' ? 'Disetujui ESDM' :
                           state === 'In Progress' ? 'Pekerjaan Aktif' : 'Selesai'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                /* SECTION INPUT REALISASI */
                <div className="space-y-4 animate-fade-in font-sans">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Pilih Target Area Reklamasi</label>
                      <select
                        value={selectedPlanId}
                        onChange={(e) => handleSelectPlan(e.target.value)}
                        required
                        className="w-full px-3 py-2 text-xs"
                      >
                        <option value="">-- Pilih target rencana area dlu --</option>
                        {plans.map(p => (
                          <option key={p.id} value={p.id}>
                            {p.id} - {p.areaName} ({p.sizeHa} Ha)
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Luas Realisasi Lapangan (Ha)</label>
                      <input
                        type="number"
                        step="0.01"
                        required
                        disabled={!selectedPlanId}
                        placeholder={!selectedPlanId ? "Pilih rencana area dahulu..." : "Masukkan luas terealisasi"}
                        value={rSize}
                        onChange={(e) => setRSize(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums disabled:opacity-50"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Tahun Realisasi Aktual</label>
                      <input
                        type="number"
                        required
                        disabled={!selectedPlanId}
                        placeholder={!selectedPlanId ? "Pilih rencana area dahulu..." : "Contoh: 2026"}
                        value={rYear}
                        onChange={(e) => setRYear(e.target.value)}
                        className="w-full px-3 py-2 text-xs font-mono tabular-nums disabled:opacity-50"
                      />
                    </div>
                  </div>

                  {selectedPlanId && (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-slide-up">
                      <div>
                        <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Vegetasi Lapangan Terpasang (Aktual)</label>
                        <input
                          type="text"
                          required
                          placeholder="Spesies tanaman yang riil ditanam..."
                          value={rPlants}
                          onChange={(e) => setRPlants(e.target.value)}
                          className="w-full px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Metode Lapangan Terapan (Aktual)</label>
                        <input
                          type="text"
                          required
                          placeholder="Contoh: Hydroseeding sipil"
                          value={rMethod}
                          onChange={(e) => setRMethod(e.target.value)}
                          className="w-full px-3 py-2 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-text-low font-bold mb-1.5 uppercase">Biaya Realisasi Aktual (IDR)</label>
                        <input
                          type="number"
                          required
                          placeholder="Nominal rupiah yang dikeluarkan..."
                          value={rCost}
                          onChange={(e) => setRCost(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono tabular-nums text-neon-cyan font-semibold"
                        />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {planFormError && (
                <div className="mt-4 p-3 rounded-xl bg-neon-red/10 border border-neon-red/35 text-xs text-neon-red font-medium">
                  {planFormError}
                </div>
              )}

              <div className="flex items-center justify-end gap-3.5 pt-3.5 border-t border-border-subtle mt-5">
                <button
                  id="plans-form-cancel"
                  type="button"
                  onClick={() => {
                    setShowPlanForm(false);
                    setPlanFormError(null);
                    setSelectedPlanId('');
                    setRSize('');
                    setRYear('');
                    setRPlants('');
                    setRMethod('');
                    setRCost('');
                    setEditingPlanId(null);
                  }}
                  className="px-4 py-2 text-xs font-semibold text-text-mid hover:text-text-hi cursor-pointer"
                >
                  Batal
                </button>
                <button
                  id="plans-form-submit"
                  type="submit"
                  disabled={isPlanSubmitting}
                  className="px-5 py-2.5 neon-btn-primary text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isPlanSubmitting ? 'Menyimpan...' : planFormTab === 'rencana' ? (editingPlanId ? 'Update Target Rencana' : 'Daftarkan Target Rencana') : 'Simpan Realisasi Aktual'}
                </button>
              </div>
            </form>
          )}

          {/* Comparative Table display */}
          <div className="glass-panel rounded-2xl overflow-hidden text-left animate-fade-in">
            <div className="px-5 py-4 border-b border-border-subtle flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div>
                <h4 className="text-xs font-mono font-bold uppercase tracking-wider text-text-hi">Tabel Komparasi Rencana vs Realisasi Kerja Reklamasi</h4>
                <p className="text-[10px] text-text-low mt-1">Daftar blok reklamasi beserta targets (RKL) dan progres aktual di lapangan (RPL)</p>
              </div>
              <span className="text-[10px] bg-bg-2 text-neon-cyan px-3 py-1 rounded-lg border border-border-neon font-mono self-start md:self-auto">Status: Komparasi Terpisah Aktif</span>
            </div>
            
            <div className="overflow-x-auto">
              <table className="neon-table">
                <thead>
                  <tr>
                    <th className="pl-5">Blok / Wilayah</th>
                    <th>Sasaran Rencana (Rencana)</th>
                    <th>Realisasi Lapangan (Realisasi)</th>
                    <th className="text-center">Tahun Fisik</th>
                    <th className="text-center">Progres Ha (Fisik)</th>
                    <th className="text-center">Bibit Ditanam</th>
                    <th className="text-right">Perbandingan Anggaran</th>
                    <th className="text-center">Status</th>
                    <th className="text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {filteredPlans.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-4">
                        <EmptyState
                          icon={Trees}
                          title="Belum ada rencana reklamasi"
                          description="Tidak ada agenda rencana/realisasi reklamasi yang diajukan atau cocok dengan pencarian."
                        />
                      </td>
                    </tr>
                  ) : (
                    filteredPlans.map(item => {
                      const pctLuas = item.realizedSizeHa !== undefined && item.sizeHa > 0
                        ? (item.realizedSizeHa / item.sizeHa) * 100
                        : 0;

                      const selisihBiaya = item.realizedCost !== undefined
                        ? item.estimatedCost - item.realizedCost
                        : null;
                      const bibitDitanam = nurseryStockOut?.filter(out => out.kapling === item.id && out.jenisTransaksi === 'Penanaman').reduce((sum, out) => sum + out.jumlahKeluar, 0) || 0;
                      const planBadgeStatus =
                        item.status === 'Completed' ? 'Selesai' :
                        item.status === 'In Progress' ? 'In Progress' :
                        item.status === 'Approved' ? 'Approved' : 'Dipantau';
                      const planBadgeLabel =
                        item.status === 'Draft' ? 'Draft' :
                        item.status === 'Approved' ? 'Disetujui' :
                        item.status === 'In Progress' ? 'Pekerjaan' : 'Selesai';

                      return (
                        <tr key={item.id} className="group">
                          <td className="pl-5 font-sans">
                            <span className="text-[10px] font-mono text-text-low block mb-0.5">{item.id}</span>
                            <span className="font-bold text-text-hi block text-xs leading-tight">{item.areaName}</span>
                            <span className="text-[10px] text-text-low block mt-1">PIC: {item.pic}</span>
                          </td>
                          <td className="py-4 align-top">
                            <div className="flex flex-col space-y-1">
                              <span className="text-text-mid font-semibold flex items-center gap-1">
                                <span className="text-neon-green text-[10px]">● TARGET</span>
                              </span>
                              <span className="text-text-hi font-medium">{item.plantType}</span>
                              <span className="text-[10px] text-text-low font-mono">{item.method}</span>
                              <div className="text-[11px] font-bold font-mono tabular-nums text-text-mid pt-1">Pagu Luas: {item.sizeHa} Ha</div>
                            </div>
                          </td>
                          <td className="py-4 align-top">
                            {item.realizedSizeHa !== undefined ? (
                              <div className="flex flex-col space-y-1">
                                <span className="text-neon-cyan font-semibold flex items-center gap-1">
                                  <span className="text-neon-cyan text-[10px]">● AKTUAL</span>
                                </span>
                                <span className="text-neon-cyan font-bold">{item.realizedPlantType || item.plantType}</span>
                                <span className="text-[10px] text-text-mid font-mono">{item.realizedMethod || item.method}</span>
                                <div className="text-[11px] font-bold font-mono tabular-nums text-neon-cyan pt-1">Hasil Riil: {item.realizedSizeHa} Ha</div>
                              </div>
                            ) : (
                              <div className="py-2.5">
                                <span className="text-text-low text-xs italic block mb-2">Belum terealisasi</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!canEdit) return onUnauthorizedAction("Catat Realisasi Lapangan");
                                    setPlanFormError(null);
                                    setPlanFormTab('realisasi');
                                    handleSelectPlan(item.id);
                                    setShowPlanForm(true);
                                  }}
                                  className="text-[11px] text-neon-cyan font-bold hover:underline shrink-0 cursor-pointer text-left block"
                                >
                                  + Catat Realisasi Lapangan
                                </button>
                              </div>
                            )}
                          </td>
                          <td className="text-center font-bold text-text-mid font-mono tabular-nums align-top py-4">
                            <div className="flex flex-col items-center justify-start space-y-1.5 h-full">
                              <span className="text-text-mid text-[10px] uppercase font-bold bg-bg-2 px-1.5 py-0.5 rounded border border-border-subtle">Target: {item.targetYear}</span>
                              {item.realizedYear ? (
                                <span className="text-neon-cyan text-[11px] bg-neon-cyan/10 px-1.5 py-0.5 rounded border border-neon-cyan/25 font-bold mt-1">Real: {item.realizedYear}</span>
                              ) : (
                                <span className="text-text-low text-[10px] mt-1 italic">Blm Ada</span>
                              )}
                            </div>
                          </td>
                          <td className="text-center align-top min-w-[130px] py-4">
                            <div className="flex flex-col items-center justify-start">
                              <div className="flex items-baseline gap-1 font-bold text-text-mid font-mono tabular-nums text-xs">
                                <span className={item.realizedSizeHa !== undefined ? "text-neon-cyan" : "text-text-low"}>
                                  {item.realizedSizeHa !== undefined ? item.realizedSizeHa : 0}
                                </span>
                                <span className="text-text-low text-[10px]">/</span>
                                <span className="text-text-mid">{item.sizeHa} Ha</span>
                              </div>
                              
                              <div className="w-full max-w-[85px] bg-bg-1 border border-border-subtle h-2 rounded-full mt-2.5 overflow-hidden">
                                <div className="bg-neon-cyan h-full rounded-full transition-all duration-300" style={{ width: `${Math.min(100, pctLuas)}%` }}></div>
                              </div>
                              
                              {item.realizedSizeHa !== undefined && (
                                <span className="text-[10px] text-text-mid mt-2 font-mono tabular-nums font-bold bg-bg-2 px-1.5 py-0.5 rounded border border-border-subtle">
                                  {pctLuas.toFixed(0)}% Selesai
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="text-center font-bold font-mono tabular-nums align-top py-4">
                            <span className="text-neon-green bg-neon-green/10 px-2 py-1 rounded-lg border border-neon-green/25 text-[11px]">
                              {bibitDitanam.toLocaleString('id-ID')}
                            </span>
                          </td>
                          <td className="text-right font-bold font-mono tabular-nums align-top py-4 min-w-[140px]" data-numeric="true">
                            <div className="flex flex-col items-end space-y-1.5">
                              <div className="text-[11px] text-text-mid"><span className="text-[10.5px] uppercase font-mono text-text-low">Rcn:</span> {formatIDR(item.estimatedCost)}</div>
                              {item.realizedCost !== undefined ? (
                                <>
                                  <div className="text-[11px] text-neon-green"><span className="text-[10.5px] uppercase font-mono text-text-low">Real:</span> {formatIDR(item.realizedCost)}</div>
                                  {selisihBiaya !== null && (
                                    <div className="pt-1">
                                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                                        selisihBiaya >= 0 ? 'bg-neon-green/10 text-neon-green border-neon-green/25' : 'bg-neon-red/10 text-neon-red border-neon-red/25'
                                      }`}>
                                        {selisihBiaya >= 0 ? `Hemat: ${formatIDR(selisihBiaya)}` : `Over: ${formatIDR(Math.abs(selisihBiaya))}`}
                                      </span>
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span className="text-text-low text-[10px] italic">-</span>
                              )}
                            </div>
                          </td>
                          <td className="text-center align-top py-4">
                            <div className="flex flex-col items-center gap-1">
                              <StatusBadge status={planBadgeStatus} label={planBadgeLabel} size="xs" />
                              {item.realizedSizeHa !== undefined && item.status !== 'Completed' && (
                                <span className="text-[10.5px] text-neon-cyan font-semibold font-mono">Lapangan (Terrealisasi)</span>
                              )}
                            </div>
                          </td>
                          <td className="text-center pr-5 align-top py-4">
                            <div className="flex flex-col md:flex-row items-center justify-center gap-1.5">
                              {item.realizedSizeHa !== undefined && (
                                <button
                                  id={`plans-reset-btn-${item.id}`}
                                  title="Reset data Realisasi lapangan"
                                  onClick={() => {
                                    if (!canEdit) return onUnauthorizedAction("Reset Realisasi Reklamasi");
                                    setDeleteConfirm({
                                      id: item.id,
                                      type: 'reset-plan',
                                      message: `Reset atau hapus data realisasi lapangan untuk area ${item.id}?`
                                    });
                                  }}
                                  className="text-[10.5px] text-neon-amber hover:underline cursor-pointer border border-neon-amber/25 bg-neon-amber/10 px-1.5 py-0.5 rounded font-bold transition-all"
                                >
                                  Reset Realisasi
                                </button>
                              )}
                              <button
                                id={`plans-edit-btn-${item.id}`}
                                title="Edit rencana program kerja"
                                onClick={() => {
                                  if (!canEdit) return onUnauthorizedAction("Ubah Rencana Reklamasi");
                                  startEditPlan(item);
                                }}
                                className="p-1.5 bg-neon-cyan/10 text-neon-cyan hover:bg-neon-cyan/20 border border-neon-cyan/20 rounded-lg cursor-pointer transition-colors"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                id={`plans-delete-btn-${item.id}`}
                                onClick={() => {
                                  if (!canDelete) return onUnauthorizedAction("Hapus Rencana Reklamasi");
                                  setDeleteConfirm({
                                    id: item.id,
                                    type: 'plan',
                                    message: `Hapus program kerja reklamasi ${item.id} beserta seluruh data rencana & realisasinya?`
                                  });
                                }}
                                className="p-1.5 bg-neon-red/10 text-neon-red hover:bg-neon-red/20 border border-neon-red/20 rounded-lg cursor-pointer transition-colors"
                              >
                                <Trash2 className="h-4.5 w-4.5" />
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
          </div>
        </div>
      )}

      {allowViewGuarantees && activeTab === 'guarantees' && (
        <div id="reclamation-guarantees-panel" className="space-y-6">
          {/* Danger alert for soon expired items */}
          <div className="bg-neon-red/10 border border-neon-red/30 p-4.5 rounded-2xl flex items-start gap-4 mb-3 text-left">
            <ShieldAlert className="h-5 w-5 text-neon-red shrink-0 mt-0.5" />
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-neon-red">
                Ketentuan Kepmen ESDM No. 344.K/MB.01/MEM.B/2025 (Berlaku 23 Oktober 2025)
              </h4>
              <p className="text-xs text-text-mid mt-0.5 leading-relaxed">
                Setiap pemegang IUP OP wajib menempatkan Jaminan Reklamasi dan Jaminan Pascatambang tepat waktu. Berdasarkan <strong className="text-text-hi">Kepmen ESDM No. 344.K/MB.01/MEM.B/2025</strong>, penempatan jaminan baru wajib dalam bentuk <strong className="text-text-hi">Deposito Berjangka (Time Deposit) pada Bank Pemerintah</strong>. Dokumen lama berbentuk Bank Guarantee / Environmental Bond tetap dapat dipantau namun memerlukan penyesuaian ke deposito berjangka.
              </p>
            </div>
          </div>

          {/* Action block */}
          <div className="flex justify-end mb-4">
            <button
              id="guarantees-add-btn"
              onClick={() => {
                if (!allowEditGuarantee) return onUnauthorizedAction("Registrasi Jaminan Reklamasi (Khusus Environment Superintendent ke atas)");
                if (!showGuaranteeForm) {
                  resetGuaranteeForm();
                  setShowGuaranteeForm(true);
                } else {
                  setShowGuaranteeForm(false);
                  resetGuaranteeForm();
                }
              }}
              className="flex items-center justify-center gap-2 px-4.5 py-2.5 neon-btn-primary text-xs cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Registrasi Jaminan Reklamasi (Escrow)
            </button>
          </div>

          {/* Guarantee registration form */}
          {showGuaranteeForm && (
            <form 
              id="guarantees-form-element"
              onSubmit={handleGuaranteeSubmit}
              className="glass-panel p-5 rounded-2xl text-left animate-slide-up"
            >
              <h3 className="text-sm font-bold uppercase tracking-wider text-neon-cyan mb-4 pb-2 border-b border-border-subtle">
                {editingGuaranteeId ? 'Edit Data Penempatan Jaminan Finansial Reklamasi' : 'Data Penempatan Jaminan Finansial Reklamasi Tambang'}
              </h3>

              {guaranteeFormError && (
                <div className="mb-4 p-3 rounded-xl bg-neon-red/15 border border-neon-red/35 text-xs text-neon-red font-medium">
                  {guaranteeFormError}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Nomor Surat Jaminan / Deposit</label>
                  <input
                    id="guarantees-field-no"
                    type="text"
                    required
                    placeholder="JAMREK-2026-PTDKB-XXX"
                    value={gNo}
                    onChange={(e) => setGNo(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Kategori Jaminan</label>
                  <select
                    id="guarantees-field-category"
                    value={gCategory}
                    onChange={(e) => setGCategory(e.target.value as 'Jaminan Reklamasi' | 'Jaminan Pascatambang')}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Jaminan Reklamasi">Jaminan Reklamasi (Jamrek)</option>
                    <option value="Jaminan Pascatambang">Jaminan Pascatambang (JamPT)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Tipe Jaminan Finansial</label>
                  <select
                    id="guarantees-field-type"
                    value={gType}
                    onChange={(e) => setGType(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Time Deposit">Time Deposit / Deposito Berjangka (Kepmen ESDM 344.K/2025)</option>
                    {editingGuaranteeId && gType === 'Bank Guarantee' && (
                      <option value="Bank Guarantee">Bank Guarantee / Jaminan Bank (Bentuk Lama)</option>
                    )}
                    {editingGuaranteeId && gType === 'Environmental Bond' && (
                      <option value="Environmental Bond">Environmental Bond / Asuransi (Bentuk Lama)</option>
                    )}
                  </select>
                  {gType !== 'Time Deposit' && (
                    <span className="text-[10px] text-neon-amber font-medium block mt-1">
                      Bentuk lama — perlu penyesuaian ke deposito berjangka.
                    </span>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Jenis Bank Penerbit</label>
                  <select
                    id="guarantees-field-bank-type"
                    value={gBankType}
                    onChange={(e) => setGBankType(e.target.value as 'Bank Pemerintah' | 'Lainnya')}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Bank Pemerintah">Bank Pemerintah (Mandiri / BRI / BNI / BTN)</option>
                    <option value="Lainnya">Lainnya (Perlu verifikasi Kepmen 344.K/2025)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Lembaga Keuangan Penerbit</label>
                  <input
                    id="guarantees-field-institution"
                    type="text"
                    required
                    placeholder="Contoh: PT Bank Mandiri (Persero) Tbk"
                    value={gInst}
                    onChange={(e) => setGInst(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Nilai Jaminan Finansial (IDR)</label>
                  <input
                    id="guarantees-field-value"
                    type="number"
                    required
                    value={gValue}
                    onChange={(e) => setGValue(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs text-neon-green font-semibold font-mono tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-5">
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">
                    Tahun Jaminan (Pelaksanaan) <span className="text-neon-red">*</span>
                  </label>
                  <input
                    id="guarantees-field-period-year"
                    type="number"
                    min={2000}
                    max={2100}
                    required
                    value={gPeriodYear}
                    onChange={(e) => setGPeriodYear(e.target.value === '' ? '' : Number(e.target.value))}
                    placeholder="Contoh: 2026"
                    className="w-full px-3 py-2 text-xs font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Tanggal Penerbitan</label>
                  <input
                    id="guarantees-field-issued"
                    type="date"
                    required
                    value={gIssue}
                    onChange={(e) => setGIssue(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Tanggal Jatuh Tempo</label>
                  <input
                    id="guarantees-field-due"
                    type="date"
                    required
                    value={gDue}
                    onChange={(e) => setGDue(e.target.value)}
                    className="w-full px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-text-low font-bold mb-1.5 uppercase">Status Kepatuhan Dokumen</label>
                  <select
                    id="guarantees-field-status"
                    value={gStatus}
                    onChange={(e) => setGStatus(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Active">Active &amp; Valid</option>
                    <option value="Renewal Needed">Renewal Needed / Segera Habis</option>
                    <option value="Claimed">Claimed / Diambil Alih ESDM</option>
                    <option value="Released">Released (Selesai Pascatambang)</option>
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3.5 pt-3 border-t border-border-subtle">
                <button
                  id="guarantees-form-cancel"
                  type="button"
                  disabled={isSubmittingGuarantee}
                  onClick={() => {
                    setShowGuaranteeForm(false);
                    resetGuaranteeForm();
                  }}
                  className="px-4 py-2 text-xs font-semibold text-text-mid hover:text-text-hi cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Batal
                </button>
                <button
                  id="guarantees-form-submit"
                  type="submit"
                  disabled={isSubmittingGuarantee}
                  className="px-5 py-2.5 neon-btn-primary text-xs cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isSubmittingGuarantee ? 'Menyimpan...' : (editingGuaranteeId ? 'Update Jamrek' : 'Daftarkan Jamrek')}
                </button>
              </div>
            </form>
          )}

          {/* Guarantee list table */}
          <div className="glass-panel rounded-2xl overflow-hidden text-left">
            <div className="px-5 py-4 border-b border-border-subtle">
              <h4 className="text-xs font-bold uppercase tracking-wider text-text-hi">Daftar Dokumen Penempatan Jaminan Pascatambang & Reklamasi</h4>
            </div>

            {/* Toolbar filter & sort */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 bg-bg-2/70 border-b border-border-subtle">
              <div className="flex flex-wrap items-center gap-3">
                {/* Dropdown Filter Tahun */}
                <div className="flex items-center gap-2">
                  <label htmlFor="guarantees-year-filter" className="text-xs font-semibold text-text-mid">
                    Filter Tahun:
                  </label>
                  <select
                    id="guarantees-year-filter"
                    value={selectedYearFilter}
                    onChange={(e) => setSelectedYearFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                    className="px-3 py-1.5 text-xs cursor-pointer"
                  >
                    <option value="all">Semua Tahun</option>
                    {uniqueGuaranteeYears.map(year => (
                      <option key={year} value={year}>{year}</option>
                    ))}
                  </select>
                </div>

                {/* Dropdown Urutkan */}
                <div className="flex items-center gap-2">
                  <label htmlFor="guarantees-sort-select" className="text-xs font-semibold text-text-mid">
                    Urutkan:
                  </label>
                  <select
                    id="guarantees-sort-select"
                    value={guaranteeSort}
                    onChange={(e) => setGuaranteeSort(e.target.value as any)}
                    className="px-3 py-1.5 text-xs cursor-pointer"
                  >
                    <option value="year-desc">Tahun Terbaru → Terlama</option>
                    <option value="year-asc">Tahun Terlama → Terbaru</option>
                    <option value="due-asc">Jatuh Tempo Terdekat</option>
                    <option value="value-desc">Nilai Terbesar</option>
                  </select>
                </div>
              </div>

              {/* Search input */}
              <div className="relative w-full md:w-64">
                <Search className="w-3.5 h-3.5 text-text-low absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  id="guarantees-search-input"
                  type="text"
                  placeholder="Cari No Jaminan / Bank..."
                  value={guaranteeSearch}
                  onChange={(e) => setGuaranteeSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="neon-table">
                <thead>
                  <tr>
                    <th className="pl-5">No Rekening / Jaminan</th>
                    <th 
                      className="cursor-pointer hover:text-neon-cyan transition-colors select-none group"
                      onClick={() => {
                        setGuaranteeSort(prev => prev === 'year-desc' ? 'year-asc' : 'year-desc');
                      }}
                      title="Klik untuk mengurutkan Tahun (Naik / Turun)"
                    >
                      <div className="flex items-center gap-1.5">
                        <span>Tahun</span>
                        <ArrowUpDown className="w-3 h-3 text-text-low group-hover:text-neon-cyan transition-colors" />
                      </div>
                    </th>
                    <th>Instrumen Jaminan</th>
                    <th className="text-right">Nilai Jaminan Finansial</th>
                    <th>Lembaga Keuangan Penerbit</th>
                    <th className="text-center">Tgl Terbit</th>
                    <th className="text-center">Expired Date</th>
                    <th className="text-center">Status Keaktifan</th>
                    <th className="text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {guarantees.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-4">
                        <EmptyState
                          icon={Landmark}
                          title="Belum ada jaminan finansial"
                          description="Belum ada jaminan finansial reklamasi atau pascatambang yang dicatatkan."
                        />
                      </td>
                    </tr>
                  ) : sortedAndFilteredGuarantees.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-4">
                        <EmptyState
                          icon={Search}
                          title="Tidak ada hasil"
                          description="Tidak ada data jaminan untuk filter atau pencarian yang dipilih."
                        />
                      </td>
                    </tr>
                  ) : (
                    (() => {
                      const showSubtotalDividers = selectedYearFilter === 'all' && (guaranteeSort === 'year-desc' || guaranteeSort === 'year-asc');
                      let lastYear: number | null | undefined = undefined;

                      return sortedAndFilteredGuarantees.map((item) => {
                        const itemYear = getGuaranteeYear(item);
                        const shouldShowDivider = showSubtotalDividers && itemYear !== lastYear;
                        if (showSubtotalDividers) {
                          lastYear = itemYear;
                        }

                        const diffDays = daysUntilLocal(item.dueDate);
                        const isWarning = (item.status === 'Renewal Needed') || (item.status === 'Active' && diffDays <= GUARANTEE_WARNING_DAYS);
                        const isExpiredActive = item.status === 'Active' && diffDays < 0;

                        const stat = yearGroupStats.get(itemYear);
                        const guaranteeBadgeStatus =
                          item.status === 'Released' || item.status === 'Claimed' ? 'Dipantau' :
                          isWarning ? 'Tidak Memenuhi' : 'Active';
                        const guaranteeBadgeLabel =
                          item.status === 'Active' && !isWarning ? 'Valid' :
                          item.status === 'Active' && isWarning ? 'Segera Habis' :
                          item.status === 'Renewal Needed' ? 'Renewal segera' : item.status;

                        return (
                          <React.Fragment key={item.id}>
                            {shouldShowDivider && stat && (
                              <tr className="bg-bg-2 border-y border-border-subtle">
                                <td colSpan={9} className="py-2.5 px-5 font-bold text-xs text-text-hi">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="flex items-center gap-2">
                                      <Calendar className="w-3.5 h-3.5 text-neon-cyan" />
                                      Tahun Pelaksanaan {itemYear !== null ? itemYear : 'Tidak Ditentukan'}
                                      <span className="text-[10px] font-normal text-text-low">
                                        ({stat.count} dokumen)
                                      </span>
                                    </span>
                                    <span className="font-mono tabular-nums text-xs text-neon-green font-bold">
                                      Subtotal Nilai: {formatIDR(stat.totalValue)}
                                    </span>
                                  </div>
                                </td>
                              </tr>
                            )}
                            <tr className="group">
                              <td className="pl-5 font-mono font-bold text-text-hi">
                                <span className="text-text-low text-[10.5px] block mb-0.5">{item.id}</span>
                                {item.guaranteeNo}
                              </td>
                              <td className="font-bold text-text-hi font-mono tabular-nums">
                                {itemYear !== null ? (
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/25">
                                    {itemYear}
                                  </span>
                                ) : (
                                  <span className="text-text-low text-xs italic">-</span>
                                )}
                              </td>
                              <td>
                                <div className="flex flex-col items-start gap-1">
                                  {item.guaranteeCategory && (
                                    <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-neon-cyan/10 text-neon-cyan border border-neon-cyan/25 font-bold">
                                      {item.guaranteeCategory}
                                    </span>
                                  )}
                                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] border bg-bg-2 border-border-subtle font-semibold text-text-mid">
                                    {item.guaranteeType === 'Time Deposit' ? 'Deposito Berjangka (Time Deposit)' : item.guaranteeType}
                                  </span>
                                  {(item.guaranteeType === 'Bank Guarantee' || item.guaranteeType === 'Environmental Bond') && (
                                    <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-neon-amber/10 text-neon-amber border border-neon-amber/25 font-semibold">
                                      Bentuk lama — perlu penyesuaian ke deposito berjangka
                                    </span>
                                  )}
                                </div>
                              </td>
                              <td className="text-right font-bold text-neon-green font-mono tabular-nums text-sm" data-numeric="true">
                                {formatIDR(item.value)}
                              </td>
                              <td className="font-semibold text-text-hi">
                                <span>{item.issuingInstitution}</span>
                                {item.bankType && (
                                  <span className="block text-[10px] text-text-low font-normal mt-0.5">
                                    {item.bankType}
                                  </span>
                                )}
                              </td>
                              <td className="text-center text-text-mid font-mono tabular-nums">{item.issuedDate}</td>
                              <td className="text-center font-mono tabular-nums">
                                <span className={`font-bold ${isWarning ? 'text-neon-red' : 'text-text-mid'}`}>
                                  {item.dueDate}
                                </span>
                                {isExpiredActive && (
                                  <span className="block text-[10.5px] text-neon-red font-bold mt-0.5">
                                    Kedaluwarsa
                                  </span>
                                )}
                              </td>
                              <td className="text-center">
                                <StatusBadge status={guaranteeBadgeStatus} label={guaranteeBadgeLabel} size="xs" />
                              </td>
                              <td className="text-center pr-5">
                                <div className="flex items-center justify-center gap-1.5">
                                  <button
                                    id={`guarantees-edit-btn-${item.id}`}
                                    title="Edit jaminan"
                                    aria-label="Edit jaminan"
                                    onClick={() => {
                                      if (!allowEditGuarantee) return onUnauthorizedAction("Ubah Jaminan Reklamasi");
                                      startEditGuarantee(item);
                                    }}
                                    className="p-1.5 bg-neon-cyan/10 text-neon-cyan hover:bg-neon-cyan/20 border border-neon-cyan/20 rounded-lg cursor-pointer transition-colors"
                                  >
                                    <Pencil className="h-4 w-4" />
                                  </button>
                                  <button
                                    id={`guarantees-delete-btn-${item.id}`}
                                    title="Hapus jaminan"
                                    aria-label="Hapus jaminan"
                                    onClick={() => {
                                      if (!canDelete) return onUnauthorizedAction("Hapus Jaminan Reklamasi");
                                      setDeleteConfirm({
                                        id: item.id,
                                        type: 'guarantee',
                                        message: `Hapus records penjaminan ${item.guaranteeNo}?`
                                      });
                                    }}
                                    className="p-1.5 bg-neon-red/10 text-neon-red hover:bg-neon-red/20 border border-neon-red/20 rounded-lg cursor-pointer transition-colors"
                                  >
                                    <Trash2 className="h-4.5 w-4.5" />
                                  </button>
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

            {/* Bottom summary bar */}
            <div className="p-4 bg-bg-2/70 border-t border-border-subtle flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-text-mid">
              <div>
                Menampilkan <strong className="text-text-hi font-mono tabular-nums">{sortedAndFilteredGuarantees.length}</strong> dari <strong className="text-text-hi font-mono tabular-nums">{guarantees.length}</strong> dokumen · Total nilai: <strong className="text-neon-green font-mono tabular-nums">{formatIDR(filteredTotalValue)}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {activeTab === 'assessments' && (
        <div id="reclamation-assessments-panel" className="space-y-6 text-left">
          <div className="glass-panel rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h4 className="text-sm font-bold text-text-hi font-heading flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-neon-cyan" />
                Penilaian Keberhasilan Reklamasi (Persentase Tumbuh, Kerapatan, &amp; Skor Kriteria)
              </h4>
              <p className="text-xs text-text-mid mt-0.5">
                Dasar kriteria: <span className="text-text-hi font-medium">{effectiveCriteriaMaster.regulationBasis}</span>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {allowMasterEdit && (
                <button
                  type="button"
                  onClick={() => {
                    setCritBasis(effectiveCriteriaMaster.regulationBasis || 'Isi sesuai lampiran Kepmen ESDM yang berlaku setelah verifikasi');
                    setCritItems(effectiveCriteriaMaster.criteria ? effectiveCriteriaMaster.criteria.map((c) => ({ ...c })) : []);
                    setShowCriteriaEditor(!showCriteriaEditor);
                  }}
                  className="px-3.5 py-2 bg-bg-1 border border-border-neon hover:border-neon-cyan/40 text-text-hi text-xs font-semibold rounded-xl flex items-center gap-1.5 cursor-pointer"
                >
                  <Settings2 className="w-4 h-4 text-neon-cyan" />
                  {showCriteriaEditor ? 'Tutup Master Kriteria' : 'Kelola Master Kriteria'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!canEdit) return onUnauthorizedAction('Catat Penilaian Keberhasilan Reklamasi');
                  resetAssessmentForm();
                  setShowAssessmentForm(!showAssessmentForm);
                }}
                className="px-4 py-2 neon-btn-primary text-xs rounded-xl flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                {showAssessmentForm ? 'Tutup Form Penilaian' : 'Tambah Penilaian Blok'}
              </button>
            </div>
          </div>

          {effectiveCriteriaMaster.criteria.length === 0 && (
            <div className="bg-neon-amber/10 border border-neon-amber/30 p-4 rounded-2xl flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-neon-amber shrink-0 mt-0.5" />
              <div>
                <h5 className="text-xs font-bold uppercase tracking-wider text-neon-amber">
                  Master Kriteria Reklamasi Belum Diisi / Perlu Verifikasi
                </h5>
                <p className="text-xs text-text-mid mt-0.5">
                  Isi sesuai lampiran Kepmen ESDM yang berlaku setelah verifikasi. Penilaian lapangan tetap dapat dicatat (persentase tumbuh &amp; kerapatan tanaman/Ha dihitung otomatis), sedangkan skor akhir berstatus <strong className="text-text-hi">BELUM DIEVALUASI</strong> hingga bobot kriteria terverifikasi terisi.
                </p>
              </div>
            </div>
          )}

          {/* Master Kriteria Editor (Superintendent+) */}
          {showCriteriaEditor && allowMasterEdit && (
            <div className="glass-panel rounded-2xl p-5 space-y-4 border border-neon-cyan/30">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-border-subtle pb-3">
                <h5 className="text-xs font-bold uppercase tracking-wider text-neon-cyan">
                  Master Kriteria Evaluasi Keberhasilan Reklamasi (app_meta/reclamation_criteria)
                </h5>
                <button
                  type="button"
                  onClick={() =>
                    setCritItems((prev) => [
                      ...prev,
                      {
                        id: `crit-${Date.now()}-${prev.length + 1}`,
                        category: '',
                        indicator: '',
                        weightPct: null,
                        measurementMethod: '',
                        legalBasis: '',
                        verificationStatus: 'Perlu verifikasi',
                      },
                    ])
                  }
                  className="px-3 py-1.5 bg-neon-cyan/15 text-neon-cyan border border-neon-cyan/30 rounded-lg text-xs font-bold cursor-pointer"
                >
                  + Tambah Baris Kriteria
                </button>
              </div>

              <div>
                <label className="block text-[11px] text-text-mid font-bold mb-1 uppercase">Dasar Regulasi / Lampiran Kepmen ESDM *</label>
                <input
                  type="text"
                  value={critBasis}
                  onChange={(e) => setCritBasis(e.target.value)}
                  className="w-full px-3 py-2 text-xs"
                />
              </div>

              <div className="space-y-2">
                {critItems.length === 0 ? (
                  <p className="text-xs text-text-low italic">Belum ada kriteria. Klik &quot;+ Tambah Baris Kriteria&quot; untuk menambahkan kriteria penataan lahan, revegetasi, dan penyelesaian akhir sesuai lampiran Kepmen ESDM.</p>
                ) : (
                  critItems.map((crit, idx) => (
                    <div key={crit.id} className="grid grid-cols-1 md:grid-cols-12 gap-2 p-3 rounded-xl bg-bg-2/70 border border-border-subtle items-end">
                      <div className="md:col-span-3">
                        <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Kategori</label>
                        <input
                          type="text"
                          placeholder="Misal: Penataan Lahan / Revegetasi"
                          value={crit.category}
                          onChange={(e) => {
                            const next = [...critItems];
                            next[idx] = { ...crit, category: e.target.value };
                            setCritItems(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="md:col-span-4">
                        <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Indikator Keberhasilan</label>
                        <input
                          type="text"
                          placeholder="Misal: Persentase tumbuh tanaman"
                          value={crit.indicator}
                          onChange={(e) => {
                            const next = [...critItems];
                            next[idx] = { ...crit, indicator: e.target.value };
                            setCritItems(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Bobot (%)</label>
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={100}
                          placeholder="Kosong = null"
                          value={crit.weightPct === null || crit.weightPct === undefined ? '' : crit.weightPct}
                          onChange={(e) => {
                            const next = [...critItems];
                            next[idx] = {
                              ...crit,
                              weightPct: e.target.value.trim() === '' ? null : Number(e.target.value),
                            };
                            setCritItems(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Status</label>
                        <select
                          value={crit.verificationStatus}
                          onChange={(e) => {
                            const next = [...critItems];
                            next[idx] = { ...crit, verificationStatus: e.target.value as any };
                            setCritItems(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs"
                        >
                          <option value="Perlu verifikasi">Perlu verifikasi</option>
                          <option value="Terverifikasi">Terverifikasi</option>
                        </select>
                      </div>
                      <div className="md:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() => setCritItems((prev) => prev.filter((_, i) => i !== idx))}
                          className="p-1.5 text-neon-red hover:bg-neon-red/10 rounded-lg cursor-pointer"
                          title="Hapus kriteria"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="md:col-span-6">
                        <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Cara Ukur / Metode Evaluasi</label>
                        <input
                          type="text"
                          placeholder="Misal: Plot sampling acak 5% luas blok, ukur tinggi & persen tumbuh"
                          value={crit.measurementMethod || ''}
                          onChange={(e) => {
                            const next = [...critItems];
                            next[idx] = { ...crit, measurementMethod: e.target.value };
                            setCritItems(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="md:col-span-6">
                        <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Dasar Hukum / Lampiran Kriteria</label>
                        <input
                          type="text"
                          placeholder="Misal: Kepmen ESDM 1827K/2018 Lampiran VI"
                          value={crit.legalBasis || ''}
                          onChange={(e) => {
                            const next = [...critItems];
                            next[idx] = { ...crit, legalBasis: e.target.value };
                            setCritItems(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs"
                        />
                      </div>
                    </div>
                  ))
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-subtle">
                <div className="text-xs text-text-mid font-mono">
                  Total bobot terisi:{' '}
                  <strong className="text-neon-cyan">
                    {critItems.reduce((s, c) => s + (typeof c.weightPct === 'number' ? c.weightPct : 0), 0)}%
                  </strong>
                  {' '}(harus 100% jika seluruh bobot sudah diverifikasi)
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => { setShowCriteriaEditor(false); setCriteriaFormError(null); }}
                    className="px-3.5 py-1.5 text-xs text-text-mid hover:text-text-hi cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={isSavingCriteria}
                    onClick={async () => {
                      if (!allowMasterEdit) return onUnauthorizedAction("Simpan Master Kriteria Reklamasi");
                      setCriteriaFormError(null);
                      if (!critBasis.trim() || critBasis.trim().length < 3) {
                        const msg = 'Dasar regulasi minimal 3 karakter.';
                        setCriteriaFormError(msg);
                        triggerToast(msg, 'error');
                        return;
                      }
                      const invalidRow = critItems.find((c) => !c.category.trim() || !c.indicator.trim());
                      if (invalidRow) {
                        const msg = 'Kategori dan indikator pada setiap baris kriteria wajib diisi.';
                        setCriteriaFormError(msg);
                        triggerToast(msg, 'error');
                        return;
                      }
                      const invalidWeight = critItems.find((c) => c.weightPct !== null && c.weightPct !== undefined && (!Number.isFinite(c.weightPct) || c.weightPct < 0 || c.weightPct > 100));
                      if (invalidWeight) {
                        const msg = 'Bobot setiap kriteria harus berada di antara 0 dan 100%.';
                        setCriteriaFormError(msg);
                        triggerToast(msg, 'error');
                        return;
                      }
                      try {
                        setIsSavingCriteria(true);
                        await reclamationCriteriaService.save({
                          regulationBasis: critBasis.trim(),
                          criteria: critItems.map((c) => ({
                            ...c,
                            category: c.category.trim(),
                            indicator: c.indicator.trim(),
                            measurementMethod: c.measurementMethod?.trim() || undefined,
                            legalBasis: c.legalBasis?.trim() || undefined,
                          })),
                        });
                        triggerToast('Master kriteria reklamasi disimpan.', 'success');
                        setShowCriteriaEditor(false);
                        setCriteriaFormError(null);
                      } catch (err) {
                        setCriteriaFormError(err instanceof Error ? err.message : 'Gagal menyimpan master kriteria reklamasi.');
                        handleGlobalError(err, 'Simpan Master Kriteria Reklamasi');
                      } finally {
                        setIsSavingCriteria(false);
                      }
                    }}
                    className="px-4 py-1.5 neon-btn-primary text-xs rounded-xl cursor-pointer"
                  >
                    {isSavingCriteria ? 'Menyimpan...' : 'Simpan Master Kriteria'}
                  </button>
                </div>
              </div>
              {criteriaFormError && (
                <div className="p-3 rounded-xl bg-neon-red/15 border border-neon-red/35 text-xs text-neon-red font-medium">
                  {criteriaFormError}
                </div>
              )}
            </div>
          )}

          {/* Form Penilaian Keberhasilan Blok */}
          {showAssessmentForm && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!canEdit) return onUnauthorizedAction('Simpan Penilaian Reklamasi');
                if (isSavingAssessment) return;
                setAssessmentFormError(null);
                const failAssess = (msg: string) => {
                  setAssessmentFormError(msg);
                  triggerToast(msg, 'error');
                };
                const areaNum = Number(aAreaHa);
                const plantedNum = Number(aPlantedCount);
                const aliveNum = Number(aAliveCount);
                if (!aBlockName.trim() || aBlockName.trim().length < 2) {
                  failAssess('Nama blok reklamasi wajib diisi minimal 2 karakter.');
                  return;
                }
                if (!/^\d{4}-\d{2}-\d{2}$/.test(aDate)) {
                  failAssess('Format tanggal penilaian harus YYYY-MM-DD.');
                  return;
                }
                if (!aAssessor.trim() || aAssessor.trim().length < 2) {
                  failAssess('Nama penilai / surveyor wajib diisi minimal 2 karakter.');
                  return;
                }
                if (aAreaHa.trim() === '' || !Number.isFinite(areaNum) || areaNum <= 0) {
                  failAssess('Luas blok (Ha) harus lebih dari 0.');
                  return;
                }
                if (aPlantedCount.trim() === '' || !Number.isInteger(plantedNum) || plantedNum < 0 || aAliveCount.trim() === '' || !Number.isInteger(aliveNum) || aliveNum < 0) {
                  failAssess('Jumlah tanaman ditanam dan hidup harus bilangan bulat non-negatif.');
                  return;
                }
                const calc = calculateReclamationMetrics({
                  areaHa: areaNum,
                  plantedCount: Math.round(plantedNum),
                  aliveCount: Math.round(aliveNum),
                  criteriaScores: aCriteriaScores,
                });
                const trimmedEvidenceUrl = aEvidenceUrl.trim();
                if (trimmedEvidenceUrl && !/^https?:\/\//i.test(trimmedEvidenceUrl)) {
                  failAssess('URL lampiran bukti harus diawali http:// atau https://.');
                  return;
                }
                const payload: Omit<ReclamationAssessment, 'id'> = {
                  planId: aPlanId.trim() || null,
                  blockName: aBlockName.trim(),
                  assessmentDate: aDate,
                  assessor: aAssessor.trim(),
                  areaHa: areaNum,
                  plantedCount: Math.round(plantedNum),
                  aliveCount: Math.round(aliveNum),
                  survivalPct: calc.survivalPct,
                  densityPerHa: calc.densityPerHa,
                  criteriaScores: aCriteriaScores,
                  totalWeightedScore: calc.totalWeightedScore,
                  evaluationStatus: calc.evaluationStatus,
                  status: aStatus,
                  evidenceUrl: trimmedEvidenceUrl || null,
                  notes: aNotes.trim() || null,
                };
                try {
                  setIsSavingAssessment(true);
                  if (editingAssessmentId) {
                    await reclamationAssessmentService.update(editingAssessmentId, payload);
                    triggerToast('Penilaian blok reklamasi diperbarui.', 'success');
                  } else {
                    await reclamationAssessmentService.add(payload);
                    triggerToast('Penilaian blok reklamasi dicatat.', 'success');
                  }
                  resetAssessmentForm();
                  setShowAssessmentForm(false);
                } catch (err) {
                  setAssessmentFormError(err instanceof Error ? err.message : 'Gagal menyimpan penilaian reklamasi.');
                  handleGlobalError(err, 'Simpan Penilaian Reklamasi');
                } finally {
                  setIsSavingAssessment(false);
                }
              }}
              className="glass-panel rounded-2xl p-5 space-y-4"
            >
              <h5 className="text-xs font-bold uppercase tracking-wider text-neon-cyan border-b border-border-subtle pb-2">
                {editingAssessmentId ? 'Edit Penilaian Keberhasilan Reklamasi' : 'Catat Penilaian Keberhasilan Reklamasi Baru'}
              </h5>
              {assessmentFormError && (
                <div className="p-3 rounded-xl bg-neon-red/15 border border-neon-red/35 text-xs text-neon-red font-medium">
                  {assessmentFormError}
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Tautkan Rencana (Opsional)</label>
                  <select
                    value={aPlanId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAPlanId(val);
                      const plan = plans.find((p) => p.id === val);
                      if (plan) {
                        setABlockName(plan.areaName);
                        setAAreaHa(String(plan.realizedSizeHa ?? plan.sizeHa));
                      }
                    }}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="">-- Input Manual / Tanpa Rencana --</option>
                    {plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.areaName} ({p.targetYear})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Nama Blok Reklamasi *</label>
                  <input type="text" required value={aBlockName} onChange={(e) => setABlockName(e.target.value)} placeholder="Blok Disposal Timur..." className="w-full px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Tanggal Penilaian *</label>
                  <input type="date" required value={aDate} onChange={(e) => setADate(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Penilai / Surveyor *</label>
                  <input type="text" required value={aAssessor} onChange={(e) => setAAssessor(e.target.value)} placeholder="Nama petugas penilai..." className="w-full px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Luas Blok Dinilai (Ha) *</label>
                  <input type="number" step="0.01" min={0.01} required value={aAreaHa} onChange={(e) => setAAreaHa(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Jumlah Bibit Ditanam *</label>
                  <input type="number" min={0} required value={aPlantedCount} onChange={(e) => setAPlantedCount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Jumlah Tanaman Hidup *</label>
                  <input type="number" min={0} required value={aAliveCount} onChange={(e) => setAAliveCount(e.target.value)} className="w-full px-3 py-2 text-xs font-mono" />
                </div>
                <div className="p-2.5 rounded-xl bg-bg-2/70 border border-border-neon flex flex-col justify-center">
                  <span className="text-[10px] text-text-low font-bold uppercase">Pratinjau Otomatis</span>
                  <div className="text-xs font-mono mt-0.5">
                    Tumbuh: <strong className="text-neon-green">{liveAssessmentMetrics.survivalPct !== null ? `${liveAssessmentMetrics.survivalPct}%` : 'Belum dihitung'}</strong> · Kerapatan: <strong className="text-neon-cyan">{liveAssessmentMetrics.densityPerHa !== null ? `${liveAssessmentMetrics.densityPerHa}/Ha` : '-'}</strong>
                  </div>
                </div>
              </div>

              {aCriteriaScores.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-border-subtle">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-text-hi">
                    Penilaian per Kriteria Master
                  </div>
                  {aCriteriaScores.map((cs, idx) => (
                    <div key={cs.criterionId} className="grid grid-cols-1 md:grid-cols-12 gap-2 items-center p-2.5 rounded-xl bg-bg-2/50 border border-border-subtle">
                      <div className="md:col-span-6 text-xs font-medium text-text-hi">{cs.label}</div>
                      <div className="md:col-span-3 text-xs font-mono text-text-mid">
                        Bobot Master: <strong>{cs.weightPct !== null ? `${cs.weightPct}%` : 'null (Perlu verifikasi)'}</strong>
                      </div>
                      <div className="md:col-span-3">
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          max={100}
                          placeholder="Skor capaian (0–100)"
                          value={cs.scorePct === null || cs.scorePct === undefined ? '' : cs.scorePct}
                          onChange={(e) => {
                            const next = [...aCriteriaScores];
                            next[idx] = {
                              ...cs,
                              scorePct: e.target.value.trim() === '' ? null : Number(e.target.value),
                            };
                            setACriteriaScores(next);
                          }}
                          className="w-full px-2.5 py-1.5 text-xs font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Status Dokumen Penilaian</label>
                  <select
                    value={aStatus}
                    onChange={(e) => setAStatus(e.target.value as 'Draft' | 'Final')}
                    className="w-full px-3 py-2 text-xs"
                  >
                    <option value="Draft">Draft</option>
                    <option value="Final">Final</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Lampiran Bukti (URL)</label>
                  <input
                    type="url"
                    value={aEvidenceUrl}
                    onChange={(e) => setAEvidenceUrl(e.target.value)}
                    placeholder="https://... (BA survei / foto udara)"
                    className="w-full px-3 py-2 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-text-low font-bold mb-1 uppercase">Catatan Lapangan</label>
                  <input type="text" value={aNotes} onChange={(e) => setANotes(e.target.value)} placeholder="Catatan kondisi erosi, LCC, sulaman..." className="w-full px-3 py-2 text-xs" />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border-subtle">
                <div className="text-xs">
                  Status Evaluasi:{' '}
                  <strong className={liveAssessmentMetrics.evaluationStatus === 'DINILAI' ? 'text-neon-green' : 'text-neon-amber'}>
                    {liveAssessmentMetrics.evaluationStatus}
                  </strong>
                  {liveAssessmentMetrics.totalWeightedScore !== null && (
                    <span className="ml-2 font-mono text-neon-cyan font-bold">
                      (Skor Tertimbang: {liveAssessmentMetrics.totalWeightedScore}%)
                    </span>
                  )}
                  {liveAssessmentMetrics.reason && (
                    <span className="ml-2 text-text-low">— {liveAssessmentMetrics.reason}</span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => { setShowAssessmentForm(false); resetAssessmentForm(); }} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer">
                    Batal
                  </button>
                  <button type="submit" disabled={isSavingAssessment} className="px-5 py-2 neon-btn-primary text-xs rounded-xl cursor-pointer">
                    {isSavingAssessment ? 'Menyimpan...' : editingAssessmentId ? 'Update Penilaian' : 'Simpan Penilaian'}
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Tabel Penilaian Keberhasilan */}
          <div className="glass-panel rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="neon-table">
                <thead>
                  <tr>
                    <th className="pl-5">Tanggal &amp; Blok</th>
                    <th>Penilai</th>
                    <th className="text-center">Luas (Ha)</th>
                    <th className="text-center">Ditanam / Hidup</th>
                    <th className="text-center">% Tumbuh</th>
                    <th className="text-center">Kerapatan / Ha</th>
                    <th className="text-center">Skor Tertimbang</th>
                    <th className="text-center">Status</th>
                    <th className="text-center pr-5">Aksi</th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {reclamationAssessments.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="p-4">
                        <EmptyState
                          icon={ClipboardCheck}
                          title="Belum ada catatan penilaian keberhasilan reklamasi"
                          description="Catat hasil survei lapangan (luas blok, jumlah bibit ditanam, tanaman hidup, dan skor kriteria)."
                        />
                      </td>
                    </tr>
                  ) : (
                    reclamationAssessments.map((item) => (
                      <tr key={item.id}>
                        <td className="pl-5">
                          <div className="font-bold text-text-hi">{item.blockName}</div>
                          <div className="text-[10px] font-mono text-text-low">{item.assessmentDate}</div>
                        </td>
                        <td className="text-text-hi">{item.assessor}</td>
                        <td className="text-center font-mono tabular-nums">{item.areaHa.toFixed(2)} Ha</td>
                        <td className="text-center font-mono tabular-nums">
                          {item.plantedCount.toLocaleString('id-ID')} / <strong className="text-neon-green">{item.aliveCount.toLocaleString('id-ID')}</strong>
                        </td>
                        <td className="text-center font-mono font-bold text-neon-green tabular-nums">
                          {item.survivalPct !== null ? `${item.survivalPct.toFixed(1)}%` : 'Belum dihitung'}
                        </td>
                        <td className="text-center font-mono font-bold text-neon-cyan tabular-nums">
                          {item.densityPerHa !== null ? `${item.densityPerHa.toLocaleString('id-ID')}/Ha` : '-'}
                        </td>
                        <td className="text-center font-mono font-bold tabular-nums">
                          {item.totalWeightedScore !== null ? (
                            <span className="text-neon-green">{item.totalWeightedScore.toFixed(1)}%</span>
                          ) : (
                            <span className="text-text-low italic">BELUM DIEVALUASI</span>
                          )}
                        </td>
                        <td className="text-center">
                          <div className="flex flex-col items-center gap-1">
                            <StatusBadge
                              status={item.evaluationStatus === 'DINILAI' ? 'Memenuhi' : 'Perlu Verifikasi'}
                              label={item.evaluationStatus}
                            />
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded border ${
                                item.status === 'Final'
                                  ? 'bg-neon-cyan/10 text-neon-cyan border-neon-cyan/30'
                                  : 'bg-bg-2 text-text-low border-border-subtle'
                              }`}
                            >
                              {item.status || 'Draft'}
                            </span>
                            {item.evidenceUrl && /^https?:\/\//i.test(item.evidenceUrl) && (
                              <a
                                href={item.evidenceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] text-neon-cyan hover:underline font-mono"
                              >
                                Bukti ↗
                              </a>
                            )}
                          </div>
                        </td>
                        <td className="text-center pr-5">
                          <div className="flex items-center justify-center gap-1">
                            {canEdit && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!canEdit) return onUnauthorizedAction('Ubah Penilaian Reklamasi');
                                  setAssessmentFormError(null);
                                  setEditingAssessmentId(item.id);
                                  setAPlanId(item.planId || '');
                                  setABlockName(item.blockName);
                                  setADate(item.assessmentDate);
                                  setAAssessor(item.assessor);
                                  setAAreaHa(String(item.areaHa));
                                  setAPlantedCount(String(item.plantedCount));
                                  setAAliveCount(String(item.aliveCount));
                                  setACriteriaScores(
                                    item.criteriaScores.length > 0
                                      ? item.criteriaScores
                                      : buildInitialScoresFromMaster()
                                  );
                                  setAStatus(item.status || 'Draft');
                                  setAEvidenceUrl(item.evidenceUrl || '');
                                  setANotes(item.notes || '');
                                  setShowAssessmentForm(true);
                                }}
                                className="p-1.5 text-neon-cyan hover:bg-neon-cyan/10 rounded-lg cursor-pointer"
                                title="Edit Penilaian"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteAssessmentTarget(item)}
                                className="p-1.5 text-neon-red hover:bg-neon-red/10 rounded-lg cursor-pointer"
                                title="Hapus Penilaian"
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

          {deleteAssessmentTarget && (
            <ModalPortal>
              <div className="fixed inset-0 bg-bg-0/75 backdrop-blur-md flex items-center justify-center p-4 z-50">
                <div className="glass-panel rounded-2xl p-6 max-w-sm w-full space-y-4">
                  <h4 className="text-sm font-bold text-text-hi">Hapus Penilaian {deleteAssessmentTarget.blockName}?</h4>
                  <p className="text-xs text-text-mid">Data penilaian tanggal {deleteAssessmentTarget.assessmentDate} akan dihapus.</p>
                  <div className="flex justify-end gap-2">
                    <button type="button" disabled={isSavingAssessment} onClick={() => setDeleteAssessmentTarget(null)} className="px-4 py-2 text-xs text-text-mid hover:text-text-hi cursor-pointer disabled:opacity-50">Batal</button>
                    <button
                      type="button"
                      disabled={isSavingAssessment}
                      onClick={async () => {
                        if (isSavingAssessment) return;
                        try {
                          setIsSavingAssessment(true);
                          await reclamationAssessmentService.delete(deleteAssessmentTarget.id);
                          setDeleteAssessmentTarget(null);
                          triggerToast('Penilaian reklamasi dihapus.', 'success');
                        } catch (err) {
                          handleGlobalError(err, 'Hapus Penilaian Reklamasi');
                          setDeleteAssessmentTarget(null);
                        } finally {
                          setIsSavingAssessment(false);
                        }
                      }}
                      className="px-4 py-2 neon-btn-danger text-xs rounded-xl cursor-pointer disabled:opacity-50"
                    >
                      {isSavingAssessment ? 'Menghapus...' : 'Ya, Hapus'}
                    </button>
                  </div>
                </div>
              </div>
            </ModalPortal>
          )}
        </div>
      )}

      {nurseryHistoryId && (
        <ModalPortal>
          <div className="fixed inset-0 bg-bg-0/75 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
            <div className="glass-panel rounded-3xl p-6 max-w-5xl w-full text-text-mid text-left max-h-[85vh] flex flex-col">
              <div className="flex justify-between items-center mb-4 border-b border-border-subtle pb-4">
                <h3 className="text-base font-bold text-text-hi flex items-center gap-2">
                  <Activity size={18} className="text-neon-cyan" />
                  Riwayat Transaksi: {nursery.find(n => n.id === nurseryHistoryId)?.plantType}
                </h3>
                <button onClick={() => setNurseryHistoryId(null)} className="text-text-mid hover:text-text-hi p-1.5 bg-bg-2 border border-border-subtle rounded-full cursor-pointer">
                  <Plus size={18} className="rotate-45" />
                </button>
              </div>
              <div className="flex-1 overflow-x-auto overflow-y-auto">
                <table className="neon-table min-w-[800px]">
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th>No. Transaksi</th>
                      <th>Tanggal</th>
                      <th>Jenis Transaksi</th>
                      <th className="text-center">Masuk</th>
                      <th className="text-center">Keluar</th>
                      <th>Batch</th>
                      <th>Lokasi / Kapling</th>
                      <th>PIC</th>
                      <th>Keterangan</th>
                    </tr>
                  </thead>
                  <tbody className="text-xs">
                    {(() => {
                      const itemIn = nursery.find(n => n.id === nurseryHistoryId);
                      const outs = nurseryStockOut.filter(o => o.jenisBibitId === nurseryHistoryId);
                      const history = [];
                      if (itemIn) {
                        history.push({
                          no: '-',
                          date: itemIn.dateIn,
                          type: 'Penerimaan Awal',
                          masuk: itemIn.quantity,
                          keluar: 0,
                          batch: itemIn.batchCode || '-',
                          lokasi: itemIn.location,
                          pic: itemIn.source,
                          notes: 'Penerimaan bibit dari ' + itemIn.source
                        });
                      }
                      outs.forEach(o => {
                        history.push({
                          no: o.nomorTransaksi || '-',
                          date: o.tanggal,
                          type: o.jenisTransaksi || 'Penanaman',
                          masuk: 0,
                          keluar: o.jumlahKeluar,
                          batch: o.batchCode || (itemIn?.batchCode || '-'),
                          lokasi: (o.kapling && o.kapling !== 'lainnya' ? `${plans.find(p => p.id === o.kapling)?.areaName || o.kapling} / ` : '') + `${o.blok} / ${o.pit}`,
                          pic: o.penanggungJawab,
                          notes: o.keterangan || o.tujuan || '-'
                        });
                      });
                      history.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

                      if (history.length === 0) {
                        return (
                          <tr>
                            <td colSpan={9} className="p-4">
                              <EmptyState icon={Activity} title="Belum ada histori transaksi" description="Riwayat masuk/keluar bibit untuk jenis ini masih kosong." />
                            </td>
                          </tr>
                        );
                      }

                      return history.map((h, i) => (
                        <tr key={i}>
                          <td className="font-mono text-[10px] text-text-low">{h.no}</td>
                          <td className="font-mono tabular-nums text-text-mid">{h.date}</td>
                          <td className="font-bold text-text-hi">{h.type}</td>
                          <td className="text-center font-bold text-neon-green font-mono tabular-nums">
                            {h.masuk > 0 ? `+${h.masuk.toLocaleString('id-ID')}` : '-'}
                          </td>
                          <td className="text-center font-bold text-neon-red font-mono tabular-nums">
                            {h.keluar > 0 ? `-${h.keluar.toLocaleString('id-ID')}` : '-'}
                          </td>
                          <td className="font-mono text-[10px] text-text-mid">{h.batch}</td>
                          <td className="text-[11px] text-text-mid">{h.lokasi}</td>
                          <td className="text-text-hi">{h.pic}</td>
                          <td className="text-[11px] text-text-low max-w-[150px] truncate" title={h.notes}>{h.notes}</td>
                        </tr>
                      ));
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {deleteConfirm && (
        <ModalPortal>
          <div id="delete-confirm-modal-rec" className="fixed inset-0 bg-bg-0/75 backdrop-blur-md flex items-center justify-center p-4 z-50 animate-fade-in">
            <div className="glass-panel rounded-3xl p-6 max-w-sm w-full text-text-mid text-left">
              <h3 className="text-sm font-bold text-text-hi flex items-center gap-2">
                <span className="p-1.5 rounded-lg bg-neon-red/15 text-neon-red border border-neon-red/30">
                  <Trash2 size={16} />
                </span>
                Konfirmasi Tindakan
              </h3>
              <p className="text-xs text-text-mid mt-3 leading-relaxed">
                {deleteConfirm.message}
              </p>
              <div className="flex justify-end gap-2 mt-5">
                <button
                  disabled={isProcessing}
                  onClick={() => setDeleteConfirm(null)}
                  className="px-3.5 py-2 rounded-xl text-xs bg-bg-2 hover:bg-bg-1 border border-border-subtle text-text-mid hover:text-text-hi font-bold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Batal
                </button>
                <button
                  disabled={isProcessing}
                  onClick={async () => {
                    const { id, type } = deleteConfirm;
                    const targetG = guarantees.find(g => g.id === id);
                    const targetP = plans.find(p => p.id === id);

                    try {
                      setIsProcessing(true);
                      if (type === 'nursery') {
                        await onDeleteNursery(id);
                      } else if (type === 'nurseryStockOut') {
                        await onDeleteNurseryStockOut(id);
                      } else if (type === 'plan') {
                        await onDeletePlan(id);
                        window.dispatchEvent(new CustomEvent('coal_monitor_toast', {
                          detail: {
                            message: `Rencana reklamasi ${targetP?.areaName ? targetP.areaName + ' ' : ''}berhasil dihapus.`.trim(),
                            type: 'success'
                          }
                        }));
                      } else if (type === 'reset-plan') {
                        await onUpdatePlan(id, {
                          realizedSizeHa: null as any,
                          realizedYear: null as any,
                          realizedPlantType: null as any,
                          realizedMethod: null as any,
                          realizedCost: null as any,
                          status: 'In Progress'
                        });
                      } else if (type === 'guarantee') {
                        await onDeleteGuarantee(id);
                        window.dispatchEvent(new CustomEvent('coal_monitor_toast', {
                          detail: {
                            message: `Data jaminan ${targetG?.guaranteeNo || ''} berhasil dihapus.`.trim(),
                            type: 'success'
                          }
                        }));
                      }
                      setDeleteConfirm(null);
                    } catch {
                      // Saat gagal: tutup modal, JANGAN memakai alert() (toast error sudah ditampilkan handleGlobalError)
                      setDeleteConfirm(null);
                    } finally {
                      setIsProcessing(false);
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs neon-btn-danger font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isProcessing ? 'Memproses...' : 'Konfirmasi'}
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
}
