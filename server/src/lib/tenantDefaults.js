import { z } from 'zod';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Use uma cor HEX no formato #RRGGBB');
const assetUrl = z.string().max(500).regex(/^(\/files\/[0-9a-f-]{36}|https:\/\/[^\s"'<>]+)$/, 'URL de imagem inválida').nullable();

export const FONTS = ['Inter', 'Poppins', 'Montserrat', 'Lato', 'Nunito', 'Playfair Display', 'Roboto Slab', 'DM Sans'];

export const brandingSchema = z.object({
  logo_url: assetUrl.default(null),
  icon_url: assetUrl.default(null),
  cover_url: assetUrl.default(null),
  colors: z.object({
    primary: hex, secondary: hex, button: hex, button_text: hex,
    background: hex, surface: hex, text: hex, menu: hex, menu_text: hex,
  }),
  font: z.enum(FONTS),
  button_style: z.enum(['solid', 'outline', 'soft']),
  radius: z.number().int().min(0).max(24),
  theme: z.enum(['light', 'dark']),
  tagline: z.string().max(140).default(''),
  about: z.string().max(1000).default(''),
});

export const DEFAULT_BRANDING = {
  logo_url: null, icon_url: null, cover_url: null,
  colors: {
    primary: '#4f46e5', secondary: '#0ea5e9', button: '#4f46e5', button_text: '#ffffff',
    background: '#f6f7fb', surface: '#ffffff', text: '#0f172a', menu: '#111827', menu_text: '#e5e7eb',
  },
  font: 'Inter', button_style: 'solid', radius: 12, theme: 'light', tagline: '', about: '',
};

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Horário inválido (HH:MM)');
const interval = z.object({ start: time, end: time }).refine((i) => i.end > i.start, 'Fim deve ser após o início');

export const settingsSchema = z.object({
  // Expediente da empresa por dia da semana (0=domingo). Lista vazia = fechado. Vãos = pausas.
  hours: z.record(z.enum(['0', '1', '2', '3', '4', '5', '6']), z.array(interval).max(6)),
  min_advance_minutes: z.number().int().min(0).max(60 * 24 * 30),
  max_days_ahead: z.number().int().min(1).max(365),
  buffer_minutes: z.number().int().min(0).max(240),
  slot_step_minutes: z.number().int().refine((v) => [5, 10, 15, 20, 30, 60].includes(v), 'Intervalo inválido'),
  cancel_min_hours: z.number().int().min(0).max(24 * 14),
  cancellation_policy: z.string().max(2000),
  allow_client_cancel: z.boolean(),
  allow_recurring: z.boolean(),
  allow_choose_staff: z.boolean(),
  auto_confirm: z.boolean(),
  currency: z.literal('BRL'),
});

const weekday = [{ start: '09:00', end: '12:00' }, { start: '13:00', end: '18:00' }];
export const DEFAULT_SETTINGS = {
  hours: { 0: [], 1: weekday, 2: weekday, 3: weekday, 4: weekday, 5: weekday, 6: [{ start: '09:00', end: '13:00' }] },
  min_advance_minutes: 60,
  max_days_ahead: 60,
  buffer_minutes: 0,
  slot_step_minutes: 15,
  cancel_min_hours: 2,
  cancellation_policy: 'Cancelamentos e reagendamentos devem ser feitos com pelo menos 2 horas de antecedência.',
  allow_client_cancel: true,
  allow_recurring: false,
  allow_choose_staff: true,
  auto_confirm: true,
  currency: 'BRL',
};

export const DEFAULT_TEMPLATES = {
  confirmation: 'Olá {cliente}! Seu agendamento de {servico} com {profissional} está confirmado para {data} às {hora}. {empresa}',
  reminder: 'Olá {cliente}, lembrete: você tem {servico} amanhã ({data}) às {hora} com {profissional}. Até lá! {empresa}',
  cancellation: 'Olá {cliente}, seu agendamento de {servico} em {data} às {hora} foi cancelado. Para remarcar: {link}',
  reschedule: 'Olá {cliente}, seu agendamento de {servico} foi remarcado para {data} às {hora} com {profissional}. {empresa}',
  thanks: 'Obrigado pela visita, {cliente}! Foi um prazer atender você. Agende novamente quando quiser: {link}',
};

/** Mescla valores salvos com padrões (útil quando novos campos são adicionados). */
export function resolveBranding(b) {
  return { ...DEFAULT_BRANDING, ...(b || {}), colors: { ...DEFAULT_BRANDING.colors, ...(b?.colors || {}) } };
}
export function resolveSettings(s) {
  return { ...DEFAULT_SETTINGS, ...(s || {}), hours: { ...DEFAULT_SETTINGS.hours, ...(s?.hours || {}) } };
}
