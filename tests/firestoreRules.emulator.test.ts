import { describe, it, before, after, beforeEach } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import firebase from 'firebase/compat/app';
import {
  initializeTestEnvironment,
  assertSucceeds,
  assertFails,
  RulesTestEnvironment,
} from '@firebase/rules-unit-testing';

const PROJECT_ID = 'dkb-emms-rules-test';
const RULES_PATH = path.resolve(process.cwd(), 'firestore.rules');

function parseEmulatorHost(): { host: string; port: number } | undefined {
  const raw = process.env.FIRESTORE_EMULATOR_HOST;
  if (!raw) return undefined;
  const idx = raw.lastIndexOf(':');
  if (idx <= 0) return undefined;
  const host = raw.slice(0, idx);
  const port = Number(raw.slice(idx + 1));
  if (!host || !Number.isFinite(port)) return undefined;
  return { host, port };
}

function buildWastewaterPayload(id: string, officerEmail: string, hasPhoto = true) {
  return {
    id,
    date: '2026-11-15',
    location: 'KPL Tambang Blok Utara (KPL-01)',
    officer: 'Petugas Lapangan DKB',
    ph: 7.2,
    tss: 45,
    debit: 0.125,
    fe: 1.2,
    mn: 0.4,
    status: 'Safe',
    evaluationStatus: 'MEMENUHI',
    evaluationReason: 'Semua parameter terverifikasi memenuhi baku mutu.',
    unitMap: { ph: '-', tss: 'mg/L', debit: 'm³/s', fe: 'mg/L', mn: 'mg/L' },
    monitoringType: 'Harian',
    sampleTime: '08:30',
    weather: 'Cerah',
    wastewaterSource: 'Settling Pond Outlet',
    locationCode: 'KPL-01',
    hasPhoto,
    standardId: 'STD-WW-PH',
    standardBasis: 'Kepmen LH 113/2003 & SK Pertek PT DKB',
    standardSnapshot: { phMin: 6, phMax: 9, tssMax: 300 },
    createdBy: officerEmail,
    updatedBy: officerEmail,
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
    updatedAt: firebase.firestore.FieldValue.serverTimestamp(),
  };
}

function buildWastewaterPhotoPayload(id: string, officerEmail: string) {
  return {
    id,
    wastewaterId: id,
    dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
    mimeType: 'image/jpeg',
    width: 800,
    height: 600,
    sizeBytes: 2048,
    takenAt: '2026-11-15 08:30',
    createdBy: officerEmail,
    createdAt: firebase.firestore.FieldValue.serverTimestamp(),
  };
}

function buildSurfaceWaterPayload(id: string, officerEmail: string) {
  return {
    id,
    date: '2026-11-15',
    location: 'Air Sungai Sembakung (Hulu)',
    officer: 'Petugas Lapangan DKB',
    ph: 7.1,
    tss: 35,
    doVal: 6.2,
    bod: 2.1,
    cod: 12,
    fe: 0.2,
    mn: 0.05,
    status: 'Safe',
    evaluationStatus: 'MEMENUHI',
    evaluationReason: 'Semua parameter memenuhi baku mutu Kelas II.',
    unitMap: { ph: '-', tss: 'mg/L', doVal: 'mg/L', bod: 'mg/L', cod: 'mg/L', fe: 'mg/L', mn: 'mg/L' },
    monitoringType: 'Harian',
    kelasAir: 'II',
    standardId: 'STD-SW-PH',
    standardBasis: 'PP No. 22 Tahun 2021 Lampiran VI Kelas II',
    standardSnapshot: { phMin: 6, phMax: 9 },
    createdBy: officerEmail,
    updatedBy: officerEmail,
  };
}

function buildWasteInPayload(id: string, officerEmail: string) {
  return {
    id,
    dateIn: '2026-11-15',
    wasteType: 'Oli Bekas',
    source: 'Workshop Alat Berat',
    weightKg: 120,
    characteristic: 'Flammable',
    code: 'B105d',
    tpsLocation: 'TPS LB3 Blok Barat',
    officer: 'Petugas LB3 DKB',
    createdBy: officerEmail,
    updatedBy: officerEmail,
  };
}

function buildAuditLogPayload(id: string, uid: string, email: string) {
  return {
    id,
    uid,
    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
    user: email,
    actorName: 'Penguji Emulator',
    actorRole: 'Environment Superintendent',
    module: 'monitoring',
    collection: 'wastewater',
    recordId: 'WW-TEST-1',
    action: 'insert',
    details: 'Uji runtime rules emulator',
    beforeData: null,
    afterData: { ph: 7.2, tss: 45 },
    correctionReason: null,
    status: 'SUCCESS',
  };
}

let testEnv: RulesTestEnvironment;

async function seedUserAndRole(
  uid: string,
  email: string,
  userData: Record<string, any>,
  roleDocData?: Record<string, any> | null
) {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await db.collection('users').doc(uid).set({
      uid,
      email,
      fullName: `User ${uid}`,
      company: 'PT Diva Kencana Borneo',
      status: 'Active',
      isApproved: true,
      isActive: true,
      deleted: false,
      role: 'Viewer',
      ...userData,
    });
    if (roleDocData !== undefined && roleDocData !== null) {
      await db.collection('roles').doc(email).set(roleDocData);
    }
  });
}

describe('Firestore Security Rules Runtime Emulator — Skenario A–K & Modul Utama', () => {
  before(async () => {
    const rules = fs.readFileSync(RULES_PATH, 'utf-8');
    const hostPort = parseEmulatorHost();
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules,
        ...(hostPort ?? {}),
      },
    });
  });

  after(async () => {
    if (testEnv) {
      await testEnv.cleanup();
    }
  });

  beforeEach(async () => {
    await testEnv.clearFirestore();
  });

  it('Skenario A: roles.level "Environment Superintendent" (kanonik) -> BOLEH simpan wastewater & wastewater_photos dalam writeBatch', async () => {
    const email = 'supt.a@divaborneo.co.id';
    await seedUserAndRole('uid-a', email, { role: 'Viewer' }, { level: 'Environment Superintendent' });

    const db = testEnv.authenticatedContext('uid-a', { email, email_verified: true }).firestore();
    const id = 'WW-EMU-A';
    const batch = db.batch();
    batch.set(db.collection('wastewater').doc(id), buildWastewaterPayload(id, email, true));
    batch.set(db.collection('wastewater_photos').doc(id), buildWastewaterPhotoPayload(id, email));
    await assertSucceeds(batch.commit());
  });

  it('Skenario B: roles ada tanpa field level, users.role "Environment Superintendent" -> BOLEH create wastewater', async () => {
    const email = 'supt.b@divaborneo.co.id';
    await seedUserAndRole(
      'uid-b',
      email,
      { role: 'Environment Superintendent' },
      { updatedAt: '2026-11-15T00:00:00.000Z' }
    );

    const db = testEnv.authenticatedContext('uid-b', { email, email_verified: true }).firestore();
    await assertSucceeds(
      db.collection('wastewater').doc('WW-EMU-B').set(buildWastewaterPayload('WW-EMU-B', email, false))
    );
  });

  it('Skenario C: roles.level "environment superintendent" (huruf kecil) -> BOLEH create wastewater', async () => {
    const email = 'supt.c@divaborneo.co.id';
    await seedUserAndRole('uid-c', email, { role: 'Viewer' }, { level: 'environment superintendent' });

    const db = testEnv.authenticatedContext('uid-c', { email, email_verified: true }).firestore();
    await assertSucceeds(
      db.collection('wastewater').doc('WW-EMU-C').set(buildWastewaterPayload('WW-EMU-C', email, false))
    );
  });

  it('Skenario D: roles.level "Environment Superintendent " (dengan spasi) -> BOLEH create wastewater', async () => {
    const email = 'supt.d@divaborneo.co.id';
    await seedUserAndRole('uid-d', email, { role: 'Viewer' }, { level: 'Environment Superintendent ' });

    const db = testEnv.authenticatedContext('uid-d', { email, email_verified: true }).firestore();
    await assertSucceeds(
      db.collection('wastewater').doc('WW-EMU-D').set(buildWastewaterPayload('WW-EMU-D', email, false))
    );
  });

  it('Skenario E: tanpa dokumen roles, users.role "Operator" -> BOLEH create wastewater & wastewater_photos', async () => {
    const email = 'op.e@divaborneo.co.id';
    await seedUserAndRole('uid-e', email, { role: 'Operator' }, null);

    const db = testEnv.authenticatedContext('uid-e', { email, email_verified: true }).firestore();
    const id = 'WW-EMU-E';
    const batch = db.batch();
    batch.set(db.collection('wastewater').doc(id), buildWastewaterPayload(id, email, true));
    batch.set(db.collection('wastewater_photos').doc(id), buildWastewaterPhotoPayload(id, email));
    await assertSucceeds(batch.commit());
  });

  it('Skenario F: users tanpa isApproved == true -> DITOLAK (baca & tulis)', async () => {
    const email = 'unapproved.f@divaborneo.co.id';
    await seedUserAndRole('uid-f', email, { status: 'Active', isApproved: false, role: 'Operator' }, { level: 'Operator' });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('wastewater').doc('WW-SEED').set(buildWastewaterPayload('WW-SEED', email, false));
    });

    const db = testEnv.authenticatedContext('uid-f', { email, email_verified: true }).firestore();
    await assertFails(db.collection('wastewater').doc('WW-SEED').get());
    await assertFails(
      db.collection('wastewater').doc('WW-EMU-F').set(buildWastewaterPayload('WW-EMU-F', email, false))
    );
  });

  it('Skenario G: token email_verified=false -> DITOLAK (baca & tulis)', async () => {
    const email = 'unverified.g@divaborneo.co.id';
    await seedUserAndRole('uid-g', email, { status: 'Active', isApproved: true, role: 'Admin' }, { level: 'Admin' });
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('wastewater').doc('WW-SEED').set(buildWastewaterPayload('WW-SEED', email, false));
    });

    const db = testEnv.authenticatedContext('uid-g', { email, email_verified: false }).firestore();
    await assertFails(db.collection('wastewater').doc('WW-SEED').get());
    await assertFails(
      db.collection('wastewater').doc('WW-EMU-G').set(buildWastewaterPayload('WW-EMU-G', email, false))
    );
  });

  it('Skenario H: roles.level "FOREMAN" -> BOLEH create wastewater', async () => {
    const email = 'foreman.h@divaborneo.co.id';
    await seedUserAndRole('uid-h', email, { role: 'Viewer' }, { level: 'FOREMAN' });

    const db = testEnv.authenticatedContext('uid-h', { email, email_verified: true }).firestore();
    await assertSucceeds(
      db.collection('wastewater').doc('WW-EMU-H').set(buildWastewaterPayload('WW-EMU-H', email, false))
    );
  });

  it('Skenario I: roles.level "Viewer" & "Auditor" -> tulis DITOLAK, baca BOLEH (termasuk surfacewater & waste_b3)', async () => {
    const viewerEmail = 'viewer.i@divaborneo.co.id';
    const auditorEmail = 'auditor.i@divaborneo.co.id';
    await seedUserAndRole('uid-iv', viewerEmail, { role: 'Viewer' }, { level: 'Viewer' });
    await seedUserAndRole('uid-ia', auditorEmail, { role: 'Auditor' }, { level: 'Auditor' });

    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const adminDb = ctx.firestore();
      await adminDb.collection('wastewater').doc('WW-READ').set(buildWastewaterPayload('WW-READ', viewerEmail, false));
      await adminDb.collection('wastewater_photos').doc('WW-READ').set(buildWastewaterPhotoPayload('WW-READ', viewerEmail));
      await adminDb.collection('surfacewater').doc('SW-READ').set(buildSurfaceWaterPayload('SW-READ', viewerEmail));
      await adminDb.collection('waste_b3').doc('WI-READ').set(buildWasteInPayload('WI-READ', viewerEmail));
      await adminDb.collection('audit_logs').doc('LOG-READ').set({
        id: 'LOG-READ',
        uid: 'uid-seed',
        timestamp: new Date(),
        user: 'seed@divaborneo.co.id',
        collection: 'wastewater',
        recordId: 'WW-READ',
        action: 'insert',
        details: 'Seed audit',
      });
    });

    const viewerDb = testEnv.authenticatedContext('uid-iv', { email: viewerEmail, email_verified: true }).firestore();
    await assertSucceeds(viewerDb.collection('wastewater').doc('WW-READ').get());
    await assertSucceeds(viewerDb.collection('wastewater_photos').doc('WW-READ').get());
    await assertSucceeds(viewerDb.collection('surfacewater').doc('SW-READ').get());
    await assertSucceeds(viewerDb.collection('waste_b3').doc('WI-READ').get());
    await assertFails(viewerDb.collection('audit_logs').doc('LOG-READ').get());
    await assertFails(viewerDb.collection('wastewater').doc('WW-TRY-V').set(buildWastewaterPayload('WW-TRY-V', viewerEmail, false)));
    await assertFails(viewerDb.collection('wastewater_photos').doc('WW-TRY-V').set(buildWastewaterPhotoPayload('WW-TRY-V', viewerEmail)));
    await assertFails(viewerDb.collection('surfacewater').doc('SW-TRY-V').set(buildSurfaceWaterPayload('SW-TRY-V', viewerEmail)));
    await assertFails(viewerDb.collection('waste_b3').doc('WI-TRY-V').set(buildWasteInPayload('WI-TRY-V', viewerEmail)));

    const auditorDb = testEnv.authenticatedContext('uid-ia', { email: auditorEmail, email_verified: true }).firestore();
    await assertSucceeds(auditorDb.collection('wastewater').doc('WW-READ').get());
    await assertSucceeds(auditorDb.collection('audit_logs').doc('LOG-READ').get());
    await assertFails(auditorDb.collection('wastewater').doc('WW-TRY-A').set(buildWastewaterPayload('WW-TRY-A', auditorEmail, false)));
    await assertFails(auditorDb.collection('surfacewater').doc('SW-TRY-A').set(buildSurfaceWaterPayload('SW-TRY-A', auditorEmail)));
    await assertFails(auditorDb.collection('waste_b3').doc('WI-TRY-A').set(buildWasteInPayload('WI-TRY-A', auditorEmail)));
  });

  it('Skenario J: status "Suspended" -> DITOLAK (baca & tulis)', async () => {
    const email = 'suspended.j@divaborneo.co.id';
    await seedUserAndRole(
      'uid-j',
      email,
      { status: 'Suspended', isApproved: true, role: 'Environment Superintendent' },
      { level: 'Environment Superintendent' }
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await ctx.firestore().collection('wastewater').doc('WW-SEED-J').set(buildWastewaterPayload('WW-SEED-J', email, false));
    });

    const db = testEnv.authenticatedContext('uid-j', { email, email_verified: true }).firestore();
    await assertFails(db.collection('wastewater').doc('WW-SEED-J').get());
    await assertFails(
      db.collection('wastewater').doc('WW-EMU-J').set(buildWastewaterPayload('WW-EMU-J', email, false))
    );
  });

  it('Skenario K: self-escalation (user mengubah role / isApproved / menulis roles sendiri) -> DITOLAK', async () => {
    const email = 'operator.k@divaborneo.co.id';
    await seedUserAndRole('uid-k', email, { role: 'Operator' }, { level: 'Operator' });

    const db = testEnv.authenticatedContext('uid-k', { email, email_verified: true }).firestore();
    // Tidak boleh menaikkan role di users/{uid}
    await assertFails(db.collection('users').doc('uid-k').update({ role: 'Admin' }));
    // Tidak boleh mengubah isApproved atau status
    await assertFails(db.collection('users').doc('uid-k').update({ isApproved: true, status: 'Active' }));
    // Tidak boleh menulis roles/{email}
    await assertFails(db.collection('roles').doc(email).set({ level: 'Admin' }));
    // Pembaruan profil aman (nama) tetap diperbolehkan
    await assertSucceeds(db.collection('users').doc('uid-k').update({ name: 'Operator Terverifikasi' }));
  });

  it('Modul tambahan: audit_logs (create BOLEH, update/delete DITOLAK), surfacewater, waste_b3, dan delete wastewater_photos (Operator DITOLAK, Superintendent BOLEH)', async () => {
    const opEmail = 'op.extra@divaborneo.co.id';
    const suptEmail = 'supt.extra@divaborneo.co.id';
    await seedUserAndRole('uid-opx', opEmail, { role: 'Operator' }, { level: 'operator' });
    await seedUserAndRole('uid-suptx', suptEmail, { role: 'Environment Superintendent' }, { level: 'Superintendent' });

    const opDb = testEnv.authenticatedContext('uid-opx', { email: opEmail, email_verified: true }).firestore();
    const suptDb = testEnv.authenticatedContext('uid-suptx', { email: suptEmail, email_verified: true }).firestore();

    // Operator boleh create surfacewater & waste_b3 (WI-) & wastewater_photos & audit_logs
    await assertSucceeds(opDb.collection('surfacewater').doc('SW-EMU-1').set(buildSurfaceWaterPayload('SW-EMU-1', opEmail)));
    await assertSucceeds(opDb.collection('waste_b3').doc('WI-EMU-1').set(buildWasteInPayload('WI-EMU-1', opEmail)));
    await assertSucceeds(opDb.collection('wastewater_photos').doc('WW-PHOTO-1').set(buildWastewaterPhotoPayload('WW-PHOTO-1', opEmail)));
    await assertSucceeds(opDb.collection('audit_logs').doc('LOG-EMU-1').set(buildAuditLogPayload('LOG-EMU-1', 'uid-opx', opEmail)));

    // Operator tidak boleh update/delete audit_logs atau delete wastewater_photos
    await assertFails(opDb.collection('audit_logs').doc('LOG-EMU-1').update({ details: 'Tampered' }));
    await assertFails(opDb.collection('audit_logs').doc('LOG-EMU-1').delete());
    await assertFails(opDb.collection('wastewater_photos').doc('WW-PHOTO-1').delete());

    // Superintendent (lewat alias 'Superintendent') boleh delete wastewater_photos, tetap ditolak ubah/hapus audit_logs
    await assertSucceeds(suptDb.collection('wastewater_photos').doc('WW-PHOTO-1').delete());
    await assertFails(suptDb.collection('audit_logs').doc('LOG-EMU-1').update({ details: 'Tampered' }));
    await assertFails(suptDb.collection('audit_logs').doc('LOG-EMU-1').delete());
  });
});
