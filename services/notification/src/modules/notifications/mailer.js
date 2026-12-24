import nodemailer from 'nodemailer';

export function createMailer({
  host = process.env.SMTP_HOST || 'localhost',
  port = Number.parseInt(process.env.SMTP_PORT || '1025', 10),
  user = process.env.SMTP_USER || '',
  pass = process.env.SMTP_PASS || '',
  from = process.env.SMTP_FROM || 'Cinema <no-reply@cinema.test>',
} = {}) {
  const transportOptions = {
    host,
    port,
    secure: port === 465,
  };

  if (user && pass) {
    transportOptions.auth = { user, pass };
  }

  const transporter = nodemailer.createTransport(transportOptions);

  return {
    async sendMail({ to, subject, text, html, attachments }) {
      return transporter.sendMail({
        from,
        to,
        subject,
        text,
        html,
        attachments,
      });
    },
  };
}
