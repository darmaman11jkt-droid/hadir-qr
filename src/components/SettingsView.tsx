import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  Play,
  Plus,
  Printer,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import {
  activateSavedEvent,
  addOperator,
  deleteSavedEvent,
  removeOperator,
  saveAttendanceSettings,
  subscribeOperators,
  toggleOperatorActive,
} from '../services/attendanceService';
import {
  AttendanceSettings,
  BOOTSTRAPPED_ADMIN_EMAIL,
  CUTOFF_TIME_REGEX,
  MAX_EVENT_FIELD_LEN,
  MAX_EVENT_NAME_LEN,
  OperatorRecord,
  OperatorRole,
  SavedEvent,
} from '../types/attendance';
import { formatIndonesianDate, getIndonesianDayName, getLocalDateKey } from '../utils/dateAndAudio';
import {
  exportSettingsAndEventsExcel,
  exportSettingsAndEventsPdf,
} from '../utils/documentExports';
import { ExportDropdown } from './ExportDropdown';

interface SettingsViewProps {
  settings: AttendanceSettings;
  savedEvents: SavedEvent[];
  isAdmin: boolean;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  savedEvents,
  isAdmin,
}) => {
  const [cutoffTime, setCutoffTime] = useState(settings.cutoffTime);
  const [cooldownSeconds, setCooldownSeconds] = useState(settings.cooldownSeconds);
  const [organizationName, setOrganizationName] = useState(settings.organizationName);
  const [eventName, setEventName] = useState(settings.eventName);
  const [eventDay, setEventDay] = useState(settings.eventDay);
  const [eventDate, setEventDate] = useState(settings.eventDate);
  const [eventTime, setEventTime] = useState(settings.eventTime);
  const [startNewSession, setStartNewSession] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [confirmDeleteEventId, setConfirmDeleteEventId] = useState<string | null>(null);
  const [deletingEventId, setDeletingEventId] = useState<string | null>(null);
  const [eventListFeedback, setEventListFeedback] = useState<string | null>(null);

  const [operators, setOperators] = useState<OperatorRecord[]>([]);
  const [opEmail, setOpEmail] = useState('');
  const [opName, setOpName] = useState('');
  const [opRole, setOpRole] = useState<OperatorRole>('operator');
  const [opFeedback, setOpFeedback] = useState<string | null>(null);

  const activeSessionId = settings.sessionId || 'default';

  const displaySavedEvents = useMemo<SavedEvent[]>(() => {
    const map = new Map<string, SavedEvent>();
    savedEvents.forEach((ev) => {
      if (ev.eventId) map.set(ev.eventId, ev);
    });
    if (!map.has(activeSessionId)) {
      map.set(activeSessionId, {
        eventId: activeSessionId,
        eventName: settings.eventName,
        eventDay: settings.eventDay,
        eventDate: settings.eventDate,
        eventTime: settings.eventTime,
        cutoffTime: settings.cutoffTime,
        dateKey: getLocalDateKey(),
      });
    }
    return Array.from(map.values());
  }, [savedEvents, activeSessionId, settings]);

  useEffect(() => {
    setCutoffTime(settings.cutoffTime);
    setCooldownSeconds(settings.cooldownSeconds);
    setOrganizationName(settings.organizationName);
    setEventName(settings.eventName);
    setEventDay(settings.eventDay);
    setEventDate(settings.eventDate);
    setEventTime(settings.eventTime);
    setStartNewSession(false);
  }, [settings]);

  useEffect(() => {
    if (!isAdmin) return;
    const unsub = subscribeOperators(setOperators);
    return unsub;
  }, [isAdmin]);

  const handleDatePickerChange = (isoDate: string) => {
    if (!isoDate) return;
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return;
    const dt = new Date(y, m - 1, d);
    setEventDay(getIndonesianDayName(dt));
    setEventDate(formatIndonesianDate(dt));
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!CUTOFF_TIME_REGEX.test(cutoffTime)) {
      setFeedback('Batas jam masuk harus format HH:mm (contoh: 08:00).');
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveAttendanceSettings({
        cutoffTime,
        cooldownSeconds,
        organizationName,
        eventName,
        eventDay,
        eventDate,
        eventTime,
        sessionId: settings.sessionId,
        startNewSession,
      });
      setStartNewSession(false);
      setFeedback(
        'Kegiatan/acara dan pengaturan berhasil disimpan ke daftar kegiatan aplikasi.'
      );
    } catch (error) {
      setFeedback(
        error instanceof Error ? error.message : 'Gagal menyimpan pengaturan.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleActivateEvent = async (ev: SavedEvent) => {
    setActivatingId(ev.eventId);
    setEventListFeedback(null);
    try {
      await activateSavedEvent(ev, settings);
      setEventListFeedback(`Kegiatan "${ev.eventName}" diaktifkan.`);
    } catch (error) {
      setEventListFeedback(
        error instanceof Error ? error.message : 'Gagal mengaktifkan kegiatan.'
      );
    } finally {
      setActivatingId(null);
    }
  };

  const handleDeleteEvent = async (ev: SavedEvent) => {
    if (ev.eventId === activeSessionId) {
      setEventListFeedback('Kegiatan yang sedang aktif tidak dapat dihapus.');
      setConfirmDeleteEventId(null);
      return;
    }
    setDeletingEventId(ev.eventId);
    setEventListFeedback(null);
    try {
      await deleteSavedEvent(ev.eventId);
      setConfirmDeleteEventId(null);
      setEventListFeedback(`Kegiatan "${ev.eventName}" dihapus dari daftar.`);
    } catch (error) {
      setEventListFeedback(
        error instanceof Error ? error.message : 'Gagal menghapus kegiatan.'
      );
    } finally {
      setDeletingEventId(null);
    }
  };

  const handleAddOperator = async (e: React.FormEvent) => {
    e.preventDefault();
    setOpFeedback(null);
    try {
      await addOperator(opEmail, opName, opRole);
      setOpEmail('');
      setOpName('');
      setOpRole('operator');
      setOpFeedback('Petugas/operator berhasil ditambahkan.');
    } catch (error) {
      setOpFeedback(
        error instanceof Error ? error.message : 'Gagal menambahkan operator.'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800/80 no-print">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Konfigurasi Detail Acara, Aturan Jam Masuk, Scanner & Akses Petugas
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mt-1 text-balance">
            Pengaturan Sistem & Acara
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <ExportDropdown
            label="Unduh"
            items={[
              {
                id: 'excel',
                label: 'Excel (.xlsx)',
                icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
                onClick: () =>
                  exportSettingsAndEventsExcel(
                    settings,
                    displaySavedEvents,
                    isAdmin ? operators : []
                  ),
              },
              {
                id: 'pdf',
                label: 'PDF (.pdf)',
                icon: <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
                onClick: () =>
                  exportSettingsAndEventsPdf(
                    settings,
                    displaySavedEvents,
                    isAdmin ? operators : []
                  ),
              },
            ]}
          />
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start no-print">
        {/* Pengaturan Acara, Jam Masuk & Kiosk */}
        <form
          onSubmit={(e) => void handleSaveSettings(e)}
          className="lg:col-span-6 bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
        >
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Detail Acara & Aturan Absensi
          </h2>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nama Instansi / Organisasi
            </label>
            <input
              type="text"
              required
              maxLength={100}
              value={organizationName}
              onChange={(e) => setOrganizationName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Tambah Kegiatan/Acara
            </label>
            <input
              type="text"
              required
              maxLength={MAX_EVENT_NAME_LEN}
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="Contoh: Rapat Koordinasi Tahunan"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Setiap kegiatan/acara yang ditambahkan dan disimpan otomatis tersimpan di aplikasi dan muncul pada dropdown menu Cetak.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Hari Acara
              </label>
              <input
                type="text"
                required
                maxLength={MAX_EVENT_FIELD_LEN}
                value={eventDay}
                onChange={(e) => setEventDay(e.target.value)}
                placeholder="Contoh: Senin"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Tanggal Acara
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400 cursor-pointer hover:underline">
                  <Calendar className="w-3 h-3" />
                  Pilih Kalender
                  <input
                    type="date"
                    onChange={(e) => handleDatePickerChange(e.target.value)}
                    className="sr-only"
                  />
                </label>
              </div>
              <input
                type="text"
                required
                maxLength={MAX_EVENT_FIELD_LEN}
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                placeholder="Contoh: 14 Desember 2026"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Jam Acara
              </label>
              <input
                type="text"
                required
                maxLength={MAX_EVENT_FIELD_LEN}
                value={eventTime}
                onChange={(e) => setEventTime(e.target.value)}
                placeholder="08:00 - 12:00 WIB"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Batas Jam Masuk
              </label>
              <input
                type="time"
                required
                value={cutoffTime}
                onChange={(e) => setCutoffTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Cooldown (1–15 dtk)
              </label>
              <input
                type="number"
                min={1}
                max={15}
                required
                value={cooldownSeconds}
                onChange={(e) => setCooldownSeconds(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
            <input
              type="checkbox"
              checked={startNewSession}
              onChange={(e) => setStartNewSession(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <div className="text-xs leading-relaxed">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Mulai sesi absensi baru saat menyimpan
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                Otomatis aktif jika nama, hari, tanggal, atau jam acara diubah agar daftar hadir sesi sebelumnya tidak tampil pada scanner.
              </p>
            </div>
          </label>

          {feedback && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300">{feedback}</p>
          )}

          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Menyimpan...' : 'Simpan Kegiatan & Pengaturan'}
          </button>
        </form>

        {/* Manajemen Operator (Khusus Admin) */}
        <div className="lg:col-span-6 bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Akses Petugas & Operator Kiosk
            </h2>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Admin utama (<span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAIL}</span>) dapat mendaftarkan akun Google petugas pintu masuk agar diizinkan membuka scanner dan mengelola data.
          </p>

          {isAdmin ? (
            <>
              <form
                onSubmit={(e) => void handleAddOperator(e)}
                className="grid grid-cols-1 sm:grid-cols-12 gap-2"
              >
                <input
                  type="email"
                  required
                  value={opEmail}
                  onChange={(e) => setOpEmail(e.target.value)}
                  placeholder="Email Google petugas"
                  className="sm:col-span-5 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <input
                  type="text"
                  required
                  value={opName}
                  onChange={(e) => setOpName(e.target.value)}
                  placeholder="Nama petugas"
                  className="sm:col-span-3 px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                />
                <select
                  value={opRole}
                  onChange={(e) => setOpRole(e.target.value as OperatorRole)}
                  className="sm:col-span-2 px-2 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                >
                  <option value="operator">Operator</option>
                  <option value="admin">Admin</option>
                </select>
                <button
                  type="submit"
                  className="sm:col-span-2 inline-flex items-center justify-center gap-1 px-3 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white hover:bg-slate-800 dark:hover:bg-emerald-500"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Tambah
                </button>
              </form>

              {opFeedback && (
                <p className="text-xs text-emerald-700 dark:text-emerald-300">
                  {opFeedback}
                </p>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {operators.length === 0 ? (
                  <p className="p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    Belum ada operator tambahan.
                  </p>
                ) : (
                  operators.map((op) => (
                    <div
                      key={op.email}
                      className="p-3 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {op.name} · <span className="capitalize">{op.role}</span>
                        </div>
                        <div className="font-mono text-slate-500 dark:text-slate-400 truncate">
                          {op.email}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void toggleOperatorActive(op.email, !op.active)}
                          title={op.active ? 'Nonaktifkan' : 'Aktifkan'}
                          className="p-1.5 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          {op.active ? (
                            <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <UserX className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => void removeOperator(op.email)}
                          title="Hapus operator"
                          className="p-1.5 rounded text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Anda masuk dengan peran Operator. Hanya Admin yang dapat menambah atau menghapus daftar petugas.
            </p>
          )}
        </div>
      </div>

      {/* Daftar Kegiatan / Acara Tersimpan */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-slate-100">
              Kegiatan / Acara Tersimpan ({displaySavedEvents.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Semua kegiatan yang ditambahkan dan disimpan tersedia sebagai pilihan di menu Cetak maupun untuk diaktifkan kembali pada Scanner. Kegiatan yang sedang aktif tidak dapat dihapus; aktifkan kegiatan lain terlebih dahulu jika ingin menghapusnya.
            </p>
          </div>
        </div>

        {eventListFeedback && (
          <p className="text-xs text-emerald-700 dark:text-emerald-300">
            {eventListFeedback}
          </p>
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg max-h-80 overflow-y-auto">
          {displaySavedEvents.map((ev) => {
            const isCurrent = ev.eventId === activeSessionId;
            return (
              <div
                key={ev.eventId}
                className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isCurrent ? 'bg-emerald-50/50 dark:bg-emerald-950/20' : ''
                }`}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {ev.eventName}
                    </span>
                    {isCurrent && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Aktif
                      </span>
                    )}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {ev.eventDay}, {ev.eventDate} · {ev.eventTime} · Batas {ev.cutoffTime}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {!isCurrent && (
                    <button
                      type="button"
                      disabled={activatingId === ev.eventId || deletingEventId === ev.eventId}
                      onClick={() => void handleActivateEvent(ev)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      {activatingId === ev.eventId ? 'Mengaktifkan...' : 'Aktifkan'}
                    </button>
                  )}
                  {!isCurrent && (
                    confirmDeleteEventId === ev.eventId ? (
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          disabled={deletingEventId === ev.eventId}
                          onClick={() => void handleDeleteEvent(ev)}
                          className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white"
                        >
                          {deletingEventId === ev.eventId ? 'Menghapus...' : 'Hapus'}
                        </button>
                        <button
                          type="button"
                          disabled={deletingEventId === ev.eventId}
                          onClick={() => setConfirmDeleteEventId(null)}
                          className="px-2 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Batal
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteEventId(ev.eventId)}
                        title="Hapus kegiatan tersimpan"
                        className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Ringkasan Struktur Koleksi Firestore */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3 no-print">
        <div className="flex items-center gap-2">
          <Database className="w-4 h-4 text-slate-500" />
          <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            Struktur Koleksi Firestore & Anti-Duplikasi
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-300">
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              participants / &#123;employeeId&#125;
            </div>
            <p>
              Menyimpan <span className="font-mono">employeeId, name, department, role, active, createdAt, updatedAt</span>. ID dokumen sama dengan ID di dalam QR Code peserta.
            </p>
          </div>
          <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              attendance / &#123;dateKey&#125;_&#123;sessionId&#125;_&#123;employeeId&#125;
            </div>
            <p>
              Menyimpan <span className="font-mono">dateKey, sessionId, eventName, employeeId, name, department, scanTime, status, scannedBy</span>. ID deterministik serta Firestore Security Rules mencegah absen ganda dalam sesi yang sama.
            </p>
          </div>
        </div>
      </div>

      {/* Area Cetak Pengaturan & Kegiatan Tersimpan */}
      <div className="hidden print:block bg-white text-slate-900 space-y-5">
        <div className="border-b-2 border-slate-900 pb-3 flex items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              {settings.organizationName}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              Pengaturan Sistem & Daftar Kegiatan Tersimpan
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Kegiatan Aktif: {settings.eventName} · {settings.eventDay}, {settings.eventDate} · {settings.eventTime}
            </p>
          </div>
          <div className="text-xs font-mono text-right tabular-nums">
            <div>Batas Masuk: {settings.cutoffTime}</div>
            <div>Cooldown: {settings.cooldownSeconds} dtk</div>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-bold text-slate-900">
            Kegiatan / Acara Tersimpan ({displaySavedEvents.length})
          </h3>
          <table className="w-full text-left border-collapse border border-slate-300 text-xs">
            <thead>
              <tr className="bg-slate-100 text-slate-900">
                <th className="border border-slate-300 py-2 px-3 w-10 text-center">No</th>
                <th className="border border-slate-300 py-2 px-3">Nama Kegiatan / Acara</th>
                <th className="border border-slate-300 py-2 px-3">Hari & Tanggal</th>
                <th className="border border-slate-300 py-2 px-3">Jam Acara</th>
                <th className="border border-slate-300 py-2 px-3">Batas Masuk</th>
                <th className="border border-slate-300 py-2 px-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {displaySavedEvents.map((ev, idx) => (
                <tr key={ev.eventId}>
                  <td className="border border-slate-300 py-1.5 px-3 text-center font-mono tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-3 font-medium">
                    {ev.eventName}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-3">
                    {ev.eventDay}, {ev.eventDate}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-3 font-mono">
                    {ev.eventTime}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-3 font-mono">
                    {ev.cutoffTime}
                  </td>
                  <td className="border border-slate-300 py-1.5 px-3 font-semibold">
                    {ev.eventId === activeSessionId ? 'Aktif' : 'Tersimpan'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {isAdmin && operators.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-bold text-slate-900">
              Daftar Petugas & Operator ({operators.length})
            </h3>
            <table className="w-full text-left border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="border border-slate-300 py-2 px-3 w-10 text-center">No</th>
                  <th className="border border-slate-300 py-2 px-3">Nama Petugas</th>
                  <th className="border border-slate-300 py-2 px-3">Email Google</th>
                  <th className="border border-slate-300 py-2 px-3">Peran</th>
                  <th className="border border-slate-300 py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody>
                {operators.map((op, idx) => (
                  <tr key={op.email}>
                    <td className="border border-slate-300 py-1.5 px-3 text-center font-mono tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border border-slate-300 py-1.5 px-3 font-medium">
                      {op.name}
                    </td>
                    <td className="border border-slate-300 py-1.5 px-3 font-mono">
                      {op.email}
                    </td>
                    <td className="border border-slate-300 py-1.5 px-3 capitalize">
                      {op.role}
                    </td>
                    <td className="border border-slate-300 py-1.5 px-3">
                      {op.active ? 'Aktif' : 'Nonaktif'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
