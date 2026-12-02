import type { CSSProperties } from 'react'
import type { Branding } from './types'

export const FONTS = ['Inter', 'Poppins', 'Montserrat', 'Lato', 'Nunito', 'Playfair Display', 'Roboto Slab', 'DM Sans']

export const DEFAULT_BRANDING: Branding = {
  logo_url: null, icon_url: null, cover_url: null,
  colors: {
    primary: '#4f46e5', secondary: '#0ea5e9', button: '#4f46e5', button_text: '#ffffff',
    background: '#f6f7fb', surface: '#ffffff', text: '#0f172a', menu: '#111827', menu_text: '#e5e7eb',
  },
  font: 'Inter', button_style: 'solid', radius: 12, theme: 'light', tagline: '', about: '',
}

export const THEME_PRESETS = {
  light: { background: '#f6f7fb', surface: '#ffffff', text: '#0f172a' },
  dark: { background: '#0b1020', surface: '#141b2d', text: '#e5e7eb' },
}

export function hexToRgb(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return '0 0 0'
  return `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}`
}

/** Contraste para texto sobre uma cor (WCAG luminance) */
export function readableOn(hex: string) {
  const [r, g, b] = hexToRgb(hex).split(' ').map((n) => {
    const c = Number(n) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.45 ? '#0f172a' : '#ffffff'
}

/**
 * Variáveis CSS da identidade visual. São aplicadas num contêiner (não no :root),
 * então cada empresa — e a pré-visualização — tem seu próprio escopo de cores.
 */
export function brandStyle(b: Branding): CSSProperties {
  const c = b.colors
  return {
    '--primary': hexToRgb(c.primary), '--secondary': hexToRgb(c.secondary), '--button': hexToRgb(c.button),
    '--button-text': hexToRgb(c.button_text), '--background': hexToRgb(c.background), '--surface': hexToRgb(c.surface),
    '--text': hexToRgb(c.text), '--menu': hexToRgb(c.menu), '--menu-text': hexToRgb(c.menu_text),
    '--radius': `${b.radius}px`, '--font': `'${b.font}'`,
  } as CSSProperties
}

const loaded = new Set<string>(['Inter'])
export function loadFont(font: string) {
  if (loaded.has(font) || !FONTS.includes(font)) return
  loaded.add(font)
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(font)}:wght@400;500;600;700&display=swap`
  document.head.appendChild(link)
}

/** Ajusta título, favicon e theme-color da aba para a empresa atual */
export function applyDocumentBrand(name: string, b: Branding) {
  document.title = name
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
  if (icon) icon.href = b.icon_url || b.logo_url || '/favicon.svg'
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', b.colors.primary)
}
