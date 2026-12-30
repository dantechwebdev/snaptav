import nodemailer from 'nodemailer';
import type { Config } from './config.js';
import type { Mailer } from './app.js';

export function createMailer(cfg: Config): Mailer | null {
  if (!cfg.smtp.host || !cfg.smtp.from) return null;
  const transport = nodemailer.createTransport({
    host: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465,
    ...(cfg.smtp.user ? { auth: { user: cfg.smtp.user, pass: cfg.smtp.pass } } : {}),
  });
  return {
    async sendReset(email, _token, link) {
      await transport.sendMail({
        from: cfg.smtp.from, to: email, subject: 'Reset your SnaPTAV password',
        text: `Reset your password using this link (valid for 1 hour):\n${link}\n\nIf you did not request this, ignore this email.`,
      });
    },
  };
}
