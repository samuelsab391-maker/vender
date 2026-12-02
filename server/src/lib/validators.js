import { z } from 'zod';

export const uuid = z.string().uuid('Identificador inválido');
export const email = z.string().trim().toLowerCase().email('E-mail inválido').max(200);
export const password = z.string().min(8, 'A senha deve ter pelo menos 8 caracteres').max(128)
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), 'A senha deve conter letras e números');
export const name = z.string().trim().min(2, 'Informe um nome').max(120);
export const optText = (max = 500) => z.string().trim().max(max).optional().nullable().transform((v) => v || null);
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Data inválida (AAAA-MM-DD)');
export const cents = z.number().int('Valor inválido').min(0).max(100_000_000);
export const slug = z.string().trim().toLowerCase()
  .regex(/^[a-z0-9]([a-z0-9-]{1,48}[a-z0-9])$/, 'Use de 3 a 50 caracteres: letras minúsculas, números e hífens');

/** Telefone brasileiro/internacional -> somente dígitos com DDI (padrão 55). */
export const phone = z.string().trim().transform((v, ctx) => {
  let d = v.replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = '55' + d;
  if (d.length < 12 || d.length > 15) {
    ctx.addIssue({ code: 'custom', message: 'Telefone inválido. Informe DDD e número.' });
    return z.NEVER;
  }
  return d;
});

export const RESERVED_SLUGS = new Set(['admin', 'api', 'app', 'master', 'login', 'cadastro', 'files', 'static', 'assets', 'empresa', 'www']);

export function paginate(q) {
  const page = Math.max(1, Number(q.page) || 1);
  const pageSize = Math.min(100, Math.max(5, Number(q.pageSize) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}
