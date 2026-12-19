/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { collection, doc, getDocs, setDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db, auth } from './firebaseAuth';
import { INITIAL_STANDARDS_SEED } from '../data/regulations';
import { auditService } from '../services/auditService';
import type { Role } from './roles';
import type { EnvironmentalStandard, GhgActivityData, UserProfile } from '../types';

export interface MigrationReport {
  standardsSeeded: number;
  standardsUpdated: number;
  usersNormalized: number;
  ghgBackfilled: number;
  notes: string[];
}

/**
 * Helper migrasi data aman (idempotent) tanpa menghapus data historis:
 * 1. Menambahkan seed standar yang belum ada (termasuk STD-WW-PERTEK-2025-TSS dengan maxLimit: null / Perlu verifikasi)
 *    serta melengkapi `effectiveTo: '2025-03-25'` dan `effectiveStatus: 'BERLAKU'` pada STD-WW-TSS lama jika belum terisi.
 * 2. Menyelaraskan dokumen user lama yang memiliki `status === 'Active'` tetapi belum memiliki `isApproved: true` atau `isActive`.
 * 3. Menandai dokumen aktivitas GRK lama yang belum memiliki `calculationStatus` atau bernilai null tanpa mengarang angka baru.
 */
export async function runSafeDataMigrations(): Promise<MigrationReport> {
  const report: MigrationReport = {
    standardsSeeded: 0,
    standardsUpdated: 0,
    usersNormalized: 0,
    ghgBackfilled: 0,
    notes: [],
  };
  const actor = auth.currentUser?.email || 'migration';

  // 1. Migrasi Master Baku Mutu (aditif)
  const stdSnap = await getDocs(collection(db, 'standards'));
  const existingStdMap = new Map<string, EnvironmentalStandard>();
  stdSnap.docs.forEach((d) => {
    existingStdMap.set(d.id, { ...(d.data() as EnvironmentalStandard), id: d.id });
  });

  for (const seed of INITIAL_STANDARDS_SEED) {
    const existing = existingStdMap.get(seed.id);
    if (!existing) {
      await setDoc(doc(db, 'standards', seed.id), {
        ...seed,
        createdBy: actor,
        createdAt: serverTimestamp(),
        updatedBy: actor,
        updatedAt: serverTimestamp(),
      });
      report.standardsSeeded++;
      continue;
    }

    // Jika STD-WW-TSS lama masih terbuka tanpa effectiveTo sebelum berlakunya SK Pertek 2025
    if (seed.id === 'STD-WW-TSS' && !existing.effectiveTo) {
      await updateDoc(doc(db, 'standards', seed.id), {
        effectiveTo: '2025-03-25',
        effectiveStatus: existing.effectiveStatus || 'BERLAKU',
        approvalDocNo: existing.approvalDocNo || seed.approvalDocNo,
        decreeDate: existing.decreeDate || seed.decreeDate,
        updatedBy: actor,
        updatedAt: serverTimestamp(),
      });
      report.standardsUpdated++;
    }
  }

  // 2. Normalisasi dokumen user lama agar kompatibel dengan aturan strict AND
  try {
    const usersSnap = await getDocs(collection(db, 'users'));
    for (const uDoc of usersSnap.docs) {
      const u = uDoc.data() as Partial<UserProfile>;
      if (u.status === 'Active' && u.isApproved !== true && u.deleted !== true) {
        await updateDoc(doc(db, 'users', uDoc.id), {
          isApproved: true,
          isActive: u.isActive ?? true,
          deleted: false,
          updatedAt: serverTimestamp(),
        });
        report.usersNormalized++;
      }
    }
  } catch (err: any) {
    report.notes.push(`Lewati migrasi users (butuh hak akses Admin): ${err?.message || 'permission'}`);
  }

  // 3. Backfill calculationStatus pada aktivitas GRK lama
  try {
    const ghgSnap = await getDocs(collection(db, 'ghg_activities'));
    for (const gDoc of ghgSnap.docs) {
      const act = gDoc.data() as Partial<GhgActivityData>;
      if (!act.calculationStatus) {
        const hasVal = typeof act.emissionsTco2e === 'number' && Number.isFinite(act.emissionsTco2e);
        await updateDoc(doc(db, 'ghg_activities', gDoc.id), {
          calculationStatus: hasVal
            ? (act.referenceSourceSnapshot ? 'TERHITUNG' : 'PERLU VERIFIKASI')
            : 'BELUM TERHITUNG',
          calculationNote:
            act.calculationNote ||
            (hasVal
              ? 'Rekaman historis sebelum pemutakhiran snapshot faktor GRK; mohon verifikasi faktor.'
              : 'Belum terhitung.'),
          updatedBy: actor,
          updatedAt: serverTimestamp(),
        });
        report.ghgBackfilled++;
      }
    }
  } catch (err: any) {
    report.notes.push(`Lewati migrasi GRK: ${err?.message || 'error'}`);
  }

  await auditService.createLog({
    collection: 'app_meta',
    recordId: 'safe-migration-v3.1',
    module: 'admin_migration',
    action: 'update',
    details: `Migrasi data aman selesai: +${report.standardsSeeded} standar, ~${report.standardsUpdated} standar diperbarui, ${report.usersNormalized} user diselaraskan, ${report.ghgBackfilled} GRK ditandai.`,
  }).catch(() => {});

  return report;
}

export interface RoleNormalizationItem {
  email: string;
  source: 'roles' | 'users' | 'roles+users';
  oldValue: string;
  newValue: Role;
  note: string;
}

export interface RoleNormalizationReport {
  scannedRoles: number;
  scannedUsers: number;
  fixedCount: number;
  changes: RoleNormalizationItem[];
}

/**
 * Migrasi data peran (khusus Admin):
 * - Memindai koleksi `roles` dan `users`.
 * - Menulis ulang `roles/{email}.level` yang tidak kanonik ke nilai kanonik dari `ROLES`.
 * - Membuat field `level` bila dokumen `roles/{email}` hanya memiliki field `role` (atau kosong, fallback `users.role`).
 * - Menyelaraskan `users/{uid}.role` yang belum kanonik tanpa menghapus data apa pun.
 * - Mencatat perubahan ke `audit_logs` dengan action `'role_change'`.
 */
export async function normalizeRolesData(): Promise<RoleNormalizationReport> {
  const { isCanonicalRole, normalizeRole } = await import('./roles');
  const [rolesSnap, usersSnap] = await Promise.all([
    getDocs(collection(db, 'roles')),
    getDocs(collection(db, 'users')),
  ]);

  const userByEmail = new Map<string, { uid: string; data: Record<string, any> }>();
  usersSnap.docs.forEach((uDoc) => {
    const data = uDoc.data() as Record<string, any>;
    if (typeof data.email === 'string' && data.email.trim()) {
      userByEmail.set(data.email.trim(), { uid: uDoc.id, data });
    }
  });

  const existingRoleEmails = new Set<string>();
  const changes: RoleNormalizationItem[] = [];
  const nowIso = new Date().toISOString();

  // 1. Pindai seluruh dokumen pada koleksi `roles`
  for (const rDoc of rolesSnap.docs) {
    const email = rDoc.id;
    existingRoleEmails.add(email);
    const data = rDoc.data() as Record<string, any>;
    const rawLevel = data.level;
    const hasLevel = typeof rawLevel === 'string' && rawLevel.trim().length > 0;
    const legacyRoleField = typeof data.role === 'string' && data.role.trim().length > 0 ? data.role : null;
    const matchedUser = userByEmail.get(email) || userByEmail.get(email.trim().toLowerCase());
    const userRoleField = matchedUser && typeof matchedUser.data.role === 'string' && matchedUser.data.role.trim().length > 0
      ? matchedUser.data.role
      : null;

    if (!hasLevel) {
      const sourceRaw = legacyRoleField || userRoleField || 'Viewer';
      const targetRole = normalizeRole(sourceRaw);
      const oldDesc = legacyRoleField
        ? `(tanpa field level; role="${legacyRoleField}")`
        : userRoleField
          ? `(tanpa field level; users.role="${userRoleField}")`
          : '(kosong / tanpa field level)';

      await setDoc(doc(db, 'roles', email), {
        level: targetRole,
        updatedAt: nowIso,
      }, { merge: true });

      changes.push({
        email,
        source: 'roles',
        oldValue: oldDesc,
        newValue: targetRole,
        note: 'Menambahkan field level kanonik pada dokumen roles.',
      });
    } else if (!isCanonicalRole(rawLevel)) {
      const targetRole = normalizeRole(rawLevel);
      await setDoc(doc(db, 'roles', email), {
        level: targetRole,
        updatedAt: nowIso,
      }, { merge: true });

      changes.push({
        email,
        source: 'roles',
        oldValue: String(rawLevel),
        newValue: targetRole,
        note: 'Menulis ulang roles.level ke nilai kanonik ROLES.',
      });
    }
  }

  // 2. Pindai dokumen `users` untuk role non-kanonik atau akun aktif tanpa dokumen roles
  for (const uDoc of usersSnap.docs) {
    const u = uDoc.data() as Record<string, any>;
    if (u.deleted === true) continue;
    const email = typeof u.email === 'string' && u.email.trim() ? u.email.trim() : uDoc.id;
    const rawUserRole = u.role;
    const hasCanonicalUserRole = isCanonicalRole(rawUserRole);
    const targetUserRole = normalizeRole(rawUserRole);

    if (!hasCanonicalUserRole) {
      await updateDoc(doc(db, 'users', uDoc.id), {
        role: targetUserRole,
        updatedAt: nowIso,
      });

      let alsoCreatedRoleDoc = false;
      if (u.status === 'Active' && u.isApproved === true && typeof u.email === 'string' && u.email.trim() && !existingRoleEmails.has(u.email.trim())) {
        await setDoc(doc(db, 'roles', u.email.trim()), {
          level: targetUserRole,
          updatedAt: nowIso,
        }, { merge: true });
        existingRoleEmails.add(u.email.trim());
        alsoCreatedRoleDoc = true;
      }

      const existingIdx = changes.findIndex(c => c.email === email);
      if (existingIdx >= 0) {
        changes[existingIdx] = {
          ...changes[existingIdx],
          source: 'roles+users',
          note: `${changes[existingIdx].note} & users.role diselaraskan (${String(rawUserRole ?? '(kosong)')} -> ${targetUserRole}).`,
        };
      } else {
        changes.push({
          email,
          source: alsoCreatedRoleDoc ? 'roles+users' : 'users',
          oldValue: typeof rawUserRole === 'string' && rawUserRole.length > 0 ? rawUserRole : '(kosong)',
          newValue: targetUserRole,
          note: alsoCreatedRoleDoc
            ? 'Menyelaraskan users.role dan membuat roles/{email}.level kanonik.'
            : 'Menyelaraskan users.role ke nilai kanonik ROLES.',
        });
      }
    }
  }

  const report: RoleNormalizationReport = {
    scannedRoles: rolesSnap.size,
    scannedUsers: usersSnap.size,
    fixedCount: changes.length,
    changes,
  };

  if (changes.length > 0) {
    const actor = auth.currentUser?.email || 'Admin';
    const summaryList = changes.slice(0, 12).map(c => `${c.email}: ${c.oldValue} -> ${c.newValue}`).join('; ');
    await auditService.createLog({
      collection: 'roles',
      recordId: 'bulk-role-normalization',
      module: 'role_management',
      action: 'role_change',
      details: `Normalisasi Data Peran oleh ${actor}: ${changes.length} entri diperbaiki (${summaryList}${changes.length > 12 ? '; ...' : ''})`,
      afterData: {
        scannedRoles: report.scannedRoles,
        scannedUsers: report.scannedUsers,
        fixedCount: report.fixedCount,
      },
    });
  }

  return report;
}

