import { useEffect, type ReactNode } from 'react'
import type { Branding } from '../lib/types'
import { brandStyle, loadFont } from '../lib/theme'
import { cx } from './ui'

/**
 * Contêiner que aplica a identidade visual de UMA empresa.
 * As variáveis CSS ficam restritas a este elemento — outra empresa (ou a pré-visualização)
 * usa seu próprio contêiner, sem contaminar estilos globais.
 */
export function ThemeRoot({ branding, children, className, root = true }: { branding: Branding; children: ReactNode; className?: string; root?: boolean }) {
  useEffect(() => { loadFont(branding.font) }, [branding.font])
  return (
    <div {...(root ? { 'data-theme-root': '' } : {})} data-theme={branding.theme} data-btn={branding.button_style}
      style={brandStyle(branding)} className={cx('themed', className)}>
      {children}
    </div>
  )
}
