/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp } from 'firebase/app';
import { 
  getAuth, 
  signInWithPopup, 
  GoogleAuthProvider, 
  onAuthStateChanged, 
  User, 
  signOut 
} from 'firebase/auth';
import { 
  getFirestore 
} from 'firebase/firestore';
import { logger } from './logger';
import { triggerToast, getAuthRoleDiagnostics } from './errorHandler';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase App
const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
const dbId = (firebaseConfig as any).firestoreDatabaseId;
export const db = (dbId && dbId !== '(default)') ? getFirestore(app, dbId) : getFirestore(app);

// --- Firestore Hardened Error Handlers ---
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    rawRolesLevel?: string | null;
    rawUsersRole?: string | null;
    effectiveRole?: string;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): void {
  const diag = getAuthRoleDiagnostics();
  const accountEmail = auth.currentUser?.email || diag.email || '(tidak diketahui)';
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid || diag.uid,
      email: accountEmail,
      emailVerified: auth.currentUser?.emailVerified ?? diag.emailVerified,
      rawRolesLevel: diag.rawRolesLevel,
      rawUsersRole: diag.rawUsersRole,
      effectiveRole: diag.effectiveRole,
    },
    operationType,
    path
  };

  logger.error('Firestore Error:', errInfo);

  const errString = error instanceof Error ? error.message : String(error);
  const moduleName = path || 'data';
  const isPermissionDenied =
    errString.includes('permission-denied') ||
    errString.includes('permission_denied') ||
    errString.includes('Missing or insufficient permissions');

  const isWriteOp = operationType !== OperationType.GET && operationType !== OperationType.LIST;
  const userMessage = isPermissionDenied
    ? isWriteOp
      ? `Akses ditolak pada modul ${moduleName}. Akun: ${accountEmail} (peran efektif klien: ${diag.effectiveRole}). Minta Admin memeriksa roles/{email}.level.`
      : `Akses ditolak pada modul ${moduleName}. Akun: ${accountEmail} (peran efektif klien: ${diag.effectiveRole}).`
    : `Terjadi gangguan koneksi data pada modul ${moduleName}.`;

  triggerToast(userMessage, 'error');
}

