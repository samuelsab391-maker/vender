import nodemailer from 'nodemailer';
import { config } from '../config.js';

let transport = null;
if (config.smtp.host) {
  transport = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.port === 465,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
}

export const emailConfigured = () => Boolean(transport);

export async function sendMail({ to, subject, text, html }) {
  if (!transport) {
    if (config.isProd) {
      console.error('[mail] SMTP não configurado — e-mail não enviado para', to);
      return { sent: false };
    }
    // Desenvolvimento: exibe o conteúdo no log para permitir testar o fluxo.
    console.log(`[mail:dev] Para: ${to}\nAssunto: ${subject}\n${text}\n`);
    return { sent: false, dev: true };
  }
  await transport.sendMail({ from: config.smtp.from, to, subject, text, html });
  return { sent: true };
}
