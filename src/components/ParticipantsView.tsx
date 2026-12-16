import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  FileText,
  FileUp,
  Plus,
  Printer,
  QrCode,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  UserX,
  X,
} from 'lucide-react';
import {
  bulkImportParticipants,
  removeParticipant,
  seedSampleParticipants,
  toggleParticipantActive,
  upsertParticipant,
} from '../services/attendanceService';
import {
  AttendanceSettings,
  MAX_DEPARTMENT_LEN,
  MAX_EMPLOYEE_ID_LEN,
  MAX_NAME_LEN,
  Participant,
  ParticipantInput,
  ParticipantRole,
} from '../types/attendance';
import {
  downloadExcelTemplate,
  exportParticipantsExcel,
  parseBulkParticipants,
  parseExcelParticipants,
  validateParticipantInput,
} from '../utils/dateAndAudio';
import { exportParticipantsPdf } from '../utils/documentExports';
import { QrCardModal } from './QrCardModal';

interface ParticipantsViewProps {
  participants: Participant[];
  settings: AttendanceSettings;
  isAdmin: boolean;
  loadingData: boolean;
  onNavigatePrint: (mode: 'roster' | 'qr') => void;
}

const PAGE_SIZE = 25;

export const ParticipantsView: React.FC<ParticipantsViewProps> = ({
  participants,
  settings,
  isAdmin,
  loadingData,
  onNavigatePrint,
}) => {
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [page, setPage] = useState(1);

  // Modal Tambah/Edit
  const [formOpen, setFormOpen] = useState(false);
  const [isNewMode, setIsNewMode] = useState(true);
  const [formData, setFormData] = useState<ParticipantInput>({
    employeeId: '',
    name: '',
    department: '',
    role: 'staff',
    active: true,
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Modal Import Massal (Excel / CSV / JSON)
  const [importOpen, setImportOpen] = useState(false);
  const [importFormat, setImportFormat] = useState<'excel' | 'csv' | 'json'>('excel');
  const [importText, setImportText] = useState('');
  const [excelFileName, setExcelFileName] = useState<string | null>(null);
  const [excelParsed, setExcelParsed] = useState<{
    valid: ParticipantInput[];
    errors: string[];
    sheetName?: string;
  }>({ valid: [], errors: [] });
  const [importing, setImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<string | null>(null);

  // Modal QR Tunggal
  const [qrParticipant, setQrParticipant] = useState<Participant | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [actionMessage, setActionMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const departments = useMemo(() => {
    const set = new Set<string>();
    participants.forEach((p) => {
      if (p.department) set.add(p.department);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [participants]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return participants.filter((p) => {
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'inactive' && p.active) return false;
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
  }, [participants, search, deptFilter, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedRows = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  useEffect(() => {
    setPage(1);
  }, [search, deptFilter, statusFilter]);

  const openCreateModal = () => {
    setIsNewMode(true);
    setFormData({
      employeeId: '',
      name: '',
      department: '',
      role: 'staff',
      active: true,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (p: Participant) => {
    setIsNewMode(false);
    setFormData({
      employeeId: p.employeeId,
      name: p.name,
      department: p.department,
      role: p.role,
      active: p.active,
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveParticipant = async (e: React.FormEvent) => {
    e.preventDefault();
    const err = validateParticipantInput(formData);
    if (err) {
      setFormError(err);
      return;
    }
    setSavingForm(true);
    setFormError(null);
    try {
      await upsertParticipant(formData, isNewMode);
      setFormOpen(false);
      setActionMessage(
        isNewMode
          ? `Peserta ${formData.employeeId} berhasil ditambahkan.`
          : `Data ${formData.employeeId} berhasil diperbarui.`
      );
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Gagal menyimpan data.');
    } finally {
      setSavingForm(false);
    }
  };

  const handleToggleActive = async (p: Participant) => {
    try {
      await toggleParticipantActive(p.employeeId, !p.active);
      setActionMessage(
        `${p.name} (${p.employeeId}) kini ${!p.active ? 'Aktif' : 'Nonaktif'}.`
      );
    } catch (error) {
      setActionMessage(
        error instanceof Error ? error.message : 'Gagal mengubah status peserta.'
      );
    }
  };

  const handleDelete = async (employeeId: string) => {
    try {
      await removeParticipant(employeeId);
      setConfirmDeleteId(null);
      setActionMessage(`Peserta ${employeeId} telah dihapus.`);
    } catch (error) {
      setActionMessage(
        error instanceof Error ? error.message : 'Gagal menghapus peserta.'
      );
    }
  };

  const parsedBulk = useMemo(() => {
    if (importFormat === 'excel') return excelParsed;
    if (!importText.trim()) return { valid: [], errors: [] };
    return parseBulkParticipants(importText, importFormat);
  }, [importFormat, excelParsed, importText]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFeedback(null);
    const lowerName = file.name.toLowerCase();

    if (lowerName.endsWith('.xlsx') || lowerName.endsWith('.xls')) {
      setImportFormat('excel');
      setExcelFileName(file.name);
      const buffer = await file.arrayBuffer();
      setExcelParsed(parseExcelParticipants(buffer));
      return;
    }

    if (lowerName.endsWith('.json')) {
      setImportFormat('json');
    } else {
      setImportFormat('csv');
    }
    const text = await file.text();
    setImportText(text);
  };

  const handleExecuteImport = async () => {
    if (parsedBulk.valid.length === 0) return;
    setImporting(true);
    setImportFeedback(null);
    try {
      const existingIds = new Set(participants.map((p) => p.employeeId));
      const { created, updated } = await bulkImportParticipants(
        parsedBulk.valid,
        existingIds
      );
      setImportFeedback(
        `Import selesai: ${created} peserta baru ditambahkan, ${updated} peserta diperbarui.`
      );
      setImportText('');
      setExcelFileName(null);
      setExcelParsed({ valid: [], errors: [] });
    } catch (error) {
      setImportFeedback(
        error instanceof Error ? error.message : 'Terjadi kesalahan saat import massal.'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleDownloadSampleTemplate = () => {
    if (importFormat === 'excel') {
      downloadExcelTemplate();
      return;
    }
    const sample =
      importFormat === 'csv'
        ? 'employeeId,name,department,role,active\nEMP-001,Aulia Pratama,Operasional,staff,true\nEMP-002,Bima Wijaya,Teknologi Informasi,admin,true\nEMP-003,Citra Kusuma,Keuangan,staff,true\n'
        : JSON.stringify(
            [
              {
                employeeId: 'EMP-001',
                name: 'Aulia Pratama',
                department: 'Operasional',
                role: 'staff',
                active: true,
              },
              {
                employeeId: 'EMP-002',
                name: 'Bima Wijaya',
                department: 'Teknologi Informasi',
                role: 'admin',
                active: true,
              },
            ],
            null,
            2
          );
    const blob = new Blob([sample], {
      type: importFormat === 'csv' ? 'text/csv;charset=utf-8;' : 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `template-peserta.${importFormat}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleSeedSamples = async () => {
    setSeeding(true);
    try {
      const count = await seedSampleParticipants();
      setActionMessage(
        count > 0
          ? `${count} peserta contoh berhasil ditambahkan.`
          : 'Semua peserta contoh (EMP-001 s.d. EMP-008) sudah ada.'
      );
    } catch (error) {
      setActionMessage(
        error instanceof Error ? error.message : 'Gagal mengisi data contoh.'
      );
    } finally {
      setSeeding(false);
    }
  };

  const activeTotal = participants.filter((p) => p.active).length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800 no-print">
        <div>
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {participants.length} Terdaftar · {activeTotal} Aktif · {participants.length - activeTotal} Nonaktif
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100 mt-1">
            Manajemen Peserta & Kartu QR
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {participants.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedSamples()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              {seeding ? 'Mengisi...' : 'Isi 8 Data Contoh'}
            </button>
          )}
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportParticipantsExcel(filtered, settings, settings.eventName)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Excel (.xlsx)
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => exportParticipantsPdf(filtered, settings, settings.eventName)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-rose-600 text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <FileText className="w-4 h-4" />
            PDF (.pdf)
          </button>
          <button
            type="button"
            disabled={filtered.length === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Printer className="w-4 h-4" />
            Cetak
          </button>
          <button
            type="button"
            disabled={activeTotal === 0}
            onClick={() => onNavigatePrint('qr')}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <QrCode className="w-4 h-4" />
            Cetak QR
          </button>
          <button
            type="button"
            onClick={() => {
              setImportFeedback(null);
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Import Excel / CSV
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Peserta
          </button>
        </div>
      </div>

      {actionMessage && (
        <div className="flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs font-medium text-emerald-800 dark:text-emerald-200 no-print">
          <span>{actionMessage}</span>
          <button
            type="button"
            onClick={() => setActionMessage(null)}
            className="text-emerald-700 dark:text-emerald-300 hover:underline"
          >
            Tutup
          </button>
        </div>
      )}

      {/* Filter & Pencarian */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4 no-print">
        <div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari ID, nama peserta, atau divisi..."
              className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter Divisi"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              <option value="ALL">Semua Divisi</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['all', 'active', 'inactive'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab === 'all' ? 'Semua' : tab === 'active' ? 'Aktif' : 'Nonaktif'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Tabel Peserta */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">ID Peserta</th>
                <th className="py-3 px-4">Nama Lengkap</th>
                <th className="py-3 px-4">Divisi</th>
                <th className="py-3 px-4">Peran</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {loadingData ? (
                [1, 2, 3, 4, 5].map((i) => (
                  <tr key={i}>
                    <td colSpan={6} className="py-3 px-4">
                      <div className="h-6 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : pagedRows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
                    {participants.length === 0
                      ? 'Belum ada data peserta. Tambahkan satu per satu, import CSV/JSON, atau klik "Isi 8 Data Contoh".'
                      : 'Tidak ada peserta yang cocok dengan filter pencarian.'}
                  </td>
                </tr>
              ) : (
                pagedRows.map((p) => (
                  <tr
                    key={p.employeeId}
                    className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {p.employeeId}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                      {p.name}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                      {p.department}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 dark:text-slate-400 capitalize">
                      {p.role}
                    </td>
                    <td className="py-2.5 px-4 text-xs font-medium">
                      <span
                        className={
                          p.active
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {p.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setQrParticipant(p)}
                          title="Lihat & Unduh QR Code"
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <QrCode className="w-3.5 h-3.5" />
                          QR
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(p)}
                          title="Edit data peserta"
                          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleToggleActive(p)}
                          title={p.active ? 'Nonaktifkan peserta' : 'Aktifkan peserta'}
                          className="p-1.5 rounded-md text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                        >
                          {p.active ? (
                            <UserX className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                          ) : (
                            <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          )}
                        </button>
                        {isAdmin &&
                          (confirmDeleteId === p.employeeId ? (
                            <button
                              type="button"
                              onClick={() => void handleDelete(p.employeeId)}
                              className="px-2 py-1 text-xs font-medium rounded bg-rose-600 text-white hover:bg-rose-700"
                            >
                              Konfirmasi Hapus
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.employeeId)}
                              title="Hapus permanen"
                              className="p-1.5 rounded-md text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Paginasi */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between pt-2 text-xs text-slate-600 dark:text-slate-400">
            <span className="font-mono tabular-nums">
              Menampilkan {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filtered.length)} dari {filtered.length} peserta
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-2 font-mono tabular-nums">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Modal Tambah / Edit Peserta */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isNewMode ? 'Tambah Peserta Baru' : `Edit Peserta ${formData.employeeId}`}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={(e) => void handleSaveParticipant(e)} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  ID Unik Peserta (Isi QR Code)
                </label>
                <input
                  type="text"
                  required
                  disabled={!isNewMode}
                  maxLength={MAX_EMPLOYEE_ID_LEN}
                  value={formData.employeeId}
                  onChange={(e) =>
                    setFormData((d) => ({ ...d, employeeId: e.target.value }))
                  }
                  placeholder="Contoh: EMP-001"
                  className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 disabled:opacity-60 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Nama Lengkap
                </label>
                <input
                  type="text"
                  required
                  maxLength={MAX_NAME_LEN}
                  value={formData.name}
                  onChange={(e) => setFormData((d) => ({ ...d, name: e.target.value }))}
                  placeholder="Nama sesuai kartu identitas"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Divisi / Unit
                </label>
                <input
                  type="text"
                  required
                  maxLength={MAX_DEPARTMENT_LEN}
                  value={formData.department}
                  onChange={(e) =>
                    setFormData((d) => ({ ...d, department: e.target.value }))
                  }
                  placeholder="Contoh: Operasional, IT, Keuangan"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Peran
                  </label>
                  <select
                    value={formData.role}
                    onChange={(e) =>
                      setFormData((d) => ({
                        ...d,
                        role: e.target.value as ParticipantRole,
                      }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="staff">Staff</option>
                    <option value="admin">Admin</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                    Status Keaktifan
                  </label>
                  <select
                    value={formData.active ? 'true' : 'false'}
                    onChange={(e) =>
                      setFormData((d) => ({ ...d, active: e.target.value === 'true' }))
                    }
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100"
                  >
                    <option value="true">Aktif</option>
                    <option value="false">Nonaktif</option>
                  </select>
                </div>
              </div>

              {formError && (
                <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={savingForm}
                  className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white"
                >
                  {savingForm ? 'Menyimpan...' : 'Simpan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Import Massal Excel / CSV / JSON */}
      {importOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Import Massal Peserta (Excel / CSV / JSON)
              </h3>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {(
                    [
                      { id: 'excel', label: 'Excel (.xlsx)' },
                      { id: 'csv', label: 'CSV' },
                      { id: 'json', label: 'JSON' },
                    ] as const
                  ).map((fmt) => (
                    <button
                      key={fmt.id}
                      type="button"
                      onClick={() => setImportFormat(fmt.id)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md ${
                        importFormat === fmt.id
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {fmt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadSampleTemplate}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {importFormat === 'excel'
                      ? 'Unduh Template Excel (.xlsx)'
                      : `Unduh Template ${importFormat.toUpperCase()}`}
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-emerald-600 text-white cursor-pointer hover:bg-slate-800 dark:hover:bg-emerald-500">
                    <FileUp className="w-3.5 h-3.5" />
                    {importFormat === 'excel' ? 'Pilih File Excel' : 'Pilih File'}
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv,.txt,.json"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {importFormat === 'excel' ? (
                <div className="space-y-3">
                  <label className="flex flex-col items-center justify-center p-6 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl bg-slate-50 dark:bg-slate-950 cursor-pointer hover:border-emerald-500 transition-colors text-center">
                    <FileSpreadsheet className="w-8 h-8 text-emerald-600 dark:text-emerald-400 mb-2" />
                    <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                      {excelFileName
                        ? `File terpilih: ${excelFileName}`
                        : 'Klik untuk memilih file Excel (.xlsx atau .xls)'}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Kolom didukung: employeeId, name, department, role, active (lihat Template Excel).
                    </span>
                    <input
                      type="file"
                      accept=".xlsx,.xls"
                      onChange={(e) => void handleFileUpload(e)}
                      className="hidden"
                    />
                  </label>

                  {excelParsed.valid.length > 0 && (
                    <div className="border border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-600 dark:text-slate-300">
                        Pratinjau 5 Baris Pertama ({excelParsed.sheetName || 'Sheet 1'})
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            <th className="py-1.5 px-3">ID</th>
                            <th className="py-1.5 px-3">Nama</th>
                            <th className="py-1.5 px-3">Divisi</th>
                            <th className="py-1.5 px-3">Peran</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {excelParsed.valid.slice(0, 5).map((row) => (
                            <tr key={row.employeeId}>
                              <td className="py-1.5 px-3 font-mono">{row.employeeId}</td>
                              <td className="py-1.5 px-3">{row.name}</td>
                              <td className="py-1.5 px-3">{row.department}</td>
                              <td className="py-1.5 px-3">{row.role}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              ) : (
                <textarea
                  rows={8}
                  value={importText}
                  onChange={(e) => setImportText(e.target.value)}
                  placeholder={
                    importFormat === 'csv'
                      ? 'employeeId,name,department,role,active\nEMP-001,Aulia Pratama,Operasional,staff,true'
                      : '[{"employeeId":"EMP-001","name":"Aulia Pratama","department":"Operasional","role":"staff","active":true}]'
                  }
                  className="w-full p-3 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              )}

              {(importFormat === 'excel' ? excelFileName !== null : importText.trim().length > 0) && (
                <div className="text-xs space-y-1">
                  <div className="font-medium text-slate-700 dark:text-slate-200 font-mono tabular-nums">
                    Siap diimport: {parsedBulk.valid.length} baris valid ·{' '}
                    {parsedBulk.errors.length} baris bermasalah
                  </div>
                  {parsedBulk.errors.length > 0 && (
                    <div className="max-h-24 overflow-y-auto p-2.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 space-y-0.5">
                      {parsedBulk.errors.slice(0, 10).map((err, i) => (
                        <div key={i}>{err}</div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {importFeedback && (
                <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200">
                  {importFeedback}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 px-5 py-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                Tutup
              </button>
              <button
                type="button"
                disabled={importing || parsedBulk.valid.length === 0}
                onClick={() => void handleExecuteImport()}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white"
              >
                {importing
                  ? 'Mengimport...'
                  : `Import ${parsedBulk.valid.length} Peserta`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Area Cetak Langsung Menu Peserta */}
      <div className="hidden print:block bg-white text-slate-900 space-y-4">
        <div className="border-b-2 border-slate-900 pb-3 flex items-end justify-between gap-4">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
              {settings.organizationName}
            </div>
            <h2 className="text-xl font-bold text-slate-900 mt-1">
              Daftar Peserta: {settings.eventName}
            </h2>
            <p className="text-xs text-slate-600 mt-0.5">
              {settings.eventDay}, {settings.eventDate} · Jam {settings.eventTime}
            </p>
          </div>
          <div className="text-xs font-mono text-right tabular-nums">
            Total: {filtered.length} Peserta
          </div>
        </div>

        <table className="w-full text-left border-collapse border border-slate-300 text-xs">
          <thead>
            <tr className="bg-slate-100 text-slate-900">
              <th className="border border-slate-300 py-2 px-3 w-10 text-center">No</th>
              <th className="border border-slate-300 py-2 px-3">ID Peserta</th>
              <th className="border border-slate-300 py-2 px-3">Nama Lengkap</th>
              <th className="border border-slate-300 py-2 px-3">Divisi / Unit</th>
              <th className="border border-slate-300 py-2 px-3">Peran</th>
              <th className="border border-slate-300 py-2 px-3">Status</th>
              <th className="border border-slate-300 py-2 px-3 w-28 text-center">Paraf</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((p, idx) => (
              <tr key={p.employeeId}>
                <td className="border border-slate-300 py-1.5 px-3 text-center font-mono tabular-nums">
                  {idx + 1}
                </td>
                <td className="border border-slate-300 py-1.5 px-3 font-mono font-semibold">
                  {p.employeeId}
                </td>
                <td className="border border-slate-300 py-1.5 px-3 font-medium">{p.name}</td>
                <td className="border border-slate-300 py-1.5 px-3">{p.department}</td>
                <td className="border border-slate-300 py-1.5 px-3 capitalize">{p.role}</td>
                <td className="border border-slate-300 py-1.5 px-3">
                  {p.active ? 'Aktif' : 'Nonaktif'}
                </td>
                <td className="border border-slate-300 py-1.5 px-3" />
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Modal Kartu QR Tunggal */}
      <QrCardModal
        participant={qrParticipant}
        settings={settings}
        onClose={() => setQrParticipant(null)}
      />
    </div>
  );
};
