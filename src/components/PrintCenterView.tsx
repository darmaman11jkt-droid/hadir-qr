import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Calendar,
  ClipboardCheck,
  Edit3,
  FileSpreadsheet,
  FileText,
  Printer,
  QrCode,
  Search,
  Users,
} from 'lucide-react';
import {
  AttendanceRecord,
  AttendanceSettings,
  Participant,
  SavedEvent,
} from '../types/attendance';
import {
  AttendancePrintRow,
  exportAttendanceExcel,
  exportParticipantsExcel,
  formatIndonesianDate,
  formatTimeWib,
  getIndonesianDayName,
  getLocalDateKey,
  parseEventDateKey,
} from '../utils/dateAndAudio';
import {
  exportAttendancePdf,
  exportParticipantsPdf,
  exportQrCardsPdf,
} from '../utils/documentExports';
import { ExportDropdown } from './ExportDropdown';

export type PrintCenterMode = 'roster' | 'attendance' | 'qr';

interface PrintCenterViewProps {
  participants: Participant[];
  attendanceRecords: AttendanceRecord[];
  savedEvents: SavedEvent[];
  selectedDate: string;
  onChangeDate: (dateKey: string) => void;
  settings: AttendanceSettings;
  loadingData: boolean;
  initialMode?: PrintCenterMode;
  onOpenEventEditor: () => void;
}

export const PrintCenterView: React.FC<PrintCenterViewProps> = ({
  participants,
  attendanceRecords,
  savedEvents,
  selectedDate,
  onChangeDate,
  settings,
  loadingData,
  initialMode = 'roster',
  onOpenEventEditor,
}) => {
  const [printMode, setPrintMode] = useState<PrintCenterMode>(initialMode);

  useEffect(() => {
    setPrintMode(initialMode);
  }, [initialMode]);

  const activeSessionId = settings.sessionId || 'default';

  const [sessionFilter, setSessionFilter] = useState<string>(activeSessionId);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [onlyActive, setOnlyActive] = useState(true);
  const [attendanceStatusFilter, setAttendanceStatusFilter] = useState<
    'ALL' | 'Hadir' | 'Terlambat' | 'Belum Hadir'
  >('ALL');
  const [attendanceSortBy, setAttendanceSortBy] = useState<
    'employeeId' | 'name' | 'scanTime'
  >('employeeId');
  const [attendanceSortDir, setAttendanceSortDir] = useState<'asc' | 'desc'>('asc');
  const [includeSignatureCol, setIncludeSignatureCol] = useState(true);
  const [showEventName, setShowEventName] = useState(true);
  const [selectedEventId, setSelectedEventId] = useState<string>(activeSessionId);
  const [qrColumns, setQrColumns] = useState<3 | 4>(4);
  const [qrMap, setQrMap] = useState<Record<string, string>>({});
  const [generatingQr, setGeneratingQr] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
  const hasManualDateRef = useRef(false);

  useEffect(() => {
    setSelectedEventId(activeSessionId);
    setSessionFilter(activeSessionId);
  }, [activeSessionId]);

  const sessionCountsOnDate = useMemo(() => {
    const counts = new Map<string, number>();
    attendanceRecords.forEach((rec) => {
      const sid = rec.sessionId || 'default';
      counts.set(sid, (counts.get(sid) ?? 0) + 1);
    });
    return counts;
  }, [attendanceRecords]);

  const eventOptions = useMemo<SavedEvent[]>(() => {
    const map = new Map<string, SavedEvent>();

    // Pastikan kegiatan aktif saat ini selalu tersedia di urutan teratas
    map.set(activeSessionId, {
      eventId: activeSessionId,
      eventName: settings.eventName,
      eventDay: settings.eventDay,
      eventDate: settings.eventDate,
      eventTime: settings.eventTime,
      cutoffTime: settings.cutoffTime,
      dateKey: parseEventDateKey(settings.eventDate, getLocalDateKey()),
    });

    savedEvents.forEach((ev) => {
      if (!ev.eventId) return;
      if (!map.has(ev.eventId)) {
        map.set(ev.eventId, ev);
      }
    });

    // Sertakan sesi historis dari log kehadiran jika belum ada di koleksi events
    attendanceRecords.forEach((rec) => {
      const sid = rec.sessionId || 'default';
      if (map.has(sid)) return;
      map.set(sid, {
        eventId: sid,
        eventName: rec.eventName || (sid === 'default' ? 'Sesi Utama' : sid),
        eventDay: settings.eventDay,
        eventDate: rec.dateKey,
        eventTime: settings.eventTime,
        cutoffTime: settings.cutoffTime,
        dateKey: rec.dateKey,
      });
    });

    return Array.from(map.values());
  }, [activeSessionId, settings, savedEvents, attendanceRecords]);

  const handleDateChange = (nextDate: string) => {
    if (!nextDate) return;
    hasManualDateRef.current = true;
    onChangeDate(nextDate);

    if (sessionFilter === 'ALL') return;
    const matchOnDate = eventOptions.find(
      (ev) => parseEventDateKey(ev.eventDate, ev.dateKey) === nextDate
    );
    if (matchOnDate) {
      setSessionFilter(matchOnDate.eventId);
      setSelectedEventId(matchOnDate.eventId);
    }
  };

  const selectedSavedEvent = useMemo<SavedEvent | undefined>(() => {
    return eventOptions.find((ev) => ev.eventId === selectedEventId) ?? eventOptions[0];
  }, [eventOptions, selectedEventId]);

  const effectiveSettings = useMemo<AttendanceSettings>(() => {
    const [y, m, d] = selectedDate.split('-').map(Number);
    const parsedSelectedDate = y && m && d ? new Date(y, m - 1, d) : null;

    if (printMode === 'attendance') {
      if (sessionFilter !== 'ALL' && selectedSavedEvent) {
        const eventDateKey = parseEventDateKey(
          selectedSavedEvent.eventDate,
          selectedSavedEvent.dateKey
        );
        const matchesSelectedDate = eventDateKey === selectedDate;
        return {
          ...settings,
          eventName: selectedSavedEvent.eventName,
          eventDay: matchesSelectedDate
            ? selectedSavedEvent.eventDay
            : parsedSelectedDate
            ? getIndonesianDayName(parsedSelectedDate)
            : selectedSavedEvent.eventDay,
          eventDate: matchesSelectedDate
            ? selectedSavedEvent.eventDate
            : parsedSelectedDate
            ? formatIndonesianDate(parsedSelectedDate)
            : selectedDate,
          eventTime: selectedSavedEvent.eventTime,
        };
      }
      return {
        ...settings,
        eventName: 'Semua Kegiatan',
        eventDay: parsedSelectedDate
          ? getIndonesianDayName(parsedSelectedDate)
          : settings.eventDay,
        eventDate: parsedSelectedDate
          ? formatIndonesianDate(parsedSelectedDate)
          : selectedDate,
      };
    }

    if (!selectedSavedEvent) return settings;
    return {
      ...settings,
      eventName: selectedSavedEvent.eventName,
      eventDay: selectedSavedEvent.eventDay,
      eventDate: selectedSavedEvent.eventDate,
      eventTime: selectedSavedEvent.eventTime,
    };
  }, [printMode, sessionFilter, selectedSavedEvent, settings, selectedDate]);

  const sessionScopedAttendance = useMemo(() => {
    if (sessionFilter === 'ALL') return attendanceRecords;
    return attendanceRecords.filter(
      (r) => (r.sessionId || 'default') === sessionFilter
    );
  }, [attendanceRecords, sessionFilter]);

  const handleSelectSavedEvent = (eventId: string) => {
    setSelectedEventId(eventId);
    setSessionFilter(eventId);
    const chosen = eventOptions.find((ev) => ev.eventId === eventId);
    if (!chosen) return;
    const chosenDateKey = parseEventDateKey(chosen.eventDate, chosen.dateKey);
    if (
      printMode === 'attendance' &&
      !hasManualDateRef.current &&
      chosenDateKey &&
      chosenDateKey !== selectedDate
    ) {
      onChangeDate(chosenDateKey);
    }
  };

  const handleSessionFilterChange = (nextFilter: string) => {
    setSessionFilter(nextFilter);
    if (nextFilter !== 'ALL') {
      setSelectedEventId(nextFilter);
      if (!hasManualDateRef.current) {
        const chosen = eventOptions.find((ev) => ev.eventId === nextFilter);
        const chosenDateKey = chosen
          ? parseEventDateKey(chosen.eventDate, chosen.dateKey)
          : '';
        if (chosenDateKey && chosenDateKey !== selectedDate) {
          onChangeDate(chosenDateKey);
        }
      }
    }
  };

  const effectiveEventName = effectiveSettings.eventName;

  const departments = useMemo(() => {
    const set = new Set<string>();
    participants.forEach((p) => {
      if (p.department) set.add(p.department);
    });
    attendanceRecords.forEach((r) => {
      if (r.department) set.add(r.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [participants, attendanceRecords]);

  const filteredParticipants = useMemo(() => {
    const q = search.trim().toLowerCase();
    return participants.filter((p) => {
      if (onlyActive && !p.active) return false;
      if (deptFilter !== 'ALL' && p.department !== deptFilter) return false;
      if (
        q &&
        !p.employeeId.toLowerCase().includes(q) &&
        !p.name.toLowerCase().includes(q) &&
        !p.department.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [participants, search, deptFilter, onlyActive]);

  const attendanceRows = useMemo<AttendancePrintRow[]>(() => {
    const recMap = new Map<string, AttendanceRecord>();
    sessionScopedAttendance.forEach((rec) => {
      recMap.set(rec.employeeId, rec);
    });

    const rows: AttendancePrintRow[] = [];
    const seenIds = new Set<string>();

    participants.forEach((p) => {
      const rec = recMap.get(p.employeeId);
      if (!p.active && !rec) return;
      seenIds.add(p.employeeId);
      rows.push({
        employeeId: p.employeeId,
        name: rec?.name || p.name,
        department: rec?.department || p.department,
        scanTimeText: rec?.scanTime ? formatTimeWib(rec.scanTime.toDate()) : '-',
        status: rec ? rec.status : 'Belum Hadir',
        scannedBy: rec?.scannedBy || '-',
      });
    });

    // Sertakan catatan scan jika peserta sempat dihapus dari master setelah absen
    sessionScopedAttendance.forEach((rec) => {
      if (seenIds.has(rec.employeeId)) return;
      rows.push({
        employeeId: rec.employeeId,
        name: rec.name,
        department: rec.department,
        scanTimeText: rec.scanTime ? formatTimeWib(rec.scanTime.toDate()) : '-',
        status: rec.status,
        scannedBy: rec.scannedBy || '-',
      });
    });

    return rows.sort((a, b) => a.employeeId.localeCompare(b.employeeId, 'id'));
  }, [participants, sessionScopedAttendance]);

  const scanTimeMsByEmployeeId = useMemo(() => {
    const map = new Map<string, number>();
    sessionScopedAttendance.forEach((rec) => {
      if (rec.scanTime) {
        map.set(rec.employeeId, rec.scanTime.toMillis());
      }
    });
    return map;
  }, [sessionScopedAttendance]);

  const filteredAttendanceRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = attendanceRows.filter((row) => {
      if (attendanceStatusFilter !== 'ALL' && row.status !== attendanceStatusFilter) {
        return false;
      }
      if (deptFilter !== 'ALL' && row.department !== deptFilter) return false;
      if (
        q &&
        !row.employeeId.toLowerCase().includes(q) &&
        !row.name.toLowerCase().includes(q) &&
        !row.department.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });

    const dir = attendanceSortDir === 'asc' ? 1 : -1;
    return [...filtered].sort((a, b) => {
      if (attendanceSortBy === 'name') {
        const nameCmp = a.name.localeCompare(b.name, 'id', { sensitivity: 'base' });
        if (nameCmp !== 0) return nameCmp * dir;
        return a.employeeId.localeCompare(b.employeeId, 'id', {
          numeric: true,
          sensitivity: 'base',
        });
      }

      if (attendanceSortBy === 'scanTime') {
        const timeA = scanTimeMsByEmployeeId.get(a.employeeId);
        const timeB = scanTimeMsByEmployeeId.get(b.employeeId);
        const hasA = timeA !== undefined;
        const hasB = timeB !== undefined;
        // Peserta yang belum scan tetap dikelompokkan di bagian bawah
        if (hasA !== hasB) return hasA ? -1 : 1;
        if (hasA && hasB && timeA !== timeB) {
          return (timeA - timeB) * dir;
        }
        return a.employeeId.localeCompare(b.employeeId, 'id', {
          numeric: true,
          sensitivity: 'base',
        });
      }

      return (
        a.employeeId.localeCompare(b.employeeId, 'id', {
          numeric: true,
          sensitivity: 'base',
        }) * dir
      );
    });
  }, [
    attendanceRows,
    attendanceStatusFilter,
    deptFilter,
    search,
    attendanceSortBy,
    attendanceSortDir,
    scanTimeMsByEmployeeId,
  ]);

  const attendanceSummary = useMemo(() => {
    const hadir = filteredAttendanceRows.filter((r) => r.status === 'Hadir').length;
    const terlambat = filteredAttendanceRows.filter((r) => r.status === 'Terlambat').length;
    const belum = filteredAttendanceRows.filter((r) => r.status === 'Belum Hadir').length;
    return { hadir, terlambat, belum };
  }, [filteredAttendanceRows]);

  useEffect(() => {
    if (printMode !== 'qr') return;
    let cancelled = false;
    setGeneratingQr(true);

    const buildAll = async () => {
      const next: Record<string, string> = {};
      for (const p of filteredParticipants) {
        if (cancelled) return;
        if (qrMap[p.employeeId]) {
          next[p.employeeId] = qrMap[p.employeeId];
          continue;
        }
        try {
          next[p.employeeId] = await QRCode.toDataURL(p.employeeId, {
            width: 280,
            margin: 1,
            errorCorrectionLevel: 'M',
          });
        } catch {
          // Abaikan jika gagal generate satu item
        }
      }
      if (!cancelled) {
        setQrMap((prev) => ({ ...prev, ...next }));
        setGeneratingQr(false);
      }
    };

    void buildAll();
    return () => {
      cancelled = true;
    };
  }, [printMode, filteredParticipants]);

  const activeRowCount =
    printMode === 'attendance'
      ? filteredAttendanceRows.length
      : filteredParticipants.length;

  const handleExportExcel = () => {
    const eventNameArg = showEventName ? effectiveEventName : null;
    if (printMode === 'attendance') {
      exportAttendanceExcel(
        filteredAttendanceRows,
        effectiveSettings,
        selectedDate,
        eventNameArg
      );
    } else {
      exportParticipantsExcel(filteredParticipants, effectiveSettings, eventNameArg);
    }
  };

  const handleExportPdf = async () => {
    const eventNameArg = showEventName ? effectiveEventName : null;
    setExportingPdf(true);
    try {
      if (printMode === 'attendance') {
        exportAttendancePdf(
          filteredAttendanceRows,
          effectiveSettings,
          selectedDate,
          eventNameArg,
          includeSignatureCol
        );
      } else if (printMode === 'roster') {
        exportParticipantsPdf(
          filteredParticipants,
          effectiveSettings,
          eventNameArg,
          includeSignatureCol
        );
      } else {
        await exportQrCardsPdf(filteredParticipants, qrMap, effectiveSettings, qrColumns);
      }
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Aksi Utama (disembunyikan saat print) */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800/80 no-print">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {settings.eventName} · {settings.eventDay}, {settings.eventDate} · {settings.eventTime}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mt-1 text-balance">
            Pusat Cetak & Ekspor Dokumen
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenEventEditor}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <Edit3 className="w-3.5 h-3.5 text-slate-400" />
            Edit Acara & Jadwal
          </button>

          <ExportDropdown
            label={exportingPdf ? 'Membuat PDF...' : 'Unduh'}
            disabled={activeRowCount === 0 || exportingPdf}
            items={[
              ...(printMode !== 'qr'
                ? [
                    {
                      id: 'excel',
                      label: 'Excel (.xlsx)',
                      disabled: activeRowCount === 0,
                      icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
                      onClick: handleExportExcel,
                    },
                  ]
                : []),
              {
                id: 'pdf',
                label: 'PDF (.pdf)',
                disabled: activeRowCount === 0 || exportingPdf,
                icon: <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
                onClick: () => void handleExportPdf(),
              },
            ]}
          />

          <button
            type="button"
            disabled={activeRowCount === 0 || (printMode === 'qr' && generatingQr)}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-45 text-white transition-colors whitespace-nowrap shrink-0 shadow-xs"
          >
            <Printer className="w-3.5 h-3.5" />
            {printMode === 'roster'
              ? 'Cetak Daftar Peserta'
              : printMode === 'attendance'
              ? 'Cetak Daftar Hadir'
              : 'Cetak Kartu QR'}
          </button>
        </div>
      </div>

      {/* Bilah Kontrol & Filter (disembunyikan saat print) */}
      <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] no-print">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start w-fit">
          <button
            type="button"
            onClick={() => setPrintMode('roster')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              printMode === 'roster'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Daftar Peserta ({filteredParticipants.length})
          </button>
          <button
            type="button"
            onClick={() => setPrintMode('attendance')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              printMode === 'attendance'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5" />
            Daftar Hadir Acara ({filteredAttendanceRows.length})
          </button>
          <button
            type="button"
            onClick={() => setPrintMode('qr')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              printMode === 'qr'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            Cetak QR ({filteredParticipants.length})
          </button>
        </div>

        {/* Baris Filter Utama */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2.5">
          {printMode === 'attendance' && (
            <>
              {/* Paling kiri: Opsi Sesi (menampilkan nama-nama semua kegiatan) */}
              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 min-w-[230px] max-w-sm">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 shrink-0">
                  Sesi:
                </span>
                <select
                  aria-label="Filter Sesi Kegiatan"
                  value={sessionFilter}
                  onChange={(e) => handleSessionFilterChange(e.target.value)}
                  className="w-full text-xs font-medium bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none truncate"
                >
                  {eventOptions.map((ev) => {
                    const count = sessionCountsOnDate.get(ev.eventId) ?? 0;
                    const tags: string[] = [];
                    if (ev.eventId === activeSessionId) tags.push('Aktif');
                    if (count > 0) tags.push(`${count} hadir`);
                    const suffix = tags.length > 0 ? ` (${tags.join(' · ')})` : '';
                    return (
                      <option key={ev.eventId} value={ev.eventId}>
                        {ev.eventName} — {ev.eventDate}
                        {suffix}
                      </option>
                    );
                  })}
                  <option value="ALL">
                    Semua Kegiatan ({attendanceRecords.length} scan)
                  </option>
                </select>
              </div>

              {/* Sebelah kanan kegiatan: Opsi Tanggal */}
              <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
                <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  type="date"
                  aria-label="Tanggal Daftar Hadir"
                  value={selectedDate}
                  onChange={(e) => handleDateChange(e.target.value)}
                  className="text-xs font-mono bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
                />
              </div>
            </>
          )}

          <div className="relative flex-1 min-w-[180px] max-w-xs">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter nama atau ID..."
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

          {printMode === 'attendance' && (
            <>
              <select
                aria-label="Filter Status Kehadiran"
                value={attendanceStatusFilter}
                onChange={(e) =>
                  setAttendanceStatusFilter(
                    e.target.value as 'ALL' | 'Hadir' | 'Terlambat' | 'Belum Hadir'
                  )
                }
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
              >
                <option value="ALL">Semua Status</option>
                <option value="Hadir">Hadir</option>
                <option value="Terlambat">Terlambat</option>
                <option value="Belum Hadir">Belum Hadir</option>
              </select>

              <div className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 overflow-hidden">
                <div className="flex items-center gap-1.5 pl-2.5 pr-1.5 py-2">
                  <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400 shrink-0">
                    Urutkan:
                  </span>
                  <select
                    aria-label="Urutkan Daftar Hadir"
                    value={attendanceSortBy}
                    onChange={(e) =>
                      setAttendanceSortBy(
                        e.target.value as 'employeeId' | 'name' | 'scanTime'
                      )
                    }
                    className="text-xs font-medium bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none pr-1"
                  >
                    <option value="employeeId">ID Peserta</option>
                    <option value="name">Nama Lengkap</option>
                    <option value="scanTime">Jam Scan Hadir</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setAttendanceSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
                  }
                  title={
                    attendanceSortBy === 'scanTime'
                      ? attendanceSortDir === 'asc'
                        ? 'Urutan: Terawal ke Terbaru'
                        : 'Urutan: Terbaru ke Terawal'
                      : attendanceSortDir === 'asc'
                      ? 'Urutan: Menaik (A–Z)'
                      : 'Urutan: Menurun (Z–A)'
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-2 text-[11px] font-semibold border-l border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0"
                >
                  {attendanceSortDir === 'asc' ? (
                    <ArrowUp className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <ArrowDown className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span>
                    {attendanceSortBy === 'scanTime'
                      ? attendanceSortDir === 'asc'
                        ? 'Terawal'
                        : 'Terbaru'
                      : attendanceSortDir === 'asc'
                      ? 'A–Z'
                      : 'Z–A'}
                  </span>
                </button>
              </div>
            </>
          )}

          {printMode !== 'attendance' && (
            <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={onlyActive}
                onChange={(e) => setOnlyActive(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Hanya Peserta Aktif
            </label>
          )}

          {printMode === 'attendance' && (
            <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={showEventName}
                onChange={(e) => setShowEventName(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Tampilkan Nama Kegiatan
            </label>
          )}

          {printMode !== 'qr' ? (
            <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeSignatureCol}
                onChange={(e) => setIncludeSignatureCol(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Kolom Paraf
            </label>
          ) : (
            <select
              aria-label="Kolom Kartu QR"
              value={qrColumns}
              onChange={(e) => setQrColumns(Number(e.target.value) as 3 | 4)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200"
            >
              <option value={3}>3 Kolom per Baris</option>
              <option value={4}>4 Kolom per Baris</option>
            </select>
          )}
        </div>

        {/* Pilihan Nama Kegiatan Tersimpan untuk Daftar Peserta & Cetak QR */}
        {printMode !== 'attendance' && (
          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={showEventName}
                onChange={(e) => setShowEventName(e.target.checked)}
                className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
              />
              Tampilkan Nama Kegiatan
            </label>

            <div className="flex flex-col sm:flex-row sm:items-center gap-2 flex-1">
              <label
                htmlFor="print-saved-event-select"
                className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0"
              >
                Nama Kegiatan:
              </label>
              <select
                id="print-saved-event-select"
                aria-label="Pilih Nama Kegiatan Tersimpan"
                disabled={!showEventName}
                value={selectedSavedEvent?.eventId || ''}
                onChange={(e) => handleSelectSavedEvent(e.target.value)}
                className="w-full max-w-xl px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {eventOptions.map((ev) => (
                  <option key={ev.eventId} value={ev.eventId}>
                    {ev.eventName} — {ev.eventDay}, {ev.eventDate} ({ev.eventTime})
                    {ev.eventId === activeSessionId ? ' (Aktif)' : ''}
                  </option>
                ))}
              </select>
              {eventOptions.length <= 1 && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Kegiatan baru yang Anda simpan lewat menu edit acara akan otomatis masuk ke daftar ini.
                </span>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Area Dokumen Siap Cetak */}
      <div className="bg-white text-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-6 sm:p-10 shadow-[0_8px_30px_rgb(15,23,42,0.04)]">
        {/* Kop Dokumen */}
        <div className="border-b-2 border-slate-900 pb-4 mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold tracking-wide text-emerald-700 uppercase">
              {effectiveSettings.organizationName}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              {printMode === 'qr'
                ? 'Lembar Kartu QR Code Peserta'
                : showEventName
                ? effectiveEventName
                : printMode === 'roster'
                ? 'Daftar Peserta Terdaftar'
                : 'Daftar Hadir Kegiatan'}
            </h2>
            <p className="text-xs text-slate-600 mt-1">
              {printMode === 'roster'
                ? showEventName
                  ? 'Daftar Peserta Terdaftar'
                  : `Total ${filteredParticipants.length} Peserta`
                : printMode === 'attendance'
                ? `Daftar Hadir Kegiatan · Tanggal Log ${selectedDate}`
                : showEventName
                ? `Kartu Identitas Absensi · ${effectiveEventName}`
                : 'Kartu Identitas Absensi Permanen'}
            </p>
          </div>

          <div className="text-xs text-slate-700 space-y-1 sm:text-right font-mono tabular-nums">
            {printMode !== 'qr' && (
              <>
                <div className="flex items-center sm:justify-end gap-1.5">
                  <Calendar className="w-3.5 h-3.5 text-slate-500 no-print" />
                  <span>
                    {effectiveSettings.eventDay}, {effectiveSettings.eventDate}
                  </span>
                </div>
                <div>Jam: {effectiveSettings.eventTime}</div>
              </>
            )}
            {printMode === 'attendance' ? (
              <div>
                {attendanceSummary.hadir} Hadir · {attendanceSummary.terlambat} Terlambat ·{' '}
                {attendanceSummary.belum} Belum Hadir
              </div>
            ) : (
              <div>Total: {filteredParticipants.length} Peserta</div>
            )}
          </div>
        </div>

        {loadingData ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Memuat data...
          </div>
        ) : activeRowCount === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Tidak ada data yang sesuai dengan filter untuk dicetak atau diekspor.
          </div>
        ) : printMode === 'roster' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="border border-slate-300 py-2 px-3 w-12 text-center">No</th>
                  <th className="border border-slate-300 py-2 px-3">ID Peserta</th>
                  <th className="border border-slate-300 py-2 px-3">Nama Lengkap</th>
                  <th className="border border-slate-300 py-2 px-3">Divisi / Unit</th>
                  <th className="border border-slate-300 py-2 px-3">Status</th>
                  {includeSignatureCol && (
                    <th className="border border-slate-300 py-2 px-3 w-36 text-center">
                      Paraf / Ket.
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredParticipants.map((p, index) => (
                  <tr key={p.employeeId}>
                    <td className="border border-slate-300 py-2 px-3 text-center font-mono tabular-nums">
                      {index + 1}
                    </td>
                    <td className="border border-slate-300 py-2 px-3 font-mono font-semibold">
                      {p.employeeId}
                    </td>
                    <td className="border border-slate-300 py-2 px-3 font-medium">
                      {p.name}
                    </td>
                    <td className="border border-slate-300 py-2 px-3">{p.department}</td>
                    <td className="border border-slate-300 py-2 px-3">
                      {p.active ? 'Aktif' : 'Nonaktif'}
                    </td>
                    {includeSignatureCol && (
                      <td className="border border-slate-300 py-2 px-3" />
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : printMode === 'attendance' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse border border-slate-300 text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-900">
                  <th className="border border-slate-300 py-2 px-3 w-12 text-center">No</th>
                  <th className="border border-slate-300 py-2 px-3">ID Peserta</th>
                  <th className="border border-slate-300 py-2 px-3">Nama Lengkap</th>
                  <th className="border border-slate-300 py-2 px-3">Divisi / Unit</th>
                  <th className="border border-slate-300 py-2 px-3">Jam Scan</th>
                  <th className="border border-slate-300 py-2 px-3">Status Kehadiran</th>
                  {includeSignatureCol && (
                    <th className="border border-slate-300 py-2 px-3 w-32 text-center">
                      Paraf / Ket.
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredAttendanceRows.map((row, index) => (
                  <tr key={row.employeeId}>
                    <td className="border border-slate-300 py-2 px-3 text-center font-mono tabular-nums">
                      {index + 1}
                    </td>
                    <td className="border border-slate-300 py-2 px-3 font-mono font-semibold">
                      {row.employeeId}
                    </td>
                    <td className="border border-slate-300 py-2 px-3 font-medium">
                      {row.name}
                    </td>
                    <td className="border border-slate-300 py-2 px-3">{row.department}</td>
                    <td className="border border-slate-300 py-2 px-3 font-mono tabular-nums">
                      {row.scanTimeText}
                    </td>
                    <td
                      className={`border border-slate-300 py-2 px-3 font-semibold ${
                        row.status === 'Hadir'
                          ? 'text-emerald-700'
                          : row.status === 'Terlambat'
                          ? 'text-amber-700'
                          : 'text-rose-700'
                      }`}
                    >
                      {row.status}
                    </td>
                    {includeSignatureCol && (
                      <td className="border border-slate-300 py-2 px-3" />
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            className={`grid gap-4 ${
              qrColumns === 3
                ? 'grid-cols-2 sm:grid-cols-3'
                : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'
            }`}
          >
            {filteredParticipants.map((p) => (
              <div
                key={p.employeeId}
                className="print-card border border-slate-300 rounded-lg p-3 bg-white text-slate-900 flex flex-col items-center text-center"
              >
                <div className="text-[10px] font-bold text-emerald-700 truncate w-full uppercase">
                  {settings.organizationName}
                </div>
                <div className="text-[10px] font-medium text-slate-500 truncate w-full">
                  Kartu Absensi QR
                </div>
                {qrMap[p.employeeId] ? (
                  <img
                    src={qrMap[p.employeeId]}
                    alt={`QR ${p.employeeId}`}
                    className="w-32 h-32 my-2 object-contain"
                  />
                ) : (
                  <div className="w-32 h-32 my-2 bg-slate-100 rounded animate-pulse" />
                )}
                <div className="text-xs font-bold text-slate-900 truncate w-full">
                  {p.name}
                </div>
                <div className="text-[11px] text-slate-600 truncate w-full">
                  {p.department}
                </div>
                <div className="text-xs font-mono font-bold text-slate-900 mt-1">
                  {p.employeeId}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
