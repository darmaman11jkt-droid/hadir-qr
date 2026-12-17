import * as XLSX from 'xlsx';
import {
  AttendanceRecord,
  AttendanceSettings,
  AttendanceStatus,
  CUTOFF_TIME_REGEX,
  EMPLOYEE_ID_REGEX,
  MAX_DEPARTMENT_LEN,
  MAX_EMPLOYEE_ID_LEN,
  MAX_NAME_LEN,
  MIN_EMPLOYEE_ID_LEN,
  MIN_NAME_LEN,
  Participant,
  ParticipantInput,
  ParticipantRole,
} from '../types/attendance';

export function getLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getIndonesianDayName(date: Date = new Date()): string {
  return date.toLocaleDateString('id-ID', { weekday: 'long' });
}

export function formatIndonesianDate(date: Date = new Date()): string {
  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export function formatTimeWib(date: Date): string {
  return date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function formatDisplayDate(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

const MONTH_NAME_MAP: Record<string, number> = {
  januari: 1,
  jan: 1,
  january: 1,
  februari: 2,
  feb: 2,
  february: 2,
  maret: 3,
  mar: 3,
  march: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  jun: 6,
  june: 6,
  juli: 7,
  jul: 7,
  july: 7,
  agustus: 8,
  agu: 8,
  agt: 8,
  aug: 8,
  august: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  okt: 10,
  oct: 10,
  october: 10,
  november: 11,
  nov: 11,
  nop: 11,
  desember: 12,
  des: 12,
  dec: 12,
  december: 12,
};

export function parseEventDateKey(
  eventDate?: string,
  fallbackDateKey?: string
): string {
  const raw = (eventDate ?? '').trim();
  if (!raw) return fallbackDateKey || '';

  const isoMatch = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const slashMatch = raw.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (slashMatch) {
    const [, d, m, y] = slashMatch;
    return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  }

  const textMatch = raw.toLowerCase().match(/(\d{1,2})\s+([a-z]+)\s+(\d{4})/);
  if (textMatch) {
    const day = Number(textMatch[1]);
    const month = MONTH_NAME_MAP[textMatch[2]];
    const year = Number(textMatch[3]);
    if (month && day >= 1 && day <= 31 && year >= 1900) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  return fallbackDateKey || '';
}

export function determineAttendanceStatus(
  now: Date,
  cutoffTime: string
): AttendanceStatus {
  const safeCutoff = CUTOFF_TIME_REGEX.test(cutoffTime) ? cutoffTime : '08:00';
  const [cutoffHour, cutoffMin] = safeCutoff.split(':').map(Number);
  const currentTotalMins = now.getHours() * 60 + now.getMinutes();
  const cutoffTotalMins = cutoffHour * 60 + cutoffMin;
  return currentTotalMins <= cutoffTotalMins ? 'Hadir' : 'Terlambat';
}

export function normalizeScannedPayload(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { employeeId?: unknown; id?: unknown; uid?: unknown };
      const candidate = parsed.employeeId ?? parsed.id ?? parsed.uid;
      if (typeof candidate === 'string') {
        return candidate.trim();
      }
    } catch {
      // Fallback to raw text
    }
  }
  return trimmed;
}

export function validateParticipantInput(input: ParticipantInput): string | null {
  const id = input.employeeId.trim();
  const name = input.name.trim();
  const dept = input.department.trim();

  if (id.length < MIN_EMPLOYEE_ID_LEN || id.length > MAX_EMPLOYEE_ID_LEN) {
    return `ID peserta harus ${MIN_EMPLOYEE_ID_LEN}–${MAX_EMPLOYEE_ID_LEN} karakter.`;
  }
  if (!EMPLOYEE_ID_REGEX.test(id)) {
    return 'ID peserta hanya boleh berisi huruf, angka, tanda hubung (-), dan garis bawah (_).';
  }
  if (name.length < MIN_NAME_LEN || name.length > MAX_NAME_LEN) {
    return `Nama lengkap harus ${MIN_NAME_LEN}–${MAX_NAME_LEN} karakter.`;
  }
  if (dept.length < 1 || dept.length > MAX_DEPARTMENT_LEN) {
    return `Divisi/Unit harus 1–${MAX_DEPARTMENT_LEN} karakter.`;
  }
  return null;
}

let sharedAudioCtx: AudioContext | null = null;
let sharedCompressor: DynamicsCompressorNode | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioCtx();
    sharedCompressor = sharedAudioCtx.createDynamicsCompressor();
    sharedCompressor.threshold.setValueAtTime(-1, sharedAudioCtx.currentTime);
    sharedCompressor.knee.setValueAtTime(0, sharedAudioCtx.currentTime);
    sharedCompressor.ratio.setValueAtTime(20, sharedAudioCtx.currentTime);
    sharedCompressor.attack.setValueAtTime(0.001, sharedAudioCtx.currentTime);
    sharedCompressor.release.setValueAtTime(0.08, sharedAudioCtx.currentTime);
    sharedCompressor.connect(sharedAudioCtx.destination);
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

export function unlockFeedbackAudio(): void {
  try {
    const ctx = getAudioContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume();
    }
  } catch {
    // Abaikan jika browser membatasi audio
  }
}

export function playFeedbackTone(
  type: 'success' | 'late' | 'duplicate' | 'error',
  soundEnabled: boolean = true
): void {
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    if (type === 'success') navigator.vibrate(70);
    else if (type === 'late') navigator.vibrate([70, 50, 70]);
    else if (type === 'duplicate') navigator.vibrate([160, 70, 160, 70, 220]);
    else navigator.vibrate([120, 60, 120]);
  }

  if (!soundEnabled) return;

  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const triggerTones = () => {
      const now = ctx.currentTime;
      const targetNode: AudioNode = sharedCompressor ?? ctx.destination;

      const scheduleTone = (
        freq: number,
        startOffset: number,
        duration: number,
        gainPeak: number,
        oscType: OscillatorType = 'sine'
      ) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const t0 = now + startOffset;
        const holdEnd = t0 + Math.max(0.02, duration * 0.72);
        const tEnd = t0 + duration;

        osc.type = oscType;
        osc.frequency.setValueAtTime(freq, t0);
        gain.gain.setValueAtTime(0.001, t0);
        gain.gain.linearRampToValueAtTime(gainPeak, t0 + 0.008);
        gain.gain.setValueAtTime(gainPeak, holdEnd);
        gain.gain.exponentialRampToValueAtTime(0.001, tEnd);

        osc.connect(gain);
        gain.connect(targetNode);
        osc.start(t0);
        osc.stop(tEnd + 0.02);
      };

      if (type === 'success') {
        scheduleTone(880, 0, 0.12, 0.85, 'triangle');
        scheduleTone(1760, 0, 0.12, 0.3, 'sine');
        scheduleTone(1174.66, 0.1, 0.18, 0.9, 'triangle');
        scheduleTone(2349.32, 0.1, 0.18, 0.35, 'sine');
      } else if (type === 'late') {
        scheduleTone(659.25, 0, 0.13, 0.85, 'triangle');
        scheduleTone(523.25, 0.13, 0.2, 0.9, 'triangle');
      } else if (type === 'duplicate') {
        // Peringatan scan ganda: buzzer 3 ketukan volume maksimum yang tegas & kontras
        scheduleTone(622.25, 0, 0.14, 1.0, 'sawtooth');
        scheduleTone(311.13, 0, 0.14, 0.7, 'square');
        scheduleTone(466.16, 0.16, 0.14, 1.0, 'sawtooth');
        scheduleTone(233.08, 0.16, 0.14, 0.7, 'square');
        scheduleTone(349.23, 0.32, 0.28, 1.0, 'sawtooth');
        scheduleTone(174.61, 0.32, 0.28, 0.75, 'square');
      } else {
        scheduleTone(311.13, 0, 0.25, 0.9, 'sawtooth');
        scheduleTone(155.56, 0, 0.25, 0.5, 'triangle');
      }
    };

    if (ctx.state === 'running') {
      triggerTones();
    } else {
      void ctx.resume().then(triggerTones).catch(() => {});
    }
  } catch {
    // Abaikan jika browser memblokir audio sebelum interaksi
  }
}

export function exportAttendanceCsv(
  records: AttendanceRecord[],
  dateKey: string
): void {
  const headers = [
    'Tanggal',
    'ID Peserta',
    'Nama Lengkap',
    'Divisi',
    'Waktu Scan',
    'Status',
    'Operator',
  ];

  const escapeCsv = (val: string) => {
    const clean = val.replace(/"/g, '""');
    return `"${clean}"`;
  };

  const rows = records.map((rec) => {
    const timeStr = rec.scanTime ? formatTimeWib(rec.scanTime.toDate()) : '-';
    return [
      escapeCsv(rec.dateKey),
      escapeCsv(rec.employeeId),
      escapeCsv(rec.name),
      escapeCsv(rec.department),
      escapeCsv(timeStr),
      escapeCsv(rec.status),
      escapeCsv(rec.scannedBy || '-'),
    ].join(',');
  });

  const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rekap-absensi-${dateKey}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function parseBulkParticipants(
  rawText: string,
  format: 'csv' | 'json'
): { valid: ParticipantInput[]; errors: string[] } {
  const valid: ParticipantInput[] = [];
  const errors: string[] = [];
  const seenIds = new Set<string>();

  if (format === 'json') {
    try {
      const parsed = JSON.parse(rawText);
      if (!Array.isArray(parsed)) {
        return { valid: [], errors: ['Format JSON harus berupa array objek peserta.'] };
      }
      parsed.forEach((item, idx) => {
        if (!item || typeof item !== 'object') {
          errors.push(`Baris ${idx + 1}: item bukan objek.`);
          return;
        }
        const rec = item as Record<string, unknown>;
        const employeeId = String(rec.employeeId ?? '').trim();
        const name = String(rec.name ?? '').trim();
        const department = String(rec.department ?? 'Umum').trim();
        const roleRaw = String(rec.role ?? 'staff').trim().toLowerCase();
        const role: ParticipantRole = roleRaw === 'admin' ? 'admin' : 'staff';
        const active = rec.active === undefined ? true : Boolean(rec.active);

        const candidate: ParticipantInput = { employeeId, name, department, role, active };
        const err = validateParticipantInput(candidate);
        if (err) {
          errors.push(`Baris ${idx + 1} (${employeeId || '?'}): ${err}`);
          return;
        }
        if (seenIds.has(employeeId)) {
          errors.push(`Baris ${idx + 1}: ID duplikat '${employeeId}'.`);
          return;
        }
        seenIds.add(employeeId);
        valid.push(candidate);
      });
    } catch {
      return { valid: [], errors: ['JSON tidak valid. Periksa tanda kurung dan kutip.'] };
    }
    return { valid, errors };
  }

  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  lines.forEach((line, idx) => {
    const delimiter = line.includes(';') && !line.includes(',') ? ';' : ',';
    const cols = line.split(delimiter).map((col) => col.replace(/^"|"$/g, '').trim());
    if (
      idx === 0 &&
      cols[0].toLowerCase().includes('employeeid')
    ) {
      return; // Skip header row
    }
    const [employeeId = '', name = '', department = 'Umum', roleCol = 'staff', activeCol = 'true'] =
      cols;
    const role: ParticipantRole = roleCol.toLowerCase() === 'admin' ? 'admin' : 'staff';
    const active = !['false', '0', 'nonaktif', 'no'].includes(activeCol.toLowerCase());

    const candidate: ParticipantInput = { employeeId, name, department, role, active };
    const err = validateParticipantInput(candidate);
    if (err) {
      errors.push(`Baris ${idx + 1} (${employeeId || '?'}): ${err}`);
      return;
    }
    if (seenIds.has(employeeId)) {
      errors.push(`Baris ${idx + 1}: ID duplikat '${employeeId}'.`);
      return;
    }
    seenIds.add(employeeId);
    valid.push(candidate);
  });

  return { valid, errors };
}

export function downloadExcelTemplate(): void {
  const sampleRows = [
    {
      employeeId: 'EMP-001',
      name: 'Aulia Pratama',
      department: 'Operasional',
      role: 'staff',
      active: 'true',
    },
    {
      employeeId: 'EMP-002',
      name: 'Bima Wijaya',
      department: 'Teknologi Informasi',
      role: 'admin',
      active: 'true',
    },
    {
      employeeId: 'EMP-003',
      name: 'Citra Kusuma',
      department: 'Keuangan',
      role: 'staff',
      active: 'true',
    },
  ];

  const guideRows = [
    { Kolom: 'employeeId', Wajib: 'Ya', Keterangan: 'ID unik peserta (huruf, angka, tanda hubung -, garis bawah _), 2-32 karakter. Contoh: EMP-001' },
    { Kolom: 'name', Wajib: 'Ya', Keterangan: 'Nama lengkap peserta, 2-100 karakter' },
    { Kolom: 'department', Wajib: 'Ya', Keterangan: 'Divisi, unit, atau instansi peserta, 1-64 karakter' },
    { Kolom: 'role', Wajib: 'Opsional', Keterangan: 'staff atau admin (bawaan: staff)' },
    { Kolom: 'active', Wajib: 'Opsional', Keterangan: 'true / aktif atau false / nonaktif (bawaan: true)' },
  ];

  const wb = XLSX.utils.book_new();
  const wsData = XLSX.utils.json_to_sheet(sampleRows);
  wsData['!cols'] = [
    { wch: 16 },
    { wch: 28 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
  ];
  const wsGuide = XLSX.utils.json_to_sheet(guideRows);
  wsGuide['!cols'] = [{ wch: 16 }, { wch: 12 }, { wch: 76 }];

  XLSX.utils.book_append_sheet(wb, wsData, 'Peserta');
  XLSX.utils.book_append_sheet(wb, wsGuide, 'Panduan');
  XLSX.writeFile(wb, 'template-import-peserta.xlsx');
}

function pickFieldValue(row: Record<string, unknown>, candidates: string[]): string {
  const keys = Object.keys(row);
  for (const candidate of candidates) {
    const matchedKey = keys.find(
      (k) => k.trim().toLowerCase().replace(/[\s_]+/g, '') === candidate
    );
    if (matchedKey !== undefined && row[matchedKey] !== undefined && row[matchedKey] !== null) {
      return String(row[matchedKey]).trim();
    }
  }
  return '';
}

export function parseExcelParticipants(
  buffer: ArrayBuffer
): { valid: ParticipantInput[]; errors: string[]; sheetName?: string } {
  const valid: ParticipantInput[] = [];
  const errors: string[] = [];
  const seenIds = new Set<string>();

  try {
    const workbook = XLSX.read(buffer, { type: 'array' });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return { valid: [], errors: ['File Excel tidak memiliki sheet yang dapat dibaca.'] };
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '' });
    if (rows.length === 0) {
      return {
        valid: [],
        errors: ['Sheet Excel kosong. Gunakan template Excel untuk melihat format kolom.'],
        sheetName: firstSheetName,
      };
    }

    rows.forEach((row, idx) => {
      const employeeId = pickFieldValue(row, [
        'employeeid',
        'idpeserta',
        'idunik',
        'id',
        'nip',
        'kode',
      ]);
      const name = pickFieldValue(row, ['name', 'namalengkap', 'nama', 'peserta']);
      const department =
        pickFieldValue(row, ['department', 'divisi', 'unit', 'bagian', 'instansi']) || 'Umum';
      const roleCol = pickFieldValue(row, ['role', 'peran', 'jabatan']).toLowerCase();
      const activeCol = pickFieldValue(row, ['active', 'aktif', 'status']).toLowerCase();

      const role: ParticipantRole = roleCol === 'admin' ? 'admin' : 'staff';
      const active = !['false', '0', 'nonaktif', 'tidak', 'no'].includes(activeCol);

      const candidate: ParticipantInput = { employeeId, name, department, role, active };
      const err = validateParticipantInput(candidate);
      if (err) {
        errors.push(`Baris ${idx + 2} (${employeeId || '?'}): ${err}`);
        return;
      }
      if (seenIds.has(employeeId)) {
        errors.push(`Baris ${idx + 2}: ID duplikat '${employeeId}'.`);
        return;
      }
      seenIds.add(employeeId);
      valid.push(candidate);
    });

    return { valid, errors, sheetName: firstSheetName };
  } catch {
    return {
      valid: [],
      errors: ['Gagal membaca file Excel. Pastikan file berformat .xlsx atau .xls yang valid.'],
    };
  }
}

export interface AttendancePrintRow {
  employeeId: string;
  name: string;
  department: string;
  scanTimeText: string;
  status: 'Hadir' | 'Terlambat' | 'Belum Hadir';
  scannedBy: string;
}

export function exportAttendanceExcel(
  rows: AttendancePrintRow[],
  settings: AttendanceSettings,
  dateKey: string,
  eventNameOverride?: string | null
): void {
  const hadirCount = rows.filter((r) => r.status === 'Hadir').length;
  const terlambatCount = rows.filter((r) => r.status === 'Terlambat').length;
  const belumCount = rows.filter((r) => r.status === 'Belum Hadir').length;
  const resolvedEventName =
    eventNameOverride === null
      ? null
      : (eventNameOverride ?? settings.eventName).trim() || settings.eventName;

  const sheetData: (string | number)[][] = [
    [settings.organizationName],
    [resolvedEventName ? `DAFTAR HADIR KEGIATAN: ${resolvedEventName}` : 'DAFTAR HADIR KEGIATAN'],
    [`Hari / Tanggal: ${settings.eventDay}, ${settings.eventDate}`, '', `Jam Acara: ${settings.eventTime}`],
    [`Tanggal Data Absensi: ${dateKey}`, '', `Ringkasan: ${hadirCount} Hadir, ${terlambatCount} Terlambat, ${belumCount} Belum Hadir`],
    [],
    ['No', 'ID Peserta', 'Nama Lengkap', 'Divisi / Unit', 'Jam Scan', 'Status Kehadiran', 'Operator', 'Paraf / Keterangan'],
    ...rows.map((row, idx) => [
      idx + 1,
      row.employeeId,
      row.name,
      row.department,
      row.scanTimeText,
      row.status,
      row.scannedBy,
      '',
    ]),
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 28 },
    { wch: 22 },
    { wch: 14 },
    { wch: 18 },
    { wch: 26 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Daftar Hadir');
  XLSX.writeFile(wb, `daftar-hadir-${dateKey}.xlsx`);
}

export function exportParticipantsExcel(
  participants: Participant[],
  settings: AttendanceSettings,
  eventNameOverride?: string | null
): void {
  const resolvedEventName =
    eventNameOverride === null
      ? null
      : (eventNameOverride ?? settings.eventName).trim() || settings.eventName;

  const sheetData: (string | number)[][] = [
    [settings.organizationName],
    [resolvedEventName ? `DAFTAR PESERTA: ${resolvedEventName}` : 'DAFTAR PESERTA'],
    [`Hari / Tanggal: ${settings.eventDay}, ${settings.eventDate}`, '', `Jam Acara: ${settings.eventTime}`],
    [`Total Peserta: ${participants.length}`],
    [],
    ['No', 'ID Peserta', 'Nama Lengkap', 'Divisi / Unit', 'Peran', 'Status', 'Paraf / Keterangan'],
    ...participants.map((p, idx) => [
      idx + 1,
      p.employeeId,
      p.name,
      p.department,
      p.role,
      p.active ? 'Aktif' : 'Nonaktif',
      '',
    ]),
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(sheetData);
  ws['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 28 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Daftar Peserta');
  XLSX.writeFile(wb, 'daftar-peserta.xlsx');
}

export function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const date = new Date(y, m - 1, 1);
  return date.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });
}

export interface MonthlyParticipantRecordDetail {
  id?: string;
  dateKey: string;
  scanTimeText: string;
  status: AttendanceStatus;
  scannedBy: string;
  eventName?: string;
}

export interface MonthlyParticipantSummary {
  employeeId: string;
  name: string;
  department: string;
  role: string;
  active: boolean;
  onTimeCount: number;
  lateCount: number;
  totalPresent: number;
  absentCount: number;
  attendanceRate: number;
  records: MonthlyParticipantRecordDetail[];
}

export interface MonthlyDailySummary {
  dateKey: string;
  onTimeCount: number;
  lateCount: number;
  totalPresent: number;
  attendanceRate: number;
}

export function exportMonthlyRecapExcel(
  rows: MonthlyParticipantSummary[],
  dailyRows: MonthlyDailySummary[],
  monthKey: string,
  settings: AttendanceSettings,
  activeParticipantCount: number
): void {
  const monthLabel = formatMonthLabel(monthKey);
  const activeDaysCount = dailyRows.length;
  const totalScans = rows.reduce((acc, r) => acc + r.totalPresent, 0);
  const totalLate = rows.reduce((acc, r) => acc + r.lateCount, 0);

  const summarySheetData: (string | number)[][] = [
    [settings.organizationName],
    [`REKAPITULASI KEHADIRAN BULANAN: ${monthLabel.toUpperCase()}`],
    [`Acara / Operasional: ${settings.eventName}`, '', `Batas Jam Masuk: ${settings.cutoffTime}`],
    [
      `Hari Aktif Tercatat: ${activeDaysCount} hari`,
      '',
      `Total Scan: ${totalScans} · Terlambat: ${totalLate} · Peserta Aktif: ${activeParticipantCount}`,
    ],
    [],
    [
      'No',
      'ID Peserta',
      'Nama Lengkap',
      'Divisi / Unit',
      'Status Peserta',
      'Tepat Waktu',
      'Terlambat',
      'Total Hadir',
      'Tidak Hadir (Hari Aktif)',
      'Persentase Kehadiran (%)',
    ],
    ...rows.map((row, idx) => [
      idx + 1,
      row.employeeId,
      row.name,
      row.department,
      row.active ? 'Aktif' : 'Nonaktif',
      row.onTimeCount,
      row.lateCount,
      row.totalPresent,
      row.absentCount,
      row.attendanceRate,
    ]),
  ];

  const dailySheetData: (string | number)[][] = [
    [settings.organizationName],
    [`REKAP HARIAN BULAN ${monthLabel.toUpperCase()}`],
    [],
    ['No', 'Tanggal', 'Hari & Tanggal', 'Tepat Waktu', 'Terlambat', 'Total Hadir', 'Persentase Kehadiran (%)'],
    ...dailyRows.map((d, idx) => [
      idx + 1,
      d.dateKey,
      formatDisplayDate(d.dateKey),
      d.onTimeCount,
      d.lateCount,
      d.totalPresent,
      d.attendanceRate,
    ]),
  ];

  const wb = XLSX.utils.book_new();
  const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetData);
  wsSummary['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 28 },
    { wch: 22 },
    { wch: 14 },
    { wch: 13 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
    { wch: 22 },
  ];

  const wsDaily = XLSX.utils.aoa_to_sheet(dailySheetData);
  wsDaily['!cols'] = [
    { wch: 6 },
    { wch: 14 },
    { wch: 28 },
    { wch: 13 },
    { wch: 12 },
    { wch: 12 },
    { wch: 22 },
  ];

  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Bulanan');
  XLSX.utils.book_append_sheet(wb, wsDaily, 'Ringkasan Harian');
  XLSX.writeFile(wb, `rekap-bulanan-${monthKey}.xlsx`);
}

export function exportMonthlyRecapCsv(
  rows: MonthlyParticipantSummary[],
  monthKey: string,
  activeDaysCount: number
): void {
  const headers = [
    'Bulan',
    'ID Peserta',
    'Nama Lengkap',
    'Divisi',
    'Status Peserta',
    'Hari Aktif',
    'Tepat Waktu',
    'Terlambat',
    'Total Hadir',
    'Tidak Hadir',
    'Kehadiran (%)',
  ];

  const escapeCsv = (val: string | number) => {
    const clean = String(val).replace(/"/g, '""');
    return `"${clean}"`;
  };

  const csvRows = rows.map((r) =>
    [
      escapeCsv(monthKey),
      escapeCsv(r.employeeId),
      escapeCsv(r.name),
      escapeCsv(r.department),
      escapeCsv(r.active ? 'Aktif' : 'Nonaktif'),
      escapeCsv(activeDaysCount),
      escapeCsv(r.onTimeCount),
      escapeCsv(r.lateCount),
      escapeCsv(r.totalPresent),
      escapeCsv(r.absentCount),
      escapeCsv(`${r.attendanceRate}%`),
    ].join(',')
  );

  const csvContent = '\uFEFF' + [headers.join(','), ...csvRows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rekap-bulanan-${monthKey}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}



