import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { calculateGuaranteeMetrics } from '../src/utils/guaranteeMetrics';
import { calculateReclamationMetrics } from '../src/utils/reclamationAssessment';
import { canAccessModule } from '../src/services/permissionService';
import { canPerform } from '../src/services/actionPolicy';
import { validateFeatureFlagUpdate } from '../src/services/featureFlagService';
import { get12MonthsCutoffISO } from '../src/services/db/common';
import { ReclamationAssessmentSchema, ReclamationCriteriaMasterSchema } from '../src/utils/validation';
import type { ReclamationGuarantee } from '../src/types';

function isoShiftDays(days: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + days);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

describe('Tahap 4 — Jaminan, Penilaian Reklamasi, Matriks Akses Restrict-Only & Cutoff Paginasi', () => {
  it('D-04: calculateGuaranteeMetrics memisahkan Jamrek vs JamPT serta overdue vs expiringCount', () => {
    const guarantees: ReclamationGuarantee[] = [
      {
        id: 'RG-1',
        guaranteeNo: 'BG-001',
        guaranteeType: 'Bank Garansi',
        guaranteeCategory: 'Jaminan Reklamasi',
        value: 500_000_000,
        issuingInstitution: 'Bank Mandiri',
        issuedDate: '2025-01-01',
        dueDate: isoShiftDays(-10), // overdue
        status: 'Active',
      },
      {
        id: 'RG-2',
        guaranteeNo: 'DEP-002',
        guaranteeType: 'Deposito Berjangka',
        guaranteeCategory: 'Jaminan Pascatambang',
        value: 1_200_000_000,
        issuingInstitution: 'BRI',
        issuedDate: '2025-06-01',
        dueDate: isoShiftDays(30), // expiring <= 90 hari
        status: 'Active',
      },
      {
        id: 'RG-3',
        guaranteeNo: 'BG-003',
        guaranteeType: 'Bank Garansi',
        guaranteeCategory: 'Jaminan Reklamasi',
        value: 300_000_000,
        issuingInstitution: 'BNI',
        issuedDate: '2025-01-01',
        dueDate: isoShiftDays(200),
        status: 'Renewal Needed',
      },
      {
        id: 'RG-4',
        guaranteeNo: 'BG-004',
        guaranteeType: 'Bank Garansi',
        guaranteeCategory: 'Jaminan Reklamasi',
        value: 999_000_000,
        issuingInstitution: 'BNI',
        issuedDate: '2023-01-01',
        dueDate: '2024-01-01',
        status: 'Released',
      },
    ];

    const m = calculateGuaranteeMetrics(guarantees);
    assert.equal(m.reclamationTotal, 800_000_000);
    assert.equal(m.postMiningTotal, 1_200_000_000);
    assert.equal(m.totalActiveValue, 2_000_000_000);
    assert.equal(m.activeCount, 2);
    assert.equal(m.renewalCount, 1);
    assert.equal(m.overdueCount, 1);
    assert.equal(m.expiringCount, 1);
    assert.equal(m.totalActiveAndRenewalCount, 3);
  });

  it('D-05: calculateReclamationMetrics aman dari pembagian nol dan menolak bobot null/kosong', () => {
    const zeroSafe = calculateReclamationMetrics({
      areaHa: 0,
      plantedCount: 0,
      aliveCount: 0,
      criteriaScores: [],
    });
    assert.equal(zeroSafe.survivalPct, null);
    assert.equal(zeroSafe.densityPerHa, null);
    assert.equal(zeroSafe.totalWeightedScore, null);
    assert.equal(zeroSafe.evaluationStatus, 'BELUM DIEVALUASI');

    const nullWeight = calculateReclamationMetrics({
      areaHa: 4,
      plantedCount: 1000,
      aliveCount: 850,
      criteriaScores: [
        { criterionId: 'c1', label: 'Penataan Lahan', scorePct: 90, weightPct: null },
      ],
    });
    assert.equal(nullWeight.survivalPct, 85);
    assert.equal(nullWeight.densityPerHa, 212.5);
    assert.equal(nullWeight.totalWeightedScore, null);
    assert.equal(nullWeight.evaluationStatus, 'BELUM DIEVALUASI');

    const valid = calculateReclamationMetrics({
      areaHa: 2,
      plantedCount: 1000,
      aliveCount: 900,
      criteriaScores: [
        { criterionId: 'c1', label: 'Penataan Lahan', scorePct: 80, weightPct: 40 },
        { criterionId: 'c2', label: 'Revegetasi', scorePct: 95, weightPct: 60 },
      ],
    });
    assert.equal(valid.survivalPct, 90);
    assert.equal(valid.densityPerHa, 450);
    assert.equal(valid.weightSum, 100);
    assert.equal(valid.totalWeightedScore, 89);
    assert.equal(valid.evaluationStatus, 'DINILAI');
  });

  it('T-01: canAccessModule menormalisasi approval -> registration_approval & hanya mempersempit (restrict-only)', () => {
    const operatorProfile = { role: 'Operator', status: 'Active', isApproved: true };
    const viewerProfile = { role: 'Viewer', status: 'Active', isApproved: true };
    const managerProfile = { role: 'Environment Manager', status: 'Active', isApproved: true };

    // Matriks tidak boleh menaikkan hak Viewer/Operator ke modul Admin/Manager meskipun diset true
    const maliciousElevateMatrix = {
      Viewer: {
        role_management: true,
        backup_restore: true,
        costs: true,
        monitoring: false,
      },
      Operator: {
        approval: true,
        registration_approval: true,
        user_management: true,
        waste: false,
      },
    };

    assert.equal(canAccessModule(viewerProfile, 'role_management', maliciousElevateMatrix), false);
    assert.equal(canAccessModule(viewerProfile, 'backup_restore', maliciousElevateMatrix), false);
    assert.equal(canAccessModule(viewerProfile, 'costs', maliciousElevateMatrix), false);
    assert.equal(canAccessModule(viewerProfile, 'monitoring', maliciousElevateMatrix), false);

    assert.equal(canAccessModule(operatorProfile, 'approval', maliciousElevateMatrix), false);
    assert.equal(canAccessModule(operatorProfile, 'registration_approval', maliciousElevateMatrix), false);
    assert.equal(canAccessModule(operatorProfile, 'user_management', maliciousElevateMatrix), false);
    assert.equal(canAccessModule(operatorProfile, 'waste', maliciousElevateMatrix), false);
    assert.equal(canAccessModule(operatorProfile, 'monitoring', maliciousElevateMatrix), true);

    assert.equal(canAccessModule(managerProfile, 'approval', maliciousElevateMatrix), true);
  });

  it('S-01: get12MonthsCutoffISO menghitung tanggal potong tepat 12 bulan ke belakang', () => {
    assert.equal(get12MonthsCutoffISO(new Date(2026, 3, 15)), '2025-04-15');
    assert.equal(get12MonthsCutoffISO(new Date(2026, 0, 5)), '2025-01-05');
  });

  it('D-05: Skema Zod master kriteria & penilaian reklamasi mendukung measurementMethod, legalBasis, status (Draft/Final), dan evidenceUrl', () => {
    const critParsed = ReclamationCriteriaMasterSchema.safeParse({
      regulationBasis: 'Kepmen ESDM 1827K/2018 Lampiran VI',
      criteria: [
        {
          id: 'c1',
          category: 'Penataan Lahan',
          indicator: 'Luas penataan permukaan',
          weightPct: 40,
          measurementMethod: 'Pengukuran poligon GPS/Drone RTK',
          legalBasis: 'Kepmen ESDM 1827K/2018',
          verificationStatus: 'Terverifikasi',
        },
      ],
    });
    assert.equal(critParsed.success, true);

    const assessValid = ReclamationAssessmentSchema.safeParse({
      id: 'RA-1',
      planId: 'RP-1',
      blockName: 'Blok Disposal Timur',
      assessmentDate: '2026-04-10',
      assessor: 'Andi',
      areaHa: 5,
      plantedCount: 2500,
      aliveCount: 2250,
      survivalPct: 90,
      densityPerHa: 450,
      criteriaScores: [
        { criterionId: 'c1', label: 'Penataan Lahan', scorePct: 92, weightPct: 40 },
      ],
      totalWeightedScore: null,
      evaluationStatus: 'BELUM DIEVALUASI',
      status: 'Final',
      evidenceUrl: 'https://drive.google.com/file/d/contoh',
    });
    assert.equal(assessValid.success, true);

    const assessBadUrl = ReclamationAssessmentSchema.safeParse({
      id: 'RA-2',
      blockName: 'Blok Selatan',
      assessmentDate: '2026-04-10',
      assessor: 'Budi',
      areaHa: 2,
      plantedCount: 1000,
      aliveCount: 800,
      survivalPct: 80,
      densityPerHa: 400,
      criteriaScores: [],
      totalWeightedScore: null,
      evaluationStatus: 'BELUM DIEVALUASI',
      status: 'Draft',
      evidenceUrl: 'javascript:alert(1)',
    });
    assert.equal(assessBadUrl.success, false);
  });

  it('P0-4 & Locked Invariant: Admin selalu superuser di canAccessModule & feature flag serverEvaluation/serverEvidence wajib App Check aktif', () => {
    const adminProfile = { role: 'Admin', status: 'Active', isApproved: true };
    const restrictiveMatrix = {
      Admin: {
        dashboard: false,
        monitoring: false,
        waste: false,
        backup_restore: false,
        role_management: false,
      },
    };
    assert.equal(canAccessModule(adminProfile, 'dashboard', restrictiveMatrix), true);
    assert.equal(canAccessModule(adminProfile, 'monitoring', restrictiveMatrix), true);
    assert.equal(canAccessModule(adminProfile, 'waste', restrictiveMatrix), true);
    assert.equal(canAccessModule(adminProfile, 'backup_restore', restrictiveMatrix), true);
    assert.equal(canAccessModule(adminProfile, 'role_management', restrictiveMatrix), true);

    assert.throws(
      () => validateFeatureFlagUpdate({ serverEvaluation: true, serverEvidence: false, roleClaims: false }, false),
      /App Check/i
    );
    assert.throws(
      () => validateFeatureFlagUpdate({ serverEvaluation: false, serverEvidence: true, roleClaims: false }, false),
      /App Check/i
    );
    assert.doesNotThrow(
      () => validateFeatureFlagUpdate({ serverEvaluation: false, serverEvidence: false, roleClaims: true }, false)
    );
    assert.doesNotThrow(
      () => validateFeatureFlagUpdate({ serverEvaluation: true, serverEvidence: true, roleClaims: true }, true)
    );
  });

  it('P1-3: actionPolicy canPerform sinkron dengan Firestore Rules & menjamin superuser Admin', () => {
    const operator = { role: 'Operator', status: 'Active', isApproved: true };
    const foreman = { role: 'Foreman', status: 'Active', isApproved: true };
    const supt = { role: 'Environment Superintendent', status: 'Active', isApproved: true };
    const admin = { role: 'Admin', status: 'Active', isApproved: true };
    const pendingAdmin = { role: 'Admin', status: 'Pending', isApproved: false };

    assert.equal(canPerform(pendingAdmin, 'costs', 'create'), false);
    assert.equal(canPerform(operator, 'wastewater', 'create'), true);
    assert.equal(canPerform(operator, 'wastewater', 'delete'), false);
    assert.equal(canPerform(supt, 'wastewater', 'delete'), true);
    assert.equal(canPerform(operator, 'costs', 'create'), false);
    assert.equal(canPerform(supt, 'costs', 'create'), true);
    assert.equal(canPerform(supt, 'costs', 'delete'), false);
    assert.equal(canPerform(admin, 'costs', 'delete'), true);
    assert.equal(canPerform(foreman, 'evidence_reports', 'update'), true);
    assert.equal(canPerform(admin, 'evidence_reports', 'delete'), false);
    assert.equal(canPerform(admin, 'audit_logs', 'delete'), false);
  });
});
