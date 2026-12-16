import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import {
  AlertCircle,
  Camera,
  CameraOff,
  CheckCircle2,
  Clock,
  Edit3,
  FileSpreadsheet,
  FileText,
  ImageUp,
  Keyboard,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { recordAttendanceScan } from '../services/attendanceService';
import { AttendanceRecord, AttendanceSettings, Participant, ScanOutcome } from '../types/attendance';
import {
  AttendancePrintRow,
  exportAttendanceExcel,
  formatTimeWib,
  getLocalDateKey,
  normalizeScannedPayload,
  playFeedbackTone,
} from '../utils/dateAndAudio';
import { exportAttendancePdf } from '../utils/documentExports';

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

  const [manualId, setManualId] = useState('');
  const [processingScan, setProcessingScan] = useState(false);
  const [cooldownLeft, setCooldownLeft] = useState(0);
  const [lastOutcome, setLastOutcome] = useState<ScanOutcome | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [nowClock, setNowClock] = useState(() => new Date());
  const [eventTab, setEventTab] = useState<'present' | 'absent'>('present');
  const [eventSearch, setEventSearch] = useState('');

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cooldownRef = useRef<number>(0);
  const processingRef = useRef<boolean>(false);
  const cutoffRef = useRef<string>(settings.cutoffTime);
  const cooldownSecondsRef = useRef<number>(settings.cooldownSeconds);
  const sessionIdRef = useRef<string>(settings.sessionId || 'default');
  const eventNameRef = useRef<string>(settings.eventName);
  const participantsRef = useRef<Participant[]>(participants);
  const soundEnabledRef = useRef<boolean>(soundEnabled);

  const activeSessionId = settings.sessionId || 'default';

  useEffect(() => {
    cutoffRef.current = settings.cutoffTime;
    cooldownSecondsRef.current = settings.cooldownSeconds;
    sessionIdRef.current = settings.sessionId || 'default';
    eventNameRef.current = settings.eventName;
  }, [settings]);

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  useEffect(() => {
    setLastOutcome(null);
    setEventSearch('');
  }, [activeSessionId]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowClock(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (cooldownLeft <= 0) {
      cooldownRef.current = 0;
      return;
    }
    const timer = window.setInterval(() => {
      setCooldownLeft((prev) => {
        const next = Math.max(0, prev - 1);
        cooldownRef.current = next;
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownLeft]);

  const stopCamera = useCallback(async () => {
    const instance = scannerRef.current;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Abaikan error saat menghentikan stream kamera yang sudah tutup
      }
      scannerRef.current = null;
    }
    const readerEl = document.getElementById('qr-reader');
    if (readerEl) {
      readerEl.innerHTML = '';
    }
    setCameraRunning(false);
  }, []);

  const handleScanCode = useCallback(async (rawText: string) => {
    if (processingRef.current || cooldownRef.current > 0) {
      return;
    }

    processingRef.current = true;
    setProcessingScan(true);

    try {
      const normalized = normalizeScannedPayload(rawText);
      const exactMatch = participantsRef.current.find(
        (p) => p.employeeId === normalized
      );
      const ciMatch =
        exactMatch ??
        participantsRef.current.find(
          (p) => p.employeeId.toLowerCase() === normalized.toLowerCase()
        );
      const targetId = ciMatch ? ciMatch.employeeId : normalized;

      const result = await recordAttendanceScan(
        targetId,
        cutoffRef.current,
        sessionIdRef.current,
        eventNameRef.current
      );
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

      const waitSec = Math.max(1, cooldownSecondsRef.current || 3);
      cooldownRef.current = waitSec;
      setCooldownLeft(waitSec);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan data absensi.';
      setLastOutcome({
        outcome: 'error',
        employeeId: rawText.trim(),
        message: msg,
      });
      playFeedbackTone('error', soundEnabledRef.current);
      cooldownRef.current = 2;
      setCooldownLeft(2);
    } finally {
      processingRef.current = false;
      setProcessingScan(false);
    }
  }, []);

  const loadCameras = useCallback(async (silentIfEmpty = false) => {
    if (!silentIfEmpty) {
      setCameraError(null);
    }
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia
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
      const devices = await Html5Qrcode.getCameras();
      if (!devices || devices.length === 0) {
        setCameras([]);
        if (!silentIfEmpty) {
          setCameraError(
            'Kamera belum terdeteksi otomatis. Klik "Mulai Scan Kamera" untuk meminta izin kamera, atau gunakan "Scan Gambar QR" / input manual.'
          );
        }
        return;
      }
      const mapped = devices.map((d, idx) => ({
        id: d.id,
        label: d.label || `Kamera ${idx + 1}`,
      }));
      setCameras(mapped);
      const backCam =
        mapped.find((c) => /back|rear|belakang|environment/i.test(c.label)) || mapped[0];
      setSelectedCameraId((prev) => prev || backCam.id);
      setCameraError(null);
    } catch (err) {
      if (silentIfEmpty) return;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('notallowed')) {
        setCameraError(
          'Izin kamera belum aktif. Klik "Mulai Scan Kamera" lalu pilih Izinkan (Allow), atau buka aplikasi di tab browser penuh jika terblokir iframe.'
        );
      } else {
        setCameraError(
          'Daftar kamera belum terbaca. Coba klik "Mulai Scan Kamera" langsung, gunakan "Scan Gambar QR", atau pakai input ID manual.'
        );
      }
    }
  }, []);

  const startCameraWithId = useCallback(
    async (camId?: string) => {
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

      const scanConfig = {
        fps: 10,
        qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
          const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
          const size = Math.max(120, Math.min(260, Math.floor(minEdge * 0.72)));
          return { width: size, height: size };
        },
      };

      const startWithSource = async (
        source: string | MediaTrackConstraints
      ): Promise<void> => {
        await stopCamera();
        const instance = new Html5Qrcode('qr-reader', {
          formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
          verbose: false,
        });
        scannerRef.current = instance;
        await instance.start(
          source,
          scanConfig,
          (decodedText) => {
            void handleScanCode(decodedText);
          },
          () => {
            // Frame tanpa QR diabaikan agar tidak bising
          }
        );
      };

      try {
        if (camId) {
          await startWithSource(camId);
        } else {
          try {
            await startWithSource({ facingMode: 'environment' });
          } catch {
            await startWithSource({ facingMode: 'user' });
          }
        }

        setCameraRunning(true);
        void loadCameras(true);
      } catch (err) {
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
        setCameraRunning(false);
      } finally {
        setCameraStarting(false);
      }
    },
    [handleScanCode, loadCameras, stopCamera]
  );

  const handleScanImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCameraError(null);
    let fileScanner: Html5Qrcode | null = null;
    try {
      fileScanner = new Html5Qrcode('qr-file-reader', {
        formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
        verbose: false,
      });
      const decodedText = await fileScanner.scanFile(file, false);
      cooldownRef.current = 0;
      setCooldownLeft(0);
      await handleScanCode(decodedText);
    } catch {
      setLastOutcome({
        outcome: 'error',
        employeeId: '',
        message: 'QR Code tidak terbaca dari gambar yang dipilih. Pastikan gambar jelas dan tidak terpotong.',
      });
      playFeedbackTone('error', soundEnabledRef.current);
    } finally {
      try {
        fileScanner?.clear();
      } catch {
        // Abaikan error pembersihan scanner file
      }
    }
  };

  useEffect(() => {
    void loadCameras(true);
    return () => {
      void stopCamera();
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
    if (!manualId.trim() || processingRef.current || cooldownRef.current > 0) return;
    await handleScanCode(manualId.trim());
    setManualId('');
  };

  const sessionAttendance = useMemo(
    () =>
      todayAttendance.filter(
        (r) => (r.sessionId || 'default') === activeSessionId
      ),
    [todayAttendance, activeSessionId]
  );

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
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {settings.eventDay}, {settings.eventDate} · Jam {settings.eventTime} · Batas Masuk {settings.cutoffTime}
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-1">
            {settings.eventName}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onOpenEventEditor}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Edit3 className="w-3.5 h-3.5" />
            Edit Acara
          </button>

          <button
            type="button"
            disabled={printableAttendanceRows.length === 0}
            onClick={() =>
              exportAttendanceExcel(
                printableAttendanceRows,
                settings,
                todayKey,
                settings.eventName
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Excel
          </button>

          <button
            type="button"
            disabled={printableAttendanceRows.length === 0}
            onClick={() =>
              exportAttendancePdf(
                printableAttendanceRows,
                settings,
                todayKey,
                settings.eventName
              )
            }
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5" />
            PDF
          </button>

          <button
            type="button"
            disabled={printableAttendanceRows.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Cetak
          </button>

          <button
            type="button"
            onClick={() => setSoundEnabled((v) => !v)}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {soundEnabled ? (
              <>
                <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Suara Aktif
              </>
            ) : (
              <>
                <VolumeX className="w-4 h-4 text-slate-400" />
                Suara Hening
              </>
            )}
          </button>

          <div className="text-right">
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 leading-none">
              {formatTimeWib(nowClock)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              {sessionAttendance.length} / {activeParticipantCount} hadir sesi ini
            </div>
          </div>
        </div>
      </div>

      {/* Grid Utama: Kamera & Input Manual di Kiri, Umpan Balik & Log Cepat di Kanan */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Kolom Kiri (7 kolom): Viewport Kamera & Input Manual */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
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
                <button
                  type="button"
                  disabled={processingScan}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <ImageUp className="w-4 h-4" />
                  Scan Gambar QR
                </button>

                {cameraRunning ? (
                  <button
                    type="button"
                    onClick={() => void stopCamera()}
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

            {/* Kontainer tersembunyi untuk decode gambar QR */}
            <div id="qr-file-reader" className="hidden" />

            {/* Area Video Scanner */}
            <div className="relative w-full min-h-[280px] sm:min-h-[340px] rounded-xl overflow-hidden bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div id="qr-reader" className="w-full" />

              {!cameraRunning && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-slate-900/95 text-slate-200">
                  <Camera className="w-10 h-10 text-emerald-400 mb-3" />
                  <p className="text-sm font-medium text-white">
                    Kamera scanner belum aktif
                  </p>
                  <p className="text-xs text-slate-400 mt-1 max-w-sm">
                    Tekan tombol &ldquo;Mulai Scan Kamera&rdquo; lalu arahkan QR Code peserta ke kotak bidik, atau gunakan &ldquo;Scan Gambar QR&rdquo; / input ID manual.
                  </p>
                </div>
              )}

              {/* Overlay Cooldown */}
              {cooldownLeft > 0 && (
                <div className="absolute inset-x-4 bottom-4 px-4 py-2.5 rounded-lg bg-slate-950/90 border border-slate-700 text-white flex items-center justify-between text-xs">
                  <span>Jeda anti-scan ganda aktif</span>
                  <span className="font-mono font-semibold tabular-nums text-emerald-400">
                    Siap dalam {cooldownLeft} detik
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
                  disabled={!manualId.trim() || processingScan || cooldownLeft > 0}
                  className="px-4 py-2.5 text-sm font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  {processingScan ? 'Memproses...' : 'Catat Hadir'}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Kolom Kanan (5 kolom): Hasil Scan Terakhir + Antrean Kedatangan Terbaru */}
        <div className="lg:col-span-5 space-y-5">
          {/* Kartu Hasil Scan */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              Status Scan Terakhir
            </h2>

            {!lastOutcome ? (
              <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                Belum ada scan pada sesi ini. Arahkan QR Code peserta untuk mencatat kehadiran.
              </div>
            ) : lastOutcome.outcome === 'success' ? (
              <div
                className={`p-4 rounded-lg border ${
                  lastOutcome.status === 'Hadir'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800/60'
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
              <div className="p-4 rounded-lg border bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/60">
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
              <div className="p-4 rounded-lg border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60">
                <div className="flex items-center gap-2 font-semibold text-sm text-rose-800 dark:text-rose-200">
                  <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>Peserta Dinonaktifkan</span>
                </div>
                <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">
                  {lastOutcome.name} ({lastOutcome.employeeId} · {lastOutcome.department}) berstatus nonaktif sehingga tidak dapat melakukan absensi.
                </p>
              </div>
            ) : lastOutcome.outcome === 'not_found' ? (
              <div className="p-4 rounded-lg border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60">
                <div className="flex items-center gap-2 font-semibold text-sm text-rose-800 dark:text-rose-200">
                  <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>QR Tidak Terdaftar</span>
                </div>
                <p className="mt-2 text-xs text-rose-700 dark:text-rose-300 font-mono">
                  ID &ldquo;{lastOutcome.employeeId}&rdquo; tidak ditemukan pada daftar peserta.
                </p>
              </div>
            ) : (
              <div className="p-4 rounded-lg border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60">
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
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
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
                <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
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
                <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 pr-1">
                  {filteredPresent.map((item) => {
                    const timeStr = item.scanTime
                      ? formatTimeWib(item.scanTime.toDate())
                      : 'Memproses';
                    return (
                      <div
                        key={item.id}
                        className="py-2.5 flex items-center justify-between gap-3 text-sm"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {item.name}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                            {item.employeeId} · {item.department}
                          </div>
                        </div>
                        <div className="text-right shrink-0">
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
                      </div>
                    );
                  })}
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
