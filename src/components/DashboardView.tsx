import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Clock,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  UserCheck,
  UserMinus,
  Users,
} from 'lucide-react';
import { saveAttendanceSettings } from '../services/attendanceService';
import {
  AttendanceRecord,
  AttendanceSettings,
  CUTOFF_TIME_REGEX,
  Participant,
} from '../types/attendance';
import {
  AttendancePrintRow,
  exportAttendanceCsv,
  exportAttendanceExcel,
  formatDisplayDate,
  formatTimeWib,
  getLocalDateKey,
} from '../utils/dateAndAudio';
import { exportAttendancePdf } from '../utils/documentExports';
import { MonthlyRecapPanel } from './MonthlyRecapPanel';

interface DashboardViewProps {
  selectedDate: string;
  onChangeDate: (dateKey: string) => void;
  participants: Participant[];
  attendanceRecords: AttendanceRecord[];
  settings: AttendanceSettings;
  loadingData: boolean;
  onOpenEventEditor: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  selectedDate,
  onChangeDate,
  participants,
  attendanceRecords,
  settings,
  loadingData,
  onOpenEventEditor,
}) => {
  const [dashboardTab, setDashboardTab] = useState<'daily' | 'monthly'>('daily');
  const [sessionFilter, setSessionFilter] = useState<string>('CURRENT');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Hadir' | 'Terlambat'>('ALL');
  const [viewMode, setViewMode] = useState<'present' | 'absent'>('present');

  const [cutoffDraft, setCutoffDraft] = useState(settings.cutoffTime);
  const [savingCutoff, setSavingCutoff] = useState(false);
  const [cutoffMsg, setCutoffMsg] = useState<string | null>(null);

  const activeSessionId = settings.sessionId || 'default';

  React.useEffect(() => {
    setCutoffDraft(settings.cutoffTime);
  }, [settings.cutoffTime]);

  React.useEffect(() => {
    setSessionFilter(selectedDate === getLocalDateKey() ? 'CURRENT' : 'ALL');
  }, [selectedDate, activeSessionId]);

  const pastSessionsOnDate = useMemo(() => {
    const map = new Map<string, { id: string; label: string; count: number }>();
    attendanceRecords.forEach((rec) => {
      const sid = rec.sessionId || 'default';
      if (sid === activeSessionId) return;
      const existing = map.get(sid);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(sid, {
          id: sid,
          label: rec.eventName || (sid === 'default' ? 'Sesi Utama' : sid),
          count: 1,
        });
      }
    });
    return Array.from(map.values());
  }, [attendanceRecords, activeSessionId]);

  const sessionRecords = useMemo(() => {
    if (sessionFilter === 'ALL') return attendanceRecords;
    if (sessionFilter === 'CURRENT') {
      return attendanceRecords.filter(
        (r) => (r.sessionId || 'default') === activeSessionId
      );
    }
    return attendanceRecords.filter(
      (r) => (r.sessionId || 'default') === sessionFilter
    );
  }, [attendanceRecords, sessionFilter, activeSessionId]);

  const activeParticipants = useMemo(
    () => participants.filter((p) => p.active),
    [participants]
  );

  const attendedIds = useMemo(
    () => new Set(sessionRecords.map((r) => r.employeeId)),
    [sessionRecords]
  );

  const onTimeCount = useMemo(
    () => sessionRecords.filter((r) => r.status === 'Hadir').length,
    [sessionRecords]
  );

  const lateCount = useMemo(
    () => sessionRecords.filter((r) => r.status === 'Terlambat').length,
    [sessionRecords]
  );

  const absentParticipants = useMemo(
    () => activeParticipants.filter((p) => !attendedIds.has(p.employeeId)),
    [activeParticipants, attendedIds]
  );

  const departments = useMemo(() => {
    const set = new Set<string>();
    participants.forEach((p) => {
      if (p.department) set.add(p.department);
    });
    sessionRecords.forEach((r) => {
      if (r.department) set.add(r.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [participants, sessionRecords]);

  const filteredAttendance = useMemo(() => {
    const q = search.trim().toLowerCase();
    return sessionRecords.filter((rec) => {
      if (statusFilter !== 'ALL' && rec.status !== statusFilter) return false;
      if (deptFilter !== 'ALL' && rec.department !== deptFilter) return false;
      if (
        q &&
        !rec.name.toLowerCase().includes(q) &&
        !rec.employeeId.toLowerCase().includes(q) &&
        !rec.department.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [sessionRecords, search, statusFilter, deptFilter]);

  const filteredAbsent = useMemo(() => {
    const q = search.trim().toLowerCase();
    return absentParticipants.filter((p) => {
      if (deptFilter !== 'ALL' && p.department !== deptFilter) return false;
      if (
        q &&
        !p.name.toLowerCase().includes(q) &&
        !p.employeeId.toLowerCase().includes(q) &&
        !p.department.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [absentParticipants, search, deptFilter]);

  const handleSaveCutoff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!CUTOFF_TIME_REGEX.test(cutoffDraft)) {
      setCutoffMsg('Format jam harus HH:mm, misalnya 08:00.');
      return;
    }
    setSavingCutoff(true);
    setCutoffMsg(null);
    try {
      await saveAttendanceSettings({
        cutoffTime: cutoffDraft,
        cooldownSeconds: settings.cooldownSeconds,
        organizationName: settings.organizationName,
        eventName: settings.eventName,
        eventDay: settings.eventDay,
        eventDate: settings.eventDate,
        eventTime: settings.eventTime,
        sessionId: settings.sessionId,
      });
      setCutoffMsg(`Batas jam masuk diperbarui menjadi ${cutoffDraft}.`);
    } catch (error) {
      setCutoffMsg(
        error instanceof Error ? error.message : 'Gagal menyimpan batas jam masuk.'
      );
    } finally {
      setSavingCutoff(false);
    }
  };

  const activeSessionLabel = useMemo(() => {
    if (sessionFilter === 'CURRENT') return settings.eventName;
    if (sessionFilter === 'ALL') return `${settings.eventName} (Semua Sesi)`;
    const matched = pastSessionsOnDate.find((s) => s.id === sessionFilter);
    return matched?.label || settings.eventName;
  }, [sessionFilter, pastSessionsOnDate, settings.eventName]);

  const dailyExportRows = useMemo<AttendancePrintRow[]>(() => {
    if (viewMode === 'present') {
      return filteredAttendance.map((rec) => ({
        employeeId: rec.employeeId,
        name: rec.name,
        department: rec.department,
        scanTimeText: rec.scanTime ? formatTimeWib(rec.scanTime.toDate()) : '-',
        status: rec.status,
        scannedBy: rec.scannedBy || '-',
      }));
    }
    return filteredAbsent.map((p) => ({
      employeeId: p.employeeId,
      name: p.name,
      department: p.department,
      scanTimeText: '-',
      status: 'Belum Hadir',
      scannedBy: '-',
    }));
  }, [viewMode, filteredAttendance, filteredAbsent]);

  const attendancePct =
    activeParticipants.length > 0
      ? Math.min(100, Math.round((sessionRecords.length / activeParticipants.length) * 100))
      : 0;

  return (
    <div className="space-y-6">
      {/* Header & Kontrol Tanggal / Batas Jam */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800 no-print">
        <div className="space-y-3">
          <div>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {settings.eventName} · {dashboardTab === 'daily' ? `${formatDisplayDate(selectedDate)} · Tingkat Kehadiran ${attendancePct}%` : 'Rekapitulasi Kehadiran Bulanan'}
            </p>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-1">
              Dashboard & Rekap Kehadiran
            </h1>
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setDashboardTab('daily')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                dashboardTab === 'daily'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Rekap Harian
            </button>
            <button
              type="button"
              onClick={() => setDashboardTab('monthly')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                dashboardTab === 'monthly'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Rekap Bulanan
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenEventEditor}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Edit Acara
          </button>

          {dashboardTab === 'daily' && (
            <>
              <div className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5">
                <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="date"
                  aria-label="Tanggal Rekap"
                  value={selectedDate}
                  onChange={(e) => e.target.value && onChangeDate(e.target.value)}
                  className="text-xs font-mono bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>

              <form
                onSubmit={(e) => void handleSaveCutoff(e)}
                className="flex items-center gap-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5"
              >
                <Clock className="w-4 h-4 text-slate-400 shrink-0" />
                <label
                  htmlFor="quick-cutoff"
                  className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap"
                >
                  Batas Masuk
                </label>
                <input
                  id="quick-cutoff"
                  type="time"
                  value={cutoffDraft}
                  onChange={(e) => setCutoffDraft(e.target.value)}
                  className="text-xs font-mono bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={savingCutoff || cutoffDraft === settings.cutoffTime}
                  className="px-2.5 py-1 text-xs font-medium rounded bg-slate-900 dark:bg-emerald-600 text-white disabled:opacity-40 hover:bg-slate-800 dark:hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                >
                  {savingCutoff ? '...' : 'Simpan'}
                </button>
              </form>

              <button
                type="button"
                disabled={dailyExportRows.length === 0}
                onClick={() =>
                  exportAttendanceExcel(
                    dailyExportRows,
                    settings,
                    selectedDate,
                    activeSessionLabel
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Excel
              </button>

              <button
                type="button"
                disabled={dailyExportRows.length === 0}
                onClick={() =>
                  exportAttendancePdf(
                    dailyExportRows,
                    settings,
                    selectedDate,
                    activeSessionLabel,
                    false
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <FileText className="w-3.5 h-3.5" />
                PDF
              </button>

              <button
                type="button"
                disabled={dailyExportRows.length === 0}
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak
              </button>

              <button
                type="button"
                disabled={filteredAttendance.length === 0}
                onClick={() => exportAttendanceCsv(filteredAttendance, selectedDate)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                CSV
              </button>
            </>
          )}
        </div>
      </div>

      {dashboardTab === 'monthly' ? (
        <MonthlyRecapPanel
          participants={participants}
          settings={settings}
          onSelectDate={(dateKey) => {
            onChangeDate(dateKey);
            setDashboardTab('daily');
          }}
        />
      ) : (
        <>
          {cutoffMsg && (
            <div className="flex items-center justify-between px-4 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200">
              <span>{cutoffMsg}</span>
              <button
                type="button"
                onClick={() => setCutoffMsg(null)}
                className="text-slate-500 hover:underline"
              >
                Tutup
              </button>
            </div>
          )}

      {/* 4 Kartu KPI Ringkasan */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 no-print">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Peserta Aktif</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-2">
            {activeParticipants.length}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Terdaftar untuk scan harian
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Sudah Hadir</span>
            <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-2">
            {sessionRecords.length}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {onTimeCount} tepat waktu (&le; {settings.cutoffTime})
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Terlambat</span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-2">
            {lateCount}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            Scan di atas jam {settings.cutoffTime}
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Belum Hadir</span>
            <UserMinus className="w-4 h-4 text-rose-600 dark:text-rose-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400 mt-2">
            {absentParticipants.length}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Peserta aktif belum scan
          </p>
        </div>
      </div>

      {/* Tabel Log Kedatangan / Belum Hadir */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4 no-print">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setViewMode('present')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'present'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Log Kedatangan ({sessionRecords.length})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('absent')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                viewMode === 'absent'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Belum Hadir ({absentParticipants.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 flex-1 lg:justify-end">
            <select
              aria-label="Filter Sesi"
              value={sessionFilter}
              onChange={(e) => setSessionFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 max-w-[220px]"
            >
              <option value="CURRENT">Sesi Berlangsung: {settings.eventName}</option>
              <option value="ALL">Semua Sesi ({attendanceRecords.length})</option>
              {pastSessionsOnDate.map((s) => (
                <option key={s.id} value={s.id}>
                  Sesi Sebelumnya: {s.label} ({s.count})
                </option>
              ))}
            </select>

            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari nama atau ID..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <select
              aria-label="Filter Divisi"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value="ALL">Semua Divisi</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            {viewMode === 'present' && (
              <select
                aria-label="Filter Status"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | 'Hadir' | 'Terlambat')
                }
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">Semua Status</option>
                <option value="Hadir">Hadir</option>
                <option value="Terlambat">Terlambat</option>
              </select>
            )}
          </div>
        </div>

        {/* Tabel */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          {viewMode === 'present' ? (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">ID Peserta</th>
                  <th className="py-3 px-4">Nama Lengkap</th>
                  <th className="py-3 px-4">Divisi</th>
                  <th className="py-3 px-4">Jam Scan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Operator</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {loadingData ? (
                  [1, 2, 3, 4].map((i) => (
                    <tr key={i}>
                      <td colSpan={6} className="py-3 px-4">
                        <div className="h-6 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                      </td>
                    </tr>
                  ))
                ) : filteredAttendance.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                    >
                      Belum ada data kehadiran untuk tanggal {selectedDate} sesuai filter yang dipilih.
                    </td>
                  </tr>
                ) : (
                  filteredAttendance.map((rec) => (
                    <tr
                      key={rec.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {rec.employeeId}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {rec.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {rec.department}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-xs tabular-nums text-slate-700 dark:text-slate-200 whitespace-nowrap">
                        {rec.scanTime ? formatTimeWib(rec.scanTime.toDate()) : 'Sinkronisasi...'}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-semibold whitespace-nowrap">
                        <span
                          className={
                            rec.status === 'Hadir'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {rec.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                        {rec.scannedBy}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">ID Peserta</th>
                  <th className="py-3 px-4">Nama Lengkap</th>
                  <th className="py-3 px-4">Divisi</th>
                  <th className="py-3 px-4">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                {filteredAbsent.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                    >
                      Semua peserta aktif yang sesuai filter sudah melakukan absensi pada {selectedDate}.
                    </td>
                  </tr>
                ) : (
                  filteredAbsent.map((p) => (
                    <tr
                      key={p.employeeId}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {p.employeeId}
                      </td>
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {p.name}
                      </td>
                      <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                        {p.department}
                      </td>
                      <td className="py-2.5 px-4 text-xs font-medium text-rose-600 dark:text-rose-400">
                        Belum Hadir
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Dokumen Siap Cetak Rekap Harian */}
      <div className="hidden print:block bg-white text-slate-900 p-4">
        <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase text-emerald-700">
              {settings.organizationName}
            </div>
            <h2 className="text-xl font-bold mt-1">
              Rekap Harian: {activeSessionLabel}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {formatDisplayDate(selectedDate)} · {viewMode === 'present' ? 'Log Kedatangan' : 'Daftar Belum Hadir'}
            </p>
          </div>
          <div className="text-xs text-right font-mono tabular-nums space-y-0.5">
            <div>Aktif: {activeParticipants.length} · Hadir: {sessionRecords.length} ({onTimeCount} tepat, {lateCount} terlambat)</div>
            <div>Belum Hadir: {absentParticipants.length} · Kehadiran: {attendancePct}%</div>
          </div>
        </div>

        <table className="w-full text-left border-collapse border border-slate-300 text-xs">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-slate-300 py-1.5 px-2 text-center w-10">No</th>
              <th className="border border-slate-300 py-1.5 px-2">ID Peserta</th>
              <th className="border border-slate-300 py-1.5 px-2">Nama Lengkap</th>
              <th className="border border-slate-300 py-1.5 px-2">Divisi</th>
              <th className="border border-slate-300 py-1.5 px-2">Jam Scan</th>
              <th className="border border-slate-300 py-1.5 px-2">Status</th>
              <th className="border border-slate-300 py-1.5 px-2">Operator</th>
            </tr>
          </thead>
          <tbody>
            {dailyExportRows.map((row, idx) => (
              <tr key={`${row.employeeId}-${idx}`}>
                <td className="border border-slate-300 py-1.5 px-2 text-center font-mono">
                  {idx + 1}
                </td>
                <td className="border border-slate-300 py-1.5 px-2 font-mono font-semibold">
                  {row.employeeId}
                </td>
                <td className="border border-slate-300 py-1.5 px-2">{row.name}</td>
                <td className="border border-slate-300 py-1.5 px-2">{row.department}</td>
                <td className="border border-slate-300 py-1.5 px-2 font-mono">{row.scanTimeText}</td>
                <td className="border border-slate-300 py-1.5 px-2 font-semibold">{row.status}</td>
                <td className="border border-slate-300 py-1.5 px-2">{row.scannedBy}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
        </>
      )}
    </div>
  );
};
