import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (m, d) => new HttpError(400, m, d);
export const unauthorized = (m = 'Faça login para continuar.') => new HttpError(401, m);
export const forbidden = (m = 'Você não tem permissão para esta ação.') => new HttpError(403, m);
export const notFound = (m = 'Registro não encontrado.') => new HttpError(404, m);
export const conflict = (m, d) => new HttpError(409, m, d);

/** Envolve handlers async para que erros cheguem ao middleware de erro. */
export const ah = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

export function errorHandler(err, req, res, _next) {
  if (err instanceof ZodError) {
    const fields = {};
    for (const issue of err.issues) {
      const key = issue.path.join('.') || '_';
      if (!fields[key]) fields[key] = issue.message;
    }
    return res.status(400).json({ error: 'Verifique os campos informados.', fields });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.message, ...(err.details ? { details: err.details } : {}) });
  }
  // Erros do PostgreSQL traduzidos para mensagens úteis
  if (err?.code === '23P01') {
    return res.status(409).json({ error: 'Este horário acabou de ser ocupado. Escolha outro horário.' });
  }
  if (err?.code === '23505') {
    return res.status(409).json({ error: 'Já existe um registro com esses dados.', constraint: err.constraint });
  }
  if (err?.code === '23503') {
    return res.status(400).json({ error: 'Referência inválida a outro registro.' });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Arquivo ou requisição muito grande.' });
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido.' });
  }
  console.error('[erro]', req.method, req.originalUrl, err);
  res.status(500).json({ error: 'Erro interno. Tente novamente em instantes.' });
}
