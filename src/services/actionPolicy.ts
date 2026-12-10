/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { isActiveApproved, effectiveRole, type UserProfileLike } from './permissionService';
import { atLeast, type Role } from '../utils/roles';

export type ActionType = 'create' | 'update' | 'delete' | 'approve';

export type PolicyResource =
  | 'wastewater'
  | 'surfacewater'
  | 'domestic_wastewater'
  | 'rainfall'
  | 'nursery'
  | 'nursery_stock_out'
  | 'reclamation_plans'
  | 'reclamation_guarantees'
  | 'reclamation_assessments'
  | 'waste_b3'
  | 'solid_waste'
  | 'documents'
  | 'compliance_events'
  | 'costs'
  | 'amd_treatment'
  | 'air_emission'
  | 'topsoil_erosion'
  | 'biodiversity'
  | 'iadl_risk'
  | 'proper_rkab'
  | 'pertek_slo'
  | 'reporting_calendar'
  | 'external_supervisions'
  | 'ghg_factors'
  | 'ghg_activities'
  | 'waste_storage_rules'
  | 'tps_locations'
  | 'guarantee_obligations'
  | 'compliance_matrix'
  | 'regulatory'
  | 'incidents'
  | 'capa'
  | 'notifications'
  | 'alerts'
  | 'standards'
  | 'wq_locations'
  | 'wastewater_photos'
  | 'evidence_reports'
  | 'roles'
  | 'users'
  | 'app_meta'
  | 'audit_logs';

/**
 * Matriks otoritas aksi minimum per resource — sinkron 1-to-1 dengan `firestore.rules`.
 * Admin (Rank 5) selalu diizinkan (superuser invariant) selama akun aktif & disetujui.
 */
export const ACTION_MIN_ROLE: Record<PolicyResource, Partial<Record<ActionType, Role | null>>> = {
  wastewater: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent', approve: 'Environment Superintendent' },
  surfacewater: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent', approve: 'Environment Superintendent' },
  domestic_wastewater: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent', approve: 'Environment Superintendent' },
  rainfall: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  nursery: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  nursery_stock_out: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  reclamation_plans: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  reclamation_guarantees: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent', approve: 'Environment Superintendent' },
  reclamation_assessments: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent', approve: 'Environment Superintendent' },
  waste_b3: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent', approve: 'Environment Superintendent' },
  solid_waste: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  documents: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Manager' },
  compliance_events: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  costs: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Manager' },
  amd_treatment: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  air_emission: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  topsoil_erosion: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  biodiversity: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  iadl_risk: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  proper_rkab: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent', approve: 'Environment Superintendent' },
  pertek_slo: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent' },
  reporting_calendar: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent' },
  external_supervisions: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  ghg_factors: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent' },
  ghg_activities: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  waste_storage_rules: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent' },
  tps_locations: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent' },
  guarantee_obligations: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Superintendent' },
  compliance_matrix: { create: 'Environment Superintendent', update: 'Operator', delete: 'Environment Superintendent' },
  regulatory: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Manager' },
  incidents: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  capa: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  notifications: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  alerts: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  standards: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Environment Manager' },
  wq_locations: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: null },
  wastewater_photos: { create: 'Operator', update: 'Operator', delete: 'Environment Superintendent' },
  evidence_reports: { create: 'Operator', update: 'Foreman', delete: null, approve: 'Environment Manager' },
  roles: { create: 'Environment Manager', update: 'Environment Manager', delete: 'Admin' },
  users: { create: 'Viewer', update: 'Environment Manager', delete: 'Admin', approve: 'Environment Manager' },
  app_meta: { create: 'Environment Superintendent', update: 'Environment Superintendent', delete: 'Admin' },
  audit_logs: { create: 'Viewer', update: null, delete: null },
};

/**
 * Mengevaluasi apakah profil user diperbolehkan melakukan aksi tertentu pada resource.
 * - Akun yang belum aktif/disetujui selalu ditolak.
 * - Admin (Rank 5) selalu diizinkan (kecuali delete=null yang diblokir Rules secara absolut, mis. evidence_reports/audit_logs).
 */
export function canPerform(
  profile: UserProfileLike | null | undefined,
  resource: PolicyResource,
  action: ActionType
): boolean {
  if (!isActiveApproved(profile)) {
    return false;
  }
  const role = effectiveRole(profile);
  const policy = ACTION_MIN_ROLE[resource];
  if (!policy) return role === 'Admin';
  const minRole = policy[action];
  if (minRole === null) {
    return false;
  }
  if (role === 'Admin') {
    return true;
  }
  if (!minRole) {
    return false;
  }
  return atLeast(role, minRole);
}
