import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  deleteAttendanceRecord,
  fetchMonthlyAttendance,
} from '../services/attendanceService';
import {
  AttendanceRecord,
  AttendanceSettings,
  Participant,
} from '../types/attendance';
import {
  exportMonthlyRecapCsv,
  exportMonthlyRecapExcel,
  formatDisplayDate,
  formatMonthLabel,
  formatTimeWib,
  getLocalDateKey,
  MonthlyDailySummary,
  MonthlyParticipantSummary,
} from '../utils/dateAndAudio';
import { exportMonthlyRecapPdf } from '../utils/documentExports';
import { ExportDropdown } from './ExportDropdown';

interface MonthlyRecapPanelProps {
  participants: Participant[];
  settings: AttendanceSettings;
  onSelectDate: (dateKey: string) => void;
}

const PAGE_SIZE = 25;

export const MonthlyRecapPanel: React.FC<MonthlyRecapPanelProps> = ({
  participants,
  settings,
  onSelectDate,
}) => {
  const [selectedMonth, setSelectedMonth] = useState<string>(() =>
    getLocalDateKey().slice(0, 7)
  );
  const [monthlyRecords, setMonthlyRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [detailEmployeeId, setDetailEmployeeId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteFeedback, setDeleteFeedback] = useState<string | null>(null);

  const loadMonthData = useCallback(async (monthKey: string) => {
    setLoading(true);
    setLoadError(null);
    try {
      const records = await fetchMonthlyAttendance(monthKey);
      setMonthlyRecords(records);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data rekapitulasi bulanan.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMonthData(selectedMonth);
  }, [selectedMonth, loadMonthData]);

  useEffect(() => {
    setPage(1);
  }, [selectedMonth, search, deptFilter]);

  const activeParticipants = useMemo(
    () => participants.filter((p) => p.active),
    [participants]
  );

  const activeDays = useMemo(() => {
    const set = new Set<string>();
    monthlyRecords.forEach((r) => {
      if (r.dateKey) set.add(r.dateKey);
    });
    return Array.from(set).sort();
  }, [monthlyRecords]);

  const activeDaysCount = activeDays.length;

  const dailySummaries: MonthlyDailySummary[] = useMemo(() => {
    const map = new Map<string, { onTime: number; late: number }>();
    monthlyRecords.forEach((rec) => {
      const prev = map.get(rec.dateKey) ?? { onTime: 0, late: 0 };
      if (rec.status === 'Hadir') prev.onTime += 1;
      else prev.late += 1;
      map.set(rec.dateKey, prev);
    });

    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([dateKey, counts]) => {
        const totalPresent = counts.onTime + counts.late;
        const attendanceRate =
          activeParticipants.length > 0
            ? Math.min(100, Math.round((totalPresent / activeParticipants.length) * 100))
            : 0;
        return {
          dateKey,
          onTimeCount: counts.onTime,
          lateCount: counts.late,
          totalPresent,
          attendanceRate,
        };
      });
  }, [monthlyRecords, activeParticipants.length]);

  const participantSummaries: MonthlyParticipantSummary[] = useMemo(() => {
    const recordsByEmp = new Map<string, AttendanceRecord[]>();
    monthlyRecords.forEach((rec) => {
      const list = recordsByEmp.get(rec.employeeId) ?? [];
      list.push(rec);
      recordsByEmp.set(rec.employeeId, list);
    });

    const knownIds = new Set<string>();
    const rows: MonthlyParticipantSummary[] = [];

    const buildSummary = (
      employeeId: string,
      name: string,
      department: string,
      role: string,
      active: boolean
    ): MonthlyParticipantSummary => {
      const recs = recordsByEmp.get(employeeId) ?? [];
      let onTimeCount = 0;
      let lateCount = 0;
      const details = recs
        .slice()
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey))
        .map((r) => {
          if (r.status === 'Hadir') onTimeCount += 1;
          else lateCount += 1;
          return {
            id: r.id,
            dateKey: r.dateKey,
            scanTimeText: r.scanTime ? formatTimeWib(r.scanTime.toDate()) : '-',
            status: r.status,
            scannedBy: r.scannedBy || '-',
            eventName: r.eventName,
          };
        });

      const totalPresent = onTimeCount + lateCount;
      const presentDays = new Set(recs.map((r) => r.dateKey)).size;
      const absentCount = active ? Math.max(0, activeDaysCount - presentDays) : 0;
      const attendanceRate =
        activeDaysCount > 0
          ? Math.min(100, Math.round((presentDays / activeDaysCount) * 100))
          : 0;

      return {
        employeeId,
        name,
        department,
        role,
        active,
        onTimeCount,
        lateCount,
        totalPresent,
        absentCount,
        attendanceRate,
        records: details,
      };
    };

    participants.forEach((p) => {
      const recs = recordsByEmp.get(p.employeeId) ?? [];
      if (p.active || recs.length > 0) {
        knownIds.add(p.employeeId);
        rows.push(buildSummary(p.employeeId, p.name, p.department, p.role, p.active));
      }
    });

    recordsByEmp.forEach((recs, employeeId) => {
      if (!knownIds.has(employeeId) && recs.length > 0) {
        const sample = recs[0];
        rows.push(
          buildSummary(employeeId, sample.name, sample.department, 'staff', false)
        );
      }
    });

    return rows.sort((a, b) => a.employeeId.localeCompare(b.employeeId, 'id'));
  }, [participants, monthlyRecords, activeDaysCount]);

  const detailTarget = useMemo(
    () =>
      detailEmployeeId
        ? participantSummaries.find((s) => s.employeeId === detailEmployeeId) ?? null
        : null,
    [detailEmployeeId, participantSummaries]
  );

  const departments = useMemo(() => {
    const set = new Set<string>();
    participantSummaries.forEach((p) => {
      if (p.department) set.add(p.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [participantSummaries]);

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return participantSummaries.filter((row) => {
      if (deptFilter !== 'ALL' && row.department !== deptFilter) return false;
      if (
        q &&
        !row.name.toLowerCase().includes(q) &&
        !row.employeeId.toLowerCase().includes(q) &&
        !row.department.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [participantSummaries, search, deptFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredSummaries.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedSummaries = useMemo(
    () =>
      filteredSummaries.slice(
        (safePage - 1) * PAGE_SIZE,
        safePage * PAGE_SIZE
      ),
    [filteredSummaries, safePage]
  );

  const totalScans = monthlyRecords.length;
  const totalOnTime = useMemo(
    () => monthlyRecords.filter((r) => r.status === 'Hadir').length,
    [monthlyRecords]
  );
  const totalLate = totalScans - totalOnTime;
  const avgDailyAttendance =
    activeDaysCount > 0 ? Math.round(totalScans / activeDaysCount) : 0;
  const latePct =
    totalScans > 0 ? Math.round((totalLate / totalScans) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Toolbar Rekap Bulanan */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] no-print">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg px-3 py-1.5">
            <CalendarDays className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="month"
              aria-label="Pilih Bulan Rekap"
              value={selectedMonth}
              onChange={(e) => e.target.value && setSelectedMonth(e.target.value)}
              className="text-xs font-mono font-medium bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
            />
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={() => void loadMonthData(selectedMonth)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <ExportDropdown
            label="Unduh"
            disabled={loading || filteredSummaries.length === 0}
            items={[
              {
                id: 'excel',
                label: 'Excel (.xlsx)',
                icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
                onClick: () =>
                  exportMonthlyRecapExcel(
                    filteredSummaries,
                    dailySummaries,
                    selectedMonth,
                    settings,
                    activeParticipants.length
                  ),
              },
              {
                id: 'pdf',
                label: 'PDF (.pdf)',
                icon: <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
                onClick: () =>
                  exportMonthlyRecapPdf(
                    filteredSummaries,
                    dailySummaries,
                    selectedMonth,
                    settings,
                    activeParticipants.length
                  ),
              },
              {
                id: 'csv',
                label: 'CSV (.csv)',
                icon: <Download className="w-4 h-4 text-slate-500 dark:text-slate-400" />,
                onClick: () =>
                  exportMonthlyRecapCsv(
                    filteredSummaries,
                    selectedMonth,
                    activeDaysCount
                  ),
              },
            ]}
          />

          <button
            type="button"
            disabled={loading || filteredSummaries.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>
        </div>
      </div>

      {loadError && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadMonthData(selectedMonth)}
            className="font-semibold underline shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Strip 4 Metrik Bulanan */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-100 dark:divide-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.03)] no-print">
        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Hari Aktif Tercatat</span>
            <CalendarDays className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-slate-900 dark:text-white mt-2">
            {activeDaysCount}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 capitalize">
            {formatMonthLabel(selectedMonth)}
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Kehadiran (Scan)</span>
            <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-2">
            {totalScans}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {totalOnTime} tepat waktu
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Rata-rata Hadir / Hari</span>
            <UserCheck className="w-4 h-4 text-sky-600 dark:text-sky-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400 mt-2">
            {avgDailyAttendance}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            dari {activeParticipants.length} peserta aktif
          </p>
        </div>

        <div className="p-5 sm:p-6">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Total Terlambat</span>
            <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="text-3xl font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-2">
            {totalLate}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
            {latePct}% dari total scan
          </p>
        </div>
      </div>

      {/* Ringkasan Per Tanggal di Bulan Terpilih */}
      {dailySummaries.length > 0 && (
        <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 space-y-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] no-print">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ringkasan Harian · {formatMonthLabel(selectedMonth)}
            </h2>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Klik tanggal untuk membuka detail harian
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            {dailySummaries.map((d) => (
              <button
                key={d.dateKey}
                type="button"
                onClick={() => onSelectDate(d.dateKey)}
                className="text-left p-3 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-emerald-500 dark:hover:border-emerald-500 transition-colors"
              >
                <div className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {d.dateKey}
                </div>
                <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {d.totalPresent}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1">
                    ({d.attendanceRate}%)
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                  {d.onTimeCount} tepat · {d.lateCount} lambat
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Tabel Rekapitulasi Per Peserta */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] no-print">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Rekap Kehadiran Per Peserta ({filteredSummaries.length})
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Dihitung berdasarkan {activeDaysCount} hari pelaksanaan yang tercatat pada {formatMonthLabel(selectedMonth)}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative min-w-[200px] flex-1 sm:flex-initial">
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
              aria-label="Filter Divisi Bulanan"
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
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">ID Peserta</th>
                <th className="py-3 px-4">Nama Lengkap</th>
                <th className="py-3 px-4">Divisi</th>
                <th className="py-3 px-4 text-right">Hadir</th>
                <th className="py-3 px-4 text-right">Terlambat</th>
                <th className="py-3 px-4 text-right">Total Masuk</th>
                <th className="py-3 px-4 text-right">Tidak Hadir</th>
                <th className="py-3 px-4 text-right">Kehadiran</th>
                <th className="py-3 px-4 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {loading ? (
                [1, 2, 3, 4, 5].map((i) => (
                  <tr key={i}>
                    <td colSpan={9} className="py-3 px-4">
                      <div className="h-6 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : pagedSummaries.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="py-10 text-center text-sm text-slate-500 dark:text-slate-400"
                  >
                    Belum ada data rekapitulasi yang cocok untuk bulan {formatMonthLabel(selectedMonth)}.
                  </td>
                </tr>
              ) : (
                pagedSummaries.map((row) => (
                  <tr
                    key={row.employeeId}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {row.employeeId}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {row.name}
                      {!row.active && (
                        <span className="ml-2 text-[11px] font-normal text-slate-400">
                          (Nonaktif)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                      {row.department}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums font-semibold text-emerald-600 dark:text-emerald-400">
                      {row.onTimeCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                      {row.lateCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums font-bold text-slate-900 dark:text-slate-100">
                      {row.totalPresent}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums text-rose-600 dark:text-rose-400">
                      {row.absentCount}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                      {row.attendanceRate}%
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailEmployeeId(row.employeeId);
                          setConfirmDeleteId(null);
                          setDeleteFeedback(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Detail
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginasi */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              Halaman {safePage} dari {totalPages} ({filteredSummaries.length} peserta)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Dokumen Siap Cetak Rekap Bulanan (Semua Peserta Terfilter) */}
      <div className="hidden print:block bg-white text-slate-900 p-4 space-y-4">
        <div className="border-b-2 border-slate-900 pb-3 flex items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase text-emerald-700">
              {settings.organizationName}
            </div>
            <h2 className="text-xl font-bold mt-1">
              Rekapitulasi Kehadiran Bulanan: {formatMonthLabel(selectedMonth)}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              Acara / Operasional: {settings.eventName} · Batas Jam Masuk: {settings.cutoffTime}
            </p>
          </div>
          <div className="text-xs text-right font-mono tabular-nums space-y-0.5">
            <div>Hari Aktif: {activeDaysCount} · Total Scan: {totalScans}</div>
            <div>Tepat Waktu: {totalOnTime} · Terlambat: {totalLate} ({latePct}%)</div>
          </div>
        </div>

        <table className="w-full text-left border-collapse border border-slate-300 text-xs">
          <thead>
            <tr className="bg-slate-100">
              <th className="border border-slate-300 py-1.5 px-2 text-center w-10">No</th>
              <th className="border border-slate-300 py-1.5 px-2">ID Peserta</th>
              <th className="border border-slate-300 py-1.5 px-2">Nama Lengkap</th>
              <th className="border border-slate-300 py-1.5 px-2">Divisi</th>
              <th className="border border-slate-300 py-1.5 px-2 text-right">Hadir</th>
              <th className="border border-slate-300 py-1.5 px-2 text-right">Terlambat</th>
              <th className="border border-slate-300 py-1.5 px-2 text-right">Total Masuk</th>
              <th className="border border-slate-300 py-1.5 px-2 text-right">Absen</th>
              <th className="border border-slate-300 py-1.5 px-2 text-right">Kehadiran</th>
            </tr>
          </thead>
          <tbody>
            {filteredSummaries.map((row, idx) => (
              <tr key={row.employeeId}>
                <td className="border border-slate-300 py-1.5 px-2 text-center font-mono">
                  {idx + 1}
                </td>
                <td className="border border-slate-300 py-1.5 px-2 font-mono font-semibold">
                  {row.employeeId}
                </td>
                <td className="border border-slate-300 py-1.5 px-2">
                  {row.name}{!row.active ? ' (Nonaktif)' : ''}
                </td>
                <td className="border border-slate-300 py-1.5 px-2">{row.department}</td>
                <td className="border border-slate-300 py-1.5 px-2 text-right font-mono">{row.onTimeCount}</td>
                <td className="border border-slate-300 py-1.5 px-2 text-right font-mono">{row.lateCount}</td>
                <td className="border border-slate-300 py-1.5 px-2 text-right font-mono font-bold">{row.totalPresent}</td>
                <td className="border border-slate-300 py-1.5 px-2 text-right font-mono">{row.absentCount}</td>
                <td className="border border-slate-300 py-1.5 px-2 text-right font-mono font-semibold">{row.attendanceRate}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal Detail Kehadiran Bulanan Peserta */}
      {detailTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  {detailTarget.name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                  {detailTarget.employeeId} · {detailTarget.department} ·{' '}
                  {formatMonthLabel(selectedMonth)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailEmployeeId(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2 text-center bg-slate-50 dark:bg-slate-950 rounded-lg p-3 border border-slate-200 dark:border-slate-800">
              <div>
                <div className="text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {detailTarget.onTimeCount}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Hadir</div>
              </div>
              <div>
                <div className="text-lg font-bold font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {detailTarget.lateCount}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Terlambat</div>
              </div>
              <div>
                <div className="text-lg font-bold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                  {detailTarget.absentCount}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Absen</div>
              </div>
              <div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {detailTarget.attendanceRate}%
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">Tingkat</div>
              </div>
            </div>

            {deleteFeedback && (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {deleteFeedback}
              </p>
            )}

            {detailTarget.records.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                Belum ada catatan scan pada bulan {formatMonthLabel(selectedMonth)}.
              </p>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {detailTarget.records.map((rec, idx) => (
                  <div
                    key={rec.id || `${rec.dateKey}-${idx}`}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => {
                          setDetailEmployeeId(null);
                          onSelectDate(rec.dateKey);
                        }}
                        className="font-medium text-slate-900 dark:text-slate-100 hover:underline text-left"
                      >
                        {formatDisplayDate(rec.dateKey)}
                      </button>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {rec.eventName ? `${rec.eventName} · ` : ''}Operator: {rec.scannedBy}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <div
                          className={`font-semibold ${
                            rec.status === 'Hadir'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {rec.status}
                        </div>
                        <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {rec.scanTimeText}
                        </div>
                      </div>
                      {rec.id && (
                        confirmDeleteId === rec.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === rec.id}
                              onClick={async () => {
                                if (!rec.id) return;
                                setDeletingId(rec.id);
                                setDeleteFeedback(null);
                                try {
                                  await deleteAttendanceRecord(rec.id);
                                  setMonthlyRecords((prev) =>
                                    prev.filter((r) => r.id !== rec.id)
                                  );
                                  setConfirmDeleteId(null);
                                  setDeleteFeedback(
                                    `Kehadiran tanggal ${formatDisplayDate(rec.dateKey)} dihapus.`
                                  );
                                } catch (err) {
                                  setDeleteFeedback(
                                    err instanceof Error
                                      ? err.message
                                      : 'Gagal menghapus catatan kehadiran.'
                                  );
                                } finally {
                                  setDeletingId(null);
                                }
                              }}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white"
                            >
                              {deletingId === rec.id ? '...' : 'Hapus'}
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === rec.id}
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-1.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rec.id ?? null)}
                            title="Hapus kehadiran"
                            className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setDetailEmployeeId(null)}
                className="px-4 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-800 text-white hover:bg-slate-800"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
