/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const ROLES = [
  'Admin',
  'Environment Manager',
  'Environment Superintendent',
  'Foreman',
  'Operator',
  'Auditor',
  'Viewer',
] as const;

export type Role = (typeof ROLES)[number];

export const MANAGER_ASSIGNABLE_ROLES: readonly Role[] = [
  'Viewer',
  'Auditor',
  'Operator',
  'Foreman',
  'Environment Superintendent',
] as const;

export const DEFAULT_ROLE: Role = 'Viewer';

export const ROLE_RANK: Record<Role, number> = {
  Viewer: 0,
  Auditor: 1,
  Operator: 2,
  Foreman: 2.5,
  'Environment Superintendent': 3,
  'Environment Manager': 4,
  Admin: 5,
};

export const LEGACY_ROLE_MAP: Record<string, Role> = {
  User: 'Viewer',
  Pending: 'Viewer',
  ADMIN: 'Admin',
  admin: 'Admin',
  'Super Admin': 'Admin',
  'Env Manager': 'Environment Manager',
  Manager: 'Environment Manager',
  Superintendent: 'Environment Superintendent',
  SUPERINTENDENT: 'Environment Superintendent',
  Supervisor: 'Foreman',
  OPERATOR: 'Operator',
  operator: 'Operator',
};

export function toRole(raw: unknown): Role {
  if (typeof raw !== 'string') return DEFAULT_ROLE;
  const trimmed = raw.trim();
  const found = ROLES.find((r) => r.toLowerCase() === trimmed.toLowerCase());
  return found ?? DEFAULT_ROLE;
}

export function normalizeRole(raw: unknown): Role {
  if (typeof raw !== 'string') return DEFAULT_ROLE;
  const trimmed = raw.trim();
  if (trimmed in LEGACY_ROLE_MAP) {
    return LEGACY_ROLE_MAP[trimmed];
  }
  const lower = trimmed.toLowerCase();
  for (const [legacyKey, mappedRole] of Object.entries(LEGACY_ROLE_MAP)) {
    if (legacyKey.toLowerCase() === lower) {
      return mappedRole;
    }
  }
  return toRole(trimmed);
}

export function atLeast(role: Role, minimum: Role): boolean {
  return (ROLE_RANK[role] ?? 0) >= (ROLE_RANK[minimum] ?? 0);
}

export const BREAK_GLASS_EMAILS = [
  'environmentdivakencanaborneo@gmail.com',
  'admin@divaborneo.co.id',
] as const;

export function roleDocIdFor(email: string | null | undefined): string {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

export function isBreakGlassEmail(email: string | null | undefined): boolean {
  const normalized = roleDocIdFor(email);
  return (BREAK_GLASS_EMAILS as readonly string[]).includes(normalized);
}

export function hasUsableClaimRole(claims: Record<string, unknown> | null | undefined): boolean {
  return Boolean(claims && typeof claims.role === 'string' && claims.role.trim().length > 0);
}

export interface ResolveAuthoritativeRoleParams {
  email?: string | null;
  roleDocLevel?: unknown;
  claimsRole?: unknown;
  roleClaimsEnabled?: boolean;
}

export function resolveAuthoritativeRole(params: ResolveAuthoritativeRoleParams): Role {
  if (isBreakGlassEmail(params.email)) {
    return 'Admin';
  }
  if (typeof params.roleDocLevel === 'string' && params.roleDocLevel.trim().length > 0) {
    return normalizeRole(params.roleDocLevel);
  }
  if (
    params.roleClaimsEnabled &&
    typeof params.claimsRole === 'string' &&
    params.claimsRole.trim().length > 0
  ) {
    return normalizeRole(params.claimsRole);
  }
  return DEFAULT_ROLE;
}

