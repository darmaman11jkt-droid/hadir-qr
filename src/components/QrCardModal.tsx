import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download, Printer, X } from 'lucide-react';
import { AttendanceSettings, Participant } from '../types/attendance';

interface QrCardModalProps {
  participant: Participant | null;
  settings: AttendanceSettings;
  onClose: () => void;
}

export const QrCardModal: React.FC<QrCardModalProps> = ({
  participant,
  settings,
  onClose,
}) => {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    if (!participant) {
      setQrDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(participant.employeeId, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch((err) => {
        console.error('Gagal membuat QR Code:', err);
      });
    return () => {
      active = false;
    };
  }, [participant]);

  if (!participant) return null;

  const handleDownloadBadgePng = async () => {
    if (!qrDataUrl) return;
    setDownloading(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 840;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Background kartu putih bersih
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Header kartu slate gelap
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, canvas.width, 130);

      ctx.fillStyle = '#34d399';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(settings.organizationName.toUpperCase().slice(0, 32), 40, 56);

      ctx.fillStyle = '#ffffff';
      ctx.font = '600 28px sans-serif';
      ctx.fillText('Kartu Identitas Absensi QR', 40, 98);

      // Gambar QR di tengah
      const img = new Image();
      img.src = qrDataUrl;
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Gagal memuat QR image'));
      });
      ctx.drawImage(img, 120, 170, 400, 400);

      // Garis pembatas
      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(40, 610);
      ctx.lineTo(600, 610);
      ctx.stroke();

      // Nama & metadata
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText(participant.name.slice(0, 28), 40, 668);

      ctx.fillStyle = '#475569';
      ctx.font = '500 24px sans-serif';
      ctx.fillText(participant.department.slice(0, 34), 40, 712);

      ctx.fillStyle = '#059669';
      ctx.font = 'bold 28px monospace';
      ctx.fillText(participant.employeeId, 40, 772);

      const pngUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      link.href = pngUrl;
      link.download = `QR-${participant.employeeId}.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Kartu QR ${participant.name}`}
    >
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 no-print">
          <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
            Kartu QR Peserta
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6">
          <div className="print-card border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden bg-white text-slate-900">
            <div className="bg-slate-900 px-5 py-4 text-white">
              <div className="text-xs font-medium text-emerald-400">
                {settings.organizationName}
              </div>
              <div className="text-base font-bold mt-0.5">
                Kartu Absensi QR
              </div>
            </div>

            <div className="p-6 flex flex-col items-center text-center">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt={`QR Code untuk ${participant.employeeId}`}
                  className="w-52 h-52 object-contain"
                />
              ) : (
                <div className="w-52 h-52 bg-slate-100 animate-pulse rounded-lg" />
              )}

              <div className="w-full border-t border-slate-200 mt-4 pt-4">
                <div className="text-lg font-bold text-slate-900">
                  {participant.name}
                </div>
                <div className="text-sm text-slate-600 mt-0.5">
                  {participant.department}
                </div>
                <div className="mt-2 font-mono text-base font-bold text-emerald-700">
                  {participant.employeeId}
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 flex items-center gap-3 no-print">
            <button
              type="button"
              disabled={!qrDataUrl || downloading}
              onClick={() => void handleDownloadBadgePng()}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors"
            >
              <Download className="w-4 h-4" />
              {downloading ? 'Menyiapkan...' : 'Unduh Kartu PNG'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors"
            >
              <Printer className="w-4 h-4" />
              Cetak
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
