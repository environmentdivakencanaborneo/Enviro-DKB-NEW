/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  GhgActivityCategory,
  GhgActivityData,
  GhgEmissionFactorData,
  GhgGwpSetEntry,
  GhgGwpSetsMaster,
} from '../types';

export function normalizeGhgUnit(unit?: string | null): string {
  if (!unit) return '';
  const clean = unit.trim().toLowerCase();
  if (clean === 'l' || clean === 'ltr' || clean === 'liter') return 'liter';
  if (clean === 'kwh') return 'kwh';
  if (clean === 'mwh') return 'mwh';
  if (clean === 'kg' || clean === 'kilogram') return 'kg';
  if (clean === 'ton' || clean === 't' || clean === 'metrik ton') return 'ton';
  if (clean === 'ha' || clean === 'hektar' || clean === 'hektare') return 'ha';
  if (clean === 'm3' || clean === 'm³') return 'm3';
  return clean;
}

/**
 * Faktor konversi metrik deterministik antara satuan aktivitas dan satuan faktor.
 * Hanya mengonversi pasangan eksak dalam dimensi yang sama (energi listrik, massa).
 * Pasangan lintas dimensi atau tidak dikenal mengembalikan null.
 */
export function getSafeGhgUnitFactor(
  activityUnit?: string | null,
  factorUnit?: string | null
): number | null {
  const from = normalizeGhgUnit(activityUnit);
  const to = normalizeGhgUnit(factorUnit);
  if (!from || !to) return null;
  if (from === to) return 1;
  if (from === 'mwh' && to === 'kwh') return 1000;
  if (from === 'kwh' && to === 'mwh') return 0.001;
  if (from === 'ton' && to === 'kg') return 1000;
  if (from === 'kg' && to === 'ton') return 0.001;
  return null;
}

export interface CompatibleFactorsResult {
  compatible: GhgEmissionFactorData[];
  excludedWrongCategory: number;
  excludedWrongUnit: number;
  excludedFutureYear: number;
}

/**
 * Menyaring master faktor emisi yang sah untuk aktivitas tertentu:
 * - Kategori aktivitas harus sama.
 * - Satuan harus cocok atau dapat dikonversi secara deterministik (kWh<->MWh, kg<->ton).
 * - Tahun berlaku faktor (effectiveYear) <= tahun pelaporan aktivitas.
 */
export function filterCompatibleGhgFactors(
  factors: GhgEmissionFactorData[],
  category: GhgActivityCategory,
  unit: string,
  reportingYear: number
): CompatibleFactorsResult {
  const normTargetUnit = normalizeGhgUnit(unit);
  let excludedWrongCategory = 0;
  let excludedWrongUnit = 0;
  let excludedFutureYear = 0;

  const compatible = factors
    .filter((f) => {
      if (f.activityCategory !== category) {
        excludedWrongCategory++;
        return false;
      }
      if (normTargetUnit && getSafeGhgUnitFactor(normTargetUnit, f.unit) === null) {
        excludedWrongUnit++;
        return false;
      }
      if (typeof f.effectiveYear === 'number' && f.effectiveYear > reportingYear) {
        excludedFutureYear++;
        return false;
      }
      return true;
    })
    .sort((a, b) => (b.effectiveYear || 0) - (a.effectiveYear || 0));

  return {
    compatible,
    excludedWrongCategory,
    excludedWrongUnit,
    excludedFutureYear,
  };
}

export interface GhgCalculationOutput {
  emissionsTco2e: number | null;
  calculationStatus: 'TERHITUNG' | 'BELUM TERHITUNG' | 'PERLU VERIFIKASI';
  calculationNote: string;
  factorId?: string;
  factorNameSnapshot?: string;
  factorValueSnapshot: number | null;
  referenceSourceSnapshot?: string;
  gasScopeSnapshot?: string;
  categorySnapshot?: string;
  unitSnapshot?: string;
  effectiveYearSnapshot?: number | null;
  gwpSnapshot?: string;
  gwpSetSnapshot?: Record<string, any> | null;
  co2Kg?: number | null;
  ch4Kg?: number | null;
  n2oKg?: number | null;
  co2eFromCo2T?: number | null;
  co2eFromCh4T?: number | null;
  co2eFromN2oT?: number | null;
  verificationStatusSnapshot?: 'Terverifikasi' | 'PERLU VERIFIKASI';
}

function round6(n: number): number {
  return Math.round((n + Number.EPSILON) * 1_000_000) / 1_000_000;
}

function resolveGwpEntries(gwpSets?: GhgGwpSetsMaster | GhgGwpSetEntry[] | null): GhgGwpSetEntry[] {
  if (!gwpSets) return [];
  if (Array.isArray(gwpSets)) return gwpSets;
  return Array.isArray(gwpSets.sets) ? gwpSets.sets : [];
}

export function calculateGhgActivityEmission(params: {
  quantity: unknown;
  unit: string;
  activityCategory: GhgActivityCategory;
  reportingYear: number;
  factor?: GhgEmissionFactorData | null;
  gwpSets?: GhgGwpSetsMaster | GhgGwpSetEntry[] | null;
}): GhgCalculationOutput {
  const { quantity, unit, activityCategory, reportingYear, factor, gwpSets } = params;

  if (typeof quantity !== 'number' || !Number.isFinite(quantity) || quantity < 0) {
    return {
      emissionsTco2e: null,
      calculationStatus: 'BELUM TERHITUNG',
      calculationNote: 'Jumlah aktivitas kosong atau tidak valid.',
      factorValueSnapshot: null,
    };
  }

  if (!factor) {
    return {
      emissionsTco2e: null,
      calculationStatus: 'BELUM TERHITUNG',
      calculationNote: 'Faktor emisi belum dipilih; emisi bertanda BELUM TERHITUNG (bukan nol).',
      factorValueSnapshot: null,
    };
  }

  if (factor.activityCategory !== activityCategory) {
    return {
      emissionsTco2e: null,
      calculationStatus: 'BELUM TERHITUNG',
      calculationNote: `Kategori faktor (${factor.activityCategory}) tidak cocok dengan kategori aktivitas (${activityCategory}).`,
      factorValueSnapshot: null,
    };
  }

  const unitFactor = getSafeGhgUnitFactor(unit, factor.unit);
  if (unitFactor === null) {
    return {
      emissionsTco2e: null,
      calculationStatus: 'PERLU VERIFIKASI',
      calculationNote: `Satuan aktivitas (${unit}) tidak sesuai dengan satuan faktor emisi (${factor.unit}).`,
      factorId: factor.id,
      factorNameSnapshot: factor.factorName,
      factorValueSnapshot: null,
      referenceSourceSnapshot: factor.referenceSource,
      gasScopeSnapshot: factor.gasScope,
      categorySnapshot: factor.activityCategory,
      unitSnapshot: factor.unit,
      effectiveYearSnapshot: factor.effectiveYear,
      gwpSnapshot: factor.gwpReference || undefined,
      verificationStatusSnapshot: 'PERLU VERIFIKASI',
    };
  }

  if (typeof factor.effectiveYear === 'number' && factor.effectiveYear > reportingYear) {
    return {
      emissionsTco2e: null,
      calculationStatus: 'PERLU VERIFIKASI',
      calculationNote: `Faktor berlaku mulai tahun ${factor.effectiveYear}, melebihi tahun aktivitas ${reportingYear}.`,
      factorId: factor.id,
      factorNameSnapshot: factor.factorName,
      factorValueSnapshot: null,
      referenceSourceSnapshot: factor.referenceSource,
      gasScopeSnapshot: factor.gasScope,
      categorySnapshot: factor.activityCategory,
      unitSnapshot: factor.unit,
      effectiveYearSnapshot: factor.effectiveYear,
      gwpSnapshot: factor.gwpReference || undefined,
      verificationStatusSnapshot: 'PERLU VERIFIKASI',
    };
  }

  const convertedQuantity = quantity * unitFactor;
  const hasMultiGas =
    (factor.co2KgPerUnit !== undefined && factor.co2KgPerUnit !== null) ||
    (factor.ch4KgPerUnit !== undefined && factor.ch4KgPerUnit !== null) ||
    (factor.n2oKgPerUnit !== undefined && factor.n2oKgPerUnit !== null);

  if (hasMultiGas) {
    const co2Factor = typeof factor.co2KgPerUnit === 'number' && Number.isFinite(factor.co2KgPerUnit) ? factor.co2KgPerUnit : 0;
    const ch4Factor = typeof factor.ch4KgPerUnit === 'number' && Number.isFinite(factor.ch4KgPerUnit) ? factor.ch4KgPerUnit : 0;
    const n2oFactor = typeof factor.n2oKgPerUnit === 'number' && Number.isFinite(factor.n2oKgPerUnit) ? factor.n2oKgPerUnit : 0;

    if (co2Factor < 0 || ch4Factor < 0 || n2oFactor < 0) {
      return {
        emissionsTco2e: null,
        calculationStatus: 'BELUM TERHITUNG',
        calculationNote: 'Nilai faktor multi-gas tidak valid.',
        factorValueSnapshot: null,
      };
    }

    const co2Kg = round6(convertedQuantity * co2Factor);
    const ch4Kg = round6(convertedQuantity * ch4Factor);
    const n2oKg = round6(convertedQuantity * n2oFactor);

    const gwpSetId = factor.gwpSet || null;
    const gwpEntry = gwpSetId ? resolveGwpEntries(gwpSets).find((s) => s.id === gwpSetId) : undefined;

    if (!gwpSetId || !gwpEntry) {
      return {
        emissionsTco2e: null,
        calculationStatus: 'PERLU VERIFIKASI',
        calculationNote: `Set GWP (${gwpSetId || 'belum dipilih'}) belum tersedia di master app_meta/gwp_sets.`,
        factorId: factor.id,
        factorNameSnapshot: factor.factorName,
        factorValueSnapshot: null,
        referenceSourceSnapshot: factor.referenceSource,
        gasScopeSnapshot: factor.gasScope,
        categorySnapshot: factor.activityCategory,
        unitSnapshot: factor.unit,
        effectiveYearSnapshot: factor.effectiveYear,
        gwpSnapshot: factor.gwpReference || gwpSetId || undefined,
        co2Kg,
        ch4Kg,
        n2oKg,
        co2eFromCo2T: null,
        co2eFromCh4T: null,
        co2eFromN2oT: null,
        verificationStatusSnapshot: 'PERLU VERIFIKASI',
      };
    }

    const missingCo2Gwp = co2Kg > 0 && (gwpEntry.co2Gwp === null || !Number.isFinite(gwpEntry.co2Gwp));
    const missingCh4Gwp = ch4Kg > 0 && (gwpEntry.ch4Gwp === null || !Number.isFinite(gwpEntry.ch4Gwp));
    const missingN2oGwp = n2oKg > 0 && (gwpEntry.n2oGwp === null || !Number.isFinite(gwpEntry.n2oGwp));

    if (missingCo2Gwp || missingCh4Gwp || missingN2oGwp) {
      return {
        emissionsTco2e: null,
        calculationStatus: 'PERLU VERIFIKASI',
        calculationNote: `Nilai GWP pada set ${gwpEntry.id} masih null / belum terverifikasi resmi.`,
        factorId: factor.id,
        factorNameSnapshot: factor.factorName,
        factorValueSnapshot: null,
        referenceSourceSnapshot: factor.referenceSource,
        gasScopeSnapshot: factor.gasScope,
        categorySnapshot: factor.activityCategory,
        unitSnapshot: factor.unit,
        effectiveYearSnapshot: factor.effectiveYear,
        gwpSnapshot: `${gwpEntry.id} (${gwpEntry.verificationStatus})`,
        gwpSetSnapshot: { ...gwpEntry },
        co2Kg,
        ch4Kg,
        n2oKg,
        co2eFromCo2T: null,
        co2eFromCh4T: null,
        co2eFromN2oT: null,
        verificationStatusSnapshot: 'PERLU VERIFIKASI',
      };
    }

    const co2eFromCo2T = round6((co2Kg * (gwpEntry.co2Gwp ?? 0)) / 1000);
    const co2eFromCh4T = round6((ch4Kg * (gwpEntry.ch4Gwp ?? 0)) / 1000);
    const co2eFromN2oT = round6((n2oKg * (gwpEntry.n2oGwp ?? 0)) / 1000);
    const totalTco2e = round6(co2eFromCo2T + co2eFromCh4T + co2eFromN2oT);
    const missingRef = !factor.referenceSource || factor.referenceSource.trim().length < 3;
    const needsVerification =
      factor.verificationStatus === 'PERLU VERIFIKASI' ||
      gwpEntry.verificationStatus === 'Perlu verifikasi' ||
      missingRef;

    const effectiveKgCo2ePerUnit =
      convertedQuantity > 0
        ? round6((totalTco2e * 1000) / convertedQuantity)
        : factor.factorKgCo2ePerUnit;

    return {
      emissionsTco2e: totalTco2e,
      calculationStatus: needsVerification ? 'PERLU VERIFIKASI' : 'TERHITUNG',
      calculationNote: needsVerification
        ? 'Faktor emisi atau set GWP berstatus PERLU VERIFIKASI sebelum pelaporan resmi.'
        : `Dihitung multi-gas (${gwpEntry.id}) menggunakan ${factor.factorName} — ${factor.referenceSource}`,
      factorId: factor.id,
      factorNameSnapshot: factor.factorName,
      factorValueSnapshot: effectiveKgCo2ePerUnit,
      referenceSourceSnapshot: factor.referenceSource,
      gasScopeSnapshot: factor.gasScope,
      categorySnapshot: factor.activityCategory,
      unitSnapshot: factor.unit,
      effectiveYearSnapshot: factor.effectiveYear,
      gwpSnapshot: `${gwpEntry.id} — ${gwpEntry.label}`,
      gwpSetSnapshot: { ...gwpEntry },
      co2Kg,
      ch4Kg,
      n2oKg,
      co2eFromCo2T,
      co2eFromCh4T,
      co2eFromN2oT,
      verificationStatusSnapshot: needsVerification ? 'PERLU VERIFIKASI' : 'Terverifikasi',
    };
  }

  if (typeof factor.factorKgCo2ePerUnit !== 'number' || !Number.isFinite(factor.factorKgCo2ePerUnit) || factor.factorKgCo2ePerUnit < 0) {
    return {
      emissionsTco2e: null,
      calculationStatus: 'BELUM TERHITUNG',
      calculationNote: 'Nilai numerik faktor emisi tidak valid.',
      factorValueSnapshot: null,
    };
  }

  const rawTco2e = (convertedQuantity * factor.factorKgCo2ePerUnit) / 1000;
  const rounded = round6(rawTco2e);

  const missingRef = !factor.referenceSource || factor.referenceSource.trim().length < 3;
  const needsVerification =
    factor.verificationStatus === 'PERLU VERIFIKASI' || missingRef;

  return {
    emissionsTco2e: rounded,
    calculationStatus: needsVerification ? 'PERLU VERIFIKASI' : 'TERHITUNG',
    calculationNote: needsVerification
      ? 'Sumber/status verifikasi faktor emisi perlu dikonfirmasi sebelum pelaporan resmi.'
      : `Dihitung menggunakan faktor ${factor.factorName} (${factor.effectiveYear}) — ${factor.referenceSource}`,
    factorId: factor.id,
    factorNameSnapshot: factor.factorName,
    factorValueSnapshot: factor.factorKgCo2ePerUnit,
    referenceSourceSnapshot: factor.referenceSource,
    gasScopeSnapshot: factor.gasScope,
    categorySnapshot: factor.activityCategory,
    unitSnapshot: factor.unit,
    effectiveYearSnapshot: factor.effectiveYear,
    gwpSnapshot: factor.gwpReference || undefined,
    verificationStatusSnapshot: needsVerification ? 'PERLU VERIFIKASI' : 'Terverifikasi',
  };
}

export interface GhgScopeRecap {
  totalTco2e: number;
  scope1: number;
  scope2: number;
  scope3: number;
  unclassifiedScope: number;
  uncalculatedCount: number;
  needsVerificationCount: number;
  legacySnapshotFallbackCount: number;
}

export interface GhgGasRecap {
  totalCo2Kg: number;
  totalCh4Kg: number;
  totalN2oKg: number;
  totalCo2T: number;
  totalCh4Co2eT: number;
  totalN2oCo2eT: number;
}

export function summarizeGhgByGas(activities: GhgActivityData[]): GhgGasRecap {
  let totalCo2Kg = 0;
  let totalCh4Kg = 0;
  let totalN2oKg = 0;
  let totalCo2T = 0;
  let totalCh4Co2eT = 0;
  let totalN2oCo2eT = 0;

  for (const act of activities) {
    if (typeof act.co2Kg === 'number' && Number.isFinite(act.co2Kg)) totalCo2Kg += act.co2Kg;
    if (typeof act.ch4Kg === 'number' && Number.isFinite(act.ch4Kg)) totalCh4Kg += act.ch4Kg;
    if (typeof act.n2oKg === 'number' && Number.isFinite(act.n2oKg)) totalN2oKg += act.n2oKg;
    if (typeof act.co2eFromCo2T === 'number' && Number.isFinite(act.co2eFromCo2T)) totalCo2T += act.co2eFromCo2T;
    if (typeof act.co2eFromCh4T === 'number' && Number.isFinite(act.co2eFromCh4T)) totalCh4Co2eT += act.co2eFromCh4T;
    if (typeof act.co2eFromN2oT === 'number' && Number.isFinite(act.co2eFromN2oT)) totalN2oCo2eT += act.co2eFromN2oT;
  }

  const r = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
  return {
    totalCo2Kg: r(totalCo2Kg),
    totalCh4Kg: r(totalCh4Kg),
    totalN2oKg: r(totalN2oKg),
    totalCo2T: r(totalCo2T),
    totalCh4Co2eT: r(totalCh4Co2eT),
    totalN2oCo2eT: r(totalN2oCo2eT),
  };
}

/**
 * Rekap emisi GRK per Scope berbasis SNAPSHOT historis pada masing-masing aktivitas.
 * Pembaruan master `ghg_factors` TIDAK mengubah total historis yang sudah tercatat.
 */
export function summarizeGhgByScope(
  activities: GhgActivityData[],
  legacyFallbackFactors?: GhgEmissionFactorData[]
): GhgScopeRecap {
  let totalTco2e = 0;
  let scope1 = 0;
  let scope2 = 0;
  let scope3 = 0;
  let unclassifiedScope = 0;
  let uncalculatedCount = 0;
  let needsVerificationCount = 0;
  let legacySnapshotFallbackCount = 0;

  for (const act of activities) {
    const val = act.emissionsTco2e;
    if (act.calculationStatus === 'BELUM TERHITUNG' || val === null || val === undefined || !Number.isFinite(val)) {
      uncalculatedCount++;
      continue;
    }
    if (act.calculationStatus === 'PERLU VERIFIKASI') {
      needsVerificationCount++;
    }

    totalTco2e += val;

    let scope = act.gasScopeSnapshot;
    if (!scope && act.factorId && legacyFallbackFactors) {
      const fb = legacyFallbackFactors.find((f) => f.id === act.factorId);
      if (fb) {
        scope = fb.gasScope;
        legacySnapshotFallbackCount++;
      }
    }

    if (scope && scope.startsWith('Scope 1')) {
      scope1 += val;
    } else if (scope && scope.startsWith('Scope 2')) {
      scope2 += val;
    } else if (scope && scope.startsWith('Scope 3')) {
      scope3 += val;
    } else {
      unclassifiedScope += val;
    }
  }

  const r = (n: number) => Math.round((n + Number.EPSILON) * 1000) / 1000;
  return {
    totalTco2e: r(totalTco2e),
    scope1: r(scope1),
    scope2: r(scope2),
    scope3: r(scope3),
    unclassifiedScope: r(unclassifiedScope),
    uncalculatedCount,
    needsVerificationCount,
    legacySnapshotFallbackCount,
  };
}
