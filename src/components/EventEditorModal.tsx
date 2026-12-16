import React, { useEffect, useState } from 'react';
import { Calendar, Save, X } from 'lucide-react';
import { saveAttendanceSettings } from '../services/attendanceService';
import {
  AttendanceSettings,
  CUTOFF_TIME_REGEX,
  MAX_EVENT_FIELD_LEN,
  MAX_EVENT_NAME_LEN,
} from '../types/attendance';
import { formatIndonesianDate, getIndonesianDayName } from '../utils/dateAndAudio';

interface EventEditorModalProps {
  open: boolean;
  settings: AttendanceSettings;
  onClose: () => void;
  onSaved?: () => void;
}

export const EventEditorModal: React.FC<EventEditorModalProps> = ({
  open,
  settings,
  onClose,
  onSaved,
}) => {
  const [eventName, setEventName] = useState(settings.eventName);
  const [eventDay, setEventDay] = useState(settings.eventDay);
  const [eventDate, setEventDate] = useState(settings.eventDate);
  const [eventTime, setEventTime] = useState(settings.eventTime);
  const [cutoffTime, setCutoffTime] = useState(settings.cutoffTime);
  const [startNewSession, setStartNewSession] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setEventName(settings.eventName);
      setEventDay(settings.eventDay);
      setEventDate(settings.eventDate);
      setEventTime(settings.eventTime);
      setCutoffTime(settings.cutoffTime);
      setStartNewSession(false);
      setError(null);
    }
  }, [open, settings]);

  const hasEventChanged =
    eventName.trim() !== settings.eventName.trim() ||
    eventDay.trim() !== settings.eventDay.trim() ||
    eventDate.trim() !== settings.eventDate.trim() ||
    eventTime.trim() !== settings.eventTime.trim();

  if (!open) return null;

  const handleDatePickerChange = (isoDate: string) => {
    if (!isoDate) return;
    const [y, m, d] = isoDate.split('-').map(Number);
    if (!y || !m || !d) return;
    const dt = new Date(y, m - 1, d);
    setEventDay(getIndonesianDayName(dt));
    setEventDate(formatIndonesianDate(dt));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventName.trim() || !eventDay.trim() || !eventDate.trim() || !eventTime.trim()) {
      setError('Nama acara, hari, tanggal, dan jam wajib diisi.');
      return;
    }
    if (!CUTOFF_TIME_REGEX.test(cutoffTime)) {
      setError('Format batas jam masuk harus HH:mm (contoh: 08:00).');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await saveAttendanceSettings({
        cutoffTime,
        cooldownSeconds: settings.cooldownSeconds,
        organizationName: settings.organizationName,
        eventName,
        eventDay,
        eventDate,
        eventTime,
        sessionId: settings.sessionId,
        startNewSession: startNewSession || hasEventChanged,
      });
      onSaved?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan detail acara.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Informasi Acara"
    >
      <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Edit Acara & Jadwal Absensi
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nama Acara / Kegiatan
            </label>
            <input
              type="text"
              required
              maxLength={MAX_EVENT_NAME_LEN}
              value={eventName}
              onChange={(e) => setEventName(e.target.value)}
              placeholder="Contoh: Rapat Koordinasi Nasional 2026"
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Hari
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
                  Tanggal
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                placeholder="Contoh: 08:00 - 12:00 WIB"
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Batas Jam Masuk (Status Hadir)
              </label>
              <input
                type="time"
                required
                value={cutoffTime}
                onChange={(e) => setCutoffTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <label className="flex items-start gap-2.5 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer">
            <input
              type="checkbox"
              checked={startNewSession || hasEventChanged}
              disabled={hasEventChanged}
              onChange={(e) => setStartNewSession(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
            />
            <div className="text-xs leading-relaxed">
              <div className="font-semibold text-slate-800 dark:text-slate-200">
                Mulai sesi absensi baru
              </div>
              <p className="text-slate-500 dark:text-slate-400">
                {hasEventChanged
                  ? 'Detail acara berubah. Daftar hadir sesi sebelumnya otomatis disembunyikan dan scanner siap untuk sesi baru.'
                  : 'Centang jika ingin mengosongkan daftar hadir sesi sebelumnya pada scanner.'}
              </p>
            </div>
          </label>

          {error && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Menyimpan...' : 'Simpan Acara'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
