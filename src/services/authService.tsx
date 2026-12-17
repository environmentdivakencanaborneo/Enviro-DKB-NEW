/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { 
  User, 
  signInWithPopup, 
  reauthenticateWithPopup,
  linkWithPopup,
  GoogleAuthProvider, 
  signOut as firebaseSignOut, 
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  reload,
  updateProfile
} from 'firebase/auth';
import { doc, getDoc, getDocFromCache, setDoc, updateDoc, onSnapshot, serverTimestamp } from 'firebase/firestore';
import { auth, db } from '../utils/firebaseAuth';
import { FirestoreTimestampValue, UserProfile } from '../types';
import { canWrite, isActiveApproved } from './permissionService';
import { auditService, setAuditActorContext } from './auditService';
import {
  isBreakGlassEmail,
  resolveAuthoritativeRole,
  roleDocIdFor,
  hasUsableClaimRole,
  normalizeRole,
} from '../utils/roles';
import { clearAllUserCaches } from '../utils/googleSync';
import { getCachedFeatureFlags } from './featureFlagService';
import { getTimeMs } from '../utils/dateUtils';

export interface RegisterUserData {
  fullName: string;
  email: string;
  phone: string;
  department: string;
  position: string;
  site: string;
  nik?: string;
  photoURL?: string;
  password?: string;
}

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  token: string | null;
  loading: boolean;
  isNewUser: boolean;
  authError: string | null;
  hasWriteAuthority: boolean;
  emailVerified: boolean;
  loginWithGoogle: () => Promise<void>;
  connectGoogleDrive: () => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  registerUser: (data: RegisterUserData) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  checkEmailVerification: () => Promise<boolean>;
  sendPasswordReset: (email: string) => Promise<void>;
  registerProfile: (name: string, company: string, role: string) => Promise<void>;
  updateUserProfile: (name: string, company: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Helper to enforce timeouts on Firestore operations and prevent infinite loading
const withTimeout = <T,>(
  promise: Promise<T>,
  timeoutMs = 8000,
  errorMsg = "Koneksi Firestore mengalami batas waktu. Periksa koneksi internet Anda."
): Promise<T> => {
  let timerId: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timerId = setTimeout(() => reject(new Error(errorMsg)), timeoutMs);
    }),
  ]).finally(() => {
    if (timerId !== undefined) clearTimeout(timerId);
  });
};

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [isNewUser, setIsNewUser] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const clearAuthError = () => setAuthError(null);

  // Safeguard: Force disable full screen loader after 16 seconds under any circumstance
  useEffect(() => {
    const timer = setTimeout(() => {
      setLoading((prev) => {
        if (prev) {
          console.warn("Loading safeguard timeout reached (16s). Disabling loading state.");
          return false;
        }
        return false;
      });
    }, 16000);
    return () => clearTimeout(timer);
  }, []);

  const lastUidRef = useRef<string | null>(null);
  const inFlightProfileFetchesRef = useRef<Map<string, Promise<UserProfile | null>>>(new Map());

  const fetchUserProfile = (firebaseUser: User): Promise<UserProfile | null> => {
    const existing = inFlightProfileFetchesRef.current.get(firebaseUser.uid);
    if (existing) {
      return existing;
    }

    const promise = (async (): Promise<UserProfile | null> => {
      try {
        // Reload hanya bila emailVerified belum true (menghindari panggilan ekstra saat login Google)
        if (!firebaseUser.emailVerified) {
          try {
            await reload(firebaseUser);
          } catch {
            // non-fatal jika offline
          }
        }

        if (!firebaseUser.emailVerified) {
          setProfile(null);
          setIsNewUser(false);
          setAuthError(null);
          return null;
        }

        const userRef = doc(db, 'users', firebaseUser.uid);

        let userDoc;
        try {
          userDoc = await withTimeout(
            getDoc(userRef),
            15000,
            "Gagal membaca data pengguna dari Firestore (timeout). Silakan coba lagi."
          );
        } catch (readErr) {
          try {
            const cachedDoc = await getDocFromCache(userRef);
            if (cachedDoc.exists()) {
              userDoc = cachedDoc;
            } else {
              throw readErr;
            }
          } catch {
            throw readErr;
          }
        }

        if (userDoc.exists()) {
          const data = userDoc.data() as Partial<UserProfile> & {
            deleted?: boolean;
            createdAt?: FirestoreTimestampValue;
            updatedAt?: FirestoreTimestampValue;
          };
          const email = firebaseUser.email || data.email || '';
          const flags = getCachedFeatureFlags();
          const isBreakGlass = isBreakGlassEmail(email);

          // Jika akun break-glass terjebak pada status Pending awal (belum disetujui),
          // aktifkan profilnya secara aman sesuai otorisasi break-glass.
          let workingData = { ...data };
          if (
            isBreakGlass &&
            workingData.status === 'Pending' &&
            workingData.isApproved === false &&
            workingData.isActive !== false &&
            workingData.deleted !== true
          ) {
            try {
              await updateDoc(userRef, {
                status: 'Active',
                isApproved: true,
                role: 'Admin',
                emailVerified: true,
                updatedAt: serverTimestamp(),
              });
              workingData = {
                ...workingData,
                status: 'Active',
                isApproved: true,
                role: 'Admin',
                emailVerified: true,
              };
            } catch {
              // fallback lanjut pembacaan profil; rules menentukan akses selanjutnya
            }
          }

          let roleDocLevel: unknown = undefined;
          if (!isBreakGlass && email) {
            const lowerId = roleDocIdFor(email);
            const lowerRoleRef = doc(db, 'roles', lowerId);
            try {
              let roleDoc = await withTimeout(
                getDoc(lowerRoleRef),
                8000,
                "Timeout membaca peran pengguna dari Firestore."
              );
              if (!roleDoc.exists() && email.trim() !== lowerId) {
                roleDoc = await withTimeout(
                  getDoc(doc(db, 'roles', email.trim())),
                  8000,
                  "Timeout membaca peran pengguna dari Firestore."
                );
              }
              if (roleDoc.exists()) {
                roleDocLevel = roleDoc.data()?.level;
              }
            } catch {
              try {
                const cachedRole = await getDocFromCache(lowerRoleRef);
                if (cachedRole.exists()) {
                  roleDocLevel = cachedRole.data()?.level;
                }
              } catch {
                // non-fatal, fallback ke custom claim (jika aktif) atau Viewer
              }
            }
          }

          let claimsRole: unknown = undefined;
          if (!isBreakGlass && !roleDocLevel && flags.roleClaims) {
            try {
              const idTokenRes = await firebaseUser.getIdTokenResult();
              if (hasUsableClaimRole(idTokenRes.claims)) {
                claimsRole = idTokenRes.claims.role;
              }
            } catch {
              // non-fatal
            }
          }

          const effectiveUserRole = resolveAuthoritativeRole({
            email,
            roleDocLevel,
            claimsRole,
            roleClaimsEnabled: flags.roleClaims,
          });

          const blockedStatuses = ['Disabled', 'Deleted', 'Rejected', 'Pending', 'Suspended'];
          const isBlocked =
            (workingData.status && blockedStatuses.includes(workingData.status)) ||
            workingData.deleted === true ||
            workingData.isActive === false;
          const resolvedStatus = workingData.status || 'Pending';
          const isApproved = isBlocked
            ? false
            : resolvedStatus === 'Active' && workingData.isApproved === true;
          const isActive = isBlocked
            ? false
            : workingData.isActive !== false && workingData.deleted !== true;

          const createdAtMs = getTimeMs(workingData.createdAt);
          const updatedAtMs = getTimeMs(workingData.updatedAt);
          const createdAtStr = createdAtMs > 0 ? new Date(createdAtMs).toISOString() : new Date().toISOString();
          const updatedAtStr = updatedAtMs > 0 ? new Date(updatedAtMs).toISOString() : new Date().toISOString();

          const updatedProfile: UserProfile = {
            ...workingData,
            uid: firebaseUser.uid,
            name: workingData.fullName || workingData.displayName || workingData.name || firebaseUser.displayName || 'Pengguna',
            fullName: workingData.fullName || workingData.displayName || workingData.name || firebaseUser.displayName || 'Pengguna',
            displayName: workingData.displayName || workingData.fullName || workingData.name || firebaseUser.displayName || 'Pengguna',
            email: email || '',
            photoURL: firebaseUser.photoURL || workingData.photoURL || '',
            role: normalizeRole(effectiveUserRole),
            status: resolvedStatus,
            isApproved,
            isActive,
            emailVerified: Boolean(firebaseUser.emailVerified),
            createdAt: createdAtStr,
            updatedAt: updatedAtStr
          };

          setAuditActorContext(updatedProfile.role, updatedProfile.fullName);
          setProfile(updatedProfile);
          setIsNewUser(false);
          setAuthError(null);
          return updatedProfile;
        } else {
          // Document users/{uid} does NOT exist:
          // Akun reguler dibuat sebagai Viewer + Pending; akun break-glass aktif sebagai Admin
          const isBreakGlass = isBreakGlassEmail(firebaseUser.email);
          const defaultFirestoreData = {
            uid: firebaseUser.uid,
            email: firebaseUser.email || '',
            displayName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Pengguna',
            fullName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Pengguna',
            name: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Pengguna',
            photoURL: firebaseUser.photoURL || '',
            company: 'PT Diva Kencana Borneo',
            phone: '',
            department: isBreakGlass ? 'KPL / Environmental' : 'Umum',
            position: isBreakGlass ? 'Administrator' : 'Staff',
            site: 'Main Site',
            status: (isBreakGlass ? 'Active' : 'Pending') as 'Active' | 'Pending',
            role: isBreakGlass ? 'Admin' : 'Viewer',
            isApproved: isBreakGlass,
            emailVerified: Boolean(firebaseUser.emailVerified),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastLogin: new Date().toISOString(),
            loginCount: 1,
            approvedBy: isBreakGlass ? 'system-break-glass' : null,
            approvedAt: null,
            isActive: true,
            deleted: false
          };

          await withTimeout(
            setDoc(userRef, defaultFirestoreData),
            15000,
            "Gagal membuat dokumen pengguna baru di Firestore (timeout)."
          );

          const defaultProfileState: UserProfile = {
            ...defaultFirestoreData,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };

          setAuditActorContext(defaultProfileState.role, defaultProfileState.fullName);
          setProfile(defaultProfileState);
          setIsNewUser(false);
          setAuthError(null);
          return defaultProfileState;
        }
      } catch (error: unknown) {
        console.error("Error fetching/creating user profile in Firestore:", error);
        const errMsg = error instanceof Error ? error.message : "Gagal memuat profil pengguna dari Firestore.";
        setAuthError(errMsg);
        setAuditActorContext(null, null);
        setProfile(null);
        throw error;
      }
    })().finally(() => {
      inFlightProfileFetchesRef.current.delete(firebaseUser.uid);
    });

    inFlightProfileFetchesRef.current.set(firebaseUser.uid, promise);
    return promise;
  };

  const refreshProfile = async () => {
    if (auth.currentUser) {
      try {
        await fetchUserProfile(auth.currentUser);
      } catch (e) {
        console.warn("refreshProfile failed:", e);
      }
    }
  };

  const resendVerificationEmail = async () => {
    if (!auth.currentUser) {
      throw new Error('Tidak ada sesi pendaftaran yang aktif.');
    }
    await sendEmailVerification(auth.currentUser);
  };

  const checkEmailVerification = async (): Promise<boolean> => {
    if (!auth.currentUser) return false;
    await reload(auth.currentUser);
    await auth.currentUser.getIdToken(true);
    if (auth.currentUser.emailVerified) {
      await fetchUserProfile(auth.currentUser);
      return true;
    }
    return false;
  };

  // Monitor Auth Changes
  useEffect(() => {
    let isMounted = true;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setLoading(true);
      if (isMounted) setAuthError(null);

      try {
        if (firebaseUser) {
          if (lastUidRef.current && lastUidRef.current !== firebaseUser.uid) {
            clearAllUserCaches();
          }
          lastUidRef.current = firebaseUser.uid;
          if (isMounted) setUser(firebaseUser);
          await firebaseUser.getIdToken().catch(() => {});
          await fetchUserProfile(firebaseUser);

          try {
            await firebaseUser.getIdToken(true);
            const storedToken = sessionStorage.getItem(`gat_${firebaseUser.uid}`);
            if (storedToken && isMounted) {
              setToken(storedToken);
            }
          } catch (e) {
            console.warn('Gagal memulihkan token Google:', e);
          }
        } else {
          if (lastUidRef.current) {
            clearAllUserCaches();
          }
          lastUidRef.current = null;
          if (isMounted) {
            setAuditActorContext(null, null);
            setUser(null);
            setProfile(null);
            setToken(null);
            setIsNewUser(false);
          }
        }
      } catch (error: unknown) {
        console.error("onAuthStateChanged error:", error);
        if (isMounted) {
          setAuthError(error instanceof Error ? error.message : "Gagal memverifikasi status autentikasi.");
        }
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, []);

  // [K-03] Refresh ID token otomatis ketika Cloud Function memperbarui users/{uid}.claimsUpdatedAt
  const lastClaimsUpdatedAtRef = useRef<string | null>(null);
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || !user?.emailVerified) {
      lastClaimsUpdatedAtRef.current = null;
      return;
    }

    const unsub = onSnapshot(
      doc(db, 'users', uid),
      async (snap) => {
        if (!snap.exists()) return;
        const rawTs = snap.data()?.claimsUpdatedAt;
        if (!rawTs) return;
        const tsKey =
          typeof rawTs?.toMillis === 'function'
            ? String(rawTs.toMillis())
            : typeof rawTs?.seconds === 'number'
            ? `${rawTs.seconds}:${rawTs.nanoseconds || 0}`
            : String(rawTs);

        if (lastClaimsUpdatedAtRef.current === null) {
          lastClaimsUpdatedAtRef.current = tsKey;
          return;
        }
        if (lastClaimsUpdatedAtRef.current !== tsKey) {
          lastClaimsUpdatedAtRef.current = tsKey;
          try {
            await auth.currentUser?.getIdToken(true);
            if (auth.currentUser) {
              await fetchUserProfile(auth.currentUser);
            }
          } catch {
            // non-fatal
          }
        }
      },
      () => {
        // ignore listener error
      }
    );

    return () => unsub();
  }, [user?.uid, user?.emailVerified]);

  const loginWithGoogle = async () => {
    // [T-08] Login Google hanya meminta scope minimal (openid/email/profile),
    // tanpa drive.file. Scope Google Drive hanya diminta saat Admin menghubungkan Backup Drive.
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      setAuthError(null);

      const result = await withTimeout(
        signInWithPopup(auth, provider),
        120000,
        "Proses masuk Google membutuhkan waktu terlalu lama atau dibatalkan."
      );

      if (result.user) {
        setUser(result.user);
        const p = await fetchUserProfile(result.user);
        if (p && p.status === 'Active' && p.isApproved === true) {
          await updateDoc(doc(db, 'users', result.user.uid), {
            lastLogin: new Date().toISOString(),
            loginCount: (p.loginCount || 0) + 1
          }).catch(() => {});
          await auditService.createLog({
            collection: 'users',
            module: 'auth',
            recordId: result.user.uid,
            action: 'login',
            details: `LOGIN: ${result.user.email}`
          }).catch(() => {});
        }
      }
    } catch (error: unknown) {
      console.error("Login Google failed:", error);
      const errorMsg = error instanceof Error ? error.message : "Gagal masuk menggunakan Akun Google.";
      setAuthError(errorMsg);
      throw error;
    }
  };

  // [T-08] Scope https://www.googleapis.com/auth/drive.file hanya diminta khusus oleh Admin
  // ketika menghubungkan Google Drive Backup secara eksplisit di panel Pengaturan & Backup.
  const connectGoogleDrive = async () => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      throw new Error('Silakan masuk ke aplikasi terlebih dahulu sebelum menghubungkan Google Drive.');
    }

    const provider = new GoogleAuthProvider();
    provider.addScope('https://www.googleapis.com/auth/drive.file');

    const hasGoogleProvider = currentUser.providerData?.some((p) => p.providerId === 'google.com');
    const result = hasGoogleProvider
      ? await withTimeout(
          reauthenticateWithPopup(currentUser, provider),
          30000,
          'Otorisasi Google Drive dibatalkan atau melebihi batas waktu.'
        )
      : await withTimeout(
          linkWithPopup(currentUser, provider).catch((err: unknown) => {
            const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code) : '';
            if (code === 'auth/provider-already-linked' || code === 'auth/credential-already-in-use') {
              return reauthenticateWithPopup(currentUser, provider);
            }
            throw err;
          }),
          30000,
          'Otorisasi Google Drive dibatalkan atau melebihi batas waktu.'
        );

    const credential = GoogleAuthProvider.credentialFromResult(result);
    const accessToken = credential?.accessToken || null;
    if (!accessToken) {
      throw new Error('Token akses Google Drive tidak diterima. Pastikan izin Drive disetujui.');
    }

    setToken(accessToken);
    sessionStorage.setItem(`gat_${currentUser.uid}`, accessToken);
  };

  const loginWithEmail = async (email: string, pass: string) => {
    try {
      setAuthError(null);
      const cred = await signInWithEmailAndPassword(auth, email.trim(), pass);
      const firebaseUser = cred.user;
      setUser(firebaseUser);
      const p = await fetchUserProfile(firebaseUser);

      if (!firebaseUser.emailVerified) {
        setAuthError('Email Anda belum diverifikasi. Periksa kotak masuk/spam atau klik Kirim Ulang Email Verifikasi.');
        return;
      }

      if (p && p.status === 'Active' && p.isApproved === true) {
        await updateDoc(doc(db, 'users', firebaseUser.uid), {
          lastLogin: new Date().toISOString(),
          loginCount: (p.loginCount || 0) + 1
        }).catch(() => {});
        await auditService.createLog({
          collection: 'users',
          module: 'auth',
          recordId: firebaseUser.uid,
          action: 'login',
          details: `LOGIN: ${firebaseUser.email}`
        }).catch(() => {});
      }
    } catch (error: unknown) {
      console.error("Login email failed:", error);
      const errorMsg = error instanceof Error ? error.message : "Gagal masuk. Periksa email dan password.";
      setAuthError(errorMsg);
      throw error;
    }
  };

  const registerUser = async (data: RegisterUserData) => {
    if (!data.password) {
      throw new Error("Password wajib diisi.");
    }

    try {
      setAuthError(null);
      const cred = await createUserWithEmailAndPassword(auth, data.email.trim(), data.password);
      const firebaseUser = cred.user;

      try {
        await updateProfile(firebaseUser, {
          displayName: data.fullName,
          photoURL: data.photoURL || undefined
        });
      } catch (profileErr: unknown) {
        console.warn("User profile update failed:", profileErr);
      }

      try {
        await sendEmailVerification(firebaseUser);
      } catch (verifyErr) {
        console.warn("Gagal mengirim email verifikasi otomatis:", verifyErr);
      }

      const userDocData = {
        uid: firebaseUser.uid,
        fullName: data.fullName,
        displayName: data.fullName,
        name: data.fullName,
        email: firebaseUser.email || data.email.trim().toLowerCase(),
        company: 'PT Diva Kencana Borneo',
        phone: data.phone || '',
        department: data.department || '',
        position: data.position || '',
        site: data.site || '',
        nik: data.nik || '',
        photoURL: data.photoURL || '',
        status: 'Pending' as const,
        role: 'Viewer',
        isApproved: false,
        emailVerified: Boolean(firebaseUser.emailVerified),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastLogin: null,
        loginCount: 0,
        approvedBy: null,
        approvedAt: null,
        isActive: true,
        deleted: false
      };

      await setDoc(doc(db, 'users', firebaseUser.uid), userDocData);

      const localProfileState: UserProfile = {
        ...userDocData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      setUser(firebaseUser);
      setProfile(localProfileState);
      setIsNewUser(false);
    } catch (error: unknown) {
      console.error("Registration failed in registerUser:", error);
      const errorMsg = error instanceof Error ? error.message : "Gagal melakukan pendaftaran akun.";
      setAuthError(errorMsg);
      throw error;
    }
  };

  const sendPasswordReset = async (email: string) => {
    try {
      setAuthError(null);
      await sendPasswordResetEmail(auth, email.trim());
      if (user && user.emailVerified && isActiveApproved(profile)) {
        await auditService.createLog({
          collection: 'users',
          module: 'auth',
          recordId: email,
          action: 'update',
          details: `RESET_PASSWORD email sent to ${email}`
        }).catch(() => {});
      }
    } catch (error: unknown) {
      console.error("Reset password failed:", error);
      const errorMsg = error instanceof Error ? error.message : "Gagal mengirimkan email reset password.";
      setAuthError(errorMsg);
      throw error;
    }
  };

  const registerProfile = async (name: string, company: string, _role: string) => {
    if (!user) {
      throw new Error("No authenticated user found.");
    }

    const email = user.email || '';
    const userDocData = {
      uid: user.uid,
      fullName: name,
      name,
      email,
      company,
      role: 'Viewer',
      status: 'Pending' as const,
      isApproved: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      isActive: true,
      deleted: false
    };

    try {
      setLoading(true);
      await setDoc(doc(db, 'users', user.uid), userDocData);

      const localProfileState: UserProfile = {
        ...userDocData,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      setProfile(localProfileState);
      setIsNewUser(false);
    } catch (error) {
      console.error("Failed to register user profile:", error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const updateUserProfile = async (name: string, company: string) => {
    if (!user) {
      throw new Error("No authenticated user found.");
    }
    try {
      setLoading(true);
      const userRef = doc(db, 'users', user.uid);
      await updateDoc(userRef, {
        name,
        fullName: name,
        company,
        updatedAt: serverTimestamp(),
      });
      await fetchUserProfile(user);
    } catch (error) {
      console.error("Failed to update user profile:", error);
      throw error;
    } finally {
      setLoading(false);
    }
  };

  const logout = async () => {
    try {
      setLoading(true);
      if (user && user.emailVerified && isActiveApproved(profile)) {
        await auditService.createLog({
          collection: 'users',
          module: 'auth',
          recordId: user.uid,
          action: 'update',
          details: `LOGOUT: ${user.email}`
        }).catch(() => {});
      }

      clearAllUserCaches();

      await firebaseSignOut(auth);
      setAuditActorContext(null, null);
      setUser(null);
      setProfile(null);
      setToken(null);
      setIsNewUser(false);
    } catch (error) {
      console.error("Logout failed:", error);
    } finally {
      setLoading(false);
    }
  };

  const hasWriteAuthority = canWrite(profile);

  return (
    <AuthContext.Provider value={{
      user,
      profile,
      token,
      loading,
      isNewUser,
      authError,
      hasWriteAuthority,
      emailVerified: Boolean(user?.emailVerified),
      loginWithGoogle,
      connectGoogleDrive,
      loginWithEmail,
      registerUser,
      resendVerificationEmail,
      checkEmailVerification,
      sendPasswordReset,
      registerProfile,
      updateUserProfile,
      logout,
      refreshProfile,
      clearAuthError
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
