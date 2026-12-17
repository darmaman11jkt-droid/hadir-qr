import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  FileText,
  Flashlight,
  ImageUp,
  Keyboard,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  deleteAttendanceRecord,
  recordAttendanceScan,
} from '../services/attendanceService';
import { AttendanceRecord, AttendanceSettings, Participant, ScanOutcome } from '../types/attendance';
import {
  AttendancePrintRow,
  determineAttendanceStatus,
  exportAttendanceExcel,
  formatTimeWib,
  getLocalDateKey,
  normalizeScannedPayload,
  playFeedbackTone,
  unlockFeedbackAudio,
} from '../utils/dateAndAudio';
import { exportAttendancePdf } from '../utils/documentExports';
import { decodeQrFromImageFile, QrVideoFrameScanner } from '../utils/fastQrScanner';
import { ExportDropdown } from './ExportDropdown';

interface CameraDeviceInfo {
  id: string;
  label: string;
}

interface ScannerViewProps {
  settings: AttendanceSettings;
  todayAttendance: AttendanceRecord[];
  participants: Participant[];
  loadingData: boolean;
  onOpenEventEditor: () => void;
}

export const ScannerView: React.FC<ScannerViewProps> = ({
  settings,
  todayAttendance,
  participants,
  loadingData,
  onOpenEventEditor,
}) => {
  const [cameras, setCameras] = useState<CameraDeviceInfo[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [cameraRunning, setCameraRunning] = useState(false);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const [manualId, setManualId] = useState('');
  const [scanningImage, setScanningImage] = useState(false);
  const [cooldownHint, setCooldownHint] = useState<{ id: string; seconds: number } | null>(
    null
  );
  const [lastOutcome, setLastOutcome] = useState<ScanOutcome | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowClock, setNowClock] = useState(() => new Date());
  const [eventTab, setEventTab] = useState<'present' | 'absent'>('present');
  const [eventSearch, setEventSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteFeedback, setDeleteFeedback] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const frameScannerRef = useRef<QrVideoFrameScanner | null>(null);
  const rafRef = useRef<number | null>(null);
  const cameraActiveRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Anti-scan ganda per-ID (tidak memblokir peserta lain)
  const recentScansRef = useRef<Map<string, number>>(new Map());
  const inFlightIdsRef = useRef<Set<string>>(new Set());

  const cutoffRef = useRef<string>(settings.cutoffTime);
  const cooldownSecondsRef = useRef<number>(settings.cooldownSeconds);
  const sessionIdRef = useRef<string>(settings.sessionId || 'default');
  const eventNameRef = useRef<string>(settings.eventName);
  const soundEnabledRef = useRef<boolean>(soundEnabled);

  const activeSessionId = settings.sessionId || 'default';

  const sessionAttendance = useMemo(
    () =>
      todayAttendance.filter(
        (r) => (r.sessionId || 'default') === activeSessionId
      ),
    [todayAttendance, activeSessionId]
  );

  const participantLookup = useMemo(() => {
    const exact = new Map<string, Participant>();
    const lower = new Map<string, Participant>();
    participants.forEach((p) => {
      exact.set(p.employeeId, p);
      lower.set(p.employeeId.toLowerCase(), p);
    });
    return { exact, lower };
  }, [participants]);

  const sessionAttendanceMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    sessionAttendance.forEach((rec) => {
      map.set(rec.employeeId, rec);
    });
    return map;
  }, [sessionAttendance]);

  const participantLookupRef = useRef(participantLookup);
  const sessionAttendanceMapRef = useRef(sessionAttendanceMap);

  useEffect(() => {
    cutoffRef.current = settings.cutoffTime;
    cooldownSecondsRef.current = settings.cooldownSeconds;
    sessionIdRef.current = settings.sessionId || 'default';
    eventNameRef.current = settings.eventName;
  }, [settings]);

  useEffect(() => {
    participantLookupRef.current = participantLookup;
  }, [participantLookup]);

  useEffect(() => {
    sessionAttendanceMapRef.current = sessionAttendanceMap;
  }, [sessionAttendanceMap]);

  useEffect(() => {
    setLastOutcome(null);
    setEventSearch('');
    recentScansRef.current.clear();
    setCooldownHint(null);
  }, [activeSessionId]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!cooldownHint || cooldownHint.seconds <= 0) {
      if (cooldownHint) setCooldownHint(null);
      return;
    }
    const timer = window.setTimeout(() => {
      setCooldownHint((prev) =>
        prev && prev.seconds > 1 ? { ...prev, seconds: prev.seconds - 1 } : null
      );
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [cooldownHint]);

  const stopCamera = useCallback(() => {
    cameraActiveRef.current = false;
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Abaikan error saat menutup track kamera
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setTorchSupported(false);
    setTorchOn(false);
    setCameraRunning(false);
  }, []);

  const handleScanCode = useCallback(
    async (rawText: string, options?: { bypassCooldown?: boolean }) => {
      const normalized = normalizeScannedPayload(rawText);
      if (!normalized) return;

      const { exact, lower } = participantLookupRef.current;
      const matched = exact.get(normalized) ?? lower.get(normalized.toLowerCase());
      const targetId = matched ? matched.employeeId : normalized;

      const waitSec = Math.max(1, cooldownSecondsRef.current || 3);
      const waitMs = waitSec * 1000;
      const nowMs = Date.now();

      if (!options?.bypassCooldown) {
        if (inFlightIdsRef.current.has(targetId)) {
          return;
        }
        const lastAt = recentScansRef.current.get(targetId);
        if (lastAt !== undefined && nowMs - lastAt < waitMs) {
          return;
        }
      }

      recentScansRef.current.set(targetId, nowMs);
      if (recentScansRef.current.size > 80) {
        for (const [k, ts] of recentScansRef.current.entries()) {
          if (nowMs - ts >= waitMs) recentScansRef.current.delete(k);
        }
      }
      setCooldownHint({ id: targetId, seconds: waitSec });

      // Cek instan di cache sesi berjalan (0ms untuk duplikat / nonaktif)
      const existingRec = sessionAttendanceMapRef.current.get(targetId);
      if (existingRec) {
        setLastOutcome({
          outcome: 'duplicate',
          employeeId: existingRec.employeeId,
          name: existingRec.name,
          department: existingRec.department,
          status: existingRec.status,
          scanTimeText: existingRec.scanTime
            ? formatTimeWib(existingRec.scanTime.toDate())
            : formatTimeWib(new Date()),
        });
        playFeedbackTone('duplicate', soundEnabledRef.current);
        return;
      }

      if (matched && !matched.active) {
        setLastOutcome({
          outcome: 'inactive',
          employeeId: matched.employeeId,
          name: matched.name,
          department: matched.department,
        });
        playFeedbackTone('error', soundEnabledRef.current);
        return;
      }

      const activeCutoff = cutoffRef.current;
      const activeSess = sessionIdRef.current;
      const activeEvent = eventNameRef.current;

      // Optimistic instant feedback bila peserta ditemukan di daftar lokal
      if (matched) {
        const now = new Date();
        const optimisticStatus = determineAttendanceStatus(now, activeCutoff);
        setLastOutcome({
          outcome: 'success',
          employeeId: matched.employeeId,
          name: matched.name,
          department: matched.department,
          status: optimisticStatus,
          scanTimeText: formatTimeWib(now),
        });
        playFeedbackTone(
          optimisticStatus === 'Hadir' ? 'success' : 'late',
          soundEnabledRef.current
        );
      }

      inFlightIdsRef.current.add(targetId);
      try {
        const result = await recordAttendanceScan(
          targetId,
          activeCutoff,
          activeSess,
          activeEvent,
          matched
        );

        if (!matched) {
          setLastOutcome(result);
          if (result.outcome === 'success') {
            playFeedbackTone(
              result.status === 'Hadir' ? 'success' : 'late',
              soundEnabledRef.current
            );
          } else if (result.outcome === 'duplicate') {
            playFeedbackTone('duplicate', soundEnabledRef.current);
          } else {
            playFeedbackTone('error', soundEnabledRef.current);
          }
        } else if (result.outcome !== 'success') {
          setLastOutcome(result);
          playFeedbackTone(
            result.outcome === 'duplicate' ? 'duplicate' : 'error',
            soundEnabledRef.current
          );
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal menyimpan data absensi.';
        setLastOutcome({
          outcome: 'error',
          employeeId: targetId,
          message: msg,
        });
        playFeedbackTone('error', soundEnabledRef.current);
      } finally {
        inFlightIdsRef.current.delete(targetId);
      }
    },
    []
  );

  const loadCameras = useCallback(async (silentIfEmpty = false) => {
    if (!silentIfEmpty) {
      setCameraError(null);
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.enumerateDevices
    ) {
      setCameras([]);
      if (!silentIfEmpty) {
        setCameraError(
          'Browser atau mode iframe saat ini tidak mengizinkan akses kamera langsung. Gunakan tombol "Scan Gambar QR" atau input ID manual di bawah.'
        );
      }
      return;
    }

    try {
      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const videoDevices = allDevices.filter((d) => d.kind === 'videoinput');
      if (videoDevices.length === 0) {
        setCameras([]);
        if (!silentIfEmpty) {
          setCameraError(
            'Kamera belum terdeteksi otomatis. Klik "Mulai Scan Kamera" untuk meminta izin kamera, atau gunakan "Scan Gambar QR" / input manual.'
          );
        }
        return;
      }
      const mapped = videoDevices.map((d, idx) => ({
        id: d.deviceId,
        label: d.label || `Kamera ${idx + 1}`,
      }));
      setCameras(mapped);
      const backCam =
        mapped.find((c) => /back|rear|belakang|environment/i.test(c.label)) || mapped[0];
      setSelectedCameraId((prev) => prev || backCam.id);
      setCameraError(null);
    } catch {
      if (silentIfEmpty) return;
      setCameraError(
        'Daftar kamera belum terbaca. Klik "Mulai Scan Kamera" untuk meminta izin, gunakan "Scan Gambar QR", atau pakai input ID manual.'
      );
    }
  }, []);

  const startCameraWithId = useCallback(
    async (camId?: string) => {
      unlockFeedbackAudio();
      setCameraStarting(true);
      setCameraError(null);

      if (
        typeof navigator === 'undefined' ||
        !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia
      ) {
        setCameraError(
          'Akses kamera tidak tersedia pada jendela/browser ini. Gunakan tombol "Scan Gambar QR" atau input ID manual di bawah.'
        );
        setCameraStarting(false);
        return;
      }

      stopCamera();

      try {
        const videoConstraints: MediaTrackConstraints = camId
          ? {
              deviceId: { exact: camId },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            }
          : {
              facingMode: { ideal: 'environment' },
              width: { ideal: 1280 },
              height: { ideal: 720 },
            };

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: videoConstraints,
            audio: false,
          });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false,
          });
        }

        streamRef.current = stream;

        const videoEl = videoRef.current;
        if (!videoEl) {
          stopCamera();
          setCameraStarting(false);
          return;
        }

        videoEl.srcObject = stream;
        await videoEl.play();

        // Aktifkan continuous autofocus & deteksi dukungan flash bila perangkat mendukung
        const track = stream.getVideoTracks()[0];
        if (track) {
          try {
            const caps = track.getCapabilities?.() as
              | (MediaTrackCapabilities & {
                  torch?: boolean;
                  focusMode?: string[];
                })
              | undefined;
            if (caps?.torch) {
              setTorchSupported(true);
            }
            if (caps?.focusMode?.includes('continuous')) {
              await track.applyConstraints({
                advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
              });
            }
          } catch {
            // Tidak semua browser mendukung constraint lanjutan
          }
        }

        if (!frameScannerRef.current) {
          frameScannerRef.current = new QrVideoFrameScanner();
        }

        cameraActiveRef.current = true;
        setCameraRunning(true);
        void loadCameras(true);

        let lastAttemptAt = 0;
        let scanningFrame = false;

        const tick = () => {
          if (!cameraActiveRef.current) return;
          const now = performance.now();

          if (!scanningFrame && now - lastAttemptAt >= 28 && videoRef.current) {
            scanningFrame = true;
            lastAttemptAt = now;
            void frameScannerRef.current
              ?.scanFrame(videoRef.current)
              .then((decoded) => {
                if (decoded && cameraActiveRef.current) {
                  void handleScanCode(decoded);
                }
              })
              .catch(() => {
                // Abaikan error per frame
              })
              .finally(() => {
                scanningFrame = false;
              });
          }

          rafRef.current = window.requestAnimationFrame(tick);
        };

        rafRef.current = window.requestAnimationFrame(tick);
      } catch (err) {
        stopCamera();
        const message = err instanceof Error ? err.message : String(err);
        const lower = message.toLowerCase();
        if (lower.includes('permission') || lower.includes('notallowed')) {
          setCameraError(
            'Izin kamera ditolak oleh browser atau diblokir oleh preview iframe. Buka URL aplikasi di tab baru dan izinkan kamera, atau gunakan "Scan Gambar QR" / input ID manual.'
          );
        } else if (lower.includes('notfound') || lower.includes('requested device not found')) {
          setCameraError(
            'Kamera tidak ditemukan pada perangkat ini. Gunakan "Scan Gambar QR" atau input ID peserta manual sebagai cadangan.'
          );
        } else if (lower.includes('notreadable') || lower.includes('trackstart')) {
          setCameraError(
            'Kamera sedang dipakai oleh aplikasi atau tab lain. Tutup aplikasi kamera lain lalu coba lagi.'
          );
        } else {
          setCameraError(
            `Kamera gagal dimulai (${message}). Anda tetap dapat memakai tombol "Scan Gambar QR" atau input ID manual.`
          );
        }
      } finally {
        setCameraStarting(false);
      }
    },
    [handleScanCode, loadCameras, stopCamera]
  );

  const handleToggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // Abaikan jika gagal menyalakan lampu
    }
  };

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError(null);
    setScanningImage(true);
    try {
      const decodedText = await decodeQrFromImageFile(file, 'qr-file-reader');
      await handleScanCode(decodedText, { bypassCooldown: true });
    } catch {
      setLastOutcome({
        outcome: 'error',
        employeeId: '',
        message:
          'QR Code tidak terbaca dari gambar yang dipilih. Pastikan gambar QR cukup jelas dan tidak terpotong.',
      });
      playFeedbackTone('error', soundEnabledRef.current);
    } finally {
      setScanningImage(false);
    }
  };

  useEffect(() => {
    void loadCameras(true);
    return () => {
      stopCamera();
    };
  }, [loadCameras, stopCamera]);

  const handleCameraSwitch = async (nextId: string) => {
    setSelectedCameraId(nextId);
    if (cameraRunning) {
      await startCameraWithId(nextId);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    unlockFeedbackAudio();
    const trimmed = manualId.trim();
    if (!trimmed) return;
    setManualId('');
    await handleScanCode(trimmed, { bypassCooldown: true });
  };



  const activeParticipants = useMemo(
    () => participants.filter((p) => p.active),
    [participants]
  );
  const activeParticipantCount = activeParticipants.length;

  const attendedIds = useMemo(
    () => new Set(sessionAttendance.map((r) => r.employeeId)),
    [sessionAttendance]
  );

  const absentParticipants = useMemo(
    () => activeParticipants.filter((p) => !attendedIds.has(p.employeeId)),
    [activeParticipants, attendedIds]
  );

  const hadirCount = useMemo(
    () => sessionAttendance.filter((r) => r.status === 'Hadir').length,
    [sessionAttendance]
  );

  const terlambatCount = useMemo(
    () => sessionAttendance.filter((r) => r.status === 'Terlambat').length,
    [sessionAttendance]
  );

  const attendancePct =
    activeParticipantCount > 0
      ? Math.min(100, Math.round((sessionAttendance.length / activeParticipantCount) * 100))
      : 0;

  const filteredPresent = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    if (!q) return sessionAttendance;
    return sessionAttendance.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.employeeId.toLowerCase().includes(q) ||
        item.department.toLowerCase().includes(q)
    );
  }, [sessionAttendance, eventSearch]);

  const filteredAbsent = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    if (!q) return absentParticipants;
    return absentParticipants.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.employeeId.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q)
    );
  }, [absentParticipants, eventSearch]);

  const printableAttendanceRows = useMemo<AttendancePrintRow[]>(() => {
    const recMap = new Map<string, AttendanceRecord>();
    sessionAttendance.forEach((rec) => recMap.set(rec.employeeId, rec));

    const rows: AttendancePrintRow[] = [];
    const seen = new Set<string>();

    participants.forEach((p) => {
      const rec = recMap.get(p.employeeId);
      if (!p.active && !rec) return;
      seen.add(p.employeeId);
      rows.push({
        employeeId: p.employeeId,
        name: rec?.name || p.name,
        department: rec?.department || p.department,
        scanTimeText: rec?.scanTime ? formatTimeWib(rec.scanTime.toDate()) : '-',
        status: rec ? rec.status : 'Belum Hadir',
        scannedBy: rec?.scannedBy || '-',
      });
    });

    sessionAttendance.forEach((rec) => {
      if (seen.has(rec.employeeId)) return;
      rows.push({
        employeeId: rec.employeeId,
        name: rec.name,
        department: rec.department,
        scanTimeText: rec.scanTime ? formatTimeWib(rec.scanTime.toDate()) : '-',
        status: rec.status,
        scannedBy: rec.scannedBy || '-',
      });
    });

    const q = eventSearch.trim().toLowerCase();
    return rows
      .filter(
        (r) =>
          !q ||
          r.name.toLowerCase().includes(q) ||
          r.employeeId.toLowerCase().includes(q) ||
          r.department.toLowerCase().includes(q)
      )
      .sort((a, b) => a.employeeId.localeCompare(b.employeeId, 'id'));
  }, [sessionAttendance, participants, eventSearch]);

  const todayKey = getLocalDateKey();

  return (
    <>
    <div className="space-y-6 no-print">
      {/* Header Konteks Acara, Waktu & Aturan Jam Masuk */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200/80 dark:border-slate-800/80">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {settings.eventDay}, {settings.eventDate} · Jam {settings.eventTime} · Batas Masuk {settings.cutoffTime}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white mt-1 text-balance">
            {settings.eventName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenEventEditor}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            <Edit3 className="w-3.5 h-3.5 text-slate-400" />
            Edit Acara
          </button>

          <button
            type="button"
            onClick={() => {
              unlockFeedbackAudio();
              setSoundEnabled((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800/80 transition-colors whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
          >
            {soundEnabled ? (
              <>
                <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                Suara Aktif
              </>
            ) : (
              <>
                <VolumeX className="w-3.5 h-3.5 text-slate-400" />
                Hening
              </>
            )}
          </button>

          <ExportDropdown
            label="Unduh / Cetak"
            disabled={printableAttendanceRows.length === 0}
            items={[
              {
                id: 'excel',
                label: 'Ekspor Excel (.xlsx)',
                icon: <FileSpreadsheet className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />,
                onClick: () =>
                  exportAttendanceExcel(
                    printableAttendanceRows,
                    settings,
                    todayKey,
                    settings.eventName
                  ),
              },
              {
                id: 'pdf',
                label: 'Ekspor PDF (.pdf)',
                icon: <FileText className="w-4 h-4 text-rose-600 dark:text-rose-400" />,
                onClick: () =>
                  exportAttendancePdf(
                    printableAttendanceRows,
                    settings,
                    todayKey,
                    settings.eventName
                  ),
              },
              {
                id: 'print',
                label: 'Cetak Dokumen',
                icon: <Printer className="w-4 h-4 text-slate-600 dark:text-slate-300" />,
                onClick: () => window.print(),
              },
            ]}
          />

          <div className="pl-3 ml-0.5 border-l border-slate-200 dark:border-slate-800 text-right">
            <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white leading-none">
              {formatTimeWib(nowClock)}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              {sessionAttendance.length} / {activeParticipantCount} hadir
            </div>
          </div>
        </div>
      </div>

      {/* Grid Utama: Kamera & Input Manual di Kiri, Umpan Balik & Log Cepat di Kanan */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Kolom Kiri (7 kolom): Viewport Kamera & Input Manual */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            {/* Toolbar Pemilihan Kamera */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-[180px]">
                <select
                  aria-label="Pilih Kamera"
                  value={selectedCameraId}
                  onChange={(e) => void handleCameraSwitch(e.target.value)}
                  className="w-full max-w-xs px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {cameras.length === 0 ? (
                    <option value="">Kamera Otomatis (Belakang / Default)</option>
                  ) : (
                    cameras.map((cam) => (
                      <option key={cam.id} value={cam.id}>
                        {cam.label}
                      </option>
                    ))
                  )}
                </select>
                <button
                  type="button"
                  onClick={() => void loadCameras(false)}
                  title="Muat ulang daftar kamera"
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleScanImageFile(e)}
                  className="hidden"
                />
                {cameraRunning && torchSupported && (
                  <button
                    type="button"
                    onClick={() => void handleToggleTorch()}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                      torchOn
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    <Flashlight className="w-4 h-4" />
                    {torchOn ? 'Lampu Nyala' : 'Lampu'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={scanningImage}
                  onClick={() => {
                    unlockFeedbackAudio();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <ImageUp className="w-4 h-4" />
                  {scanningImage ? 'Membaca QR...' : 'Scan Gambar QR'}
                </button>

                {cameraRunning ? (
                  <button
                    type="button"
                    onClick={() => stopCamera()}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <CameraOff className="w-4 h-4" />
                    Hentikan Kamera
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={cameraStarting}
                    onClick={() => void startCameraWithId(selectedCameraId || undefined)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Camera className="w-4 h-4" />
                    {cameraStarting ? 'Membuka Kamera...' : 'Mulai Scan Kamera'}
                  </button>
                )}
              </div>
            </div>

            {/* Kontainer tersembunyi fallback decoder file */}
            <div id="qr-file-reader" className="hidden" />

            {/* Area Video Scanner */}
            <div className="relative w-full min-h-[280px] sm:min-h-[340px] max-h-[420px] rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                autoPlay
                className={`w-full h-[320px] sm:h-[360px] object-cover ${
                  cameraRunning ? 'block' : 'hidden'
                }`}
              />

              {cameraRunning && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-48 h-48 sm:w-56 sm:h-56 relative">
                    <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-emerald-400 rounded-tl-lg" />
                    <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-emerald-400 rounded-tr-lg" />
                    <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-emerald-400 rounded-bl-lg" />
                    <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-emerald-400 rounded-br-lg" />
                  </div>
                </div>
              )}

              {!cameraRunning && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900/95 text-slate-200">
                  <Camera className="w-10 h-10 text-emerald-400 mb-3" />
                  <p className="text-sm font-medium text-white">
                    Kamera scanner belum aktif
                  </p>
                  <p className="text-xs text-slate-400 mt-1 max-w-sm">
                    Tekan tombol &ldquo;Mulai Scan Kamera&rdquo; lalu arahkan QR Code peserta ke bingkai, atau gunakan &ldquo;Scan Gambar QR&rdquo; / input ID manual.
                  </p>
                </div>
              )}

              {/* Info non-blocking anti-scan ganda untuk ID yang sama */}
              {cooldownHint && (
                <div className="absolute inset-x-4 bottom-4 px-3.5 py-2 rounded-lg bg-slate-950/90 border border-slate-700 text-white flex items-center justify-between gap-2 text-xs">
                  <span className="truncate">
                    Anti-scan ganda <span className="font-mono font-semibold text-emerald-400">{cooldownHint.id}</span> ({cooldownHint.seconds} dtk)
                  </span>
                  <span className="font-medium text-emerald-400 shrink-0">
                    Siap scan peserta lain
                  </span>
                </div>
              )}
            </div>

            {cameraError && (
              <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-200 text-xs leading-relaxed">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cameraError}</span>
              </div>
            )}

            {/* Input Manual Cadangan */}
            <form onSubmit={(e) => void handleManualSubmit(e)} className="pt-2 border-t border-slate-100 dark:border-slate-800">
              <label
                htmlFor="manual-employee-id"
                className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-2"
              >
                Input ID Peserta Manual (Cadangan jika QR buram / kamera terkendala)
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Keyboard className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="manual-employee-id"
                    type="text"
                    value={manualId}
                    onChange={(e) => setManualId(e.target.value)}
                    placeholder="Contoh: EMP-001"
                    maxLength={32}
                    className="w-full pl-9 pr-3 py-2.5 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!manualId.trim()}
                  className="px-4 py-2.5 text-sm font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  Catat Hadir
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Kolom Kanan (5 kolom): Hasil Scan Terakhir + Antrean Kedatangan Terbaru */}
        <div className="lg:col-span-5 space-y-5">
          {/* Kartu Hasil Scan */}
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Status Scan Terakhir
            </h2>

            {!lastOutcome ? (
              <div className="py-7 text-center text-sm text-slate-500 dark:text-slate-400">
                Belum ada scan pada sesi ini. Arahkan QR Code peserta untuk mencatat kehadiran.
              </div>
            ) : lastOutcome.outcome === 'success' ? (
              <div
                className={`p-4 rounded-xl border ${
                  lastOutcome.status === 'Hadir'
                    ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200/80 dark:border-emerald-800/60'
                    : 'bg-amber-50/80 dark:bg-amber-950/35 border-amber-200/80 dark:border-amber-800/60'
                }`}
              >
                <div className="flex items-center gap-2 font-semibold text-sm">
                  {lastOutcome.status === 'Hadir' ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  ) : (
                    <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
                  )}
                  <span
                    className={
                      lastOutcome.status === 'Hadir'
                        ? 'text-emerald-800 dark:text-emerald-200'
                        : 'text-amber-800 dark:text-amber-200'
                    }
                  >
                    Absensi Tercatat · {lastOutcome.status}
                  </span>
                </div>
                <div className="mt-3 space-y-1">
                  <div className="text-lg font-bold text-slate-900 dark:text-slate-100">
                    {lastOutcome.name}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    {lastOutcome.employeeId} · {lastOutcome.department} · Jam {lastOutcome.scanTimeText}
                  </div>
                </div>
              </div>
            ) : lastOutcome.outcome === 'duplicate' ? (
              <div className="p-4 rounded-xl border bg-sky-50/80 dark:bg-sky-950/35 border-sky-200/80 dark:border-sky-800/60">
                <div className="flex items-center gap-2 font-semibold text-sm text-sky-800 dark:text-sky-200">
                  <AlertCircle className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                  <span>Sudah Absen Pada Sesi Ini</span>
                </div>
                <div className="mt-3 space-y-1">
                  <div className="text-base font-bold text-slate-900 dark:text-slate-100">
                    {lastOutcome.name}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    {lastOutcome.employeeId} · {lastOutcome.department} · Tercatat {lastOutcome.scanTimeText} ({lastOutcome.status})
                  </div>
                </div>
              </div>
            ) : lastOutcome.outcome === 'inactive' ? (
              <div className="p-4 rounded-xl border bg-rose-50/80 dark:bg-rose-950/35 border-rose-200/80 dark:border-rose-800/60">
                <div className="flex items-center gap-2 font-semibold text-sm text-rose-800 dark:text-rose-200">
                  <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>Peserta Dinonaktifkan</span>
                </div>
                <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">
                  {lastOutcome.name} ({lastOutcome.employeeId} · {lastOutcome.department}) berstatus nonaktif sehingga tidak dapat melakukan absensi.
                </p>
              </div>
            ) : lastOutcome.outcome === 'not_found' ? (
              <div className="p-4 rounded-xl border bg-rose-50/80 dark:bg-rose-950/35 border-rose-200/80 dark:border-rose-800/60">
                <div className="flex items-center gap-2 font-semibold text-sm text-rose-800 dark:text-rose-200">
                  <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>QR Tidak Terdaftar</span>
                </div>
                <p className="mt-2 text-xs text-rose-700 dark:text-rose-300 font-mono">
                  ID &ldquo;{lastOutcome.employeeId}&rdquo; tidak ditemukan pada daftar peserta.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-xl border bg-rose-50/80 dark:bg-rose-950/35 border-rose-200/80 dark:border-rose-800/60">
                <div className="flex items-center gap-2 font-semibold text-sm text-rose-800 dark:text-rose-200">
                  <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>Gagal Memproses</span>
                </div>
                <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">
                  {lastOutcome.message}
                </p>
              </div>
            )}
          </div>

          {/* Kehadiran Acara Berlangsung */}
          <div className="bg-white dark:bg-slate-900/90 border border-slate-200/90 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
            <div className="space-y-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Kehadiran Acara Berlangsung
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {settings.eventName} · {settings.eventDay}, {settings.eventDate} · {settings.eventTime}
                  </p>
                </div>
                <span className="text-sm font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 shrink-0">
                  {attendancePct}%
                </span>
              </div>

              {/* Bilah Progres Kehadiran Acara */}
              <div className="pt-2 space-y-1.5">
                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 dark:bg-emerald-500 transition-all duration-300"
                    style={{ width: `${attendancePct}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  <span>
                    <strong className="text-emerald-600 dark:text-emerald-400">{hadirCount}</strong> Hadir ·{' '}
                    <strong className="text-amber-600 dark:text-amber-400">{terlambatCount}</strong> Terlambat
                  </span>
                  <span>
                    <strong className="text-rose-600 dark:text-rose-400">{absentParticipants.length}</strong> Belum Hadir
                  </span>
                </div>
              </div>
            </div>

            {/* Pengalih Tab Sudah Hadir / Belum Hadir + Pencarian */}
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setEventTab('present')}
                  className={`py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    eventTab === 'present'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Sudah Hadir ({sessionAttendance.length})
                </button>
                <button
                  type="button"
                  onClick={() => setEventTab('absent')}
                  className={`py-1.5 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    eventTab === 'absent'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  Belum Hadir ({absentParticipants.length})
                </button>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={eventSearch}
                  onChange={(e) => setEventSearch(e.target.value)}
                  placeholder="Cari nama, ID, atau divisi..."
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            {loadingData ? (
              <div className="space-y-2.5 py-2">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-10 rounded-lg bg-slate-100 dark:bg-slate-800 animate-pulse"
                  />
                ))}
              </div>
            ) : eventTab === 'present' ? (
              filteredPresent.length === 0 ? (
                <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  {sessionAttendance.length === 0
                    ? 'Belum ada peserta yang tercatat hadir pada sesi ini.'
                    : 'Tidak ada peserta hadir yang cocok dengan pencarian.'}
                </p>
              ) : (
                <div className="space-y-2">
                  {deleteFeedback && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {deleteFeedback}
                    </p>
                  )}
                  <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                    {filteredPresent.map((item) => {
                      const timeStr = item.scanTime
                        ? formatTimeWib(item.scanTime.toDate())
                        : 'Memproses';
                      return (
                        <div
                          key={item.id}
                          className="py-2.5 flex items-center justify-between gap-2.5 text-sm"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {item.name}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                              {item.employeeId} · {item.department}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <div className="text-right">
                              <div
                                className={`text-xs font-semibold ${
                                  item.status === 'Hadir'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }`}
                              >
                                {item.status}
                              </div>
                              <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                                {timeStr}
                              </div>
                            </div>

                            {confirmDeleteId === item.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingId === item.id}
                                  onClick={async () => {
                                    setDeletingId(item.id);
                                    setDeleteFeedback(null);
                                    try {
                                      await deleteAttendanceRecord(item.id);
                                      recentScansRef.current.delete(item.employeeId);
                                      setLastOutcome((prev) =>
                                        prev && prev.employeeId === item.employeeId ? null : prev
                                      );
                                      setConfirmDeleteId(null);
                                      setDeleteFeedback(
                                        `Kehadiran ${item.name} (${item.employeeId}) dihapus.`
                                      );
                                    } catch (err) {
                                      setDeleteFeedback(
                                        err instanceof Error
                                          ? err.message
                                          : 'Gagal menghapus kehadiran.'
                                      );
                                    } finally {
                                      setDeletingId(null);
                                    }
                                  }}
                                  className="px-2 py-1 text-[11px] font-semibold rounded bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white"
                                >
                                  {deletingId === item.id ? '...' : 'Hapus'}
                                </button>
                                <button
                                  type="button"
                                  disabled={deletingId === item.id}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-1.5 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  Batal
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(item.id)}
                                title="Hapus kehadiran peserta"
                                className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )
            ) : filteredAbsent.length === 0 ? (
              <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                {absentParticipants.length === 0
                  ? 'Seluruh peserta aktif sudah tercatat hadir pada acara ini.'
                  : 'Tidak ada peserta belum hadir yang cocok dengan pencarian.'}
              </p>
            ) : (
              <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                {filteredAbsent.map((p) => (
                  <div
                    key={p.employeeId}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                        {p.name}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                        {p.employeeId} · {p.department}
                      </div>
                    </div>
                    <div className="text-xs font-semibold text-rose-600 dark:text-rose-400 shrink-0">
                      Belum Hadir
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>

    {/* Dokumen Siap Cetak untuk Menu Scanner (Kehadiran Acara Berlangsung) */}
    <div className="hidden print:block bg-white text-slate-900 p-4">
      <div className="border-b-2 border-slate-900 pb-3 mb-4 flex items-end justify-between gap-4">
        <div>
          <div className="text-xs font-semibold uppercase text-emerald-700">
            {settings.organizationName}
          </div>
          <h2 className="text-xl font-bold mt-1">{settings.eventName}</h2>
          <p className="text-xs text-slate-600 mt-0.5">
            Daftar Kehadiran Acara Berlangsung · Tanggal Log {todayKey}
          </p>
        </div>
        <div className="text-xs text-right font-mono tabular-nums space-y-0.5">
          <div>
            {settings.eventDay}, {settings.eventDate} · Jam {settings.eventTime}
          </div>
          <div>
            {hadirCount} Hadir · {terlambatCount} Terlambat · {absentParticipants.length} Belum Hadir
          </div>
        </div>
      </div>

      <table className="w-full text-left border-collapse border border-slate-300 text-xs">
        <thead>
          <tr className="bg-slate-100">
            <th className="border border-slate-300 py-1.5 px-2 text-center w-10">No</th>
            <th className="border border-slate-300 py-1.5 px-2">ID Peserta</th>
            <th className="border border-slate-300 py-1.5 px-2">Nama Lengkap</th>
            <th className="border border-slate-300 py-1.5 px-2">Divisi / Unit</th>
            <th className="border border-slate-300 py-1.5 px-2">Jam Scan</th>
            <th className="border border-slate-300 py-1.5 px-2">Status</th>
            <th className="border border-slate-300 py-1.5 px-2 w-28 text-center">Paraf</th>
          </tr>
        </thead>
        <tbody>
          {printableAttendanceRows.map((row, idx) => (
            <tr key={row.employeeId}>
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
              <td className="border border-slate-300 py-1.5 px-2" />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    </>
  );
};
