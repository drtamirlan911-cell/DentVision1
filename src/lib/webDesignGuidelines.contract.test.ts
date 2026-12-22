import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('web design system contracts', () => {
  it('provides a keyboard-reachable skip link and main content target', () => {
    const layout = read('src/layouts/IntelligenceLayout.tsx')
    const css = read('src/styles/global.css')

    expect(layout).toContain('className="dv-skip-link" href="#main-content"')
    expect(layout).toContain('<main id="main-content" tabIndex={-1}')
    expect(css).toContain('.dv-skip-link:focus')
    expect(css).toContain('scroll-margin-top:')
  })

  it('uses property-specific transitions for shared cards and selects', () => {
    const css = read('src/styles/global.css')
    const card = css.match(/\.dv-card\s*\{([^}]*)\}/s)?.[1] || ''
    const select = css.match(/\.dv-select\s*\{([^}]*)\}/s)?.[1] || ''

    expect(card).toContain('transition:')
    expect(card).not.toMatch(/transition:\s*all/)
    expect(select).toContain('transition-[background-color,border-color,box-shadow,color]')
    expect(select).not.toContain('transition-all')
  })

  it('keeps route navigation semantic and browser-native', () => {
    const diagnostics = read('src/pages/diagnostics/DiagnosticsLayout.tsx')
    const sidebar = read('src/layouts/EcosystemSidebar.tsx')

    expect(diagnostics).toContain("import { Link, Outlet, useLocation, Navigate } from 'react-router-dom'")
    expect(diagnostics).toContain('<Link key={item.id} to={item.path}')
    expect(diagnostics).not.toContain('navigate(item.path)')
    expect(sidebar).toContain("import { Link, useLocation } from 'react-router-dom'")
    expect(sidebar).toContain('<Link key={item.id} to={item.path}')
    expect(sidebar).not.toContain('onClick={() => go(item.path)}')
  })

  it('makes the shared tab primitive operable from the keyboard', () => {
    const tabs = read('src/components/ui/ds/Misc.tsx')

    expect(tabs).toContain('tabIndex={isActive ? 0 : -1}')
    expect(tabs).toContain("event.key === 'ArrowRight'")
    expect(tabs).toContain("event.key === 'ArrowLeft'")
    expect(tabs).toContain("event.key === 'Home'")
    expect(tabs).toContain("event.key === 'End'")
  })

  it('keeps loading feedback typographically consistent', () => {
    const button = read('src/components/ui/ds/Button.tsx')
    expect(button).toContain("loadingText || 'Loading…'")
    expect(button).not.toContain("loadingText || 'Loading...'")
  })
})
