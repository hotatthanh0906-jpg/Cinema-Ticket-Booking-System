import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Button } from '@/components/ui/button';

const TICKET_STATUS_META = {
  valid: {
    label: 'Chưa soát vé',
    className: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
  },
  checked_in: {
    label: 'Đã soát vé',
    className: 'bg-sky-500/15 text-sky-400 border-sky-500/30',
  },
  cancelled: {
    label: 'Đã hủy',
    className: 'bg-destructive/15 text-destructive border-destructive/30',
  },
};

export function QrTicket({ ticket, qrGenerator = QRCode.toDataURL }) {
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState(false);

  const ticketCode = ticket?.ticketCode ?? '';
  const seatLabel = ticket?.seatLabel ?? '—';
  const statusMeta = TICKET_STATUS_META[ticket?.status] ?? TICKET_STATUS_META.valid;

  useEffect(() => {
    let cancelled = false;
    if (!ticketCode) {
      setQrDataUrl('');
      return () => {};
    }

    setQrError(false);
    Promise.resolve(
      qrGenerator(ticketCode, {
        width: 220,
        margin: 1,
        errorCorrectionLevel: 'M',
      }),
    )
      .then((url) => {
        if (!cancelled) {
          setQrDataUrl(url);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQrError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [ticketCode, qrGenerator]);

  return (
    <article
      className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card p-4 text-center shadow-sm"
      data-testid={`qr-ticket-${seatLabel}`}
    >
      <div className="flex w-full items-center justify-between gap-2">
        <span className="text-base font-semibold text-foreground">Ghế {seatLabel}</span>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${statusMeta.className}`}
        >
          {statusMeta.label}
        </span>
      </div>

      <div className="flex size-48 items-center justify-center rounded-lg border border-border bg-white p-2">
        {qrError ? (
          <p className="text-xs text-destructive">Không thể tạo mã QR</p>
        ) : qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt={`Mã QR vé ghế ${seatLabel}`}
            className="size-full object-contain"
          />
        ) : (
          <span className="text-xs text-muted-foreground">Đang tạo mã QR…</span>
        )}
      </div>

      <div className="w-full space-y-1">
        <p className="text-xs text-muted-foreground">Mã vé check-in</p>
        <p className="break-all font-mono text-xs font-semibold text-foreground">{ticketCode}</p>
      </div>

      {qrDataUrl && (
        <Button asChild variant="outline" size="sm" className="w-full">
          <a href={qrDataUrl} download={`ticket-${seatLabel}-${ticketCode}.png`}>
            Tải mã QR
          </a>
        </Button>
      )}
    </article>
  );
}

export default QrTicket;
