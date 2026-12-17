import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  isValidCalendarDate,
  WastewaterSchema,
  RegulatoryWatchSchema,
  GhgActivitySchema,
  EnvironmentalStandardSchema,
  WastewaterPhotoSchema,
} from '../src/utils/validation';
import { normalizeSampleTimeHHmm } from '../src/utils/dateUtils';
import { isActiveApproved, effectiveRole } from '../src/services/permissionService';
import { buildFirestoreFallbackPhotoDoc, dataUrlToBlob } from '../src/services/db/photos';

describe('Validasi Data, Regulasi & Keanggotaan Ketat (Section 7 Support)', () => {
  it('1. isValidCalendarDate menolak tanggal kalender palsu (mis. 2025-02-29, 2026-04-31)', () => {
    assert.equal(isValidCalendarDate('2024-02-29'), true); // tahun kabisat
    assert.equal(isValidCalendarDate('2025-02-29'), false);
    assert.equal(isValidCalendarDate('2026-04-31'), false);
    assert.equal(isValidCalendarDate('2026-13-01'), false);
    assert.equal(isValidCalendarDate('2026-05-15'), true);
  });

  it('2. Schema Wastewater & GhgActivity menolak NaN dan Infinity', () => {
    const wwRes = WastewaterSchema.safeParse({
      id: 'WW-1',
      date: '2026-05-01',
      location: 'Outlet KPL-01',
      officer: 'Andi',
      ph: NaN,
      tss: 100,
      debit: 0.4,
      fe: 1.0,
      mn: 0.5,
      status: 'Incomplete',
    });
    assert.equal(wwRes.success, false);

    const ghgRes = GhgActivitySchema.safeParse({
      id: 'GA-1',
      date: '2026-05-01',
      reportingYear: 2026,
      monthPeriod: '2026-05',
      activityCategory: 'Solar Alat Berat & Hauling',
      sourceLocation: 'Pit A',
      quantity: Infinity,
      unit: 'Liter',
      emissionsTco2e: null,
      officer: 'Andi',
    });
    assert.equal(ghgRes.success, false);
  });

  it('3. RegulatoryWatchSchema mendukung 5 status resmi & status menunggu verifikasi tanpa mengarang tanggal', () => {
    const res = RegulatoryWatchSchema.safeParse({
      id: 'REG-2026-LAB',
      source: 'KLH/BPLH',
      regulationNo: 'Nomor Resmi Menunggu Verifikasi (2026)',
      about: 'Pengaturan Laboratorium Lingkungan Hidup',
      issueDate: '',
      implication: 'Memerlukan verifikasi resmi sebelum dijadikan acuan wajib.',
      status: 'MENUNGGU VERIFIKASI',
      verificationStatus: 'Perlu verifikasi',
    });
    assert.equal(res.success, true);

    const badDateRes = RegulatoryWatchSchema.safeParse({
      id: 'REG-BAD',
      source: 'ESDM',
      regulationNo: 'No. 1/2026',
      about: 'Uji validasi tanggal',
      issueDate: '2025-02-29',
      implication: 'Tidak boleh valid',
      status: 'DRAFT',
    });
    assert.equal(badDateRes.success, false);
  });

  it('4. EnvironmentalStandardSchema menerima status lifecycle lengkap & applicable boolean', () => {
    const std = EnvironmentalStandardSchema.safeParse({
      id: 'STD-TEST',
      media: 'air_limbah',
      parameterKey: 'tss',
      parameterLabel: 'TSS',
      unit: 'mg/L',
      minLimit: null,
      maxLimit: null,
      basisRegulasi: 'SK Pertek PT DKB',
      isActive: true,
      applicable: true,
      verificationStatus: 'Perlu verifikasi',
      effectiveStatus: 'MENUNGGU VERIFIKASI',
    });
    assert.equal(std.success, true);
  });

  it('5. isActiveApproved menerapkan logika AND ketat dan menolak Active tanpa isApproved === true', () => {
    assert.equal(isActiveApproved({ status: 'Pending', isApproved: false, role: 'Admin' }), false);
    assert.equal(isActiveApproved({ status: 'Active', isApproved: false, role: 'Admin' }), false);
    assert.equal(isActiveApproved({ status: 'Suspended', isApproved: true, role: 'Operator' }), false);
    assert.equal(isActiveApproved({ status: 'Active', isApproved: true, isActive: false, role: 'Operator' }), false);
    assert.equal(isActiveApproved({ status: 'Active', isApproved: true, deleted: true, role: 'Operator' }), false);
    assert.equal(effectiveRole({ status: 'Active', isApproved: false, role: 'Admin' }), 'Viewer');
    assert.equal(isActiveApproved({ status: 'Active', isApproved: true, role: 'Environment Superintendent' }), true);
    assert.equal(effectiveRole({ status: 'Active', isApproved: true, role: 'Manager' }), 'Environment Manager');
  });

  it('6. normalizeSampleTimeHHmm menormalkan format jam (titik/titik-dua, 1-2 digit) dan menolak jam tidak valid', () => {
    assert.equal(normalizeSampleTimeHHmm('08:00'), '08:00');
    assert.equal(normalizeSampleTimeHHmm('8:05'), '08:05');
    assert.equal(normalizeSampleTimeHHmm('08.00'), '08:00');
    assert.equal(normalizeSampleTimeHHmm('8.30'), '08:30');
    assert.equal(normalizeSampleTimeHHmm('23.59'), '23:59');
    assert.equal(normalizeSampleTimeHHmm('25:00', ''), '');
    assert.equal(normalizeSampleTimeHHmm('12:75', '08:00'), '08:00');
    assert.equal(normalizeSampleTimeHHmm('', ''), '');
  });

  it('7. buildFirestoreFallbackPhotoDoc menghasilkan metadata wastewater_photos terkompresi yang valid sesuai WastewaterPhotoSchema & Rules', () => {
    const sampleDataUrl = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
    const blob = dataUrlToBlob(sampleDataUrl);
    const fallbackDoc = buildFirestoreFallbackPhotoDoc({
      wastewaterId: 'WW-test-123',
      dataUrl: sampleDataUrl,
      sha256: 'a'.repeat(64),
      photo: {
        width: 720,
        height: 1280,
        sizeBytes: blob.size,
        takenAt: '2026-12-17 15:07',
      },
      sizeBytes: blob.size,
      actor: 'operator@divaborneo.co.id',
      createdAt: '2026-12-17T07:07:00.000Z',
    });

    assert.equal(WastewaterPhotoSchema.safeParse(fallbackDoc).success, true);
    assert.equal(fallbackDoc.storagePath, undefined);
    assert.equal(fallbackDoc.downloadUrl, undefined);
    assert.ok(fallbackDoc.dataUrl && fallbackDoc.dataUrl.length <= 400000);
    assert.ok(Object.keys(fallbackDoc).length <= 14);
  });
});
