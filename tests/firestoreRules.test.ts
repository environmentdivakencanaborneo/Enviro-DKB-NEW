import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const rulesContent = fs.readFileSync(rulesPath, 'utf-8');

function extractBlock(marker: string, nextMarker?: string): string {
  const start = rulesContent.indexOf(marker);
  assert.ok(start >= 0, `Marker "${marker}" tidak ditemukan di firestore.rules`);
  if (!nextMarker) return rulesContent.slice(start);
  const end = rulesContent.indexOf(nextMarker, start + marker.length);
  return end >= 0 ? rulesContent.slice(start, end) : rulesContent.slice(start);
}

describe('Keamanan Firestore Rules Revisi 06 — Invarian Statis & Aturan Akses (Section 7.B)', () => {
  it('1 & 2. Pengguna tanpa login dan email belum terverifikasi ditolak oleh isVerifiedUser() & isActiveMember()', () => {
    const verifiedFn = extractBlock('function isVerifiedUser()', 'function isApprovedUser()');
    assert.ok(verifiedFn.includes('request.auth != null'));
    assert.ok(verifiedFn.includes('request.auth.token.email_verified == true'));

    const activeMemberFn = extractBlock('function isActiveMember()', 'function getUserRole()');
    assert.ok(activeMemberFn.includes('isVerifiedUser() && isApprovedUser()'));
  });

  it('3 & 4. Akun Pending/Suspended/Disabled/Deleted ditolak; hanya Active+isApproved==true yang lulus isApprovedUser()', () => {
    const approvedFn = extractBlock('function isApprovedUser()', 'function isActiveMember()');
    assert.ok(approvedFn.includes("userDoc.get('isApproved', false) == true"));
    assert.ok(approvedFn.includes("userDoc.get('status', '') == 'Active'"));
    assert.ok(approvedFn.includes("'Suspended'"));
    assert.ok(approvedFn.includes("'Pending'"));
    assert.ok(approvedFn.includes("'Disabled'"));
    assert.ok(approvedFn.includes("'Rejected'"));
    assert.ok(approvedFn.includes("'Deleted'"));
    assert.ok(approvedFn.includes("userDoc.get('isActive', true) != false"));
    assert.ok(approvedFn.includes("userDoc.get('deleted', false) != true"));
    assert.ok(!approvedFn.includes("isApproved == true || userDoc.get('status'"), 'Tidak boleh memakai OR antara isApproved dan status');
  });

  it('5, 6 & 10. Operator tidak dapat mengubah role, menyetujui akun, atau memanipulasi status Active pada registrasi/update profil', () => {
    const usersBlock = extractBlock('match /users/{userId}', '// --- COLLECTION: roles ---');
    // Self-registration dikunci ke Viewer + Pending + isApproved == false
    assert.ok(usersBlock.includes("request.resource.data.role == 'Viewer'"));
    assert.ok(usersBlock.includes('request.resource.data.isApproved == false'));
    assert.ok(usersBlock.includes("request.resource.data.status == 'Pending'"));

    // Update oleh pemilik akun melarang modifikasi kolom eskalasi hak akses
    assert.ok(usersBlock.includes('affectedKeys().hasAny(['));
    for (const guardedKey of ['role', 'isApproved', 'status', 'isActive', 'deleted', 'approvedBy', 'approvedAt']) {
      assert.ok(usersBlock.includes(`'${guardedKey}'`), `Field ${guardedKey} harus dikunci dari self-update`);
    }

    // Koleksi roles hanya dapat ditulis oleh Strict Admin yang aktif
    const rolesBlock = extractBlock('match /roles/{email}', '// --- COLLECTION: audit_logs');
    assert.ok(rolesBlock.includes('allow create, update, delete: if isActiveMember() && isStrictAdmin();'));
  });

  it('7 & 8. Audit log bersifat immutable append-only dan memblokir field tambahan dengan keys().hasOnly', () => {
    const auditFn = extractBlock('function vAuditLog()', 'function vNotification()');
    assert.ok(auditFn.includes('d.keys().hasOnly(['));
    assert.ok(auditFn.includes('d.uid == request.auth.uid'));
    assert.ok(auditFn.includes('d.user == request.auth.token.email'));
    assert.ok(auditFn.includes('d.timestamp == request.time'));

    const auditMatch = extractBlock('match /audit_logs/{logId}', '// --- COLLECTION: app_meta ---');
    assert.ok(auditMatch.includes('allow update: if false;'));
    assert.ok(auditMatch.includes('allow delete: if false;'));
  });

  it('9. Pengelolaan data sensitif & pemisahan wewenang Evidence / Standards / Regulatory / Public Verify ditegakkan', () => {
    // Public QR verification hanya allow get (anti-enumerasi list: false)
    const verifyBlock = extractBlock('match /evidence_verify/{token}', '// Environmental Monitoring Collections');
    assert.ok(verifyBlock.includes('allow get: if true;'));
    assert.ok(verifyBlock.includes('allow list: if false;'));
    assert.ok(verifyBlock.includes('allow delete: if false;'));

    // Pemisahan penandatangan Evidence (prepared != reviewed != approved + snapshotHash lock)
    const evidenceBlock = extractBlock('match /evidence_reports/{id}', '// Counters');
    assert.ok(evidenceBlock.includes('signatures.reviewed.email != resource.data.signatures.prepared.email'));
    assert.ok(evidenceBlock.includes('signatures.approved.email != resource.data.signatures.prepared.email'));
    assert.ok(evidenceBlock.includes('request.resource.data.snapshotHash == resource.data.snapshotHash'));

    // Master baku mutu & regulatory hanya boleh diubah minimal Superintendent
    const standardsBlock = extractBlock('match /standards/{docId}', '// --- DOMAIN DATA COLLECTIONS ---');
    assert.ok(standardsBlock.includes('isActiveMember() && isSuperintendent() && vEnvironmentalStandard()'));

    const regBlock = extractBlock('match /regulatory/{regId}', '// Incidents');
    assert.ok(regBlock.includes('isActiveMember() && isSuperintendent() && vRegulatory()'));
  });

  it('11. Resolusi peran Firestore Rules konsisten dengan klien melalui canonicalRole(), fallback aman, dan roleRank()', () => {
    const getRoleFn = extractBlock('function getUserRole()', 'function canonicalRole(');
    assert.ok(getRoleFn.includes(".get('level', null)"), 'Harus memakai .get(level, null) agar tidak error saat field level kosong');
    assert.ok(getRoleFn.includes(".get('role', 'Viewer')"), 'Harus fallback ke users/{uid}.get(role, Viewer)');
    assert.ok(getRoleFn.includes('canonicalRole('));

    const canonFn = extractBlock('function canonicalRole(raw)', 'function roleRank()');
    assert.ok(canonFn.includes('raw.trim().lower()'));
    assert.ok(canonFn.includes("'environment superintendent': 'Environment Superintendent'"));
    assert.ok(canonFn.includes("'superintendent': 'Environment Superintendent'"));
    assert.ok(canonFn.includes("'supervisor': 'Foreman'"));
    assert.ok(canonFn.includes(".get(trimmed, 'Viewer')"));

    const rankFn = extractBlock('function roleRank()', 'function isBreakGlassAdmin()');
    assert.ok(rankFn.includes("'Foreman': 2.5"));
    assert.ok(rankFn.includes("'Environment Superintendent': 3"));
    assert.ok(rankFn.includes("'Admin': 5"));

    const rolePredicates = extractBlock('function isAdmin()', '// --- DOMAIN VALIDATORS ---');
    assert.ok(rolePredicates.includes('isBreakGlassAdmin()'));
    assert.ok(rolePredicates.includes('roleRank() >= 4'));
    assert.ok(rolePredicates.includes('roleRank() >= 5'));
    assert.ok(rolePredicates.includes('roleRank() >= 3'));
    assert.ok(rolePredicates.includes('roleRank() >= 2.5'));
    assert.ok(rolePredicates.includes('roleRank() >= 2'));
    assert.ok(rolePredicates.includes('roleRank() >= 1'));
  });
});

