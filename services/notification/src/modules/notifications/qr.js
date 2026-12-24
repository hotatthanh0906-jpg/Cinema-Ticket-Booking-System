import QRCode from 'qrcode';

/**
 * Sinh ảnh PNG mã QR chỉ chứa `ticketCode` theo đúng quy tắc nghiệp vụ.
 */
export async function generateTicketQrPng(ticketCode) {
  if (!ticketCode || typeof ticketCode !== 'string') {
    throw new Error('ticketCode là bắt buộc để tạo mã QR');
  }

  return QRCode.toBuffer(ticketCode, {
    type: 'png',
    width: 220,
    margin: 1,
    errorCorrectionLevel: 'M',
  });
}
