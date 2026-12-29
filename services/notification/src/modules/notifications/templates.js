const HTML_ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}

export function formatVnd(amount) {
  return `${new Intl.NumberFormat('vi-VN').format(Number(amount) || 0)} ₫`;
}

export function formatDateTimeVn(isoString) {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    hour: '2-digit',
    minute: '2-digit',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour12: false,
  }).format(date);
}

export function buildEmailVerificationEmail({ fullName, verifyUrl }) {
  const safeName = escapeHtml(fullName);
  const safeUrl = escapeHtml(verifyUrl);

  return {
    subject: 'Xác thực tài khoản Cinema Ticket Booking',
    text: `Xin chào ${fullName},\n\nVui lòng mở liên kết sau để xác thực email của bạn:\n${verifyUrl}\n`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
        <h2>Xin chào ${safeName},</h2>
        <p>Cảm ơn bạn đã đăng ký tài khoản tại hệ thống đặt vé xem phim.</p>
        <p>Vui lòng nhấn vào nút bên dưới để xác thực email:</p>
        <p>
          <a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#e11d48;color:#ffffff;text-decoration:none;border-radius:6px;">
            Xác thực email
          </a>
        </p>
        <p>Hoặc sao chép liên kết: <a href="${safeUrl}">${safeUrl}</a></p>
      </div>
    `.trim(),
  };
}

export function buildPasswordResetEmail({ fullName, resetUrl }) {
  const safeName = escapeHtml(fullName);
  const safeUrl = escapeHtml(resetUrl);

  return {
    subject: 'Đặt lại mật khẩu tài khoản Cinema Ticket Booking',
    text: `Xin chào ${fullName},\n\nNhấn vào liên kết sau để đặt lại mật khẩu:\n${resetUrl}\n`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
        <h2>Xin chào ${safeName},</h2>
        <p>Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản của bạn.</p>
        <p>
          <a href="${safeUrl}" style="display:inline-block;padding:10px 18px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;">
            Đặt lại mật khẩu
          </a>
        </p>
        <p>Nếu bạn không yêu cầu thao tác này, vui lòng bỏ qua email.</p>
      </div>
    `.trim(),
  };
}

export function buildBookingConfirmationEmail({ booking, ticketsWithQr }) {
  const safeCode = escapeHtml(booking.code);
  const safeMovie = escapeHtml(booking.movieTitle);
  const safeCinema = escapeHtml(booking.cinemaName);
  const safeRoom = escapeHtml(booking.roomName);
  const formattedTime = escapeHtml(formatDateTimeVn(booking.startsAt));
  const formattedTotal = escapeHtml(formatVnd(booking.totalAmount));

  const attachments = ticketsWithQr.map((ticket, index) => ({
    filename: `ticket-${index + 1}.png`,
    content: ticket.qrBuffer,
    contentType: 'image/png',
    cid: `ticket-qr-${index}@cinema.local`,
  }));

  const ticketItemsHtml = ticketsWithQr
    .map((ticket, index) => {
      const safeSeat = escapeHtml(ticket.seatLabel);
      const safeTicketCode = escapeHtml(ticket.ticketCode);
      const cid = `ticket-qr-${index}@cinema.local`;
      return `
        <div style="border:1px solid #e5e7eb;border-radius:8px;padding:12px;margin-bottom:12px;">
          <p style="margin:0 0 6px;"><strong>Ghế ${safeSeat}</strong> — Mã vé: <code>${safeTicketCode}</code></p>
          <img src="cid:${cid}" alt="QR vé ghế ${safeSeat}" width="180" height="180" />
        </div>
      `.trim();
    })
    .join('\n');

  const ticketTextLines = ticketsWithQr
    .map((t) => `- Ghế ${t.seatLabel}: ${t.ticketCode}`)
    .join('\n');

  return {
    subject: `Vé điện tử #${booking.code} - ${booking.movieTitle}`,
    text: [
      `Đặt chỗ thành công! Mã đặt chỗ: ${booking.code}`,
      `Phim: ${booking.movieTitle}`,
      `Rạp: ${booking.cinemaName} - ${booking.roomName}`,
      `Suất chiếu: ${formatDateTimeVn(booking.startsAt)}`,
      `Tổng tiền: ${formatVnd(booking.totalAmount)}`,
      'Danh sách vé:',
      ticketTextLines,
    ].join('\n'),
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
        <h2>Đặt vé thành công — Mã đặt chỗ: ${safeCode}</h2>
        <ul>
          <li><strong>Phim:</strong> ${safeMovie}</li>
          <li><strong>Rạp:</strong> ${safeCinema} — ${safeRoom}</li>
          <li><strong>Suất chiếu:</strong> ${formattedTime}</li>
          <li><strong>Tổng thanh toán:</strong> ${formattedTotal}</li>
        </ul>
        <h3>Vé điện tử &amp; mã QR check-in</h3>
        ${ticketItemsHtml}
      </div>
    `.trim(),
    attachments,
  };
}

export function buildBookingCancellationEmail({ booking }) {
  const safeCode = escapeHtml(booking.code);
  const formattedRefund = escapeHtml(formatVnd(booking.refundAmount));

  return {
    subject: `Xác nhận hủy đặt chỗ #${booking.code}`,
    text: `Đặt chỗ #${booking.code} đã được hủy. Số tiền hoàn: ${formatVnd(booking.refundAmount)}.`,
    html: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #1f2937;">
        <h2>Xác nhận hủy đặt chỗ #${safeCode}</h2>
        <p>Đặt chỗ của bạn đã được hủy thành công.</p>
        <p><strong>Số tiền hoàn lại:</strong> ${formattedRefund}</p>
      </div>
    `.trim(),
  };
}
