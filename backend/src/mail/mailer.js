import nodemailer from 'nodemailer';

/**
 * Gmail SMTP (TLS on 465) with an App Password. Returns null when not configured so the rest
 * of the site keeps working. Never logs: callers decide what (error.code only) to report.
 */
export function createGmailMailer(mail, { createTransport = nodemailer.createTransport } = {}) {
  if (!mail?.user || !mail?.password) return null;
  const transport = createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: mail.user, pass: mail.password },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
  const from = { name: mail.fromName, address: mail.user };
  return {
    async send({ to, subject, text, html }) {
      await transport.sendMail({ from, to, subject, text, html });
    },
  };
}
