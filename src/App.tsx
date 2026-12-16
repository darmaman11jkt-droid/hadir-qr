import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  LayoutDashboard,
  LogIn,
  LogOut,
  Moon,
  Printer,
  QrCode,
  Settings,
  ShieldAlert,
  Sun,
  Users,
} from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { EventEditorModal } from './components/EventEditorModal';
import { ParticipantsView } from './components/ParticipantsView';
import { PrintCenterMode, PrintCenterView } from './components/PrintCenterView';
import { ScannerView } from './components/ScannerView';
import { SettingsView } from './components/SettingsView';
import { auth, googleProvider } from './lib/firebase';
import {
  checkOperatorAccess,
  DEFAULT_SETTINGS,
  subscribeAttendanceByDate,
  subscribeParticipants,
  subscribeSavedEvents,
  subscribeSettings,
} from './services/attendanceService';
import {
  AttendanceRecord,
  AttendanceSettings,
  BOOTSTRAPPED_ADMIN_EMAIL,
  Participant,
  SavedEvent,
} from './types/attendance';
import { getLocalDateKey } from './utils/dateAndAudio';

type AppTab = 'scanner' | 'dashboard' | 'participants' | 'print' | 'settings';

function AppShell() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const saved = localStorage.getItem('hadirqr-theme');
    if (saved) return saved === 'dark';
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  });

  const [activeTab, setActiveTab] = useState<AppTab>('scanner');
  const [printMode, setPrintMode] = useState<PrintCenterMode>('roster');
  const [eventEditorOpen, setEventEditorOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string>(() => getLocalDateKey());

  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [accessChecked, setAccessChecked] = useState(false);
  const [access, setAccess] = useState<{ allowed: boolean; isAdmin: boolean }>({
    allowed: false,
    isAdmin: false,
  });
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  const [participants, setParticipants] = useState<Participant[]>([]);
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [todayRecords, setTodayRecords] = useState<AttendanceRecord[]>([]);
  const [savedEvents, setSavedEvents] = useState<SavedEvent[]>([]);
  const [settings, setSettings] = useState<AttendanceSettings>(DEFAULT_SETTINGS);
  const [loadingData, setLoadingData] = useState(true);
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  if (asyncError) {
    throw asyncError;
  }

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
      localStorage.setItem('hadirqr-theme', 'dark');
    } else {
      root.classList.remove('dark');
      localStorage.setItem('hadirqr-theme', 'light');
    }
  }, [darkMode]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setAccess({ allowed: false, isAdmin: false });
        setAccessChecked(true);
        setParticipants([]);
        setAttendanceRecords([]);
        setTodayRecords([]);
        setSavedEvents([]);
        return;
      }

      setAccessChecked(false);
      checkOperatorAccess(currentUser.email)
        .then((res) => {
          setAccess(res);
          setAccessChecked(true);
        })
        .catch((err) => {
          setAsyncError(err instanceof Error ? err : new Error(String(err)));
        });
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !user || !access.allowed) return;
    setLoadingData(true);

    const unsubParticipants = subscribeParticipants(
      (list) => {
        setParticipants(list);
        setLoadingData(false);
      },
      (err) => setAsyncError(err)
    );

    const unsubSettings = subscribeSettings(
      (cfg) => setSettings(cfg),
      (err) => setAsyncError(err)
    );

    const unsubEvents = subscribeSavedEvents(
      (list) => setSavedEvents(list),
      (err) => setAsyncError(err)
    );

    return () => {
      unsubParticipants();
      unsubSettings();
      unsubEvents();
    };
  }, [authReady, user, access.allowed]);

  useEffect(() => {
    if (!authReady || !user || !access.allowed) return;
    const todayKey = getLocalDateKey();
    const unsubToday = subscribeAttendanceByDate(
      todayKey,
      (list) => setTodayRecords(list),
      (err) => setAsyncError(err)
    );
    return unsubToday;
  }, [authReady, user, access.allowed]);

  useEffect(() => {
    if (!authReady || !user || !access.allowed) return;
    const unsubDate = subscribeAttendanceByDate(
      selectedDate,
      (list) => setAttendanceRecords(list),
      (err) => setAsyncError(err)
    );
    return unsubDate;
  }, [authReady, user, access.allowed, selectedDate]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal masuk dengan Google.';
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
  };

  const navItems: { id: AppTab; label: string; icon: React.ReactNode }[] = [
    { id: 'scanner', label: 'Scanner', icon: <QrCode className="w-4 h-4" /> },
    { id: 'dashboard', label: 'Dashboard', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'participants', label: 'Peserta', icon: <Users className="w-4 h-4" /> },
    { id: 'print', label: 'Cetak', icon: <Printer className="w-4 h-4" /> },
    { id: 'settings', label: 'Pengaturan', icon: <Settings className="w-4 h-4" /> },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors">
      {/* Top Bar Contract: Brand — Nav Links — Primary Action */}
      <header className="sticky top-0 z-40 h-14 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 no-print">
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveTab('scanner')}
            className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 font-display"
          >
            HadirQR
          </button>

          {user && access.allowed ? (
            <nav
              aria-label="Navigasi Utama"
              className="hidden md:flex items-center gap-6"
            >
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`inline-flex items-center gap-1.5 py-1.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    activeTab === item.id
                      ? 'border-emerald-600 text-emerald-700 dark:text-emerald-400'
                      : 'border-transparent text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {item.icon}
                  {item.label}
                </button>
              ))}
            </nav>
          ) : (
            <div className="hidden md:block" />
          )}

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((d) => !d)}
              aria-label={darkMode ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Keluar
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleSignIn()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                Masuk
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Konten Utama */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 pb-20 md:pb-10">
        {!authReady || (user && !accessChecked) ? (
          <div className="min-h-[60vh] flex items-center justify-center">
            <div className="text-center space-y-3">
              <div className="w-8 h-8 border-2 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Memeriksa sesi Firebase...
              </p>
            </div>
          </div>
        ) : !user ? (
          <div className="min-h-[70vh] flex items-center justify-center">
            <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-7 space-y-5">
              <div className="space-y-2">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Masuk ke Sistem Absensi QR
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Gunakan akun Google operator atau admin untuk menjalankan scanner kedatangan pintu masuk, mengelola peserta, dan memantau rekap kehadiran harian.
                </p>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
                  {authError}
                </div>
              )}

              <button
                type="button"
                disabled={signingIn}
                onClick={() => void handleSignIn()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors"
              >
                <LogIn className="w-4 h-4" />
                {signingIn ? 'Menghubungkan Google...' : 'Masuk dengan Akun Google'}
              </button>
            </div>
          </div>
        ) : !access.allowed ? (
          <div className="min-h-[65vh] flex items-center justify-center">
            <div className="max-w-lg w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
                <ShieldAlert className="w-6 h-6 shrink-0" />
                <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                  Akun Belum Terdaftar Sebagai Operator
                </h1>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Anda masuk sebagai <span className="font-mono font-semibold">{user.email}</span>. Untuk melindungi data karyawan dan catatan kehadiran, hanya admin (<span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) atau operator yang terdaftar yang dapat mengakses aplikasi ini.
              </p>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800"
              >
                <LogOut className="w-4 h-4" />
                Ganti Akun Google
              </button>
            </div>
          </div>
        ) : (
          <>
            {activeTab === 'scanner' && (
              <ScannerView
                settings={settings}
                todayAttendance={todayRecords}
                participants={participants}
                loadingData={loadingData}
                onOpenEventEditor={() => setEventEditorOpen(true)}
              />
            )}
            {activeTab === 'dashboard' && (
              <DashboardView
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                participants={participants}
                attendanceRecords={attendanceRecords}
                settings={settings}
                loadingData={loadingData}
                onOpenEventEditor={() => setEventEditorOpen(true)}
              />
            )}
            {activeTab === 'participants' && (
              <ParticipantsView
                participants={participants}
                settings={settings}
                isAdmin={access.isAdmin}
                loadingData={loadingData}
                onNavigatePrint={(mode) => {
                  setPrintMode(mode);
                  setActiveTab('print');
                }}
              />
            )}
            {activeTab === 'print' && (
              <PrintCenterView
                participants={participants}
                attendanceRecords={attendanceRecords}
                savedEvents={savedEvents}
                selectedDate={selectedDate}
                onChangeDate={setSelectedDate}
                settings={settings}
                loadingData={loadingData}
                initialMode={printMode}
                onOpenEventEditor={() => setEventEditorOpen(true)}
              />
            )}
            {activeTab === 'settings' && (
              <SettingsView
                settings={settings}
                savedEvents={savedEvents}
                isAdmin={access.isAdmin}
              />
            )}

            <EventEditorModal
              open={eventEditorOpen}
              settings={settings}
              onClose={() => setEventEditorOpen(false)}
            />
          </>
        )}
      </main>

      {/* Navigasi Mobile Bawah (tinggi 52px, jauh di bawah batas 15% viewport) */}
      {user && access.allowed && (
        <nav
          aria-label="Navigasi Seluler"
          className="md:hidden fixed bottom-0 inset-x-0 z-40 h-13 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 grid grid-cols-5 no-print"
        >
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                activeTab === item.id
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
