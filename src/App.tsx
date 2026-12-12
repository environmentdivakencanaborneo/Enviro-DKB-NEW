/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useRef, lazy, Suspense } from 'react';
import Sidebar from './components/Sidebar';
import MobileNav from './components/MobileNav';
import Header from './components/Header';
import AppRoutes from './AppRoutes';
import { useAuth } from './services/authService';
import { isActiveApproved } from './services/permissionService';
import { useFirestoreData } from './hooks/useFirestoreData';
import { useCrudHandlers } from './hooks/useCrudHandlers';
import { notificationService } from './services/dbService';
import type { BackupStatus } from './services/backupService';
import { getScopedKey } from './utils/googleSync';
import { buildWasteLedger } from './utils/wasteLedger';
import {
  ThemePreference,
  applyThemeToDocument,
  getStoredThemePreference,
  saveThemePreference,
} from './utils/theme';
import { VALID_TABS, AppTabId } from './data/navigation';
import { X } from 'lucide-react';

const AuthView = lazy(() => import('./components/AuthView'));
const SettingsModals = lazy(() => import('./components/SettingsModals'));
const PublicVerifyView = lazy(() => import('./components/evidence/PublicVerifyView'));
const MenuSearchModal = lazy(() => import('./components/MenuSearchModal'));

export default function App() {
  const {
    user,
    profile,
    token,
    loading,
    isNewUser,
    authError,
    hasWriteAuthority,
    logout,
  } = useAuth();

  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [verifyToken, setVerifyToken] = useState<string | null>(() => {
    const hash = window.location.hash;
    if (hash.startsWith('#/verify/')) {
      return hash.replace('#/verify/', '').trim() || null;
    }
    return null;
  });

  useEffect(() => {
    const handleHash = () => {
      const hash = window.location.hash;
      if (hash.startsWith('#/verify/')) {
        setVerifyToken(hash.replace('#/verify/', '').trim() || null);
      } else {
        setVerifyToken(null);
      }
    };
    window.addEventListener('hashchange', handleHash);
    return () => window.removeEventListener('hashchange', handleHash);
  }, []);

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [regulatorySearchSeed, setRegulatorySearchSeed] = useState('');

  const themeUserKey = profile?.email || user?.email || user?.uid || null;
  const [themePref, setThemePref] = useState<ThemePreference>(() =>
    getStoredThemePreference(themeUserKey)
  );

  useEffect(() => {
    setThemePref(getStoredThemePreference(themeUserKey));
  }, [themeUserKey]);

  useEffect(() => {
    applyThemeToDocument(themePref);
    if (themePref !== 'system' || typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const handler = () => applyThemeToDocument('system');
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [themePref]);

  const handleThemeChange = (next: ThemePreference) => {
    setThemePref(next);
    saveThemePreference(next, themeUserKey);
    applyThemeToDocument(next);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchModalOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const firestoreData = useFirestoreData(activeTab);
  const {
    wasteIn,
    wasteOut,
    wasteStorageRules,
    alerts,
    permissionMatrix,
  } = firestoreData;

  const [backupStatus, setBackupStatus] = useState<BackupStatus>({ status: 'idle', lastSynced: null });
  const [authorityAlert, setAuthorityAlert] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' | 'warning' | 'info' } | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(navigator.onLine);

  const lastWarningRef = useRef<Record<string, number>>({});
  const showAuthorityWarning = (actionDesc: string) => {
    const now = Date.now();
    if (now - (lastWarningRef.current[actionDesc] || 0) < 5000) return;
    lastWarningRef.current[actionDesc] = now;
    setAuthorityAlert(actionDesc);
    setTimeout(() => {
      setAuthorityAlert((current) => (current === actionDesc ? null : current));
    }, 6000);

    if (hasWriteAuthority) {
      notificationService
        .add({
          type: 'Warning',
          category: 'Permit',
          title: 'Akses Terbatas',
          message: `Gagal memproses "${actionDesc}": Akun dengan peran ${profile?.role || 'Viewer'} tidak memiliki wewenang memodifikasi database tambang.`,
          createdBy: user?.email || 'system',
        })
        .catch(() => {});
    }
  };

  const wasteLedger = useMemo(() => {
    return buildWasteLedger(wasteIn, wasteOut, { wasteStorageRules });
  }, [wasteIn, wasteOut, wasteStorageRules]);

  const wasteStocks = wasteLedger.stocks;

  useEffect(() => {
    const handleToastEvent = (e: Event) => {
      const customEvent = e as CustomEvent<{ message: string; type: 'success' | 'error' | 'warning' | 'info' }>;
      if (customEvent.detail) {
        setToast(customEvent.detail);
      }
    };

    const handleOnline = () => {
      setIsOnline(true);
      setToast({ message: 'Koneksi terhubung kembali.', type: 'success' });
    };

    const handleOffline = () => {
      setIsOnline(false);
      setToast({ message: 'Koneksi terputus. Bekerja dalam mode offline sementara.', type: 'warning' });
    };

    window.addEventListener('coal_monitor_toast', handleToastEvent);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('coal_monitor_toast', handleToastEvent);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => {
        setToast(null);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  useEffect(() => {
    const handleHashRouter = () => {
      const hash = window.location.hash.replace('#', '');
      if (VALID_TABS.includes(hash as AppTabId)) {
        setActiveTab(hash);
      }
    };
    window.addEventListener('hashchange', handleHashRouter);
    handleHashRouter();

    return () => {
      window.removeEventListener('hashchange', handleHashRouter);
    };
  }, []);

  const setTabAndHash = (tab: string) => {
    setActiveTab(tab);
    window.location.hash = tab;
  };

  const openRegulatoryWatch = (searchKey: string) => {
    setRegulatorySearchSeed(searchKey);
    setTabAndHash('regulatory_watch');
  };

  const handleGoogleSync = async () => {
    setSyncModalOpen(true);
  };

  const syncConfigForLegacyComponents = {
    clientId: 'google-oauth-client',
    spreadsheetId: localStorage.getItem(getScopedKey('env_coal_pro_spreadsheet_id')) || 'Belum Dihubungkan',
    folderId: localStorage.getItem(getScopedKey('env_coal_pro_backup_folder_id')) || '',
    isAuthenticated: !!token,
    syncStatus: ((isOnline && (user || profile))
      ? (backupStatus.status === 'syncing' ? 'syncing' : 'synced')
      : 'offline') as 'synced' | 'syncing' | 'offline',
    lastSynced: backupStatus.lastSynced || new Date().toISOString(),
  };

  const handlers = useCrudHandlers({
    profile,
    userEmail: user?.email,
    hasWriteAuthority,
    alerts,
    showAuthorityWarning,
  });

  const isApprovedUser = Boolean(user && user.emailVerified && isActiveApproved(profile));

  if (loading && !user && !authError) {
    return (
      <div className="min-h-screen app-grid-bg bg-bg-0 flex flex-col items-center justify-center p-6 text-text-hi font-sans">
        <div className="h-10 w-10 border-4 border-neon-cyan border-t-transparent rounded-full animate-spin" />
        <h2 className="text-sm font-semibold text-neon-cyan font-mono uppercase tracking-widest mt-4">DIVA KENCANA BORNEO SECURE ENCLAVE</h2>
        <p className="text-xs text-text-mid mt-2">Menyiapkan konektivitas data terenkripsi...</p>
      </div>
    );
  }

  if (verifyToken) {
    return (
      <Suspense fallback={<div className="min-h-screen app-grid-bg bg-bg-0 flex items-center justify-center p-6 text-text-mid text-xs font-mono">Memuat verifikasi publik...</div>}>
        <PublicVerifyView
          token={verifyToken}
          onBackToApp={() => {
            window.location.hash = '';
            setVerifyToken(null);
          }}
        />
      </Suspense>
    );
  }

  if (!user || isNewUser || !isApprovedUser) {
    return (
      <Suspense fallback={<div className="min-h-screen app-grid-bg bg-bg-0 flex items-center justify-center p-6 text-text-mid text-xs font-mono">Memuat autentikasi...</div>}>
        <AuthView />
      </Suspense>
    );
  }

  return (
    <div id="app-workspace-shell" className="min-h-screen app-grid-bg bg-bg-0 text-text-hi flex flex-col md:flex-row font-sans relative overflow-x-hidden">
      <Sidebar
        currentTab={activeTab}
        setCurrentTab={setTabAndHash}
        syncConfig={syncConfigForLegacyComponents}
        user={profile}
        permissionMatrix={permissionMatrix}
        setSyncModalOpen={setSyncModalOpen}
        onLogout={logout}
        onOpenSearch={() => setSearchModalOpen(true)}
      />

      <MobileNav
        currentTab={activeTab}
        setCurrentTab={setTabAndHash}
        syncConfig={syncConfigForLegacyComponents}
        user={profile}
        permissionMatrix={permissionMatrix}
        setSyncModalOpen={setSyncModalOpen}
        setUserModalOpen={setUserModalOpen}
        onLogout={logout}
        onOpenSearch={() => setSearchModalOpen(true)}
      />

      <div className="flex-1 flex flex-col min-h-screen overflow-x-hidden min-w-0 z-10 relative">
        <Header
          backupStatus={backupStatus}
          alerts={alerts}
          user={profile}
          setSyncModalOpen={setSyncModalOpen}
          setUserModalOpen={setUserModalOpen}
          currentTab={activeTab}
          hasWriteAuthority={hasWriteAuthority}
          onSync={handleGoogleSync}
          onOpenRegulatory={openRegulatoryWatch}
          onOpenSearch={() => setSearchModalOpen(true)}
          themePreference={themePref}
          onChangeTheme={handleThemeChange}
        />

        <main className="flex-1 p-4 sm:p-6 md:p-8 space-y-6 overflow-y-auto max-w-7xl mx-auto w-full pb-24 md:pb-12 relative z-10">
          <AppRoutes
            activeTab={activeTab}
            profile={profile}
            hasWriteAuthority={hasWriteAuthority}
            data={firestoreData}
            wasteStocks={wasteStocks}
            wasteLedger={wasteLedger}
            handlers={handlers}
            setTabAndHash={setTabAndHash}
            showAuthorityWarning={showAuthorityWarning}
            regulatorySearchSeed={regulatorySearchSeed}
            onClearRegulatorySearch={() => setRegulatorySearchSeed('')}
          />
        </main>
      </div>

      {searchModalOpen && (
        <Suspense fallback={null}>
          <MenuSearchModal
            isOpen={searchModalOpen}
            onClose={() => setSearchModalOpen(false)}
            onSelectTab={setTabAndHash}
            profile={profile}
            permissionMatrix={permissionMatrix}
            currentTab={activeTab}
          />
        </Suspense>
      )}

      {(syncModalOpen || userModalOpen) && (
        <Suspense fallback={null}>
          <SettingsModals
            syncModalOpen={syncModalOpen}
            setSyncModalOpen={setSyncModalOpen}
            userModalOpen={userModalOpen}
            setUserModalOpen={setUserModalOpen}
            syncConfig={syncConfigForLegacyComponents}
            user={profile}
            onRefresh={() => {}}
            onLogout={logout}
            onBackupStatusChange={setBackupStatus}
          />
        </Suspense>
      )}

      {toast && (
        <div
          id="global-system-toast"
          className={`fixed bottom-24 md:bottom-6 left-6 z-50 no-print max-w-sm sm:max-w-md glass-panel rounded-2xl p-4 flex items-center gap-3.5 animate-bounce-short ${
            toast.type === 'error' ? 'border-neon-red/50 text-neon-red shadow-glow-red' :
            toast.type === 'success' ? 'border-neon-green/50 text-neon-green shadow-glow-green' :
            toast.type === 'warning' ? 'border-neon-amber/50 text-neon-amber shadow-glow-amber' :
            'border-neon-cyan/40 text-text-hi shadow-glow-cyan'
          }`}
        >
          <div className="flex-1">
            <p className="text-[11.5px] font-sans font-medium leading-relaxed text-text-hi">
              {toast.message}
            </p>
          </div>
          <button
            onClick={() => setToast(null)}
            className="text-text-mid hover:text-text-hi transition-colors cursor-pointer p-1.5 ml-1 rounded-lg min-w-9 min-h-9 flex items-center justify-center"
            aria-label="Tutup notifikasi"
            title="Tutup notifikasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {!isOnline && (
        <div
          id="network-offline-ribbon"
          className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-50 no-print bg-neon-red text-white border border-neon-red shadow-glow-red px-4 py-1.5 rounded-full text-[11px] font-mono uppercase tracking-wider flex items-center gap-2 animate-critical-pulse"
        >
          <span className="h-1.5 w-1.5 rounded-full bg-white block" />
          <span>Offline Mode / Kerja Lokal Aktif</span>
        </div>
      )}

      {authorityAlert && (
        <div className="fixed bottom-24 md:bottom-6 right-6 z-50 no-print max-w-sm sm:max-w-md glass-panel border-neon-red/45 shadow-glow-red rounded-2xl p-4 flex items-start gap-3.5 text-text-hi animate-fade-in">
          <div className="p-2 rounded-xl badge-exceeded">
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="lucide-shield-alert"><path d="M20 13c0 5-3.5 7.5-7.66 9.7a1 1 0 0 1-.68 0C7.5 20.5 4 18 4 13V6a1 1 0 0 1 .76-.97l8-2a1 1 0 0 1 .48 0l8 2A1 1 0 0 1 20 6z"/><path d="M12 8v4"/><path d="M12 16h.01"/></svg>
          </div>
          <div className="flex-1">
            <h4 className="text-xs font-bold text-neon-red uppercase tracking-widest font-mono">Akses Ditolak (View-Only)</h4>
            <p className="text-[11.5px] text-text-mid mt-1 leading-relaxed">
              Gagal memproses <span className="font-bold text-text-hi">&ldquo;{authorityAlert}&rdquo;</span>. Jabatan Anda sebagai <span className="font-semibold text-neon-amber">{profile?.role || 'Guest'}</span> tidak memiliki wewenang untuk mengubah database tambang.
            </p>
          </div>
          <button
            onClick={() => setAuthorityAlert(null)}
            className="text-text-mid hover:text-text-hi transition-colors cursor-pointer p-1 min-w-9 min-h-9 flex items-center justify-center rounded-lg"
            aria-label="Tutup peringatan"
            title="Tutup peringatan"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
