import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';

export const hashPassword = (p) => bcrypt.hash(p, 12);
export const verifyPassword = (p, h) => bcrypt.compare(p, h || '$2a$12$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv');

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Código curto legível (sem caracteres ambíguos) para agendamentos. */
export function shortCode(len = 7) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function key() {
  if (/^[0-9a-f]{64}$/i.test(config.encryptionKey)) return Buffer.from(config.encryptionKey, 'hex');
  // Apenas desenvolvimento: chave derivada; em produção a config exige chave real.
  return crypto.createHash('sha256').update('dev-only-key').digest();
}

/** AES-256-GCM para segredos de integrações (tokens de API). */
export function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
}

export function decrypt(payload) {
  const [iv, tag, enc] = payload.split('.').map((s) => Buffer.from(s, 'base64'));
  const d = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(enc), d.final()]).toString('utf8');
}
