import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import QRCode from 'qrcode';
import * as XLSX from 'xlsx';
import {
  AttendanceSettings,
  OperatorRecord,
  Participant,
  SavedEvent,
} from '../types/attendance';
import {
  AttendancePrintRow,
  formatDisplayDate,
  formatMonthLabel,
  MonthlyDailySummary,
  MonthlyParticipantSummary,
} from './dateAndAudio';

function getLastTableY(doc: jsPDF, fallback: number): number {
  const last = (doc as unknown as { lastAutoTable?: { finalY?: number } }).lastAutoTable;
  return typeof last?.finalY === 'number' ? last.finalY : fallback;
}

function addDocumentHeader(
  doc: jsPDF,
  orgName: string,
  title: string,
  subtitleLines: string[]
): number {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(4, 120, 87); // Emerald 700
  doc.text(orgName.toUpperCase(), 14, 15);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42); // Slate 900
  doc.text(title, 14, 22, { maxWidth: 182 });

  let y = 28;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105); // Slate 600
  for (const line of subtitleLines) {
    if (!line) continue;
    doc.text(line, 14, y, { maxWidth: 182 });
    y += 4.5;
  }

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.4);
  doc.line(14, y + 1, 196, y + 1);
  return y + 6;
}

export function exportAttendancePdf(
  rows: AttendancePrintRow[],
  settings: AttendanceSettings,
  dateKey: string,
  eventNameOverride?: string | null,
  includeSignatureCol: boolean = true
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const hadirCount = rows.filter((r) => r.status === 'Hadir').length;
  const terlambatCount = rows.filter((r) => r.status === 'Terlambat').length;
  const belumCount = rows.filter((r) => r.status === 'Belum Hadir').length;

  const resolvedEventName =
    eventNameOverride === null
      ? null
      : (eventNameOverride ?? settings.eventName).trim() || settings.eventName;

  const title = resolvedEventName
    ? `Daftar Hadir: ${resolvedEventName}`
    : 'Daftar Hadir Kegiatan';

  const startY = addDocumentHeader(doc, settings.organizationName, title, [
    `Hari / Tanggal: ${settings.eventDay}, ${settings.eventDate} · Jam: ${settings.eventTime}`,
    `Tanggal Log: ${formatDisplayDate(dateKey)} · Ringkasan: ${hadirCount} Hadir, ${terlambatCount} Terlambat, ${belumCount} Belum Hadir`,
  ]);

  const head = includeSignatureCol
    ? [['No', 'ID Peserta', 'Nama Lengkap', 'Divisi / Unit', 'Jam Scan', 'Status', 'Paraf']]
    : [['No', 'ID Peserta', 'Nama Lengkap', 'Divisi / Unit', 'Jam Scan', 'Status', 'Operator']];

  const body = rows.map((r, idx) =>
    includeSignatureCol
      ? [idx + 1, r.employeeId, r.name, r.department, r.scanTimeText, r.status, '']
      : [idx + 1, r.employeeId, r.name, r.department, r.scanTimeText, r.status, r.scannedBy]
  );

  autoTable(doc, {
    startY,
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 26 },
      4: { cellWidth: 22 },
      5: { cellWidth: 24 },
      6: { cellWidth: includeSignatureCol ? 24 : 34 },
    },
  });

  doc.save(`daftar-hadir-${dateKey}.pdf`);
}

export function exportParticipantsPdf(
  participants: Participant[],
  settings: AttendanceSettings,
  eventNameOverride?: string | null,
  includeSignatureCol: boolean = true
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const resolvedEventName =
    eventNameOverride === null
      ? null
      : (eventNameOverride ?? settings.eventName).trim() || settings.eventName;

  const title = resolvedEventName
    ? `Daftar Peserta: ${resolvedEventName}`
    : 'Daftar Peserta Terdaftar';

  const startY = addDocumentHeader(doc, settings.organizationName, title, [
    `Hari / Tanggal: ${settings.eventDay}, ${settings.eventDate} · Jam: ${settings.eventTime}`,
    `Total Peserta: ${participants.length} orang`,
  ]);

  const head = includeSignatureCol
    ? [['No', 'ID Peserta', 'Nama Lengkap', 'Divisi / Unit', 'Peran', 'Status', 'Paraf']]
    : [['No', 'ID Peserta', 'Nama Lengkap', 'Divisi / Unit', 'Peran', 'Status']];

  const body = participants.map((p, idx) =>
    includeSignatureCol
      ? [
          idx + 1,
          p.employeeId,
          p.name,
          p.department,
          p.role,
          p.active ? 'Aktif' : 'Nonaktif',
          '',
        ]
      : [idx + 1, p.employeeId, p.name, p.department, p.role, p.active ? 'Aktif' : 'Nonaktif']
  );

  autoTable(doc, {
    startY,
    head,
    body,
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      1: { cellWidth: 26 },
      4: { cellWidth: 18 },
      5: { cellWidth: 20 },
      ...(includeSignatureCol ? { 6: { cellWidth: 26 } } : {}),
    },
  });

  doc.save('daftar-peserta.pdf');
}

export async function exportQrCardsPdf(
  participants: Participant[],
  qrMap: Record<string, string>,
  settings: AttendanceSettings,
  columns: 3 | 4 = 4
): Promise<void> {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const marginY = 14;
  const gap = 4;
  const cols = columns;
  const cardWidth = (pageWidth - marginX * 2 - gap * (cols - 1)) / cols;
  const cardHeight = cols === 3 ? 68 : 58;
  const qrSize = cols === 3 ? 34 : 28;

  let startY = addDocumentHeader(doc, settings.organizationName, 'Lembar Kartu QR Code Peserta', [
    `Kartu Identitas Absensi Permanen · Total ${participants.length} Kartu`,
  ]);

  let colIdx = 0;
  let cursorY = startY;

  for (let i = 0; i < participants.length; i++) {
    const p = participants[i];
    if (cursorY + cardHeight > pageHeight - marginY) {
      doc.addPage();
      cursorY = marginY;
      colIdx = 0;
    }

    const x = marginX + colIdx * (cardWidth + gap);
    const y = cursorY;

    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, cardWidth, cardHeight, 2, 2, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(4, 120, 87);
    doc.text(settings.organizationName.toUpperCase(), x + cardWidth / 2, y + 5, {
      align: 'center',
      maxWidth: cardWidth - 4,
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Kartu Absensi QR', x + cardWidth / 2, y + 8.5, { align: 'center' });

    let dataUrl = qrMap[p.employeeId];
    if (!dataUrl) {
      dataUrl = await QRCode.toDataURL(p.employeeId, {
        width: 280,
        margin: 1,
        errorCorrectionLevel: 'M',
      });
    }

    const qrX = x + (cardWidth - qrSize) / 2;
    const qrY = y + 10.5;
    doc.addImage(dataUrl, 'PNG', qrX, qrY, qrSize, qrSize);

    const textStartY = qrY + qrSize + 4;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(p.name, x + cardWidth / 2, textStartY, {
      align: 'center',
      maxWidth: cardWidth - 4,
    });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(p.department, x + cardWidth / 2, textStartY + 4, {
      align: 'center',
      maxWidth: cardWidth - 4,
    });

    doc.setFont('courier', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(p.employeeId, x + cardWidth / 2, y + cardHeight - 3.5, {
      align: 'center',
      maxWidth: cardWidth - 4,
    });

    colIdx += 1;
    if (colIdx >= cols) {
      colIdx = 0;
      cursorY += cardHeight + gap;
    }
  }

  void startY;
  doc.save('kartu-qr-peserta.pdf');
}

export function exportMonthlyRecapPdf(
  rows: MonthlyParticipantSummary[],
  dailyRows: MonthlyDailySummary[],
  monthKey: string,
  settings: AttendanceSettings,
  activeParticipantCount: number
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const monthLabel = formatMonthLabel(monthKey);
  const totalScans = rows.reduce((acc, r) => acc + r.totalPresent, 0);
  const totalLate = rows.reduce((acc, r) => acc + r.lateCount, 0);

  const startY = addDocumentHeader(
    doc,
    settings.organizationName,
    `Rekapitulasi Kehadiran Bulanan: ${monthLabel}`,
    [
      `Acara / Operasional: ${settings.eventName} · Batas Masuk: ${settings.cutoffTime}`,
      `Hari Aktif: ${dailyRows.length} hari · Total Scan: ${totalScans} · Terlambat: ${totalLate} · Peserta Aktif: ${activeParticipantCount}`,
    ]
  );

  autoTable(doc, {
    startY,
    head: [
      ['No', 'ID', 'Nama Lengkap', 'Divisi', 'Hadir', 'Lambat', 'Masuk', 'Absen', '%'],
    ],
    body: rows.map((r, idx) => [
      idx + 1,
      r.employeeId,
      r.active ? r.name : `${r.name} (Nonaktif)`,
      r.department,
      r.onTimeCount,
      r.lateCount,
      r.totalPresent,
      r.absentCount,
      `${r.attendanceRate}%`,
    ]),
    theme: 'grid',
    styles: { fontSize: 7.5, cellPadding: 2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 9 },
      1: { cellWidth: 22 },
      4: { halign: 'right', cellWidth: 13 },
      5: { halign: 'right', cellWidth: 14 },
      6: { halign: 'right', cellWidth: 14 },
      7: { halign: 'right', cellWidth: 14 },
      8: { halign: 'right', cellWidth: 13 },
    },
  });

  if (dailyRows.length > 0) {
    const nextY = getLastTableY(doc, startY) + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`Ringkasan Harian (${monthLabel})`, 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['No', 'Tanggal', 'Hari & Tanggal', 'Tepat Waktu', 'Terlambat', 'Total Hadir', 'Kehadiran (%)']],
      body: dailyRows.map((d, idx) => [
        idx + 1,
        d.dateKey,
        formatDisplayDate(d.dateKey),
        d.onTimeCount,
        d.lateCount,
        d.totalPresent,
        `${d.attendanceRate}%`,
      ]),
      theme: 'grid',
      styles: { fontSize: 7.5, cellPadding: 2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: {
        0: { halign: 'center', cellWidth: 9 },
        1: { cellWidth: 22 },
        3: { halign: 'right', cellWidth: 22 },
        4: { halign: 'right', cellWidth: 20 },
        5: { halign: 'right', cellWidth: 20 },
        6: { halign: 'right', cellWidth: 24 },
      },
    });
  }

  doc.save(`rekap-bulanan-${monthKey}.pdf`);
}

export function exportSettingsAndEventsExcel(
  settings: AttendanceSettings,
  savedEvents: SavedEvent[],
  operators: OperatorRecord[] = []
): void {
  const wb = XLSX.utils.book_new();

  const configRows = [
    { Pengaturan: 'Nama Instansi / Organisasi', Nilai: settings.organizationName },
    { Pengaturan: 'Kegiatan/Acara Aktif', Nilai: settings.eventName },
    { Pengaturan: 'Hari Acara', Nilai: settings.eventDay },
    { Pengaturan: 'Tanggal Acara', Nilai: settings.eventDate },
    { Pengaturan: 'Jam Acara', Nilai: settings.eventTime },
    { Pengaturan: 'Batas Jam Masuk', Nilai: settings.cutoffTime },
    { Pengaturan: 'Jeda Cooldown Scan (detik)', Nilai: settings.cooldownSeconds },
    { Pengaturan: 'ID Sesi Aktif', Nilai: settings.sessionId || 'default' },
  ];
  const wsConfig = XLSX.utils.json_to_sheet(configRows);
  wsConfig['!cols'] = [{ wch: 30 }, { wch: 48 }];
  XLSX.utils.book_append_sheet(wb, wsConfig, 'Pengaturan Aktif');

  const eventRows = savedEvents.map((ev, idx) => ({
    No: idx + 1,
    'ID Sesi': ev.eventId,
    'Nama Kegiatan/Acara': ev.eventName,
    Hari: ev.eventDay,
    Tanggal: ev.eventDate,
    'Jam Acara': ev.eventTime,
    'Batas Masuk': ev.cutoffTime,
    'Tanggal Log': ev.dateKey,
    Status: ev.eventId === (settings.sessionId || 'default') ? 'Aktif' : 'Tersimpan',
  }));
  const wsEvents = XLSX.utils.json_to_sheet(eventRows);
  wsEvents['!cols'] = [
    { wch: 6 },
    { wch: 18 },
    { wch: 34 },
    { wch: 12 },
    { wch: 20 },
    { wch: 20 },
    { wch: 12 },
    { wch: 14 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, wsEvents, 'Kegiatan Tersimpan');

  if (operators.length > 0) {
    const opRows = operators.map((op, idx) => ({
      No: idx + 1,
      Email: op.email,
      Nama: op.name,
      Peran: op.role,
      Status: op.active ? 'Aktif' : 'Nonaktif',
    }));
    const wsOps = XLSX.utils.json_to_sheet(opRows);
    wsOps['!cols'] = [{ wch: 6 }, { wch: 32 }, { wch: 26 }, { wch: 12 }, { wch: 12 }];
    XLSX.utils.book_append_sheet(wb, wsOps, 'Operator');
  }

  XLSX.writeFile(wb, 'pengaturan-dan-kegiatan.xlsx');
}

export function exportSettingsAndEventsPdf(
  settings: AttendanceSettings,
  savedEvents: SavedEvent[],
  operators: OperatorRecord[] = []
): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const activeSessionId = settings.sessionId || 'default';

  const startY = addDocumentHeader(
    doc,
    settings.organizationName,
    'Pengaturan Sistem & Daftar Kegiatan Tersimpan',
    [
      `Kegiatan Aktif: ${settings.eventName} (${settings.eventDay}, ${settings.eventDate} · ${settings.eventTime})`,
      `Batas Jam Masuk: ${settings.cutoffTime} · Cooldown Scan: ${settings.cooldownSeconds} detik`,
    ]
  );

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(`Daftar Kegiatan / Acara Tersimpan (${savedEvents.length})`, 14, startY);

  autoTable(doc, {
    startY: startY + 3,
    head: [['No', 'Nama Kegiatan/Acara', 'Hari & Tanggal', 'Jam Acara', 'Batas', 'Status']],
    body: savedEvents.map((ev, idx) => [
      idx + 1,
      ev.eventName,
      `${ev.eventDay}, ${ev.eventDate}`,
      ev.eventTime,
      ev.cutoffTime,
      ev.eventId === activeSessionId ? 'Aktif' : 'Tersimpan',
    ]),
    theme: 'grid',
    styles: { fontSize: 8, cellPadding: 2.2, textColor: [15, 23, 42] },
    headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
    columnStyles: {
      0: { halign: 'center', cellWidth: 10 },
      4: { halign: 'center', cellWidth: 16 },
      5: { halign: 'center', cellWidth: 20 },
    },
  });

  if (operators.length > 0) {
    const nextY = getLastTableY(doc, startY + 25) + 8;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(15, 23, 42);
    doc.text(`Daftar Petugas & Operator (${operators.length})`, 14, nextY);

    autoTable(doc, {
      startY: nextY + 3,
      head: [['No', 'Nama Petugas', 'Email Google', 'Peran', 'Status']],
      body: operators.map((op, idx) => [
        idx + 1,
        op.name,
        op.email,
        op.role,
        op.active ? 'Aktif' : 'Nonaktif',
      ]),
      theme: 'grid',
      styles: { fontSize: 8, cellPadding: 2.2, textColor: [15, 23, 42] },
      headStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: 'bold' },
      columnStyles: {
        0: { halign: 'center', cellWidth: 10 },
        3: { cellWidth: 20 },
        4: { cellWidth: 20 },
      },
    });
  }

  doc.save('pengaturan-dan-kegiatan.pdf');
}
