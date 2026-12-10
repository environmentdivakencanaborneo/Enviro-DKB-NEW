/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { ReclamationAssessmentScore } from '../types';

export interface ReclamationMetricsInput {
  areaHa: number;
  plantedCount: number;
  aliveCount: number;
  criteriaScores?: ReclamationAssessmentScore[];
}

export interface ReclamationMetricsResult {
  survivalPct: number | null;
  densityPerHa: number | null;
  totalWeightedScore: number | null;
  evaluationStatus: 'DINILAI' | 'BELUM DIEVALUASI';
  weightSum: number;
  reason?: string;
}

/**
 * Menghitung persentase tumbuh (% survival), kerapatan tanaman/Ha, dan skor tertimbang
 * keberhasilan reklamasi secara aman tanpa angka asumsi.
 * - Jika `plantedCount <= 0` atau input tidak valid -> `survivalPct = null`
 * - Jika `areaHa <= 0` atau input tidak valid -> `densityPerHa = null`
 * - Jika kriteria kosong atau ada bobot (`weightPct`) / nilai (`scorePct`) bernilai `null`,
 *   atau total bobot <= 0 -> `totalWeightedScore = null` & `evaluationStatus = 'BELUM DIEVALUASI'`.
 */
export function calculateReclamationMetrics(
  input: ReclamationMetricsInput
): ReclamationMetricsResult {
  const areaHa = Number(input.areaHa);
  const plantedCount = Number(input.plantedCount);
  const aliveCount = Number(input.aliveCount);
  const scores = Array.isArray(input.criteriaScores) ? input.criteriaScores : [];

  const survivalPct =
    Number.isFinite(plantedCount) &&
    plantedCount > 0 &&
    Number.isFinite(aliveCount) &&
    aliveCount >= 0
      ? Math.min(100, Math.round((aliveCount / plantedCount) * 10000) / 100)
      : null;

  const densityPerHa =
    Number.isFinite(areaHa) &&
    areaHa > 0 &&
    Number.isFinite(aliveCount) &&
    aliveCount >= 0
      ? Math.round((aliveCount / areaHa) * 100) / 100
      : null;

  if (scores.length === 0) {
    return {
      survivalPct,
      densityPerHa,
      totalWeightedScore: null,
      evaluationStatus: 'BELUM DIEVALUASI',
      weightSum: 0,
      reason: 'Belum ada kriteria evaluasi yang terisi pada master kriteria reklamasi.',
    };
  }

  let weightSum = 0;
  let weightedSum = 0;

  for (const item of scores) {
    if (
      item.weightPct === null ||
      item.weightPct === undefined ||
      !Number.isFinite(item.weightPct) ||
      item.weightPct < 0
    ) {
      return {
        survivalPct,
        densityPerHa,
        totalWeightedScore: null,
        evaluationStatus: 'BELUM DIEVALUASI',
        weightSum: 0,
        reason: `Bobot kriteria "${item.label}" masih kosong (perlu verifikasi Kepmen ESDM).`,
      };
    }
    if (
      item.scorePct === null ||
      item.scorePct === undefined ||
      !Number.isFinite(item.scorePct) ||
      item.scorePct < 0
    ) {
      return {
        survivalPct,
        densityPerHa,
        totalWeightedScore: null,
        evaluationStatus: 'BELUM DIEVALUASI',
        weightSum: 0,
        reason: `Nilai capaian kriteria "${item.label}" belum diisi.`,
      };
    }
    weightSum += item.weightPct;
    weightedSum += item.scorePct * item.weightPct;
  }

  if (weightSum <= 0) {
    return {
      survivalPct,
      densityPerHa,
      totalWeightedScore: null,
      evaluationStatus: 'BELUM DIEVALUASI',
      weightSum: 0,
      reason: 'Total bobot kriteria harus lebih dari 0%.',
    };
  }

  const totalWeightedScore = Math.min(
    100,
    Math.max(0, Math.round((weightedSum / weightSum) * 100) / 100)
  );

  return {
    survivalPct,
    densityPerHa,
    totalWeightedScore,
    evaluationStatus: 'DINILAI',
    weightSum: Math.round(weightSum * 100) / 100,
  };
}
