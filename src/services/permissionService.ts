/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from '../utils/firebaseAuth';
import { PermissionMatrixMap } from '../types';
import {
  Role,
  DEFAULT_ROLE,
  normalizeRole,
  atLeast,
} from '../utils/roles';

export type { Role };

let cachedPermissionMatrix: PermissionMatrixMap | null = null;

export function setCachedPermissionMatrix(matrix: PermissionMatrixMap | null): void {
  cachedPermissionMatrix = matrix;
}

export function getCachedPermissionMatrix(): PermissionMatrixMap | null {
  return cachedPermissionMatrix;
}

export function normalizeModuleKey(moduleKey: string): string {
  if (moduleKey === 'approval') return 'registration_approval';
  return moduleKey;
}

export function canRead(): boolean {
  return !!auth.currentUser;
}

export async function refreshAndGetClaims(): Promise<Record<string, any>> {
  const user = auth.currentUser;
  if (!user) return {};
  const token = await user.getIdTokenResult(true);
  return token.claims;
}

export interface UserProfileLike {
  role?: string;
  level?: string;
  status?: string;
  isApproved?: boolean;
  isActive?: boolean;
  deleted?: boolean;
}

const BLOCKED_USER_STATUSES = new Set([
  'Disabled',
  'Deleted',
  'Rejected',
  'Suspended',
  'Pending',
]);

/**
 * Memastikan pengguna aktif DAN telah disetujui secara sah.
 * Menolak kondisi OR yang dapat meloloskan status Active tanpa isApproved == true,
 * serta menolak status Pending, Rejected, Suspended, Disabled, atau Deleted.
 */
export function isActiveApproved(profile: UserProfileLike | null | undefined): boolean {
  if (!profile) return false;
  if (profile.status && BLOCKED_USER_STATUSES.has(profile.status)) {
    return false;
  }
  return (
    profile.status === 'Active' &&
    profile.isApproved === true &&
    profile.isActive !== false &&
    profile.deleted !== true
  );
}

export function effectiveRole(profile: UserProfileLike | null | undefined): Role {
  if (!isActiveApproved(profile)) {
    return DEFAULT_ROLE;
  }
  const rawRole = profile?.level ?? profile?.role;
  return normalizeRole(rawRole);
}

export function canWrite(profile: UserProfileLike | null | undefined): boolean {
  if (!auth.currentUser || !isActiveApproved(profile)) {
    return false;
  }
  return atLeast(effectiveRole(profile), 'Operator');
}

export function canCreate(profile: UserProfileLike | null | undefined): boolean {
  return canWrite(profile);
}

export function canEdit(profile: UserProfileLike | null | undefined): boolean {
  return canWrite(profile);
}

export function canDelete(profile: UserProfileLike | null | undefined): boolean {
  if (!auth.currentUser || !isActiveApproved(profile)) {
    return false;
  }
  return atLeast(effectiveRole(profile), 'Environment Superintendent');
}

export function canApprove(profile: UserProfileLike | null | undefined): boolean {
  if (!auth.currentUser || !isActiveApproved(profile)) {
    return false;
  }
  return atLeast(effectiveRole(profile), 'Environment Superintendent');
}

export function isSuperintendent(profile: UserProfileLike | null | undefined): boolean {
  if (!isActiveApproved(profile)) return false;
  return atLeast(effectiveRole(profile), 'Environment Superintendent');
}

export function isAdmin(profile: UserProfileLike | null | undefined): boolean {
  if (!isActiveApproved(profile)) return false;
  return atLeast(effectiveRole(profile), 'Environment Manager');
}

export function isStrictAdmin(profile: UserProfileLike | null | undefined): boolean {
  if (!isActiveApproved(profile)) return false;
  return effectiveRole(profile) === 'Admin';
}

export const MODULE_MIN_ROLE: Record<string, Role> = {
  registration_approval: 'Environment Manager',
  user_management: 'Environment Manager',
  role_management: 'Admin',
  backup_restore: 'Admin',
  standards_master: 'Environment Superintendent',
  executive: 'Environment Superintendent',
  proper_rkab: 'Environment Superintendent',
  regulatory_watch: 'Environment Superintendent',
  costs: 'Environment Superintendent',
  audit_log: 'Environment Superintendent',
  dashboard: 'Viewer',
  monitoring: 'Viewer',
  amd_treatment: 'Viewer',
  domestic_wastewater: 'Viewer',
  air_emission: 'Viewer',
  ghg_inventory: 'Viewer',
  surfacewater: 'Viewer',
  rainfall: 'Viewer',
  evidence: 'Viewer',
  reclamation: 'Viewer',
  reclamation_guarantee: 'Environment Superintendent',
  topsoil_erosion: 'Viewer',
  biodiversity: 'Viewer',
  nursery: 'Viewer',
  waste: 'Viewer',
  solid_waste: 'Viewer',
  documents: 'Viewer',
  pertek_slo: 'Viewer',
  compliance_matrix: 'Viewer',
  reporting_calendar: 'Viewer',
  iadl_risk: 'Viewer',
  supervision: 'Viewer',
  findings: 'Viewer',
  incidents: 'Viewer',
  notifications: 'Viewer',
  reports: 'Viewer',
};

export const AUDITOR_READONLY_MODULES = new Set<string>([
  'audit_log',
  'compliance_matrix',
  'regulatory_watch',
  'proper_rkab',
  'costs',
  'reclamation_guarantee',
]);

export function isHardcodedModuleAllowed(role: Role, moduleKey: string): boolean {
  const normalized = normalizeModuleKey(moduleKey);
  if (role === 'Auditor' && AUDITOR_READONLY_MODULES.has(normalized)) {
    return true;
  }
  const requiredRole = MODULE_MIN_ROLE[normalized] ?? 'Admin';
  return atLeast(role, requiredRole);
}

/**
 * Evaluasi akses modul UI secara **restrict-only**:
 * - Matriks `/app_meta/permission_matrix` hanya dapat menyembunyikan/membatasi modul
 *   (`false`) untuk peran tertentu; tidak pernah menaikkan hak di atas `MODULE_MIN_ROLE`
 *   ataupun melemahkan Firestore Rules.
 */
export function canAccessModule(
  profile: UserProfileLike | null | undefined,
  moduleKey: string,
  matrixOverride?: PermissionMatrixMap | null
): boolean {
  if (!isActiveApproved(profile)) {
    return false;
  }
  const role = effectiveRole(profile);
  if (role === 'Admin') {
    return true;
  }
  const normalized = normalizeModuleKey(moduleKey);
  if (!isHardcodedModuleAllowed(role, normalized)) {
    return false;
  }
  const effMatrix = matrixOverride !== undefined ? matrixOverride : cachedPermissionMatrix;
  if (!effMatrix || typeof effMatrix !== 'object') {
    return true;
  }
  const roleMap = effMatrix[role];
  if (!roleMap || typeof roleMap !== 'object') {
    return true;
  }
  if (roleMap[normalized] === false) {
    return false;
  }
  if (normalized !== moduleKey && roleMap[moduleKey] === false) {
    return false;
  }
  return true;
}
