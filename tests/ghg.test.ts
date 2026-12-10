import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterCompatibleGhgFactors,
  calculateGhgActivityEmission,
  getSafeGhgUnitFactor,
  summarizeGhgByGas,
  summarizeGhgByScope,
} from '../src/utils/ghgCalc';
import type { GhgEmissionFactorData, GhgActivityData, GhgGwpSetEntry } from '../src/types';

const SAMPLE_FACTORS: GhgEmissionFactorData[] = [
  {
    id: 'GF-SOLAR-2025',
    activityCategory: 'Solar Alat Berat & Hauling',
    factorName: 'Solar B35 (2025)',
    unit: 'Liter',
    factorKgCo2ePerUnit: 2.68,
    gasScope: 'Scope 1 (Emisi Langsung)',
    referenceSource: 'IPCC 2006 / KLHK',
    effectiveYear: 2025,
    gwpReference: 'IPCC AR5',
    verificationStatus: 'Terverifikasi',
  },
  {
    id: 'GF-SOLAR-2027',
    activityCategory: 'Solar Alat Berat & Hauling',
    factorName: 'Solar B40 (2027)',
    unit: 'Liter',
    factorKgCo2ePerUnit: 2.55,
    gasScope: 'Scope 1 (Emisi Langsung)',
    referenceSource: 'KLHK Proyeksi',
    effectiveYear: 2027,
    gwpReference: 'IPCC AR6',
    verificationStatus: 'Terverifikasi',
  },
  {
    id: 'GF-PLN-2025',
    activityCategory: 'Listrik PLN / Non-Tambang',
    factorName: 'Grid Kalimantan',
    unit: 'kWh',
    factorKgCo2ePerUnit: 0.92,
    gasScope: 'Scope 2 (Energi Tidak Langsung)',
    referenceSource: 'KESDM 2024',
    effectiveYear: 2025,
    gwpReference: 'IPCC AR5',
    verificationStatus: 'Terverifikasi',
  },
];

describe('Inventarisasi GRK — Kompatibilitas Faktor, Snapshot Historis & Scope (Section 7.D)', () => {
  it('1 & 2. Faktor emisi disaring sesuai kategori, satuan, dan tahun berlaku <= tahun pelaporan', () => {
    const filtered2026 = filterCompatibleGhgFactors(
      SAMPLE_FACTORS,
      'Solar Alat Berat & Hauling',
      'Liter',
      2026
    );
    assert.equal(filtered2026.compatible.length, 1);
    assert.equal(filtered2026.compatible[0].id, 'GF-SOLAR-2025');
    assert.equal(filtered2026.excludedWrongCategory, 1); // GF-PLN-2025
    assert.equal(filtered2026.excludedFutureYear, 1); // GF-SOLAR-2027

    const filtered2027 = filterCompatibleGhgFactors(
      SAMPLE_FACTORS,
      'Solar Alat Berat & Hauling',
      'Liter',
      2027
    );
    assert.equal(filtered2027.compatible.length, 2);
  });

  it('3. Faktor emisi kosong -> emissionsTco2e === null & BELUM TERHITUNG (bukan nol)', () => {
    const out = calculateGhgActivityEmission({
      quantity: 5000,
      unit: 'Liter',
      activityCategory: 'Solar Alat Berat & Hauling',
      reportingYear: 2026,
      factor: null,
    });
    assert.equal(out.emissionsTco2e, null);
    assert.equal(out.calculationStatus, 'BELUM TERHITUNG');
    assert.equal(out.factorValueSnapshot, null);
  });

  it('4. Satuan aktivitas tidak sesuai faktor -> PERLU VERIFIKASI & tidak menghasilkan angka keliru', () => {
    const out = calculateGhgActivityEmission({
      quantity: 10,
      unit: 'Ton',
      activityCategory: 'Solar Alat Berat & Hauling',
      reportingYear: 2026,
      factor: SAMPLE_FACTORS[0], // satuan Liter
    });
    assert.equal(out.emissionsTco2e, null);
    assert.equal(out.calculationStatus, 'PERLU VERIFIKASI');
  });

  it('5 & 6. Pembaruan master faktor tidak mengubah riwayat perhitungan historis yang tersimpan dalam snapshot', () => {
    const calc = calculateGhgActivityEmission({
      quantity: 1000,
      unit: 'Liter',
      activityCategory: 'Solar Alat Berat & Hauling',
      reportingYear: 2026,
      factor: SAMPLE_FACTORS[0],
    });
    assert.equal(calc.emissionsTco2e, 2.68);
    assert.equal(calc.calculationStatus, 'TERHITUNG');

    const historicalActivity: GhgActivityData = {
      id: 'GA-HIST-1',
      date: '2026-02-10',
      reportingYear: 2026,
      monthPeriod: '2026-02',
      activityCategory: 'Solar Alat Berat & Hauling',
      sourceLocation: 'Pit Utara',
      quantity: 1000,
      unit: 'Liter',
      emissionsTco2e: calc.emissionsTco2e,
      calculationStatus: calc.calculationStatus,
      factorId: calc.factorId,
      factorNameSnapshot: calc.factorNameSnapshot,
      factorValueSnapshot: calc.factorValueSnapshot,
      referenceSourceSnapshot: calc.referenceSourceSnapshot,
      gasScopeSnapshot: calc.gasScopeSnapshot,
      officer: 'Andi',
    };

    // Master faktor diubah nilainya (misal koreksi faktor baru 9.99)
    const mutatedMasterFactors: GhgEmissionFactorData[] = [
      { ...SAMPLE_FACTORS[0], factorKgCo2ePerUnit: 9.99, gasScope: 'Scope 3 / Lahan' },
    ];

    const recap = summarizeGhgByScope([historicalActivity], mutatedMasterFactors);
    assert.equal(recap.totalTco2e, 2.68);
    assert.equal(recap.scope1, 2.68);
    assert.equal(recap.scope3, 0);
  });

  it('7. Rekap per Scope menghitung Scope 1, Scope 2, Scope 3 dan menghitung aktivitas BELUM TERHITUNG terpisah', () => {
    const activities: GhgActivityData[] = [
      {
        id: 'GA-1',
        date: '2026-03-01',
        reportingYear: 2026,
        monthPeriod: '2026-03',
        activityCategory: 'Solar Alat Berat & Hauling',
        sourceLocation: 'Hauling Road',
        quantity: 2000,
        unit: 'Liter',
        emissionsTco2e: 5.36,
        calculationStatus: 'TERHITUNG',
        gasScopeSnapshot: 'Scope 1 (Emisi Langsung)',
        officer: 'Andi',
      },
      {
        id: 'GA-2',
        date: '2026-03-02',
        reportingYear: 2026,
        monthPeriod: '2026-03',
        activityCategory: 'Listrik PLN / Non-Tambang',
        sourceLocation: 'Kantor Utama',
        quantity: 1000,
        unit: 'kWh',
        emissionsTco2e: 0.92,
        calculationStatus: 'TERHITUNG',
        gasScopeSnapshot: 'Scope 2 (Energi Tidak Langsung)',
        officer: 'Andi',
      },
      {
        id: 'GA-3',
        date: '2026-03-03',
        reportingYear: 2026,
        monthPeriod: '2026-03',
        activityCategory: 'Perubahan Lahan Terbuka',
        sourceLocation: 'Pit Timur',
        quantity: 1,
        unit: 'Ha',
        emissionsTco2e: 12.5,
        calculationStatus: 'PERLU VERIFIKASI',
        gasScopeSnapshot: 'Scope 3 / Lahan',
        officer: 'Andi',
      },
      {
        id: 'GA-4',
        date: '2026-03-04',
        reportingYear: 2026,
        monthPeriod: '2026-03',
        activityCategory: 'Bahan Peledak (ANFO/Emulsi)',
        sourceLocation: 'Pit Barat',
        quantity: 500,
        unit: 'Kg',
        emissionsTco2e: null,
        calculationStatus: 'BELUM TERHITUNG',
        officer: 'Andi',
      },
    ];

    const recap = summarizeGhgByScope(activities);
    assert.equal(recap.scope1, 5.36);
    assert.equal(recap.scope2, 0.92);
    assert.equal(recap.scope3, 12.5);
    assert.equal(recap.totalTco2e, 18.78);
    assert.equal(recap.uncalculatedCount, 1);
    assert.equal(recap.needsVerificationCount, 1);
  });

  it('8 [D-06]. Konversi satuan metrik deterministik (kWh<->MWh, kg<->ton) berjalan aman dan menolak lintas dimensi', () => {
    assert.equal(getSafeGhgUnitFactor('MWh', 'kWh'), 1000);
    assert.equal(getSafeGhgUnitFactor('kWh', 'MWh'), 0.001);
    assert.equal(getSafeGhgUnitFactor('ton', 'kg'), 1000);
    assert.equal(getSafeGhgUnitFactor('kg', 'ton'), 0.001);
    assert.equal(getSafeGhgUnitFactor('Liter', 'kg'), null);

    // 2 MWh * 0.92 kg/kWh = 2000 * 0.92 / 1000 = 1.84 tCO2e
    const out = calculateGhgActivityEmission({
      quantity: 2,
      unit: 'MWh',
      activityCategory: 'Listrik PLN / Non-Tambang',
      reportingYear: 2026,
      factor: SAMPLE_FACTORS[2], // kWh
    });
    assert.equal(out.emissionsTco2e, 1.84);
    assert.equal(out.calculationStatus, 'TERHITUNG');
  });

  it('9 [D-06]. Perhitungan multi-gas (CO2, CH4, N2O) membutuhkan GWP terverifikasi; GWP null menolak angka fiktif & mengembalikan PERLU VERIFIKASI', () => {
    const multiGasFactor: GhgEmissionFactorData = {
      id: 'GF-MULTI-1',
      activityCategory: 'Solar Alat Berat & Hauling',
      factorName: 'Diesel Multi-Gas Test',
      unit: 'Liter',
      factorKgCo2ePerUnit: 0,
      co2KgPerUnit: 2.5,
      ch4KgPerUnit: 0.001,
      n2oKgPerUnit: 0.0001,
      gwpSet: 'IPCC_AR6',
      gasScope: 'Scope 1 (Emisi Langsung)',
      referenceSource: 'IPCC 2006 Vol. 2',
      effectiveYear: 2025,
      verificationStatus: 'Terverifikasi',
    };

    // Seed awal GWP null -> wajib PERLU VERIFIKASI & emissionsTco2e === null
    const nullGwpSets: GhgGwpSetEntry[] = [
      {
        id: 'IPCC_AR6',
        label: 'IPCC AR6',
        co2Gwp: 1,
        ch4Gwp: null,
        n2oGwp: null,
        referenceSource: 'Menunggu verifikasi',
        verificationStatus: 'Perlu verifikasi',
      },
    ];

    const blocked = calculateGhgActivityEmission({
      quantity: 1000,
      unit: 'Liter',
      activityCategory: 'Solar Alat Berat & Hauling',
      reportingYear: 2026,
      factor: multiGasFactor,
      gwpSets: nullGwpSets,
    });
    assert.equal(blocked.emissionsTco2e, null);
    assert.equal(blocked.calculationStatus, 'PERLU VERIFIKASI');
    assert.equal(blocked.co2Kg, 2500);
    assert.equal(blocked.ch4Kg, 1);
    assert.equal(blocked.n2oKg, 0.1);

    // GWP diisi & terverifikasi (misal contoh numerik uji: CO2=1, CH4=28, N2O=265)
    const verifiedGwpSets: GhgGwpSetEntry[] = [
      {
        id: 'IPCC_AR6',
        label: 'IPCC AR6 Verified Test',
        co2Gwp: 1,
        ch4Gwp: 28,
        n2oGwp: 265,
        referenceSource: 'Tabel Uji Terverifikasi',
        verificationStatus: 'Terverifikasi',
      },
    ];

    const calculated = calculateGhgActivityEmission({
      quantity: 1000,
      unit: 'Liter',
      activityCategory: 'Solar Alat Berat & Hauling',
      reportingYear: 2026,
      factor: multiGasFactor,
      gwpSets: verifiedGwpSets,
    });
    // 2500*1/1000 = 2.5; 1*28/1000 = 0.028; 0.1*265/1000 = 0.0265 -> total = 2.5545
    assert.equal(calculated.calculationStatus, 'TERHITUNG');
    assert.equal(calculated.co2eFromCo2T, 2.5);
    assert.equal(calculated.co2eFromCh4T, 0.028);
    assert.equal(calculated.co2eFromN2oT, 0.0265);
    assert.equal(calculated.emissionsTco2e, 2.5545);

    const gasRecap = summarizeGhgByGas([
      {
        id: 'GA-M1',
        date: '2026-04-01',
        reportingYear: 2026,
        monthPeriod: '2026-04',
        activityCategory: 'Solar Alat Berat & Hauling',
        sourceLocation: 'Pit',
        quantity: 1000,
        unit: 'Liter',
        emissionsTco2e: calculated.emissionsTco2e,
        co2Kg: calculated.co2Kg,
        ch4Kg: calculated.ch4Kg,
        n2oKg: calculated.n2oKg,
        co2eFromCo2T: calculated.co2eFromCo2T,
        co2eFromCh4T: calculated.co2eFromCh4T,
        co2eFromN2oT: calculated.co2eFromN2oT,
        officer: 'Andi',
      },
    ]);
    assert.equal(gasRecap.totalCo2Kg, 2500);
    assert.equal(gasRecap.totalCh4Kg, 1);
    assert.equal(gasRecap.totalN2oKg, 0.1);
    assert.equal(gasRecap.totalCo2T, 2.5);
    assert.equal(gasRecap.totalCh4Co2eT, 0.028);
    assert.equal(gasRecap.totalN2oCo2eT, 0.027);
  });
});
